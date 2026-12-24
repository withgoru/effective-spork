"""설문 편집·배포와 기수의 설문."""

import copy
import io
from uuid import uuid4

from alembic import command
from alembic.config import Config
from openpyxl import load_workbook
from sqlalchemy import text

from app.definition import blank_draft

from conftest import SERVER, truncate
from app.validation import problem
from test_auth import add, app, login  # noqa: F401  (app은 fixture)
from test_review import TICKET, Phone, cohort


def question(id, type, required=True, **extra):
    return {"id": id, "type": type, "label": id, "required": required, **extra}


OPTIONS = [{"id": "o1", "label": "만족"}, {"id": "o2", "label": "불만"}]


def draft(*during, title="설문"):
    value = blank_draft(title)
    value["stages"][2]["questions"] = list(during)
    return value


def staff(app, engine):
    add(engine, "admin@x.kr", "admin")
    return login(app, engine, "admin@x.kr")


def new_survey(admin, value):
    created = admin.post("/api/surveys", json={"title": "설문"})
    assert created.status_code == 201
    url = f"/api/surveys/{created.json()['id']}"
    assert admin.put(f"{url}/draft", json={"baseRev": 1, "draft": value}).status_code == 200
    return url


def rev(admin, url):
    return admin.get(url).json()["rev"]


def publish(admin, url):
    return admin.post(f"{url}/publish", json={"rev": rev(admin, url)})


def test_only_staff_edit(app, engine):
    admin = staff(app, engine)
    add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    url = new_survey(admin, draft(question("q1", "long")))
    assert publish(admin, url).status_code == 201
    for response in (a.get("/api/surveys"), a.post("/api/surveys", json={}), a.get(url),
                     a.put(f"{url}/draft", json={"baseRev": 1, "draft": draft()}), a.post(f"{url}/publish", json={"rev": 1})):
        assert response.status_code == 403
    assert a.get(f"{url}/versions/1").status_code == 200  # 배포본은 누구나 읽는다


def test_draft_publish_and_immutability(app, engine):
    admin = staff(app, engine)
    first = draft(question("q1", "long"))
    url = new_survey(admin, first)
    id = url.rsplit("/", 1)[1]
    assert admin.get(f"{url}/versions/1").status_code == 404  # 임시 저장은 배포본이 아니다
    # 재전송은 그대로 성공하고, 낡은 rev로 다른 내용을 덮지 못한다
    assert admin.put(f"{url}/draft", json={"baseRev": 1, "draft": first}).json()["rev"] == 2
    stale = admin.put(f"{url}/draft", json={"baseRev": 1, "draft": draft(title="다른 것")})
    assert (stale.status_code, stale.json()["detail"]) == (409, {"code": "draft_outdated", "rev": 2})

    assert admin.post(f"{url}/publish", json={"rev": 1}).status_code == 409
    done = publish(admin, url)
    assert done.status_code == 201 and done.json()["latestVersion"] == 1 and done.json()["publishedRev"] == 2
    again = publish(admin, url)
    assert again.status_code == 200 and again.json()["latestVersion"] == 1
    v1 = admin.get(f"{url}/versions/1").json()
    assert v1 == first | {"id": id, "version": 1}

    admin.put(f"{url}/draft", json={"baseRev": 2, "draft": draft(question("q1", "long"), question("q2", "short"))})
    assert admin.get(f"{url}/versions/1").json() == v1
    assert publish(admin, url).json()["latestVersion"] == 2
    assert admin.get(f"{url}/versions/1").json() == v1
    # 고쳤다가 되돌리면 새 버전을 만들지 않는다
    v2 = admin.get(url).json()["draft"]
    admin.put(f"{url}/draft", json={"baseRev": 3, "draft": draft()})
    admin.put(f"{url}/draft", json={"baseRev": 4, "draft": v2})
    same = publish(admin, url)
    assert (same.status_code, same.json()["latestVersion"], same.json()["publishedRev"]) == (200, 2, 5)

    # 앱은 받은 배포본을 다시 PUT한다. 다른 내용이나 직접 새 버전은 안 된다
    assert admin.put(f"{url}/versions/1", json=v1).status_code == 200
    assert admin.put(f"{url}/versions/1", json=v1 | {"title": "바꿈"}).json()["detail"]["code"] == "survey_immutable"
    assert admin.put(f"{url}/versions/3", json=v1 | {"version": 3}).json()["detail"]["code"] == "survey_managed"


def test_app_can_resend_new_question_types(app, engine):
    admin = staff(app, engine)
    add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    url = new_survey(admin, draft(question("n", "number"), {"id": "i", "type": "info", "label": "", "text": "안내", "required": False}))
    publish(admin, url)
    assert a.put(f"{url}/versions/1", json=a.get(f"{url}/versions/1").json()).status_code == 200


