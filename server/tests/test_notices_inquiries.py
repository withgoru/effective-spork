import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.common import now
from app.models import InquiryMessage, Notice, NoticeRead, User

from conftest import SERVER, truncate
from test_auth import add, app, browser, code_of, login  # noqa: F401  (app은 fixture)

NOTICE = {"title": "사진 첨부 기한", "body": "5일 안에 올려 주세요.\n(예시)", "important": True}


def reply_body(body="답장", at=None):
    return {"body": body, "createdAt": at or ms()}


def people(app, engine):
    ids = {n: add(engine, f"{n}@x.kr", role) for n, role in
           (("a", "evaluator"), ("b", "evaluator"), ("admin", "admin"), ("op", "operator"))}
    return (ids, *(login(app, engine, f"{n}@x.kr") for n in ("a", "b", "admin", "op")))


def ms():
    return int(time.time() * 1000)


def message(body="질문입니다", id=None, at=None):
    return {"id": id or str(uuid4()), "body": body, "createdAt": at or ms()}


def test_notices(app, engine):
    ids, a, b, admin, op = people(app, engine)
    url = f"/api/notices/{uuid4()}"
    assert a.put(url, json=NOTICE).status_code == 403
    assert admin.put(url, json=NOTICE).status_code == 201
    assert op.put(url, json=NOTICE).status_code == 200  # 재전송
    assert code_of(admin.put(url, json=NOTICE | {"title": "다름"})) == "notice_mismatch"
    for bad in ({"title": " "}, {"title": "a\nb"}, {"body": "x" * 10001}, {"body": "a\u0000"}, {"title": "x" * 201},
                {"title": "\u200b\u2060"}, {"title": "\u3164"}, {"body": "\u200b\n\ufeff"},
                {"title": "a\u2028b"}, {"title": "a\u2029b"}, {"title": "a\x85b"}):
        assert admin.put(f"/api/notices/{uuid4()}", json=NOTICE | bad).status_code == 422
    assert a.get("/api/notices").json()["notices"][0]["readAt"] is None
    assert "readCount" not in a.get("/api/notices").json()["notices"][0]
    assert a.put(f"{url}/read").status_code == 204
    first = a.get("/api/notices").json()["notices"][0]["readAt"]
    assert first and a.put(f"{url}/read").status_code == 204
    assert a.get("/api/notices").json()["notices"][0]["readAt"] == first
    assert b.get("/api/notices").json()["notices"][0]["readAt"] is None
    assert admin.put(f"{url}/read").status_code == 204  # 관리자의 확인은 세지 않는다
    sent = admin.get("/api/notices").json()["notices"]
    assert (len(sent), sent[0]["readCount"], sent[0]["audienceCount"]) == (1, 1, 2)
    assert [(u["name"], bool(u["readAt"])) for u in admin.get(f"{url}/reads").json()["users"]] == [("a", True), ("b", False)]
    assert a.get(f"{url}/reads").status_code == 403
    assert code_of(a.put(f"/api/notices/{uuid4()}/read")) == "unknown_notice"
    assert browser(app).get("/api/notices").status_code == 401


