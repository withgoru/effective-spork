"""웹 푸시(ARCHITECTURE §8). 실제로 보내지 않고 SinkPush로 받는다."""

import json
from base64 import urlsafe_b64encode
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, generate_private_key
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.cli import vapid_keys
from app.common import now
from app.config import push_settings
from app.models import Notice, PushSubscription
from app.push import STALE, Target, WebPush, send_due

from test_auth import add, app, browser, code_of, login  # noqa: F401  (app은 fixture)
from test_notices_inquiries import NOTICE, message, ms, people, reply_body


def b64(raw):
    return urlsafe_b64encode(raw).rstrip(b"=").decode()


PUBLIC = b64(generate_private_key(SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))


def subscription(name, host="fcm.googleapis.com"):
    return {"endpoint": f"https://{host}/send/{name}", "keys": {"p256dh": PUBLIC, "auth": b64(b"0" * 16)}}


def subscribe(client, name):
    assert client.put("/api/push/subscription", json=subscription(name)).status_code == 204


def sent(app):
    """받은 사람과 내용. 순서는 보지 않는다."""
    out = sorted((e.rsplit("/", 1)[1], json.loads(p)["kind"]) for e, p in app.state.push.sent)
    app.state.push.sent.clear()
    return out


def rows(engine):
    with Session(engine) as s:
        return sorted(r.endpoint.rsplit("/", 1)[1] for r in s.scalars(select(PushSubscription)))


def evaluators(app, engine):
    ids, a, b, admin, op = people(app, engine)
    subscribe(a, "a")
    subscribe(b, "b")
    return ids, a, b, admin, op


def test_subscription_is_per_session_and_only_for_push_services(app, engine):
    ids, a, b, admin, op = people(app, engine)
    assert a.get("/api/push").json() == {"publicKey": None, "subscribed": False}
    subscribe(a, "one")
    subscribe(a, "two")
    assert rows(engine) == ["two"] and a.get("/api/push").json()["subscribed"]
    subscribe(b, "two")  # 같은 브라우저의 주소는 옮겨 간다
    assert rows(engine) == ["two"] and not a.get("/api/push").json()["subscribed"]
    assert b.delete("/api/push/subscription").status_code == 204 and rows(engine) == []
    assert admin.put("/api/push/subscription", json=subscription("x")).status_code == 403
    assert browser(app).put("/api/push/subscription", json=subscription("x")).status_code == 401

    for endpoint in ("http://fcm.googleapis.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://169.254.169.254/x",
                     "https://evil.com/x", "https://fcm.googleapis.com.evil.com/x", "https://evilpush.apple.com/x",
                     "https://user@fcm.googleapis.com/x", "https://fcm.googleapis.com:8000/x", "https://evil.com\\@fcm.googleapis.com/x",
                     "https://fcm.googleapis.com/x#y", "file:///etc/passwd", "https://fcm.googleapis.com/" + "a" * 2000):
        r = a.put("/api/push/subscription", json=subscription("x") | {"endpoint": endpoint})
        assert r.status_code == 422, endpoint
    for keys in ({"p256dh": b64(b"\x04" + b"0" * 64)}, {"p256dh": "a"}, {"auth": b64(b"0" * 8)}):
        body = subscription("x")
        body["keys"] |= keys
        assert a.put("/api/push/subscription", json=body).status_code == 422, keys
    for host in ("web.push.apple.com", "updates.push.services.mozilla.com", "db5p.notify.windows.com"):
        assert a.put("/api/push/subscription", json=subscription("ok", host)).status_code == 204


