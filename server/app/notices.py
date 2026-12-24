"""공지: 관리자·운영자가 보내고, 모두가 읽고 확인한다. 푸시는 아직 없다."""

from uuid import UUID

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .common import Principal, audit, fail, lock, principal, session, staff
from .models import Notice, NoticeRead, User
from .schemas import Strict
from .text import NoticeBody, Title

router = APIRouter(prefix="/api/notices")
# 확인 여부를 세는 대상
AUDIENCE = (User.role == "evaluator", User.active)


class NoticeIn(Strict):
    title: Title
    body: NoticeBody
    important: bool = False


def ms(at) -> int | None:
    return at and int(at.timestamp() * 1000)


def notice_out(n: Notice, read_at) -> dict:
    return {"id": str(n.id), "title": n.title, "body": n.body, "important": n.important,
            "createdAt": ms(n.created_at), "readAt": ms(read_at)}


def find(s: Session, id: UUID) -> Notice:
    notice = s.get(Notice, id)
    if not notice:
        raise fail(404, "unknown_notice")
    return notice


@router.get("")
def list_notices(who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    """새 것부터. 관리자·운영자에게는 확인한 평가자 수를 더한다."""
    rows = s.execute(select(Notice, NoticeRead.read_at)
                     .outerjoin(NoticeRead, (NoticeRead.notice_id == Notice.id) & (NoticeRead.user_id == UUID(who.id)))
                     .order_by(Notice.created_at.desc(), Notice.id))
    notices = [notice_out(n, read_at) for n, read_at in rows]
    if who.role != "evaluator":
        total = s.scalar(select(func.count()).select_from(User).where(*AUDIENCE))
        counts = {str(id): n for id, n in s.execute(
            select(NoticeRead.notice_id, func.count()).join(User, User.id == NoticeRead.user_id)
            .where(*AUDIENCE).group_by(NoticeRead.notice_id))}
        notices = [n | {"readCount": counts.get(n["id"], 0), "audienceCount": total} for n in notices]
    return {"notices": notices}


@router.put("/{notice_id}")
def send(notice_id: UUID, body: NoticeIn, response: Response, who: Principal = Depends(staff),
         s: Session = Depends(session)) -> dict:
    """notice_id는 기기가 만든다. 같은 내용의 재전송은 200, 보낸 공지는 고치지 않는다."""
    lock(s, f"notice:{notice_id}")
    notice = s.get(Notice, notice_id)
    if notice:
        if (notice.title, notice.body, notice.important) != (body.title, body.body, body.important):
            raise fail(409, "notice_mismatch")
    else:
        notice = Notice(id=notice_id, author_id=UUID(who.id), **body.model_dump())
        s.add(notice)
        s.flush()
        audit(s, who.id, "notice_sent", notice_id, important=body.important)
        response.status_code = 201
    result = notice_out(notice, s.scalar(select(NoticeRead.read_at).where(
        NoticeRead.notice_id == notice_id, NoticeRead.user_id == UUID(who.id))))
    s.commit()
    return result


@router.put("/{notice_id}/read", status_code=204)
def mark_read(notice_id: UUID, who: Principal = Depends(principal), s: Session = Depends(session)) -> None:
    """"확인했습니다". 처음 시각을 남긴다."""
    find(s, notice_id)
    s.execute(insert(NoticeRead).values(notice_id=notice_id, user_id=UUID(who.id)).on_conflict_do_nothing())
    s.commit()


@router.get("/{notice_id}/reads")
def reads(notice_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    find(s, notice_id)
    rows = s.execute(select(User.id, User.name, NoticeRead.read_at)
                     .outerjoin(NoticeRead, (NoticeRead.user_id == User.id) & (NoticeRead.notice_id == notice_id))
                     .where(*AUDIENCE).order_by(User.name, User.email))
    return {"users": [{"userId": str(id), "name": name, "readAt": ms(at)} for id, name, at in rows]}