def test_inquiry_thread_and_isolation(app, engine):
    ids, a, b, admin, op = people(app, engine)
    url, first = f"/api/inquiries/{uuid4()}", message()
    body = {"title": "도중 하차", "message": first}
    r = a.put(url, json=body)
    assert r.status_code == 201 and r.json()["awaiting"] == "staff" and "evaluatorId" not in r.json()
    assert a.put(url, json=body).status_code == 200
    assert code_of(a.put(url, json=body | {"title": "다름"})) == "inquiry_mismatch"
    assert code_of(a.put(url, json=body | {"message": message()})) == "inquiry_mismatch"
    assert code_of(a.put(f"/api/inquiries/{uuid4()}", json=body)) == "message_mismatch"  # 글 ID 재사용

    # 남의 스레드는 없는 것과 같다
    assert b.get(url).status_code == 404
    assert b.put(url, json=body).status_code == 404
    assert b.put(f"{url}/messages/{uuid4()}", json=reply_body()).status_code == 404
    assert b.put(f"{url}/messages/{first['id']}", json=reply_body(first["body"])).status_code == 404
    assert b.get("/api/inquiries").json() == {"inquiries": []}

    reply = {"body": "답변", "createdAt": ms()}
    reply_url = f"{url}/messages/{uuid4()}"
    r = admin.put(reply_url, json=reply)
    assert r.status_code == 201 and r.json()["awaiting"] == "evaluator" and r.json()["evaluatorName"] == "a"
    assert admin.put(reply_url, json=reply).status_code == 200
    assert code_of(admin.put(reply_url, json=reply | {"body": "다른 답"})) == "message_mismatch"
    assert code_of(op.put(reply_url, json=reply)) == "message_mismatch"  # 남의 글 ID
    seen = a.get(url).json()["messages"]
    assert [(m["from"], m["mine"], m["body"]) for m in seen] == [("evaluator", True, "질문입니다"), ("staff", False, "답변")]
    assert all("authorName" not in m for m in seen)
    assert [m["authorName"] for m in op.get(url).json()["messages"]] == ["a", "admin"]
    for bad in (" ", "x" * 4001, "a\u0000", "\u200b\u3164"):
        assert a.put(f"{url}/messages/{uuid4()}", json=reply_body(bad)).status_code == 422


def test_staff_starts_inquiry(app, engine):
    ids, a, b, admin, op = people(app, engine)
    body = {"title": "확인 부탁", "message": message(), "evaluatorId": ids["a"]}
    assert code_of(admin.put(f"/api/inquiries/{uuid4()}", json=body | {"evaluatorId": None})) == "evaluator_required"
    assert code_of(admin.put(f"/api/inquiries/{uuid4()}", json=body | {"evaluatorId": ids["op"]})) == "not_an_evaluator"
    assert a.put(f"/api/inquiries/{uuid4()}", json=body).status_code == 403
    url = f"/api/inquiries/{uuid4()}"
    assert admin.put(url, json=body).status_code == 201
    assert admin.put(url, json=body).status_code == 200
    assert code_of(admin.put(url, json=body | {"evaluatorId": ids["b"]})) == "inquiry_mismatch"
    assert [q["awaiting"] for q in a.get("/api/inquiries").json()["inquiries"]] == ["evaluator"]
    assert b.get(url).status_code == 404


def test_list_order(app, engine):
    ids, a, b, admin, op = people(app, engine)
    first, second = f"/api/inquiries/{uuid4()}", f"/api/inquiries/{uuid4()}"
    a.put(first, json={"title": "1", "message": message()})
    b.put(second, json={"title": "2", "message": message()})
    assert [q["title"] for q in admin.get("/api/inquiries").json()["inquiries"]] == ["2", "1"]
    admin.put(f"{first}/messages/{uuid4()}", json=reply_body("답"))
    assert [q["title"] for q in admin.get("/api/inquiries").json()["inquiries"]] == ["1", "2"]


def test_concurrent_retries_store_one(app, engine):
    ids, a, b, admin, op = people(app, engine)
    url, body = f"/api/inquiries/{uuid4()}", {"title": "t", "message": message()}
    with ThreadPoolExecutor(4) as pool:
        codes = sorted(r.status_code for r in pool.map(lambda _: a.put(url, json=body), range(4)))
    assert codes == [200, 200, 200, 201]
    with Session(engine) as s:
        assert s.scalar(select(func.count()).select_from(InquiryMessage)) == 1


