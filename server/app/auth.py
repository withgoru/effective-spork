"""이메일 접속 코드 로그인과 이 기기의 세션."""

import hmac
import re
import secrets
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import AfterValidator, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .common import Principal, cookie_session, expires_at, fail, lock, now, principal, session, wipe
from .models import LoginCode, LoginFailure, LoginSession, PushSubscription, User
from .push import drop
from .schemas import Strict
from .security import keyed, token_hash, totp_secret, totp_step

CODE_TTL = timedelta(minutes=10)
CODE_ATTEMPTS = 5
# 메일 코드와 운영자 코드는 자릿수로 구분한다. 운영자 코드는 남이 틀려서 못 쓰게 만들 수 없으므로 더 길다.
EMAIL_CODE_DIGITS = 6
OPERATOR_CODE_DIGITS = 8
RESEND_AFTER = timedelta(seconds=60)
CODES_PER_EMAIL_HOUR = 5
CODES_PER_IP_HOUR = 30
FAILURES_PER_EMAIL_DAY = 20
FAILURES_PER_IP_HOUR = 50
# 쿠키는 세션보다 오래 남긴다. 만료된 기기에도 원격 로그아웃(삭제) 지시가 닿아야 한다.
COOKIE_MAX_AGE = 400 * 24 * 3600

router = APIRouter(prefix="/api")


def normalize_email(value: str) -> str:
    value = value.strip().lower()
    if len(value) > 254 or not re.fullmatch(r"[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+\.[^@\s\x00-\x1f\x7f]+", value):
        raise ValueError("not an email address")
    return value


Email = Annotated[str, AfterValidator(normalize_email)]
Digits = Annotated[str, Field(pattern=r"^[0-9]{6}$")]
CodeDigits = Annotated[str, Field(pattern=r"^([0-9]{6}|[0-9]{8})$")]


class CodeRequest(Strict):
    email: Email


class LoginIn(Strict):
    email: Email
    code: CodeDigits
    deviceId: UUID
    totp: Digits | None = None
    wipedSessionIds: Annotated[list[UUID], Field(max_length=50)] = []  # 삭제 지시를 따른 뒤 다시 로그인할 때


class WipedIn(Strict):
    sessionId: UUID


def client_ip(request: Request) -> str:
    """신뢰하는 프록시가 있으면 X-Forwarded-For의 뒤에서 그 수만큼째. 앞쪽은 보낸 사람이 지어낼 수 있다."""
    hops = request.app.state.settings.proxy_hops
    if hops:
        forwarded = [a.strip() for v in request.headers.getlist("x-forwarded-for") for a in v.split(",") if a.strip()]
        if len(forwarded) >= hops:
            return forwarded[-hops][:64].replace("\x00", "")
    return request.client.host if request.client else ""


def email_key(request: Request, email: str) -> str:
    return keyed(request.app.state.settings.secret_key, "email", email)


def issue_code(s: Session, secret: str, key: str, user: User | None, ip: str, kind: str) -> tuple[str, LoginCode]:
    """새 코드를 만들면 같은 종류의 이전 코드는 못 쓴다."""
    s.execute(update(LoginCode).where(LoginCode.email_key == key, LoginCode.kind == kind, LoginCode.used_at.is_(None))
              .values(used_at=func.now()))
    digits = OPERATOR_CODE_DIGITS if kind == "operator" else EMAIL_CODE_DIGITS
    code = f"{secrets.randbelow(10**digits):0{digits}d}"
    row = LoginCode(email_key=key, user_id=user and user.id, ip=ip, kind=kind,
                    code_hash=keyed(secret, "code", key, code), expires_at=now() + CODE_TTL)
    s.add(row)
    return code, row


@router.post("/login/code", status_code=202)
def request_code(body: CodeRequest, request: Request, background: BackgroundTasks, s: Session = Depends(session)) -> dict:
    """등록 여부와 상관없이 같은 일을 하고 같은 응답을 준다."""
    key, ip = email_key(request, body.email), client_ip(request)
    lock(s, f"login-ip:{ip}")
    lock(s, f"login:{key}")
    s.execute(delete(LoginCode).where(LoginCode.created_at < now() - timedelta(days=1)))
    s.execute(delete(LoginFailure).where(LoginFailure.at < now() - timedelta(days=1)))

    def sent(column, value, since) -> int:
        return s.scalar(select(func.count()).select_from(LoginCode).where(
            column == value, LoginCode.kind == "email", LoginCode.created_at > now() - since))

    if (sent(LoginCode.email_key, key, RESEND_AFTER) or sent(LoginCode.email_key, key, timedelta(hours=1)) >= CODES_PER_EMAIL_HOUR
            or sent(LoginCode.ip, ip, timedelta(hours=1)) >= CODES_PER_IP_HOUR):
        raise fail(429, "too_many_requests")
    user = s.scalar(select(User).where(User.email == body.email, User.active))
    code, _ = issue_code(s, request.app.state.settings.secret_key, key, user, ip, "email")
    s.commit()
    if user:
        background.add_task(request.app.state.mailer.send_code, body.email, code)
    return {}


def set_cookie(request: Request, response: Response, token: str) -> None:
    response.set_cookie(request.app.state.settings.cookie_name, token, max_age=COOKIE_MAX_AGE, path="/",
                        secure=True, httponly=True, samesite="strict")


def clear_cookie(request: Request, response: Response) -> None:
    response.delete_cookie(request.app.state.settings.cookie_name, path="/", secure=True, httponly=True, samesite="strict")


def me(s: Session, login: LoginSession) -> dict:
    user = s.get(User, login.user_id)
    return {"userId": str(user.id), "email": user.email, "name": user.name, "role": user.role, "active": user.active,
            "sessionId": str(login.id), "expiresAt": int(expires_at(login, user.role).timestamp() * 1000)}


