"""공지: 관리자·운영자가 보내고(예약 가능) 고치고 지운다. 모두가 읽고 확인한다. 새로 발행하면 푸시한다(push.py)."""

import json
from datetime import datetime, timezone
from hashlib import sha256
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import Field
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .common import Principal, audit, fail, lock, now, principal, session, staff
from .models import Notice, NoticeEdit, NoticeRead, User
from .push import send_due
from .schemas import Strict
from .text import NoticeBody, Title

router = APIRouter(prefix="/api/notices")
# 확인 여부를 세는 대상
AUDIENCE = (User.role == "evaluator", User.active)


# 시각은 ms. 상한은 2100년
Millis = Annotated[int, Field(ge=0, le=4_102_444_800_000)]


class NoticeIn(Strict):
    title: Title
    body: NoticeBody
    important: bool = False
    publishAt: Millis | None = None


class EditIn(NoticeIn):
    baseRevision: Annotated[int, Field(ge=1)]
    reconfirm: bool = False


class ReadIn(Strict):
    revision: Annotated[int, Field(ge=1)]


def ms(at) -> int | None:
    return at and int(at.timestamp() * 1000)


def when(millis: int | None) -> datetime:
    """발행 시각. 없거나 지난 시각이면 지금."""
    asked = datetime.fromtimestamp(millis / 1000, timezone.utc) if millis is not None else None
    return max(asked, now()) if asked else now()


def digest(body: NoticeIn) -> str:
    return sha256(json.dumps([body.title, body.body, body.important, body.publishAt]).encode()).hexdigest()


def notice_out(n: Notice, read_at, who: Principal) -> dict:
    """createdAt은 발행 시각이다."""
    out = {"id": str(n.id), "title": n.title, "body": n.body, "important": n.important,
           "createdAt": ms(n.publish_at), "readAt": ms(read_at), "revision": n.revision,
           "confirmRevision": n.confirm_revision, "editedAt": ms(n.edited_at)}
    if who.role != "evaluator":
        out["scheduled"] = n.publish_at > now()
    return out


def find(s: Session, id: UUID) -> Notice:
    notice = s.get(Notice, id)
    if not notice:
        raise fail(404, "unknown_notice")
    return notice


def visible(s: Session, id: UUID, who: Principal) -> Notice:
    """지운 것, 평가자에게는 아직 발행 전인 것도 없는 것과 같다."""
    notice = find(s, id)
    if notice.deleted_at or (who.role == "evaluator" and notice.publish_at > now()):
        raise fail(404, "unknown_notice")
    return notice


