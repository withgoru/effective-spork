"""일반 설문(기명·익명)."""

import io
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from alembic import command
from alembic.config import Config
from openpyxl import load_workbook
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.common import now
from app.models import Audit, GeneralAnonymous, GeneralSurvey, User
from app.push import send_due_surveys

from conftest import SERVER, truncate
from test_auth import add, app, code_of, login  # noqa: F401  (app은 fixture)
from test_push import sent, subscribe


def question(id, type, required=True, **extra):
    return {"id": id, "type": type, "label": id, "required": required, **extra}


OPTIONS = [{"id": "o1", "label": "만족"}, {"id": "o2", "label": "불만"}]
DRAFT = {"title": "만족도", "stages": [{"id": "s1", "name": "문항", "when": "always", "questions": [
    question("happy", "single", options=OPTIONS, other=True),
    question("say", "long", required=False),
    question("secret", "short", required=False, sensitive=True),
    question("g", "group", required=False, items=[{"id": "g1", "label": "안내"}]),
]}]}


def ms():
    return int(time.time() * 1000)


def answers(happy="o1", say=None, **extra):
    found = {"happy": {"selected": [happy], "other": None}, **extra}
    return found if say is None else found | {"say": say}


def body(*args, **kwargs):
    return {"answers": answers(*args, **kwargs), "writtenAt": ms()}


def world(app, engine, count=6):
    add(engine, "admin@x.kr", "admin")
    admin = login(app, engine, "admin@x.kr")
    ids, phones = [], []
    for n in range(count):
        ids.append(add(engine, f"e{n}@x.kr"))
        phones.append(login(app, engine, f"e{n}@x.kr"))
    return admin, ids, phones


def create(admin, anonymous, draft=DRAFT, publish=True, **settings):
    url = f"/api/general-surveys/{uuid4()}"
    r = admin.put(url, json={"baseRev": 0, "draft": draft, "anonymous": anonymous, **settings})
    assert r.status_code == 201, r.text
    if publish:
        r = admin.post(f"{url}/publish", json={"rev": 1})
        assert r.status_code == 200, r.text
    return url


def test_editing_and_publishing(app, engine):
    admin, ids, (a, *_) = world(app, engine, 2)
    url = f"/api/general-surveys/{uuid4()}"
    made = {"baseRev": 0, "draft": DRAFT, "anonymous": False}
    assert a.put(url, json=made).status_code == 403
    assert admin.put(url, json=made).status_code == 201
    assert admin.put(url, json=made).status_code == 200  # 재전송
    assert code_of(admin.put(url, json=made | {"anonymous": True})) == "draft_outdated"
    assert a.get(url).status_code == 404 and a.get("/api/general-surveys").json() == {"surveys": []}
    photo = {"title": "t", "stages": [{"id": "s", "name": "n", "when": "always", "questions": [question("p", "photo")]}]}
    assert code_of(admin.put(f"/api/general-surveys/{uuid4()}", json=made | {"draft": photo})) == "invalid_definition"
    empty = create(admin, False, {"title": "", "stages": [{"id": "s", "name": "n", "when": "always", "questions": []}]}, publish=False)
    assert {e["code"] for e in admin.post(f"{empty}/publish", json={"rev": 1}).json()["detail"]["errors"]} == {"title_required", "no_questions"}
    assert code_of(admin.post(f"{create(admin, True, publish=False)}/publish", json={"rev": 1})) == "audience_too_small"
    assert code_of(admin.post(f"{create(admin, False, publish=False, closesAt=1)}/publish", json={"rev": 1})) == "invalid_period"
    assert admin.post(f"{url}/publish", json={"rev": 1}).status_code == 200
    assert admin.post(f"{url}/publish", json={"rev": 1}).status_code == 200  # 재전송
    assert admin.put(url, json=made).status_code == 200
    for change in ({"anonymous": True}, {"closesAt": ms() + 60_000}):
        assert code_of(admin.put(url, json=made | {"baseRev": 1} | change)) == "survey_published"
    assert [x["title"] for x in a.get("/api/general-surveys").json()["surveys"]] == ["만족도"]
    assert admin.put(f"{url}/response", json=body()).status_code == 403