@router.post("/login")
def log_in(body: LoginIn, request: Request, response: Response, s: Session = Depends(session)) -> dict:
    settings = request.app.state.settings
    key, ip = email_key(request, body.email), client_ip(request)
    lock(s, f"login-ip:{ip}")
    lock(s, f"login:{key}")

    # 코드 종류마다 따로 센다. 메일 코드를 아무리 틀려도 운영자 코드는 막히지 않는다.
    kind = "operator" if len(body.code) == OPERATOR_CODE_DIGITS else "email"

    def failures(column, value, since) -> int:
        return s.scalar(select(func.count()).select_from(LoginFailure).where(
            LoginFailure.kind == kind, column == value, LoginFailure.at > now() - since))

    # 운영자 코드에는 이메일별 한도를 두지 않는다. 남이 잠글 수 있기 때문이며, 추측은 IP별 한도와 자릿수로 막는다.
    if ((kind == "email" and failures(LoginFailure.email_key, key, timedelta(days=1)) >= FAILURES_PER_EMAIL_DAY)
            or failures(LoginFailure.ip, ip, timedelta(hours=1)) >= FAILURES_PER_IP_HOUR):
        raise fail(429, "too_many_attempts")
    codes = list(s.scalars(select(LoginCode).where(
        LoginCode.email_key == key, LoginCode.kind == kind, LoginCode.used_at.is_(None), LoginCode.expires_at > now(),
        LoginCode.attempts < CODE_ATTEMPTS)))
    expected = keyed(settings.secret_key, "code", key, body.code)
    match = next((c for c in codes if hmac.compare_digest(c.code_hash, expected)), None)
    user = s.get(User, match.user_id) if match and match.user_id else None

    def refuse(status: int, code: str):
        s.add(LoginFailure(email_key=key, ip=ip, kind=kind))
        # 맞힌 코드(TOTP 추측 등)는 센다. 틀린 추측은 메일 코드에만 세고 운영자 코드는 태우지 않는다.
        for c in [match] if match else codes if kind == "email" else []:
            c.attempts += 1
        s.commit()
        raise fail(status, code)

    if not user or not user.active or user.email != body.email:
        refuse(401, "invalid_code")

    # 이 기기에 아직 따르지 않은 삭제 지시가 있으면 로그인 전에 알린다(코드는 남긴다)
    presented = cookie_session(request, s)
    pending = list(s.scalars(select(LoginSession).where(
        LoginSession.revoked_reason == "remote", LoginSession.wiped_at.is_(None),
        (LoginSession.device_id == body.deviceId) | (LoginSession.id == (presented and presented.id)))))
    for old in pending:
        if old.id not in body.wipedSessionIds:
            raise wipe(old)

    if settings.staff_totp and user.role != "evaluator":
        if not user.totp_version:
            raise fail(403, "totp_not_enrolled")
        if not body.totp:
            raise fail(401, "totp_required")
        step = totp_step(totp_secret(settings.secret_key, user.id, user.totp_version), body.totp, user.totp_step)
        if step is None:
            refuse(401, "invalid_totp")
        user.totp_step = step

    for old in pending:
        old.wiped_at = now()
    match.used_at = now()
    # 같은 계정의 세션만 대체한다. 다른 계정의 세션은 운영자가 여전히 원격 로그아웃할 수 있어야 한다
    s.execute(update(LoginSession).where(
        LoginSession.user_id == user.id, LoginSession.revoked_at.is_(None),
        (LoginSession.device_id == body.deviceId) | (LoginSession.id == (presented and presented.id)))
        .values(revoked_at=func.now(), revoked_reason="replaced"))
    # 이 브라우저의 앞 로그인(다른 계정 포함)에 남은 푸시 구독은 지운다
    drop(s, PushSubscription.session_id.in_(select(LoginSession.id).where(
        (LoginSession.device_id == body.deviceId) | (LoginSession.id == (presented and presented.id)))))
    token = secrets.token_urlsafe(32)
    login = LoginSession(user_id=user.id, token_hash=token_hash(token), device_id=body.deviceId,
                         user_agent=request.headers.get("user-agent", "")[:200].replace("\x00", ""))
    s.add(login)
    s.flush()
    s.refresh(login)
    result = me(s, login)
    s.commit()
    set_cookie(request, response, token)
    return result


@router.get("/session")
def current_session(request: Request, response: Response, who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    set_cookie(request, response, request.cookies[request.app.state.settings.cookie_name])
    return me(s, s.get(LoginSession, who.session_id))


@router.post("/session/logout", status_code=204)
def log_out(request: Request, response: Response, s: Session = Depends(session)) -> None:
    """만료된 세션도 로그아웃할 수 있다."""
    login = cookie_session(request, s, lock_row=False)
    if login:
        s.refresh(login, with_for_update=True)
        if login.revoked_reason == "remote" and not login.wiped_at:
            raise wipe(login)
        if not login.revoked_at or login.revoked_reason in ("role_changed", "totp_reset"):
            login.revoked_at, login.revoked_reason = now(), "logout"
        drop(s, PushSubscription.session_id == login.id)
        s.commit()
    clear_cookie(request, response)


@router.post("/session/wiped", status_code=204)
def wiped(request: Request, response: Response, body: WipedIn, s: Session = Depends(session)) -> None:
    """원격 로그아웃 지시에 따라 지웠다는 알림."""
    login = cookie_session(request, s)
    target = login and s.get(LoginSession, body.sessionId)
    if not target or target.revoked_reason != "remote" or target.device_id != login.device_id:
        raise fail(409, "not_revoked")
    target.wiped_at = target.wiped_at or now()
    own = target.id == login.id
    s.commit()
    if own:
        clear_cookie(request, response)