def test_inactive_and_remote_wipe(app, engine):
    ids, a, b, admin, op = people(app, engine)
    url, body = f"/api/inquiries/{uuid4()}", {"title": "t", "message": message()}
    assert a.put(url, json=body).status_code == 201
    with Session(engine) as s:
        s.execute(update(User).where(User.id == ids["a"]).values(active=False, deactivated_at=now()))
        s.commit()
    assert a.put(url, json=body).status_code == 200
    assert a.put(f"{url}/messages/{uuid4()}", json=reply_body("전에 쓴 글", at=ms() - 10_000)).status_code == 201
    late = a.put(f"{url}/messages/{uuid4()}", json=reply_body("뒤에 쓴 글", at=ms() + 2 * 3600_000))
    assert code_of(late) == "account_inactive_new_content"
    assert code_of(admin.put(f"/api/inquiries/{uuid4()}", json={"title": "t", "message": message(),
                                                              "evaluatorId": ids["a"]})) == "user_inactive"

    # 원격 로그아웃한 기기의 글은 저장되지 않는다
    thread = f"/api/inquiries/{uuid4()}"
    assert b.put(thread, json={"title": "b", "message": message()}).status_code == 201
    row = op.get(f"/api/users/{ids['b']}/sessions").json()["sessions"][0]
    assert op.post(f"/api/users/{ids['b']}/sessions/{row['id']}/revoke").status_code == 200
    assert code_of(b.put(f"{thread}/messages/{uuid4()}", json=reply_body())) == "session_revoked_wipe"
    assert len(admin.get(thread).json()["messages"]) == 1


def listed(client):
    return client.get("/api/notices").json()["notices"]


def edit_body(revision=1, **changes):
    return NOTICE | {"baseRevision": revision} | changes


def test_edit_notice(app, engine):
    ids, a, b, admin, op = people(app, engine)
    url = f"/api/notices/{uuid4()}"
    assert admin.put(url, json=NOTICE).status_code == 201
    assert a.put(f"{url}/read", json={"revision": 1}).status_code == 204
    read_at, edit = listed(a)[0]["readAt"], f"{url}/edits/{uuid4()}"
    assert a.put(edit, json=edit_body()).status_code == 403
    assert op.put(edit, json=edit_body(title="고친 제목")).status_code == 204
    assert op.put(edit, json=edit_body(title="고친 제목")).status_code == 204  # 재전송
    seen = listed(a)[0]
    assert (seen["title"], seen["revision"], seen["readAt"]) == ("고친 제목", 2, read_at) and seen["editedAt"]
    assert admin.put(url, json=NOTICE).status_code == 200  # 고친 뒤에 온 처음 요청의 재전송
    assert code_of(admin.put(f"{url}/edits/{uuid4()}", json=edit_body(1))) == "notice_changed"
    assert code_of(admin.put(f"{url}/edits/{uuid4()}", json=edit_body(2, publishAt=ms() + 3_600_000))) == "notice_published"
    assert admin.put(f"/api/notices/{uuid4()}/edits/{uuid4()}", json=edit_body()).status_code == 404

    # 다시 확인받기: 확인 기록을 지우고, 앞 판을 보고 누른 확인은 세지 않는다
    again = f"{url}/edits/{uuid4()}"
    assert admin.put(again, json=edit_body(2, reconfirm=True)).status_code == 204
    assert listed(a)[0]["readAt"] is None and listed(a)[0]["confirmRevision"] == 3
    assert a.put(f"{url}/read", json={"revision": 2}).status_code == 204
    assert listed(a)[0]["readAt"] is None and listed(admin)[0]["readCount"] == 0
    assert a.put(f"{url}/read", json={"revision": 3}).status_code == 204
    assert admin.put(again, json=edit_body(2, reconfirm=True)).status_code == 204  # 재전송은 다시 지우지 않는다
    assert listed(a)[0]["readAt"]