def test_named(app, engine):
    admin, ids, (a, b) = world(app, engine, 2)
    url = create(admin, False)
    saved = {"baseRev": 0, "answers": {"say": "쓰는 중"}, "writtenAt": ms()}
    assert a.put(f"{url}/draft-answers", json=saved).json() == {"rev": 1}
    assert a.put(f"{url}/draft-answers", json=saved).json() == {"rev": 1}
    assert code_of(a.put(f"{url}/draft-answers", json=saved | {"answers": {"say": "다른 기기"}})) == "draft_outdated"
    assert a.get(url).json()["draftAnswers"]["answers"] == {"say": "쓰는 중"}
    assert "쓰는 중" not in admin.get(url).text + admin.get(f"{url}/results").text
    assert code_of(a.put(f"{url}/response", json={"answers": {}, "writtenAt": ms()})) == "missing_required"
    assert code_of(a.put(f"{url}/response", json=body(extra="x"))) == "unknown_question"
    sent_body = body(say="=1+1", secret="비밀", g1={"score": 4, "device": "phone-1"})
    assert a.put(f"{url}/response", json=sent_body).status_code == 201
    assert a.put(f"{url}/response", json=sent_body).status_code == 200
    assert code_of(a.put(f"{url}/response", json=body("o2"))) == "response_mismatch"
    assert code_of(a.put(f"{url}/draft-answers", json=saved)) == "already_answered"
    mine = a.get(url).json()
    assert mine["answered"] and mine["draftAnswers"] is None
    assert mine["response"]["answers"]["g1"] == {"score": 4, "notApplicable": False, "reason": ""}  # 모르는 필드는 버린다
    assert b.get(url).json()["response"] is None
    done = admin.get(f"{url}/results").json()
    assert (done["hidden"], done["responses"], done["invited"]) == (None, 1, 2)
    assert done["responders"][0]["name"] == "e0" and done["questions"][0]["counts"] == {"o1": 1, "o2": 0}
    assert a.get(f"{url}/results").status_code == a.get(f"{url}/export").status_code == 403

    def cells(query=""):
        book = load_workbook(io.BytesIO(admin.get(f"{url}/export{query}").content))
        return list(book.active.iter_rows(values_only=True))

    head, row = cells()
    assert head[0] == "이름" and "문항 - secret" not in head and "'=1+1" in row
    assert "비밀" in cells("?includeSensitive=true")[1]
    assert admin.post(f"{url}/close").status_code == 200
    assert code_of(b.put(f"{url}/response", json=body())) == "survey_closed"
    assert a.put(f"{url}/response", json=sent_body).status_code == 200  # 마감 뒤의 재전송


def test_anonymous_cannot_be_linked(app, engine, caplog):
    caplog.set_level(logging.DEBUG)
    admin, ids, phones = world(app, engine)
    url = create(admin, True)
    assert code_of(phones[0].put(f"{url}/draft-answers", json={"baseRev": 0, "answers": {}, "writtenAt": ms()})) == "anonymous_no_draft"
    for n, phone in enumerate(phones[:4]):
        happy = "o2" if n == 3 else "o1"
        assert phone.put(f"{url}/response", json=body(happy, say=f"의견-{n}")).status_code == 201
        # 다시 보내거나 다른 답을 보내도 더해지지 않는다
        assert phone.put(f"{url}/response", json=body("o2", say="또")).status_code == 200
    mine = phones[0].get(url).json()
    assert mine["answered"] and "response" not in mine and "draftAnswers" not in mine
    seen = admin.get(f"{url}/results").json()
    assert (seen["hidden"], seen["responses"], seen["invited"]) == ("open", 4, 6) and "questions" not in seen
    assert code_of(admin.get(f"{url}/export")) == "results_open"
    assert phones[4].put(f"{url}/response", json=body(say="가")).status_code == 201
    assert admin.post(f"{url}/close").status_code == 200
    assert code_of(phones[5].put(f"{url}/response", json=body())) == "survey_closed"

    done = admin.get(f"{url}/results").json()
    assert done["hidden"] is None and "responders" not in done
    assert done["questions"][0]["counts"] == {"o1": 4, "o2": 1}
    assert done["questions"][1]["values"] == sorted(["의견-0", "의견-1", "의견-2", "의견-3", "가"], key=json.dumps)
    text_ = json.dumps(done, ensure_ascii=False)
    assert not any(i in text_ for i in ids)
    book = load_workbook(io.BytesIO(admin.get(f"{url}/export").content))
    rows = list(book.active.iter_rows(values_only=True))
    assert rows[0] == ("단계", "문항", "답", "건수") and ("문항", "happy", "만족", 4) in rows

    with Session(engine) as s:
        # 저장한 것: 정렬한 참여자, 문항별로 정렬한 값뿐
        box = s.scalar(select(GeneralAnonymous))
        assert [str(i) for i in box.participants] == sorted(ids[:5])
        assert set(box.tallies) == {"happy", "say"}
        assert not any(i in json.dumps(box.tallies) for i in ids)
        columns = {c.name for c in GeneralAnonymous.__table__.columns}
        assert columns == {"survey_id", "participants", "tallies"}
        # 감사 기록에 응답한 사람의 것이 없다
        assert not set(s.scalars(select(Audit.actor).where(Audit.action.like("general%")))) & set(ids)
        assert s.execute(text("SELECT count(*) FROM general_responses")).scalar() == 0
    assert "의견-" not in caplog.text


