"""계정과 다른 사람의 기기 세션. 운영자 계정은 여기서 만들거나 바꿀 수 없다(app.cli)."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import Email, client_ip, email_key, issue_code
from .common import Principal, audit, expires_at, fail, lock, now, operator, session, staff
from .models import LoginCode, LoginSession, PushSubscription, User
from .push import drop
from .schemas import Strict

router = APIRouter(prefix="/api/users")
Name = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$")]
Role = Literal["evaluator", "admin"]


class NewUser(Strict):
    name: Name
    email: Email
    role: Role = "evaluator"


class NewUsers(Strict):
    users: Annotated[list[NewUser], Field(min_length=1, max_length=200)]


class UserPatch(Strict):
    name: Name | None = None
    role: Role | None = None
    active: bool | None = None


def user_out(u: User) -> dict:
    return {"id": str(u.id), "name": u.name, "email": u.email, "role": u.role, "active": u.active}


def managed(s: Session, id: UUID) -> User:
    user = s.get(User, id, with_for_update=True)
    if not user:
        raise fail(404, "unknown_user")
    if user.role == "operator":
        raise fail(403, "operator_is_server_managed")
    return user


@router.get("")
def list_users(_: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    return {"users": [user_out(u) for u in s.scalars(select(User).order_by(User.name, User.email))]}


@router.post("", status_code=201)
def register(body: NewUsers, who: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    """전부 등록하거나 하나도 하지 않는다."""
    emails = [u.email for u in body.users]
    if len(set(emails)) != len(emails):
        raise fail(422, "duplicate_item")
    taken = list(s.scalars(select(User.email).where(User.email.in_(emails))))
    if taken:
        raise HTTPException(409, {"code": "email_taken", "emails": taken})
    users = [User(email=u.email, name=u.name, role=u.role) for u in body.users]
    s.add_all(users)
    try:
        s.flush()
    except IntegrityError:
        raise fail(409, "email_taken")
    for u in users:
        audit(s, who.id, "user_created", u.id, role=u.role)
    result = {"users": [user_out(u) for u in users]}
    s.commit()
    return result


@router.patch("/{user_id}")
def change_user(user_id: UUID, body: UserPatch, who: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    user = managed(s, user_id)
    if body.name:
        user.name = body.name
    if body.role and body.role != user.role:
        audit(s, who.id, "role_changed", user.id, before=user.role, after=body.role)
        user.role = body.role
        # 평가자 세션이 그대로 관리자 권한을 얻지 않게 다시 로그인하게 한다(삭제 지시 아님)
        s.execute(update(LoginSession).where(LoginSession.user_id == user.id, LoginSession.revoked_at.is_(None))
                  .values(revoked_at=func.now(), revoked_reason="role_changed"))
        drop(s, PushSubscription.user_id == user.id)
    if body.active is not None and body.active != user.active:
        audit(s, who.id, "activated" if body.active else "deactivated", user.id)
        user.active, user.deactivated_at = body.active, None if body.active else now()
        if not body.active:
            drop(s, PushSubscription.user_id == user.id)
    result = user_out(user)
    s.commit()
    return result


@router.post("/{user_id}/login-code", status_code=201)
def operator_code(user_id: UUID, request: Request, who: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    """메일을 못 받을 때의 예비 수단. 1회용이며 10분 뒤 만료된다."""
    user = managed(s, user_id)
    if not user.active:
        raise fail(409, "user_inactive")
    key = email_key(request, user.email)
    lock(s, f"login:{key}")
    code, row = issue_code(s, request.app.state.settings.secret_key, key, user, client_ip(request), "operator")
    audit(s, who.id, "login_code_issued", user.id)
    result = {"code": code, "expiresAt": int(row.expires_at.timestamp() * 1000)}
    s.commit()
    return result


def session_out(login: LoginSession, role: str) -> dict:
    if login.revoked_reason == "remote":
        state = "wiped" if login.wiped_at else "wipe_pending"
    elif login.revoked_at or expires_at(login, role) <= now():
        state = "expired"
    else:
        state = "active"
    return {"id": str(login.id), "deviceId": str(login.device_id), "userAgent": login.user_agent, "state": state,
            "createdAt": int(login.created_at.timestamp() * 1000), "lastUsedAt": int(login.last_used_at.timestamp() * 1000)}


@router.get("/{user_id}/sessions")
def list_sessions(user_id: UUID, _: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    """휴대폰에 내용이 남아 있을 수 있는 세션. 만료된 것도 원격 로그아웃할 수 있다."""
    user = s.get(User, user_id)
    if not user:
        raise fail(404, "unknown_user")
    rows = s.scalars(select(LoginSession).where(
        LoginSession.user_id == user_id,
        LoginSession.revoked_reason.is_(None) | LoginSession.revoked_reason.in_(["remote", "role_changed", "totp_reset"]))
        .order_by(LoginSession.last_used_at.desc()))
    return {"sessions": [session_out(r, user.role) for r in rows]}


@router.post("/{user_id}/sessions/{session_id}/revoke")
def revoke(user_id: UUID, session_id: UUID, who: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    """원격 로그아웃: 그 기기는 다음 연결 때 내용을 지운다. 되돌릴 수 없다."""
    # 자기 세션 행은 인증이 읽기 잠금으로 잡고 있어도 같은 트랜잭션이라 올릴 수 있다
    login = s.get(LoginSession, session_id, with_for_update=True, populate_existing=True)
    if not login or login.user_id != user_id:
        raise fail(404, "unknown_session")
    if login.revoked_reason in ("logout", "replaced"):
        raise fail(409, "session_already_ended")
    if login.revoked_reason != "remote":
        login.revoked_at, login.revoked_reason = now(), "remote"
        drop(s, PushSubscription.session_id == login.id)
        s.execute(update(LoginCode).where(LoginCode.user_id == user_id, LoginCode.used_at.is_(None)).values(used_at=func.now()))
        audit(s, who.id, "remote_logout", session_id, userId=str(user_id))
    result = session_out(login, s.get(User, user_id).role)
    s.commit()
    return result