def test_delete_notice(app, engine):
    ids, a, b, admin, op = people(app, engine)
    id = uuid4()
    url, edit = f"/api/notices/{id}", f"/api/notices/{id}/edits/{uuid4()}"
    assert admin.put(url, json=NOTICE).status_code == 201
    assert admin.put(edit, json=edit_body(title="고침")).status_code == 204
    assert a.put(f"{url}/read").status_code == 204
    assert a.delete(url).status_code == 403
    assert op.delete(url).status_code == 204 and admin.delete(url).status_code == 204
    assert listed(a) == [] and listed(admin) == []
    with Session(engine) as s:
        notice = s.get(Notice, id)
        assert (notice.title, notice.body, notice.created_digest, str(notice.deleted_by)) == ("", "", None, str(ids["op"]))
        assert notice.deleted_at and not s.scalar(select(func.count()).select_from(NoticeRead))
    assert code_of(a.put(f"{url}/read")) == "unknown_notice"
    assert code_of(admin.get(f"{url}/reads")) == "unknown_notice"
    assert code_of(admin.put(url, json=NOTICE)) == "notice_deleted"
    assert admin.put(edit, json=edit_body(title="고침")).status_code == 204  # 받았던 수정
    assert code_of(admin.put(f"{url}/edits/{uuid4()}", json=edit_body(2))) == "notice_deleted"
    assert admin.delete(f"/api/notices/{uuid4()}").status_code == 404


def test_scheduled_notice(app, engine):
    ids, a, b, admin, op = people(app, engine)
    id, later = uuid4(), ms() + 3_600_000
    url = f"/api/notices/{id}"
    body = NOTICE | {"publishAt": later}
    assert admin.put(url, json=body).status_code == 201
    assert admin.put(url, json=body).status_code == 200
    assert code_of(admin.put(url, json=NOTICE)) == "notice_mismatch"
    assert listed(a) == [] and code_of(a.put(f"{url}/read")) == "unknown_notice"
    assert (listed(admin)[0]["scheduled"], listed(admin)[0]["createdAt"]) == (True, later)
    # 예약 중에 고치면 '수정됨'이 아니다
    assert admin.put(f"{url}/edits/{uuid4()}", json=edit_body(title="예약 고침", publishAt=later + 60_000)).status_code == 204
    assert listed(a) == [] and listed(admin)[0]["createdAt"] == later + 60_000 and listed(admin)[0]["editedAt"] is None
    # 시각이 되면 아무것도 실행하지 않아도 보인다
    with Session(engine) as s:
        s.execute(update(Notice).where(Notice.id == id).values(publish_at=now()))
        s.commit()
    assert listed(a)[0]["title"] == "예약 고침" and "scheduled" not in listed(a)[0]
    assert a.put(f"{url}/read").status_code == 204
    # 취소는 삭제. 지난 시각의 예약은 바로 발행한다
    other = f"/api/notices/{uuid4()}"
    assert admin.put(other, json=NOTICE | {"publishAt": later}).status_code == 201
    assert admin.delete(other).status_code == 204 and len(listed(admin)) == 1
    assert admin.put(f"/api/notices/{uuid4()}", json=NOTICE | {"publishAt": 1000}).status_code == 201
    assert len(listed(a)) == 2


def test_migration_publishes_old_notices_when_they_were_sent(engine, app):
    config = Config(SERVER / "alembic.ini")
    config.set_main_option("script_location", str(SERVER / "migrations"))
    truncate(engine)
    id = add(engine, "old-admin@x.kr", "admin")
    command.downgrade(config, "0007")
    try:
        with engine.begin() as c:
            c.execute(text("""INSERT INTO notices (id, title, body, important, author_id, created_at)
                              VALUES (:id, 't', 'b', true, :who, '2026-01-02T03:04:05Z')"""), {"id": uuid4(), "who": id})
    finally:
        command.upgrade(config, "head")
    with Session(engine) as s:
        notice = s.scalar(select(Notice))
        assert (notice.publish_at, notice.revision, notice.confirm_revision) == (notice.created_at, 1, 1)