def test_small_anonymous_group_stays_hidden(app, engine):
    admin, ids, phones = world(app, engine, 5)
    url = create(admin, True)
    for phone in phones[:4]:
        assert phone.put(f"{url}/response", json=body(say="x")).status_code == 201
    admin.post(f"{url}/close")
    done = admin.get(f"{url}/results").json()
    assert done["hidden"] == "too_few" and "questions" not in done
    assert code_of(admin.get(f"{url}/export")) == "results_too_few"


def test_invited_does_not_reveal_who_answered(app, engine):
    admin, ids, phones = world(app, engine)
    cohort = admin.post("/api/cohorts", json={"name": "8기"}).json()["id"]
    assert admin.post(f"/api/cohorts/{cohort}/members", json={"userIds": ids}).status_code == 204
    url = create(admin, True, cohortIds=[cohort])
    assert phones[0].put(f"{url}/response", json=body()).status_code == 201

    def counts():
        found = admin.get(url).json()
        return found["responses"], found["invited"]

    assert counts() == (1, 6)
    # 답한 사람을 빼도, 답하지 않은 사람을 빼도 똑같이 하나 준다
    assert admin.delete(f"/api/cohorts/{cohort}/members/{ids[0]}").status_code == 204
    assert counts() == (1, 5)
    assert admin.delete(f"/api/cohorts/{cohort}/members/{ids[1]}").status_code == 204
    assert counts() == (1, 4)


def test_concurrent_answers_count_once(app, engine):
    admin, ids, phones = world(app, engine)
    url = create(admin, True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        codes = list(pool.map(lambda p: p.put(f"{url}/response", json=body()).status_code, phones))
        again = list(pool.map(lambda _: phones[0].put(f"{url}/response", json=body()).status_code, range(6)))
    assert codes == [201] * 6 and again == [200] * 6
    with Session(engine) as s:
        box = s.scalar(select(GeneralAnonymous))
        assert len(box.participants) == len(box.tallies["happy"]) == 6


def test_audience_deactivation_and_push(app, engine):
    admin, ids, (a, b, c) = world(app, engine, 3)
    for n, phone in enumerate((a, b, c)):
        subscribe(phone, f"e{n}")
    cohort = admin.post("/api/cohorts", json={"name": "8기"}).json()["id"]
    assert admin.post(f"/api/cohorts/{cohort}/members", json={"userIds": ids[:2]}).status_code == 204
    url = create(admin, False, cohortIds=[cohort])
    assert sent(app) == [("e0", "survey"), ("e1", "survey")]
    assert c.get(url).status_code == 404 and code_of(c.put(f"{url}/response", json=body())) == "unknown_survey"

    later = create(admin, False, opensAt=ms() + 3_600_000)
    assert sent(app) == [] and later.rsplit("/", 1)[1] not in a.get("/api/general-surveys").text
    with Session(engine) as s:
        s.execute(update(GeneralSurvey).where(GeneralSurvey.pushed_at.is_(None)).values(opens_at=now()))
        s.commit()
    sender = app.state.push
    assert send_due_surveys(app.state.sessions, sender) == 1 and send_due_surveys(app.state.sessions, sender) == 0
    assert len(sent(app)) == 3

    before = ms()
    with Session(engine) as s:
        s.execute(update(User).where(User.id == ids[0]).values(active=False, deactivated_at=now()))
        s.commit()
    assert code_of(a.put(f"{url}/response", json={"answers": answers(), "writtenAt": before + 7_200_000})) == "account_inactive_new_content"
    assert a.put(f"{url}/response", json={"answers": answers(), "writtenAt": before}).status_code == 201


def test_migration_round_trip(engine):
    truncate(engine)
    config = Config(SERVER / "alembic.ini")
    config.set_main_option("script_location", str(SERVER / "migrations"))
    command.downgrade(config, "0009")
    command.upgrade(config, "head")
    command.check(config)