def test_events_go_to_the_right_people_without_text(app, engine):
    ids, a, b, admin, op = evaluators(app, engine)
    notice = str(uuid4())
    assert admin.put(f"/api/notices/{notice}", json=NOTICE | {"title": "홍길동 010-0000-0000"}).status_code == 201
    payloads = [p for _, p in app.state.push.sent]
    assert [json.loads(p) for p in payloads] == [{"kind": "notice", "id": notice}] * 2
    assert sent(app) == [("a", "notice"), ("b", "notice")]
    admin.put(f"/api/notices/{notice}", json=NOTICE | {"title": "홍길동 010-0000-0000"})
    edit = {"title": "고침", "body": "고침", "important": False, "baseRevision": 1, "reconfirm": True}
    assert admin.put(f"/api/notices/{notice}/edits/{uuid4()}", json=edit).status_code == 204
    assert sent(app) == []  # 재전송과 수정은 다시 알리지 않는다

    url, first = f"/api/inquiries/{uuid4()}", message()
    assert a.put(url, json={"title": "문의", "message": first}).status_code == 201
    assert sent(app) == []  # 평가자의 글은 알리지 않는다
    reply, body = f"{url}/messages/{uuid4()}", reply_body("답")
    assert admin.put(reply, json=body).status_code == 201
    assert admin.put(reply, json=body).status_code == 200
    assert a.put(f"{url}/messages/{uuid4()}", json=reply_body()).status_code == 201
    assert sent(app) == [("a", "inquiry")]
    asked = {"title": "묻기", "message": message(), "evaluatorId": ids["b"]}
    assert op.put(f"/api/inquiries/{uuid4()}", json=asked).status_code == 201
    assert sent(app) == [("b", "inquiry")]


def test_new_survey(app, engine):
    ids, a, b, admin, op = evaluators(app, engine)

    def survey(name):
        made = admin.post("/api/surveys", json={"title": name})
        assert made.status_code == 201, made.text
        id = made.json()["id"]
        with Session(engine) as s:
            from app.models import SurveyVersion
            s.add(SurveyVersion(id=id, version=1, definition={}))
            s.add(SurveyVersion(id=id, version=2, definition={}))
            s.commit()
        return id

    first, second = survey("하나"), survey("둘")
    cohort = admin.post("/api/cohorts", json={"name": "9기"}).json()["id"]
    url = f"/api/cohorts/{cohort}"
    assert admin.post(f"{url}/members", json={"userIds": [ids["a"]]}).status_code == 204
    admin.put(f"{url}/survey", json={"surveyId": first, "version": 1})
    assert sent(app) == []  # 준비 중
    admin.post(f"{url}/start")
    admin.post(f"{url}/start")
    assert sent(app) == [("a", "survey")]
    admin.put(f"{url}/survey", json={"surveyId": first, "version": 2})
    assert sent(app) == []
    admin.put(f"{url}/survey", json={"surveyId": second, "version": 1})
    assert sent(app) == [("a", "survey")]


def test_scheduled_notice_notifies_once_when_due(app, engine):
    ids, a, b, admin, op = evaluators(app, engine)
    later = str(uuid4())
    assert admin.put(f"/api/notices/{later}", json=NOTICE | {"publishAt": ms() + 3_600_000}).status_code == 201
    cancelled = str(uuid4())
    admin.put(f"/api/notices/{cancelled}", json=NOTICE | {"publishAt": ms() + 3_600_000})
    admin.delete(f"/api/notices/{cancelled}")
    sessions, sink = app.state.sessions, app.state.push
    assert send_due(sessions, sink) == 0 and sent(app) == []
    with Session(engine) as s:
        s.execute(update(Notice).values(publish_at=now() - timedelta(seconds=1)))
        s.commit()
    with ThreadPoolExecutor(4) as pool:
        assert sum(pool.map(lambda _: send_due(sessions, sink), range(4))) == 1
    assert sent(app) == [("a", "notice"), ("b", "notice")]
    # 정기 작업이 오래 멈췄으면 지난 것은 알리지 않고 넘긴다
    admin.put(f"/api/notices/{uuid4()}", json=NOTICE | {"publishAt": ms() + 3_600_000})
    with Session(engine) as s:
        s.execute(update(Notice).where(Notice.pushed_at.is_(None)).values(publish_at=now() - STALE - timedelta(minutes=1)))
        s.commit()
    assert send_due(sessions, sink) == 0 and sent(app) == []