def test_copy(app, engine):
    admin = staff(app, engine)
    url = new_survey(admin, draft(question("q1", "long")))
    publish(admin, url)
    id = url.rsplit("/", 1)[1]
    copied = admin.post("/api/surveys", json={"title": "2기", "copyFrom": {"id": id, "version": 1}}).json()
    assert copied["id"] != id and copied["versions"] == [] and copied["draft"] == draft(question("q1", "long"), title="2기")
    assert admin.post("/api/surveys", json={"copyFrom": {"id": id, "version": 9}}).status_code == 404
    assert [x["id"] for x in admin.get("/api/surveys").json()["surveys"]] == [id, copied["id"]]


def test_draft_shape(app, engine):
    admin = staff(app, engine)
    url = new_survey(admin, draft())

    def put(value):
        return admin.put(f"{url}/draft", json={"baseRev": rev(admin, url), "draft": value})

    # 쓰는 중인 빈 문항은 저장된다
    assert put(draft({"id": "q", "type": "single", "label": "", "required": True, "options": []})).status_code == 200
    for bad in (question("q", "video"), question("q", "long", options=[]), question("q", "single"),
                question("q", "long", required="true"), question("q q", "long"),
                question("q", "scale", min=0, max=11), question("q", "long", when="always")):
        assert put(draft(bad)).json()["detail"]["code"] == "invalid_definition", bad
    moved, renamed, missing = draft(), draft(), draft()
    moved["stages"][1], moved["stages"][2] = moved["stages"][2], moved["stages"][1]
    renamed["stages"][1]["when"] = "always"
    missing["stages"][0]["questions"] = []
    for bad in (moved, renamed, missing, draft(question("t", "ticket"))):
        assert put(bad).json()["detail"]["code"] == "fixed_structure"
    tab = draft()
    tab["stages"][1]["name"] = "타기 전"
    assert put(tab).status_code == 200


def test_publish_checks(app, engine):
    admin = staff(app, engine)
    url = new_survey(admin, draft(
        {"id": "a", "type": "long", "label": " ", "required": True},
        {"id": "b", "type": "single", "label": "b", "required": True, "options": []},
        {"id": "a", "type": "group", "label": "g", "required": True, "items": [{"id": "x", "label": ""}]},
        {"id": "i", "type": "info", "label": "", "text": "", "required": False}))
    refused = publish(admin, url)
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "not_publishable"
    assert {(e["code"], e["questionId"]) for e in refused.json()["detail"]["errors"]} == {
        ("label_required", "a"), ("options_required", "b"), ("duplicate_id", "a"), ("entry_label_required", "a"), ("info_empty", "i")}
    assert admin.get(url).json()["versions"] == []

    admin.put(f"{url}/draft", json={"baseRev": 2, "draft": draft(question("q", "short"))})
    assert publish(admin, url).status_code == 201
    admin.put(f"{url}/draft", json={"baseRev": 3, "draft": draft(question("q", "number"))})
    assert publish(admin, url).json()["detail"]["errors"] == [{"code": "type_changed", "stageId": "during", "questionId": "q"}]


def test_cohort_survey(app, engine):
    admin = staff(app, engine)
    ids = add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    url = new_survey(admin, draft(question("q1", "long")))
    id = url.rsplit("/", 1)[1]
    group = cohort(admin, ids)
    target = f"/api/cohorts/{group}/survey"
    assert admin.put(target, json={"surveyId": id, "version": 1}).json()["detail"]["code"] == "unknown_survey"  # 아직 배포 전
    publish(admin, url)
    assert a.put(target, json={"surveyId": id, "version": 1}).status_code == 403
    assert admin.put(target, json={"surveyId": id, "version": 1}).json()["survey"] == {"surveyId": id, "version": 1}
    assert a.get("/api/cohorts").json()["cohorts"][0]["survey"] == {"surveyId": id, "version": 1}
    admin.post(f"/api/cohorts/{group}/end", json={"force": False})
    assert admin.put(target, json={"surveyId": id, "version": 1}).json()["detail"]["code"] == "cohort_ended"


