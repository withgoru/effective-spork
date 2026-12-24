"""#88: 계정 잠금, 시계 오차, TOTP 재등록, 기수 연결, 비활성 유예, 개발 모드 자료, 빈 값, 프록시 IP."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import common
from app.cli import run
from app.common import now
from app.config import Settings, load_settings
from app.main import create_app
from app.models import Cohort, LoginCode, LoginFailure, LoginSession, User
from app.validation import blank, invisible

from conftest import SURVEY, URL
from test_auth import KEY, add, app, browser, code_of, login, set_rows  # noqa: F401

JPEG = b"\xff\xd8\xff123"


def ms(t):
    return int(t.timestamp() * 1000)


def attempt(client, email, code, **extra):
    return client.post("/api/login", json={"email": email, "code": code, "deviceId": str(uuid4()), **extra})


def wrong(code):
    return f"{(int(code) + 1) % 10**len(code):0{len(code)}d}"


def test_attacker_cannot_lock_out_operator_code(app, engine):  # noqa: F811
    add(engine, "a@x.kr")
    with Session(engine) as s:
        code = run(s, KEY, "login-code", "a@x.kr").rsplit(" ", 1)[1]
    assert len(code) == 8
    attacker = browser(app)
    for _ in range(25):  # 메일 코드 추측으로 이메일 한도를 다 쓴다
        r = attempt(attacker, "a@x.kr", "000000")
    assert r.status_code == 429
    set_rows(engine, LoginFailure, ip="attacker")
    for _ in range(30):  # 8자리 추측은 코드를 태우지 않는다
        assert code_of(attempt(attacker, "a@x.kr", wrong(code))) == "invalid_code"
    set_rows(engine, LoginFailure, ip="attacker")
    assert attempt(browser(app), "a@x.kr", code).status_code == 200


def test_operator_code_guessing_is_limited_per_ip(app, engine):  # noqa: F811
    add(engine, "a@x.kr")
    c = browser(app)
    for _ in range(50):
        assert attempt(c, "a@x.kr", "00000000").status_code == 401
    assert code_of(attempt(c, "a@x.kr", "00000000")) == "too_many_attempts"


def test_totp_guesses_burn_the_matched_operator_code(app, engine):  # noqa: F811
    add(engine, "admin@x.kr", "admin", totp_version=1)
    with Session(engine) as s:
        code = run(s, KEY, "login-code", "admin@x.kr").rsplit(" ", 1)[1]
    c = browser(app)
    for _ in range(5):
        r = attempt(c, "admin@x.kr", code, totp="000000")
    assert code_of(r) in ("invalid_totp", "invalid_code")
    with Session(engine) as s:
        assert s.scalar(select(LoginCode.attempts)) >= 4


def test_app_clock_ahead_of_db(app, engine, monkeypatch):  # noqa: F811
    add(engine, "a@x.kr")
    c = login(app, engine, "a@x.kr")
    ahead = lambda: now() + timedelta(minutes=30)
    monkeypatch.setattr(common, "now", ahead)
    assert c.get("/api/session").status_code == 200
    assert c.get("/api/session").status_code == 200


def test_totp_reenroll_ends_sessions(app, engine):  # noqa: F811
    user = add(engine, "admin@x.kr", "admin")
    add(engine, "a@x.kr")
    admin, other = login(app, engine, "admin@x.kr"), login(app, engine, "a@x.kr")
    with Session(engine) as s:
        run(s, KEY, "totp", "admin@x.kr")
    assert code_of(admin.get("/api/session")) == "session_invalid"
    assert other.get("/api/session").status_code == 200
    add(engine, "op@x.kr", "operator")
    op = login(app, engine, "op@x.kr")
    # 그 기기에 남은 내용은 여전히 원격으로 지울 수 있다
    [row] = op.get(f"/api/users/{user}/sessions").json()["sessions"]
    assert op.post(f"/api/users/{user}/sessions/{row['id']}/revoke").json()["state"] == "wipe_pending"
    assert code_of(admin.get("/api/session")) == "session_revoked_wipe"


def put_evaluation(client, created):
    url = f"/api/evaluations/{uuid4()}"
    return url, client.put(url, json={"surveyId": "trial", "surveyVersion": 3, "createdAt": created, "updatedAt": created})


def put_answer(client, url, value, written, rev=1, device=None):
    answer = {"stageId": "end", "questionId": "opinion", "value": value, "localRev": rev, "baseServerRev": rev - 1, "updatedAt": written}
    return client.put(f"{url}/answers", json={"deviceId": device or str(uuid4()), "answers": [answer]})


def put_photo(client, url, added):
    return client.put(f"{url}/photos/{uuid4()}?stageId=end&questionId=ticket-photo&addedAt={added}", content=JPEG,
                      headers={"content-type": "image/jpeg"})


def survey(engine, app):  # noqa: F811
    add(engine, "admin@x.kr", "admin")
    admin = login(app, engine, "admin@x.kr")
    assert admin.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 201
    return admin


def test_inactive_evaluator_sends_only_earlier_content(app, engine):  # noqa: F811
    survey(engine, app)
    user = add(engine, "a@x.kr")
    phone = login(app, engine, "a@x.kr")
    before = ms(now() - timedelta(days=3))
    known, r = put_evaluation(phone, before)
    device = str(uuid4())
    assert r.status_code == 201
    assert put_answer(phone, known, "옛 값", before, device=device).status_code == 200
    with Session(engine) as s:
        s.execute(update(User).where(User.id == user).values(active=False, deactivated_at=now() - timedelta(days=2)))
        s.commit()
    after = ms(now())
    # 서버가 처음 보는 평가라도 전에 만든 것이면 답·사진·제출까지 받는다
    offline, r = put_evaluation(phone, before)
    assert r.status_code == 201
    sent = put_answer(phone, offline, "써 둔 값", before, device=device)
    assert sent.status_code == 200
    assert put_photo(phone, offline, before).status_code == 201
    body = {"deviceId": device, "submittedAt": after, "photos": [],
            "answers": [{"stageId": "end", "questionId": "opinion", "serverRev": 1, "localRev": 1}]}
    assert phone.put(f"{offline}/submissions/{uuid4()}", json=body).status_code == 201
    # 비활성화 뒤에 쓴 것은 받지 않는다
    for r in (put_evaluation(phone, after)[1], put_answer(phone, known, "새 값", after, rev=2, device=device),
              put_photo(phone, known, after)):
        assert (r.status_code, code_of(r)) == (409, "account_inactive_new_content")
    assert put_answer(phone, known, "옛 값", before, device=device).status_code == 200  # 재전송
    # 다시 활성화하면 보낼 수 있다
    set_rows(engine, User, active=True, deactivated_at=None)
    assert put_answer(phone, known, "새 값", after, rev=2, device=device).status_code == 200


def cohort(admin, user, name, start=True):
    id = admin.post("/api/cohorts", json={"name": name}).json()["id"]
    assert admin.post(f"/api/cohorts/{id}/members", json={"userIds": [user]}).status_code == 204
    if start:
        assert admin.post(f"/api/cohorts/{id}/start").status_code == 200
    return id


def test_late_arrival_is_not_linked_and_operator_can_correct(app, engine):  # noqa: F811
    admin = survey(engine, app)
    user = add(engine, "a@x.kr")
    add(engine, "op@x.kr", "operator")
    op, phone = login(app, engine, "op@x.kr"), login(app, engine, "a@x.kr")
    one, two = cohort(admin, user, "1기"), cohort(admin, user, "2기")
    written = ms(now())
    assert admin.post(f"/api/cohorts/{one}/end", json={}).status_code == 200
    device = str(uuid4())

    def submitted(created):
        url, r = put_evaluation(phone, created)
        assert r.status_code == 201
        assert put_answer(phone, url, "x", created, device=device).status_code == 200
        body = {"deviceId": device, "submittedAt": created, "photos": [],
                "answers": [{"stageId": "end", "questionId": "opinion", "serverRev": 1, "localRev": 1}]}
        assert phone.put(f"{url}/submissions/{uuid4()}", json=body).status_code == 201
        return url.replace("/api/evaluations", "/api/review/evaluations")

    def linked(url):
        return admin.get(url).json()["cohortId"]

    late = submitted(written - 60_000)
    assert linked(late) is None
    assert linked(submitted(ms(now()))) is None  # 끝난 지 얼마 안 됨
    with Session(engine) as s:
        s.execute(update(Cohort).where(Cohort.id == one).values(ended_at=now() - timedelta(days=30)))
        s.commit()
    fresh = submitted(ms(now()))
    assert linked(fresh) == two
    assert linked(submitted(ms(now() - timedelta(days=40)))) is None  # 종료 전에 만든 것

    cohort_url = f"{fresh}/cohort"
    assert admin.put(cohort_url, json={"cohortId": one}).status_code == 403
    assert op.put(cohort_url, json={"cohortId": one}).json()["cohortId"] == one
    assert op.put(cohort_url, json={"cohortId": two}).json()["cohortId"] == two
    assert code_of(admin.put(f"{late}/cohort", json={"cohortId": one})) == "cohort_ended"
    assert op.put(f"{late}/cohort", json={"cohortId": one}).status_code == 200


def test_review_list_with_dev_mode_rows(app, engine, tmp_path):  # noqa: F811
    from fastapi.testclient import TestClient

    dev = create_app(Settings(URL, tmp_path, "INSECURE-DEV-CLIENT"))
    with TestClient(dev, base_url="http://localhost", client=("127.0.0.1", 50000)) as c:
        assert c.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 201
        url, _ = put_evaluation(c, 1)
        device = str(uuid4())
        assert put_answer(c, url, "x", 1, device=device).status_code == 200
        body = {"deviceId": device, "submittedAt": 1, "photos": [],
                "answers": [{"stageId": "end", "questionId": "opinion", "serverRev": 1, "localRev": 1}]}
        assert c.put(f"{url}/submissions/{uuid4()}", json=body).status_code == 201
    dev.state.sessions.kw["bind"].dispose()
    add(engine, "admin@x.kr", "admin")
    admin = login(app, engine, "admin@x.kr")
    [row] = admin.get("/api/review/evaluations").json()["evaluations"]
    assert row["ownerName"] is None
    assert admin.get("/api/review/export").status_code == 200
    one = admin.post("/api/cohorts", json={"name": "1기"}).json()["id"]
    assert code_of(admin.put(f"/api/review/evaluations/{row['id']}/cohort", json={"cohortId": one})) == "not_a_member"


def test_blank_matches_the_app():
    # web의 value.trim()과 같다
    assert all(blank(v) for v in ("", " \t\n", "\u00a0\u3000\ufeff\u2028", None, 1))
    assert not any(blank(v) for v in ("\u200b", "\u3164", "\x1c", "\x85", "a"))
    assert invisible("\u200b\u3164")


def test_trusted_proxy_ip(app, engine, tmp_path, monkeypatch):  # noqa: F811
    add(engine, "a@x.kr")
    header = {"X-Forwarded-For": "6.6.6.6, 203.0.113.7"}

    def recorded(client):
        set_rows(engine, LoginFailure, ip="old")
        attempt_ = client.post("/api/login", json={"email": "a@x.kr", "code": "000000", "deviceId": str(uuid4())}, headers=header)
        assert attempt_.status_code == 401
        with Session(engine) as s:
            return s.scalar(select(LoginFailure.ip).where(LoginFailure.ip != "old"))

    assert recorded(browser(app)) == "testclient"  # 기본은 헤더를 믿지 않는다
    proxied = create_app(Settings(URL, tmp_path, secret_key=KEY, proxy_hops=1))
    assert recorded(browser(proxied)) == "203.0.113.7"
    proxied.state.sessions.kw["bind"].dispose()
    env = {"DATABASE_URL": URL, "KTX_SECRET_KEY": KEY, "KTX_ALLOWED_HOSTS": "a.kr", "KTX_TRUSTED_PROXY_HOPS": "2"}
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("KTX_INSECURE_DEV_AUTH", raising=False)
    assert load_settings().proxy_hops == 2