def test_due_endpoint_needs_the_token(app, engine):
    client = browser(app)
    assert client.post("/api/push/due").status_code == 404
    token = "t" * 32
    object.__setattr__(app.state.settings, "push_cron_token", token)
    assert code_of(client.post("/api/push/due")) == "invalid_token"
    assert client.post("/api/push/due", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.post("/api/push/due", headers={"Authorization": f"Bearer {token}"}).json() == {"notices": 0, "surveys": 0}
    assert browser(app, csrf=False).post("/api/push/due", headers={"Authorization": f"Bearer {token}"}).status_code == 403


def test_subscriptions_are_removed(app, engine):
    ids, a, b, admin, op = people(app, engine)

    def again(name):
        client = login(app, engine, f"{name}@x.kr")
        subscribe(client, name)
        return client

    def publish():
        assert admin.put(f"/api/notices/{uuid4()}", json=NOTICE).status_code == 201
        return sent(app)

    # 로그아웃
    client = again("a")
    assert client.post("/api/session/logout").status_code == 204 and rows(engine) == []
    # 원격 로그아웃
    client = again("a")
    login_id = client.get("/api/session").json()["sessionId"]
    assert op.post(f"/api/users/{ids['a']}/sessions/{login_id}/revoke").status_code == 200
    assert rows(engine) == []
    # 비활성화
    again("b")
    assert op.patch(f"/api/users/{ids['b']}", json={"active": False}).status_code == 200
    assert rows(engine) == [] and publish() == []
    op.patch(f"/api/users/{ids['b']}", json={"active": True})
    # 404·410
    again("b")
    app.state.push.gone.add(subscription("b")["endpoint"])
    assert publish() == [("b", "notice")] and rows(engine) == []


def test_another_account_on_the_same_phone(app, engine):
    add(engine, "a@x.kr")
    add(engine, "b@x.kr")
    device = str(uuid4())
    a = login(app, engine, "a@x.kr", device)
    subscribe(a, "phone")
    login(app, engine, "b@x.kr", device)
    assert rows(engine) == []


def test_missing(app, engine):
    ids, a, b, admin, op = people(app, engine)
    subscribe(a, "a")
    assert [u["name"] for u in admin.get("/api/push/missing").json()["users"]] == ["b"]
    assert a.get("/api/push/missing").status_code == 403


def test_keys_and_settings():
    env = dict(line.split("=", 1) for line in vapid_keys().splitlines())
    assert len(env["KTX_VAPID_PUBLIC_KEY"]) == 87
    env["KTX_VAPID_SUBJECT"] = "mailto:ops@example.com"
    assert push_settings(env, deployed=True)["vapid_private"]
    for bad in ({"KTX_VAPID_PUBLIC_KEY": "x"}, env | {"KTX_VAPID_SUBJECT": "ops"}, {"KTX_PUSH_CRON_TOKEN": "short"}):
        with pytest.raises(RuntimeError):
            push_settings(bad, deployed=False)
    with pytest.raises(RuntimeError):
        push_settings({"KTX_PUSH_OUTBOX": "/x"}, deployed=True)


def test_web_push_request(monkeypatch):
    """진짜 발송기: 암호화한 본문을 VAPID 서명과 함께 보내고, 넘김을 따라가지 않는다. 410은 없어진 구독."""
    import requests

    env = dict(line.split("=", 1) for line in vapid_keys().splitlines())
    sender = WebPush(env["KTX_VAPID_PRIVATE_KEY"], "mailto:ops@example.com")
    seen = []
    status = 201

    def answer(self, request, **kwargs):
        seen.append((request, kwargs))
        response = requests.Response()
        response.status_code, response.url = status, request.url
        response.headers["location"] = "http://127.0.0.1/"
        return response

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", answer)
    target = Target(subscription("z")["endpoint"], PUBLIC, b64(b"0" * 16))
    assert sender.send(target, '{"kind":"notice"}') is True
    request = seen[0][0]
    assert request.headers["authorization"].startswith("vapid t=") and b"notice" not in request.body
    status = 410
    assert sender.send(target, "{}") is False
    status = 302
    with pytest.raises(Exception):
        sender.send(target, "{}")
    assert len(seen) == 3
    with pytest.raises(ValueError):
        sender.send(Target("https://127.0.0.1/x", PUBLIC, b64(b"0" * 16)), "{}")