def test_optional_answers_must_be_well_formed():
    rating = {"score": None, "notApplicable": False, "reason": ""}
    cases = {
        "short": (["", "  ", None, "a"], [3]),
        "number": ([None, "", 0, 1.5], ["3", True]),
        "date": ([None, "", "2026-12-01"], ["2026-02-30", "20261201", 1]),
        "time": (["", "23:59"], ["25:00", "9:00"]),
        "scale": ([None, 1, 5.0], [9, 0, 1.5, "1"]),
        "rating": ([None, rating, rating | {"score": 3}], [rating | {"score": 9}, rating | {"notApplicable": "true"}, "3"]),
        "multi": ([None, {"selected": [], "other": None}, {"selected": ["o1"]}, {"selected": [], "other": "x"}],
                  [{"selected": ["o1"], "other": ""}, {"selected": ["zz"]}, {"selected": ["o1", "o1"]}, ["o1"]]),
        "single": ([{"selected": ["o1"], "other": None}], [{"selected": ["o1"], "other": "x"}]),
    }
    for kind, (good, bad) in cases.items():
        q = question("q", kind, required=False, options=OPTIONS, other=True, min=1, max=5)
        assert [problem(q, v, False) for v in good] == [None] * len(good), kind
        assert [problem(q, v, False) for v in bad] == ["invalid"] * len(bad), kind


def test_invalid_optional_answer_blocks_only_submit(app, engine):
    admin = staff(app, engine)
    add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    url = new_survey(admin, draft(question("many", "multi", required=False, options=OPTIONS, other=True)))
    publish(admin, url)
    p = Phone(a)
    a.put(p.url, json={"surveyId": url.rsplit("/", 1)[1], "surveyVersion": 1, "createdAt": 1, "updatedAt": 1})
    bad = {"selected": ["o1"], "other": ""}
    assert p.write({("ticket", "ticket"): TICKET, ("during", "many"): bad}).status_code == 200
    assert p.submit(photos=[]).json()["detail"] == {
        "code": "missing_required", "items": [{"stageId": "during", "questionId": "many", "problem": "invalid"}]}
    assert bad in [x["value"] for x in a.get(p.url).json()["answers"]]
    p.write({("during", "many"): {"selected": ["o1"], "other": None}})
    assert p.submit(photos=[]).status_code == 201
    # 이 검사 전에 받은 제출본도 고른 것은 내보낸다
    with engine.begin() as c:
        c.execute(text("""UPDATE submissions SET answers = jsonb_set(answers, '{0,value}', '{"selected": ["o1"], "other": ""}')"""))
    rows = [[c.value for c in r] for r in load_workbook(io.BytesIO(admin.get("/api/review/export").content)).active]
    assert dict(zip(rows[0], rows[1]))["운행 중 - many"] == "만족"


def test_later_sensitive_hides_older_versions(app, engine):
    admin = staff(app, engine)
    add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    url = new_survey(admin, draft(question("who", "short")))
    publish(admin, url)
    p = Phone(a)
    a.put(p.url, json={"surveyId": url.rsplit("/", 1)[1], "surveyVersion": 1, "createdAt": 1, "updatedAt": 1})
    p.write({("ticket", "ticket"): TICKET, ("during", "who"): "승무원A"})
    assert p.submit(photos=[]).status_code == 201

    def header(query=""):
        return [c.value for c in next(iter(load_workbook(io.BytesIO(admin.get(f"/api/review/export{query}").content)).active))]

    assert "운행 중 - who" in header()
    admin.put(f"{url}/draft", json={"baseRev": 2, "draft": draft(question("who", "short", sensitive=True))})
    assert "운행 중 - who" in header()  # 배포 전의 표시는 적용하지 않는다
    publish(admin, url)
    assert "운행 중 - who" not in header() and "운행 중 - who" in header("?includeCrew=true")


def test_oversize_definition(app, engine):
    admin = staff(app, engine)
    url = new_survey(admin, draft())
    big = draft(*({"id": f"i{n}", "type": "info", "label": "", "text": "가" * 5000, "required": False} for n in range(40)))
    for response in (admin.put(f"{url}/draft", json={"baseRev": 2, "draft": big}),
                     admin.put("/api/surveys/big/versions/1", json=big | {"id": "big", "version": 1})):
        assert (response.status_code, response.json()["detail"]) == (422, {"code": "definition_too_large"})


