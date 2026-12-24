"""문의 스레드. 평가자는 자기 것만, 관리자·운영자는 전부 본다. 익명이 아니다."""

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .common import Principal, check_written_before_deactivation, fail, lock, principal, session
from .models import Inquiry, InquiryMessage, User
from .notices import ms
from .push import notify
from .schemas import Millis, Strict
from .text import Message, Title

router = APIRouter(prefix="/api/inquiries")


class MessageIn(Strict):
    body: Message
    createdAt: Millis  # 기기 시각. 비활성 계정이 그 전에 쓴 것인지 가르는 데만 쓴다


class FirstMessage(MessageIn):
    id: UUID


class InquiryIn(Strict):
    title: Title
    message: FirstMessage
    evaluatorId: UUID | None = None  # 관리자·운영자가 새로 물을 때의 받는 사람


def is_staff(who: Principal) -> bool:
    return who.role != "evaluator"


def find(s: Session, id: UUID, who: Principal) -> Inquiry:
    """남의 문의는 없는 것과 구분하지 않는다."""
    inquiry = s.get(Inquiry, id)
    if not inquiry or (not is_staff(who) and str(inquiry.evaluator_id) != who.id):
        raise fail(404, "unknown_inquiry")
    return inquiry


def messages(s: Session, ids: list[UUID]) -> dict[UUID, list[InquiryMessage]]:
    result: dict[UUID, list[InquiryMessage]] = {id: [] for id in ids}
    for m in s.scalars(select(InquiryMessage).where(InquiryMessage.inquiry_id.in_(ids))
                       .order_by(InquiryMessage.received_at, InquiryMessage.id)):
        result[m.inquiry_id].append(m)
    return result


def names(s: Session, ids: set[UUID]) -> dict[UUID, str]:
    return dict(s.execute(select(User.id, User.name).where(User.id.in_(ids))).all())


def summary(q: Inquiry, last: InquiryMessage, who: Principal, people: dict[UUID, str]) -> dict:
    out = {"id": str(q.id), "title": q.title, "createdAt": ms(q.created_at), "lastMessageAt": ms(last.received_at),
           "awaiting": "evaluator" if last.from_staff else "staff"}
    if is_staff(who):
        out |= {"evaluatorId": str(q.evaluator_id), "evaluatorName": people[q.evaluator_id]}
    return out


def message_out(m: InquiryMessage, who: Principal, people: dict[UUID, str]) -> dict:
    out = {"id": str(m.id), "from": "staff" if m.from_staff else "evaluator", "mine": str(m.author_id) == who.id,
           "body": m.body, "createdAt": ms(m.received_at)}
    if is_staff(who):  # 평가자에게는 어느 관리자인지 알리지 않는다
        out["authorName"] = people[m.author_id]
    return out


def full(s: Session, q: Inquiry, who: Principal) -> dict:
    rows = messages(s, [q.id])[q.id]
    people = names(s, {q.evaluator_id, *(m.author_id for m in rows)})
    return summary(q, rows[-1], who, people) | {"messages": [message_out(m, who, people) for m in rows]}


def add_message(s: Session, inquiry_id: UUID, id: UUID, body: MessageIn, who: Principal) -> None:
    check_written_before_deactivation(who, body.createdAt)
    s.add(InquiryMessage(id=id, inquiry_id=inquiry_id, author_id=UUID(who.id), from_staff=is_staff(who), body=body.body))
    s.flush()


def sent_before(s: Session, inquiry_id: UUID, id: UUID, body: str, who: Principal) -> bool:
    """같은 요청의 재전송이면 True, 같은 ID를 다른 내용에 쓰면 409."""
    lock(s, f"inquiry-message:{id}")
    m = s.get(InquiryMessage, id)
    if m and (m.inquiry_id, str(m.author_id), m.body) != (inquiry_id, who.id, body):
        raise fail(409, "message_mismatch")
    return bool(m)


@router.get("")
def list_inquiries(who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    """최근에 글이 온 것부터."""
    query = select(Inquiry)
    if not is_staff(who):
        query = query.where(Inquiry.evaluator_id == UUID(who.id))
    threads = list(s.scalars(query))
    last = {id: rows[-1] for id, rows in messages(s, [q.id for q in threads]).items()}
    people = names(s, {q.evaluator_id for q in threads})
    threads.sort(key=lambda q: last[q.id].received_at, reverse=True)
    return {"inquiries": [summary(q, last[q.id], who, people) for q in threads]}


@router.get("/{inquiry_id}")
def get_inquiry(inquiry_id: UUID, who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    return full(s, find(s, inquiry_id, who), who)


@router.put("/{inquiry_id}")
def create(inquiry_id: UUID, body: InquiryIn, response: Response, request: Request, background: BackgroundTasks,
           who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    """스레드와 첫 글을 함께 만든다. 두 ID 모두 기기가 만든다."""
    if not is_staff(who) and body.evaluatorId:
        raise fail(403, "forbidden")
    if is_staff(who) and not body.evaluatorId:
        raise fail(422, "evaluator_required")
    evaluator_id = body.evaluatorId or UUID(who.id)
    lock(s, f"inquiry:{inquiry_id}")
    inquiry = s.get(Inquiry, inquiry_id)
    if inquiry:
        find(s, inquiry_id, who)
        if ((str(inquiry.created_by), inquiry.evaluator_id, inquiry.title) != (who.id, evaluator_id, body.title)
                or not sent_before(s, inquiry_id, body.message.id, body.message.body, who)):
            raise fail(409, "inquiry_mismatch")
    else:
        if body.evaluatorId:
            user = s.get(User, evaluator_id)
            if not user or user.role != "evaluator":
                raise fail(422, "not_an_evaluator")
            if not user.active:
                raise fail(409, "user_inactive")
        if sent_before(s, inquiry_id, body.message.id, body.message.body, who):
            raise fail(409, "message_mismatch")
        inquiry = Inquiry(id=inquiry_id, evaluator_id=evaluator_id, created_by=UUID(who.id), title=body.title)
        s.add(inquiry)
        s.flush()
        add_message(s, inquiry_id, body.message.id, body.message, who)
        response.status_code = 201
    result = full(s, inquiry, who)
    s.commit()
    if response.status_code == 201 and is_staff(who):
        push_answer(request, background, evaluator_id, inquiry_id)
    return result


@router.put("/{inquiry_id}/messages/{message_id}")
def reply(inquiry_id: UUID, message_id: UUID, body: MessageIn, response: Response,
          request: Request, background: BackgroundTasks,
          who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    lock(s, f"inquiry:{inquiry_id}")
    inquiry = find(s, inquiry_id, who)
    if not sent_before(s, inquiry_id, message_id, body.body, who):
        add_message(s, inquiry_id, message_id, body, who)
        response.status_code = 201
    result, evaluator_id = full(s, inquiry, who), inquiry.evaluator_id
    s.commit()
    if response.status_code == 201 and is_staff(who):
        push_answer(request, background, evaluator_id, inquiry_id)
    return result


def push_answer(request: Request, background: BackgroundTasks, evaluator_id: UUID, inquiry_id: UUID) -> None:
    """관리자·운영자의 글만 평가자에게 알린다."""
    background.add_task(notify, request.app.state.sessions, request.app.state.push, "inquiry", inquiry_id, [evaluator_id])