@router.get("")
def list_notices(who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    """새 것부터. 관리자·운영자에게는 예약한 것과 확인한 평가자 수를 더한다."""
    query = (select(Notice, NoticeRead.read_at)
             .outerjoin(NoticeRead, (NoticeRead.notice_id == Notice.id) & (NoticeRead.user_id == UUID(who.id)))
             .where(Notice.deleted_at.is_(None))
             .order_by(Notice.publish_at.desc(), Notice.id))
    if who.role == "evaluator":
        query = query.where(Notice.publish_at <= now())
    notices = [notice_out(n, read_at, who) for n, read_at in s.execute(query)]
    if who.role != "evaluator":
        total = s.scalar(select(func.count()).select_from(User).where(*AUDIENCE))
        counts = {str(id): n for id, n in s.execute(
            select(NoticeRead.notice_id, func.count()).join(User, User.id == NoticeRead.user_id)
            .where(*AUDIENCE).group_by(NoticeRead.notice_id))}
        notices = [n | {"readCount": counts.get(n["id"], 0), "audienceCount": total} for n in notices]
    return {"notices": notices}


@router.put("/{notice_id}")
def send(notice_id: UUID, body: NoticeIn, response: Response, request: Request, background: BackgroundTasks,
         who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """notice_id는 기기가 만든다. 처음과 같은 내용의 재전송은 200. 고치는 것은 edit()."""
    lock(s, f"notice:{notice_id}")
    notice = s.get(Notice, notice_id)
    if notice:
        if notice.deleted_at:
            raise fail(410, "notice_deleted")
        # 0008 전에 보낸 것은 digest가 없다
        same = (notice.created_digest == digest(body) if notice.created_digest
                else (notice.title, notice.body, notice.important) == (body.title, body.body, body.important))
        if not same:
            raise fail(409, "notice_mismatch")
    else:
        notice = Notice(id=notice_id, author_id=UUID(who.id), title=body.title, body=body.body,
                        important=body.important, publish_at=when(body.publishAt), created_digest=digest(body))
        s.add(notice)
        s.flush()
        audit(s, who.id, "notice_sent", notice_id, important=body.important, publishAt=ms(notice.publish_at))
        response.status_code = 201
    result = notice_out(notice, s.scalar(select(NoticeRead.read_at).where(
        NoticeRead.notice_id == notice_id, NoticeRead.user_id == UUID(who.id))), who)
    s.commit()
    # 예약한 것은 때가 되어 /api/push/due가 부를 때 나간다
    background.add_task(send_due, request.app.state.sessions, request.app.state.push)
    return result


@router.put("/{notice_id}/edits/{edit_id}", status_code=204)
def edit(notice_id: UUID, edit_id: UUID, body: EditIn, request: Request, background: BackgroundTasks,
         who: Principal = Depends(staff), s: Session = Depends(session)) -> None:
    """edit_id는 기기가 만든다. 받은 수정의 재전송은 그 뒤에 무엇이 바뀌었든 아무것도 바꾸지 않는다."""
    lock(s, f"notice:{notice_id}")
    lock(s, f"notice-edit:{edit_id}")
    applied = s.get(NoticeEdit, edit_id)
    if applied:
        if applied.notice_id != notice_id:
            raise fail(409, "edit_mismatch")
        return
    notice = find(s, notice_id)
    if notice.deleted_at:
        raise fail(410, "notice_deleted")
    if notice.revision != body.baseRevision:
        raise fail(409, "notice_changed")
    published = notice.publish_at <= now()
    changed = (notice.title, notice.body, notice.important) != (body.title, body.body, body.important)
    if not published:
        notice.publish_at = when(body.publishAt)
    elif body.publishAt is not None and body.publishAt > ms(now()):
        raise fail(409, "notice_published")  # 이미 보인 것은 다시 예약할 수 없다
    notice.title, notice.body, notice.important = body.title, body.body, body.important
    notice.revision += 1
    reconfirm = published and body.reconfirm
    if published and (changed or reconfirm):
        notice.edited_at = now()
    if reconfirm:
        notice.confirm_revision = notice.revision
        s.execute(delete(NoticeRead).where(NoticeRead.notice_id == notice_id))
    s.add(NoticeEdit(id=edit_id, notice_id=notice_id, editor_id=UUID(who.id)))
    audit(s, who.id, "notice_edited", notice_id, reconfirm=reconfirm)
    s.commit()
    # 예약을 앞당겨 바로 발행했으면 지금 알린다. 이미 알린 것은 다시 알리지 않는다.
    background.add_task(send_due, request.app.state.sessions, request.app.state.push)


@router.delete("/{notice_id}", status_code=204)
def remove(notice_id: UUID, who: Principal = Depends(staff), s: Session = Depends(session)) -> None:
    """제목·본문과 확인 기록을 지우고 누가 언제 지웠는지만 남긴다. 다시 보내도 처음 것이 남는다."""
    lock(s, f"notice:{notice_id}")
    notice = find(s, notice_id)
    if notice.deleted_at:
        return
    notice.title, notice.body, notice.created_digest = "", "", None
    notice.deleted_at, notice.deleted_by = now(), UUID(who.id)
    s.execute(delete(NoticeRead).where(NoticeRead.notice_id == notice_id))
    audit(s, who.id, "notice_deleted", notice_id)
    s.commit()


@router.put("/{notice_id}/read", status_code=204)
def mark_read(notice_id: UUID, body: ReadIn | None = None, who: Principal = Depends(principal),
              s: Session = Depends(session)) -> None:
    """"확인했습니다". 처음 시각을 남긴다. 다시 확인받기로 한 뒤에 온 앞 판의 확인은 버린다."""
    lock(s, f"notice:{notice_id}")
    notice = visible(s, notice_id, who)
    if body and body.revision < notice.confirm_revision:
        return
    s.execute(insert(NoticeRead).values(notice_id=notice_id, user_id=UUID(who.id)).on_conflict_do_nothing())
    s.commit()


@router.get("/{notice_id}/reads")
def reads(notice_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    visible(s, notice_id, _)
    rows = s.execute(select(User.id, User.name, NoticeRead.read_at)
                     .outerjoin(NoticeRead, (NoticeRead.user_id == User.id) & (NoticeRead.notice_id == notice_id))
                     .where(*AUDIENCE).order_by(User.name, User.email))
    return {"users": [{"userId": str(id), "name": name, "readAt": ms(at)} for id, name, at in rows]}
