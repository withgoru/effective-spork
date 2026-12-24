from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .models import Audit, Cohort, CohortMember, Deletion, Evaluation, LoginSession, User
from .security import token_hash

# 마지막 사용 후, 그리고 로그인 후의 최대 수명. 관리자·운영자는 짧게 둔다.
LIFETIMES = {"evaluator": (timedelta(days=90), None)}
STAFF_LIFETIME = (timedelta(hours=12), timedelta(days=7))
# 비활성화한 평가자가 기존 세션으로 미전송분을 올릴 수 있는 기간
UPLOAD_GRACE = timedelta(days=14)


def fail(status: int, code: str) -> HTTPException:
    return HTTPException(status, {"code": code})


def now() -> datetime:
    return datetime.now(timezone.utc)


def session(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as s:
        yield s


def wipe(login: LoginSession) -> HTTPException:
    """휴대폰 내용을 지우라는 유일한 신호."""
    return HTTPException(401, {"code": "session_revoked_wipe", "userId": str(login.user_id), "sessionId": str(login.id)})


def expires_at(login: LoginSession, role: str) -> datetime:
    idle, absolute = LIFETIMES.get(role, STAFF_LIFETIME)
    end = login.last_used_at + idle
    return min(end, login.created_at + absolute) if absolute else end


def cookie_session(request: Request, s: Session, lock_row: bool = False) -> LoginSession | None:
    token = request.cookies.get(request.app.state.settings.cookie_name)
    if not token:
        return None
    query = select(LoginSession).where(LoginSession.token_hash == token_hash(token))
    return s.scalar(query.with_for_update(read=True) if lock_row else query)


@dataclass(frozen=True)
class Principal:
    id: str
    role: str  # evaluator | admin | operator | dev
    active: bool = True
    session_id: UUID | None = None


def principal(request: Request, s: Session = Depends(session)) -> Principal:
    settings = request.app.state.settings
    if settings.client_id:
        return Principal(settings.client_id, "dev")
    # 요청의 트랜잭션이 끝날 때까지 세션 행을 잡는다. 원격 로그아웃이 끝난 뒤에는 아무것도 저장되지 않는다.
    login = cookie_session(request, s, lock_row=True)
    if not login:
        raise fail(401, "session_invalid" if request.cookies.get(settings.cookie_name) else "login_required")
    if login.revoked_reason == "remote" and not login.wiped_at:
        raise wipe(login)
    if login.revoked_at:
        raise fail(401, "session_invalid")
    user = s.get(User, login.user_id)
    if expires_at(login, user.role) <= now():
        raise fail(401, "session_expired")
    if not user.active and (user.role != "evaluator" or user.deactivated_at + UPLOAD_GRACE <= now()):
        raise fail(401, "account_inactive")
    if now() - login.last_used_at > timedelta(minutes=5):
        # 잠금을 풀고 따로 갱신한 뒤 다시 확인한다. 같은 트랜잭션에서 올리면 동시 요청끼리 교착한다.
        s.rollback()
        with request.app.state.sessions() as other:
            other.execute(update(LoginSession).where(LoginSession.id == login.id).values(last_used_at=func.now()))
            other.commit()
        return principal(request, s)
    # 같은 기기에 남은 다른 세션(다른 계정이 로그인한 경우)의 삭제 지시도 전한다
    other = s.scalar(select(LoginSession).where(
        LoginSession.device_id == login.device_id, LoginSession.revoked_reason == "remote",
        LoginSession.wiped_at.is_(None)).limit(1))
    if other:
        raise wipe(other)
    return Principal(str(user.id), user.role, user.active, login.id)


def current_client(who: Principal = Depends(principal)) -> str:
    """평가의 소유자 ID."""
    return who.id


def require(*roles: str):
    def check(who: Principal = Depends(principal)) -> Principal:
        if who.role not in roles or not who.active:
            raise fail(403, "forbidden")
        return who

    return check


staff = require("admin", "operator")
operator = require("operator")


def audit(s: Session, actor: str, action: str, target: object, **detail) -> None:
    s.add(Audit(actor=actor, action=action, target=str(target), detail=detail))


def lock(s: Session, key: str) -> None:
    """트랜잭션이 끝날 때까지 같은 key의 쓰기를 줄 세운다. 아직 없는 행에도 걸린다."""
    s.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))


def check_not_deleted(s: Session, kind: str, id: UUID) -> None:
    if s.get(Deletion, (id, kind)):
        raise fail(410, f"{kind}_deleted")


def check_not_reviewed(evaluation: Evaluation) -> None:
    """확정·불인정 뒤에는 내용을 바꾸지 못한다. 이미 받은 것의 재전송은 이 검사 전에 답한다."""
    if evaluation.review_status:
        raise fail(409, "evaluation_reviewed")


def link_cohort(s: Session, evaluation: Evaluation, who: str) -> None:
    """평가자가 속한 운영 중 기수가 하나뿐이면 연결한다. 아니면 비워 두고 관리자가 정한다."""
    if evaluation.cohort_id:
        return
    try:
        user_id = UUID(who)
    except ValueError:  # 개발 모드
        return
    running = list(s.scalars(select(Cohort.id).join(CohortMember).where(
        CohortMember.user_id == user_id, Cohort.status == "running").limit(2)))
    if len(running) == 1:
        evaluation.cohort_id = running[0]


def live_evaluation(s: Session, id: UUID, client: str) -> Evaluation:
    check_not_deleted(s, "evaluation", id)
    evaluation = s.get(Evaluation, id)
    if not evaluation or evaluation.owner_id != client:
        raise fail(404, "unknown_evaluation")
    return evaluation