def test_each_evaluation_keeps_its_version(app, engine):
    """작성 중·제출한 평가는 새 배포 뒤에도 자기 버전으로 검사·내보낸다. 새 유형의 필수 검사와 내보내기."""
    admin = staff(app, engine)
    add(engine, "a@x.kr", "evaluator")
    a = login(app, engine, "a@x.kr")
    during = [
        question("num", "number"), question("day", "date"), question("at", "time"),
        question("one", "single", options=OPTIONS, other=True), question("many", "multi", options=OPTIONS),
        question("sc", "scale", min=0, max=5), question("g", "group", items=[{"id": "g1", "label": "우선하차"}]),
        {"id": "i", "type": "info", "label": "", "text": "안내", "required": False},
        question("who", "short", sensitive=True),
    ]
    url = new_survey(admin, draft(*during))
    id = url.rsplit("/", 1)[1]
    publish(admin, url)

    def phone(version):
        p = Phone(a)
        assert a.put(p.url, json={"surveyId": id, "surveyVersion": version, "createdAt": 1, "updatedAt": 1}).status_code == 201
        return p

    old = phone(1)
    admin.put(f"{url}/draft", json={"baseRev": 2, "draft": draft(*during, question("new", "long"))})
    assert publish(admin, url).json()["latestVersion"] == 2

    wrong = {"num": "3", "day": "2026-02-30", "at": "25:00", "one": {"selected": ["o1", "o2"], "other": None},
             "many": {"selected": [], "other": None}, "sc": 6, "g1": {"score": None, "notApplicable": False, "reason": ""},
             "who": " "}
    old.write({("ticket", "ticket"): TICKET, **{("during", k): v for k, v in wrong.items()}})
    refused = old.submit(photos=[])
    assert {x["questionId"] for x in refused.json()["detail"]["items"]} == set(wrong)
    good = {"num": 3, "day": "2026-12-01", "at": "09:30", "one": {"selected": [], "other": "=1+1"},
            "many": {"selected": ["o1", "o2"], "other": None}, "sc": 0, "g1": {"score": 5, "notApplicable": False, "reason": ""},
            "who": "승무원A"}
    old.write({("during", k): v for k, v in good.items()})
    assert old.submit(photos=[]).status_code == 201  # version 2의 새 문항은 요구하지 않는다
    new = phone(2)
    new.write({("ticket", "ticket"): TICKET, **{("during", k): v for k, v in good.items()}})
    assert new.submit(photos=[]).json()["detail"]["items"] == [{"stageId": "during", "questionId": "new", "problem": "empty"}]
    new.write({("during", "new"): "새 답"})
    assert new.submit(photos=[]).status_code == 201

    def sheet(query=""):
        rows = [[c.value for c in r] for r in load_workbook(io.BytesIO(admin.get(f"/api/review/export{query}").content)).active]
        return [dict(zip(rows[0], x)) for x in rows[1:]]

    one, two = sheet()
    assert (one["설문 버전"], two["설문 버전"]) == (f"{id} v1", f"{id} v2")
    assert (one["운행 중 - new"], two["운행 중 - new"]) == (None, "새 답")
    assert [one[f"운행 중 - {k}"] for k in ("num", "day", "one", "many", "sc", "g - 우선하차")] == [
        3, "2026-12-01", "기타: =1+1", "만족, 불만", 0, "매우우수"]
    assert "운행 중 - who" not in one and sheet("?includeCrew=true")[0]["운행 중 - who"] == "승무원A"


def test_migration_seeds_builtin_and_keeps_existing_data(engine, app):
    config = Config(SERVER / "alembic.ini")
    config.set_main_option("script_location", str(SERVER / "migrations"))
    truncate(engine)
    command.downgrade(config, "0006")
    try:
        with engine.begin() as c:
            c.execute(text("""INSERT INTO survey_versions (id, version, definition) VALUES ('trial', 3, '{"stages": []}')"""))
            c.execute(text("""INSERT INTO evaluations (id, owner_id, survey_id, survey_version, created_at, updated_at)
                              VALUES (:id, 'x', 'trial', 3, 1, 1)"""), {"id": uuid4()})
            c.execute(text("INSERT INTO cohorts (id, name, status) VALUES (:id, '1기', 'running')"), {"id": uuid4()})
    finally:
        command.upgrade(config, "head")
    admin = staff(app, engine)
    seeded = admin.get("/api/surveys/monitoring").json()
    assert (seeded["rev"], seeded["publishedRev"], seeded["latestVersion"]) == (1, 1, 1)
    # 편집기가 그대로 저장·배포할 수 있는 모양이다
    same = admin.put("/api/surveys/monitoring/draft", json={"baseRev": 1, "draft": seeded["draft"]})
    assert same.json()["rev"] == 1
    changed = copy.deepcopy(seeded["draft"]) | {"title": "바꿈"}
    admin.put("/api/surveys/monitoring/draft", json={"baseRev": 1, "draft": changed})
    assert publish(admin, "/api/surveys/monitoring").json()["latestVersion"] == 2
    assert [x["id"] for x in admin.get("/api/surveys").json()["surveys"]] == ["monitoring"]
    assert admin.get("/api/surveys/trial/versions/3").json() == {"stages": []}
    assert admin.get("/api/cohorts").json()["cohorts"][0]["survey"] is None
