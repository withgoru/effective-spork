import logging
import time
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.cli import run
from app.common import now
from app.config import Settings
from app.mail import MemoryMailer
from app.main import create_app
from app.models import Audit, LoginCode, LoginSession, User
from app.security import totp_at, totp_secret

from conftest import SURVEY, URL, truncate

KEY = "k" * 40
BASE = "https://localhost"


@pytest.fixture
def app(engine, tmp_path):
    truncate(engine)
    app = create_app(Settings(URL, tmp_path, secret_key=KEY), mailer=MemoryMailer())
    yield app
    app.state.sessions.kw["bind"].dispose()


def browser(app, csrf=True):
    return TestClient(app, base_url=BASE, headers={"X-KTX-Request": "1"} if csrf else {})


def add(engine, email, role="evaluator", **fields):
    with Session(engine) as s:
        user = User(email=email, name=email.split("@")[0], role=role, **fields)
        s.add(user)
        s.commit()
        return str(user.id)


def set_rows(engine, model, **values):
    with Session(engine) as s:
        s.execute(update(model).values(**values))
        s.commit()


def login(app, engine, email, device=None, client=None, **extra):
    client = client or browser(app)
    set_rows(engine, LoginCode, created_at=now() - timedelta(minutes=5))  # 재발송 대기를 건너뛴다
    assert client.post("/api/login/code", json={"email": email}).status_code == 202
    code = app.state.mailer.sent[-1][1]
    body = {"email": email, "code": code, "deviceId": device or str(uuid4()), **extra}
    with Session(engine) as s:
        user = s.scalar(select(User).where(User.email == email))
        if user.role != "evaluator":
            s.execute(update(User).where(User.id == user.id).values(totp_version=1, totp_step=0))
            s.commit()
            body["totp"] = totp_at(totp_secret(KEY, user.id, 1), int(time.time()) // 30)
    response = client.post("/api/login", json=body)
    assert response.status_code == 200, response.text
    return client


def code_of(response):
    return response.json()["detail"]["code"]


def test_login_and_cookie(app, engine, caplog):
    caplog.set_level(logging.DEBUG)
    add(engine, "a@x.kr")
    c = browser(app)
    assert c.get("/api/evaluations").status_code == 401
    assert c.post("/api/login/code", json={"email": " A@X.kr "}).json() == {}
    code = app.state.mailer.sent[-1][1]
    with Session(engine) as s:
        assert code not in s.scalar(select(LoginCode.code_hash))
    device = str(uuid4())
    r = c.post("/api/login", json={"email": "a@x.kr", "code": code, "deviceId": device})
    assert r.status_code == 200 and r.json()["role"] == "evaluator"
    cookie = r.headers["set-cookie"].lower()
    for flag in ("__host-ktx_session=", "httponly", "secure", "samesite=strict", "path=/"):
        assert flag in cookie
    with Session(engine) as s:
        assert c.cookies["__Host-ktx_session"] != s.scalar(select(LoginSession.token_hash))
    assert c.get("/api/session").json()["email"] == "a@x.kr"
    assert "x-insecure-dev-auth" not in c.get("/api/evaluations").headers
    # 1회용
    assert code_of(browser(app).post("/api/login", json={"email": "a@x.kr", "code": code, "deviceId": device})) == "invalid_code"
    assert code not in caplog.text


def test_no_enumeration_and_limits(app, engine):
    add(engine, "a@x.kr")
    c = browser(app)
    for email in ("a@x.kr", "nobody@x.kr"):
        first = c.post("/api/login/code", json={"email": email})
        again = c.post("/api/login/code", json={"email": email})
        assert (first.status_code, first.json(), code_of(again)) == (202, {}, "too_many_requests")
    assert [e for e, _ in app.state.mailer.sent] == ["a@x.kr"]
    right = app.state.mailer.sent[0][1]
    wrong = f"{(int(right) + 1) % 10**6:06d}"
    for email in ("a@x.kr", "nobody@x.kr"):
        body = {"email": email, "code": wrong, "deviceId": str(uuid4())}
        assert {code_of(c.post("/api/login", json=body)) for _ in range(5)} == {"invalid_code"}
    # 다섯 번 틀리면 맞는 코드도 안 된다
    body = {"email": "a@x.kr", "code": right, "deviceId": str(uuid4())}
    assert code_of(c.post("/api/login", json=body)) == "invalid_code"
    for _ in range(14):
        c.post("/api/login", json=body)
    for email in ("a@x.kr", "nobody@x.kr"):
        for _ in range(20):
            r = c.post("/api/login", json=body | {"email": email})
        assert r.status_code == 429


def test_expired_code(app, engine):
    add(engine, "a@x.kr")
    c = browser(app)
    c.post("/api/login/code", json={"email": "a@x.kr"})
    set_rows(engine, LoginCode, expires_at=now())
    body = {"email": "a@x.kr", "code": app.state.mailer.sent[-1][1], "deviceId": str(uuid4())}
    assert code_of(c.post("/api/login", json=body)) == "invalid_code"


def test_csrf(app, engine):
    add(engine, "a@x.kr")
    assert code_of(browser(app, csrf=False).post("/api/login/code", json={"email": "a@x.kr"})) == "csrf_check_failed"
    c = login(app, engine, "a@x.kr")
    assert c.post("/api/session/logout", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert c.get("/api/session").status_code == 200


def test_expiry_and_logout_never_wipe(app, engine):
    add(engine, "a@x.kr")
    c = login(app, engine, "a@x.kr")
    token = c.cookies["__Host-ktx_session"]
    set_rows(engine, LoginSession, last_used_at=now() - timedelta(days=89))
    assert c.get("/api/evaluations").status_code == 200  # 쓰면 연장된다
    set_rows(engine, LoginSession, last_used_at=now() - timedelta(days=91))
    assert code_of(c.get("/api/evaluations")) == "session_expired"
    assert c.post("/api/session/logout").status_code == 204
    c.cookies.set("__Host-ktx_session", token)
    assert code_of(c.get("/api/evaluations")) == "session_invalid"
    c.cookies.set("__Host-ktx_session", "made-up")
    assert code_of(c.get("/api/evaluations")) == "session_invalid"


def test_remote_logout_wipes(app, engine):
    user = add(engine, "a@x.kr")
    add(engine, "admin@x.kr", "admin")
    add(engine, "op@x.kr", "operator")
    device = str(uuid4())
    phone = login(app, engine, "a@x.kr", device)
    admin, op = login(app, engine, "admin@x.kr"), login(app, engine, "op@x.kr")
    assert phone.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 403
    assert admin.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 201
    assert phone.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 200
    url, body = f"/api/evaluations/{uuid4()}", {"surveyId": "trial", "surveyVersion": 3, "createdAt": 1, "updatedAt": 1}
    assert phone.put(url, json=body).status_code == 201

    sessions = f"/api/users/{user}/sessions"
    assert admin.get(sessions).status_code == 403
    [row] = op.get(sessions).json()["sessions"]
    revoke = f"{sessions}/{row['id']}/revoke"
    assert admin.post(revoke).status_code == 403 and phone.post(revoke).status_code == 403
    set_rows_expired = now() - timedelta(days=100)
    with Session(engine) as s:  # 만료된 기기도 지울 수 있다
        s.execute(update(LoginSession).where(LoginSession.user_id == user).values(last_used_at=set_rows_expired))
        s.commit()
    assert op.post(revoke).json()["state"] == "wipe_pending"

    for r in (phone.put(url, json=body | {"updatedAt": 9}), phone.get("/api/session"), phone.post("/api/session/logout")):
        assert r.status_code == 401
        assert r.json()["detail"] == {"code": "session_revoked_wipe", "userId": user, "sessionId": row["id"]}
        assert "set-cookie" not in r.headers
    with Session(engine) as s:
        assert s.scalar(select(Audit.action).where(Audit.action == "remote_logout"))

    # 삭제를 알리지 않고 다시 로그인하면 먼저 지우라고 한다(쿠키를 잃었어도)
    fresh = browser(app)
    set_rows(engine, LoginCode, created_at=now() - timedelta(minutes=5))
    fresh.post("/api/login/code", json={"email": "a@x.kr"})
    again = {"email": "a@x.kr", "code": app.state.mailer.sent[-1][1], "deviceId": device}
    assert code_of(fresh.post("/api/login", json=again)) == "session_revoked_wipe"
    assert fresh.post("/api/login", json=again | {"wipedSessionIds": [row["id"]]}).status_code == 200
    assert fresh.get("/api/evaluations").status_code == 200
    assert op.get(sessions).json()["sessions"][-1]["state"] == "wiped"
    assert code_of(phone.get("/api/session")) == "session_invalid"


def test_wipe_acknowledged(app, engine):
    user = add(engine, "a@x.kr")
    add(engine, "b@x.kr")
    add(engine, "op@x.kr", "operator")
    device = str(uuid4())
    phone = login(app, engine, "a@x.kr", device)
    op = login(app, engine, "op@x.kr")
    [row] = op.get(f"/api/users/{user}/sessions").json()["sessions"]
    revoke = f"/api/users/{user}/sessions/{row['id']}/revoke"

    # 다른 계정이 로그아웃 없이 같은 기기에 로그인해도 지시가 전해진다
    token = phone.cookies["__Host-ktx_session"]
    phone.cookies.clear()
    login(app, engine, "b@x.kr", device, client=phone)
    assert op.post(revoke).status_code == 200
    assert phone.get("/api/session").json()["detail"]["sessionId"] == row["id"]
    assert phone.post("/api/session/wiped", json={"sessionId": row["id"]}).status_code == 204
    assert phone.get("/api/session").status_code == 200
    phone.cookies.clear()
    phone.cookies.set("__Host-ktx_session", token)
    assert code_of(phone.get("/api/session")) == "session_invalid"


def test_staff_need_totp_and_short_sessions(app, engine):
    add(engine, "admin@x.kr", "admin")
    c = browser(app)
    c.post("/api/login/code", json={"email": "admin@x.kr"})
    body = {"email": "admin@x.kr", "code": app.state.mailer.sent[-1][1], "deviceId": str(uuid4())}
    assert code_of(c.post("/api/login", json=body)) == "totp_not_enrolled"
    with Session(engine) as s:
        assert "otpauth://" in run(s, KEY, "totp", "admin@x.kr")
        user = s.scalar(select(User))
        key, step = totp_secret(KEY, user.id, 1), int(time.time()) // 30
    assert code_of(c.post("/api/login", json=body)) == "totp_required"
    good = {totp_at(key, step + d) for d in (-1, 0, 1)}
    bad = next(f"{n:06d}" for n in range(10) if f"{n:06d}" not in good)
    assert code_of(c.post("/api/login", json=body | {"totp": bad})) == "invalid_totp"
    assert c.post("/api/login", json=body | {"totp": totp_at(key, step)}).status_code == 200
    set_rows(engine, LoginSession, last_used_at=now() - timedelta(hours=13))
    assert code_of(c.get("/api/session")) == "session_expired"
    set_rows(engine, LoginSession, last_used_at=now(), created_at=now() - timedelta(days=8))
    assert code_of(c.get("/api/session")) == "session_expired"


def test_accounts(app, engine):
    with Session(engine) as s:
        out = run(s, KEY, "create-operator", "Op@x.kr", "운영")
        assert "otpauth://" in out
        code = run(s, KEY, "login-code", "op@x.kr").rsplit(" ", 1)[1]
        user = s.scalar(select(User))
        op_id, totp = str(user.id), totp_at(totp_secret(KEY, user.id, 1), int(time.time()) // 30)
    op = browser(app)
    r = op.post("/api/login", json={"email": "op@x.kr", "code": code, "deviceId": str(uuid4()), "totp": totp})
    assert r.json()["role"] == "operator"

    people = [{"name": "갑", "email": "a@x.kr"}, {"name": "을", "email": "admin@x.kr", "role": "admin"}]
    assert op.post("/api/users", json={"users": [{"name": "x", "email": "y@x.kr", "role": "operator"}]}).status_code == 422
    created = op.post("/api/users", json={"users": people}).json()["users"]
    evaluator, admin_id = created[0]["id"], created[1]["id"]
    r = op.post("/api/users", json={"users": [{"name": "병", "email": "c@x.kr"}, people[0]]})
    assert code_of(r) == "email_taken" and len(op.get("/api/users").json()["users"]) == 3
    for change in ({"active": False}, {"role": "admin"}):
        assert code_of(op.patch(f"/api/users/{op_id}", json=change)) == "operator_is_server_managed"
    assert op.patch(f"/api/users/{evaluator}", json={"role": "operator"}).status_code == 422
    assert op.post(f"/api/users/{op_id}/login-code").status_code == 403

    admin, person = login(app, engine, "admin@x.kr"), login(app, engine, "a@x.kr")
    assert {u["email"] for u in admin.get("/api/users").json()["users"]} == {"a@x.kr", "admin@x.kr", "op@x.kr"}
    assert person.get("/api/users").status_code == 403
    for r in (admin.post("/api/users", json={"users": people}), admin.patch(f"/api/users/{evaluator}", json={"active": False}),
              admin.post(f"/api/users/{evaluator}/login-code")):
        assert r.status_code == 403
    issued = op.post(f"/api/users/{evaluator}/login-code").json()["code"]
    assert browser(app).post("/api/login", json={"email": "a@x.kr", "code": issued, "deviceId": str(uuid4())}).status_code == 200
    # 역할이 바뀌면 다시 로그인(삭제 지시 아님)
    op.patch(f"/api/users/{evaluator}", json={"role": "admin"})
    assert code_of(person.get("/api/session")) == "session_invalid"
    op.patch(f"/api/users/{admin_id}", json={"active": False})
    assert code_of(admin.get("/api/session")) == "account_inactive"


def test_cohorts(app, engine):
    a, b = add(engine, "a@x.kr"), add(engine, "b@x.kr")
    add(engine, "admin@x.kr", "admin")
    add(engine, "op@x.kr", "operator")
    admin, op = login(app, engine, "admin@x.kr"), login(app, engine, "op@x.kr")
    phone = login(app, engine, "a@x.kr")
    first = admin.post("/api/cohorts", json={"name": "1기"}).json()["id"]
    second = admin.post("/api/cohorts", json={"name": "2기"}).json()["id"]
    assert phone.post("/api/cohorts", json={"name": "x"}).status_code == 403
    assert admin.post(f"/api/cohorts/{first}/members", json={"userIds": [a, b]}).status_code == 204
    assert admin.post(f"/api/cohorts/{second}/members", json={"userIds": [b]}).status_code == 204
    assert [c["id"] for c in phone.get("/api/cohorts").json()["cohorts"]] == [first]
    admin.post(f"/api/cohorts/{first}/start")
    admin.put("/api/surveys/trial/versions/3", json=SURVEY)
    url, body = f"/api/evaluations/{uuid4()}", {"surveyId": "trial", "surveyVersion": 3, "createdAt": 1, "updatedAt": 1}
    phone.put(url, json=body)

    [open_item] = admin.get(f"/api/cohorts/{first}/unresolved").json()["members"]
    assert open_item["userId"] == a and open_item["hasDraft"] is True and open_item["submitted"] == 0
    assert code_of(admin.post(f"/api/cohorts/{first}/end", json={})) == "unresolved_evaluations"
    assert admin.post(f"/api/cohorts/{first}/end", json={"force": True}).status_code == 403
    assert code_of(admin.delete(f"/api/cohorts/{first}/members/{a}")) == "unresolved_evaluations"
    assert op.post(f"/api/cohorts/{first}/end", json={"force": True}).json()["forced"] is True
    active = {u["id"]: u["active"] for u in op.get("/api/users").json()["users"]}
    assert active[a] is False and active[b] is True
    # 유예 기간에는 미전송분을 올릴 수 있고 그 뒤에는 거절(삭제 지시 아님)
    assert phone.put(url, json=body | {"updatedAt": 2}).status_code == 200
    set_rows_at = now() - timedelta(days=15)
    with Session(engine) as s:
        s.execute(update(User).where(User.id == a).values(deactivated_at=set_rows_at))
        s.commit()
    assert code_of(phone.put(url, json=body)) == "account_inactive"


def test_real_mode_has_no_docs_and_dev_has_no_account_api(app, client):
    assert browser(app).get("/openapi.json").status_code == 404
    assert client.post("/api/login/code", json={"email": "a@x.kr"}).status_code == 404
    assert client.get("/api/users").status_code == 404
