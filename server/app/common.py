from collections.abc import Iterator
from uuid import UUID

from fastapi import HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Deletion, Evaluation


def fail(status: int, code: str) -> HTTPException:
    return HTTPException(status, {"code": code})


def session(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as s:
        yield s


def current_client(request: Request) -> str:
    """로그인이 아니다. 4단계에서 세션 확인으로 바꾼다."""
    return request.app.state.settings.client_id


def lock(s: Session, key: str) -> None:
    """트랜잭션이 끝날 때까지 같은 key의 쓰기를 줄 세운다. 아직 없는 행에도 걸린다."""
    s.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))


def check_not_deleted(s: Session, kind: str, id: UUID) -> None:
    if s.get(Deletion, (id, kind)):
        raise fail(410, f"{kind}_deleted")


def live_evaluation(s: Session, id: UUID, client: str) -> Evaluation:
    check_not_deleted(s, "evaluation", id)
    evaluation = s.get(Evaluation, id)
    if not evaluation or evaluation.owner_id != client:
        raise fail(404, "unknown_evaluation")
    return evaluation
