"""서버에서만 하는 일. server/에서 `python -m app.cli --help` (DATABASE_URL, KTX_SECRET_KEY 필요)."""

import argparse
import os

from sqlalchemy import create_engine, func, select, update
from sqlalchemy.orm import Session

from .auth import issue_code, normalize_email
from .common import audit
from .models import LoginSession, User
from .security import keyed, totp_secret, totp_uri


def user_by(s: Session, email: str) -> User:
    user = s.scalar(select(User).where(User.email == email))
    if not user:
        raise SystemExit("No such account.")
    return user


def enroll_totp(s: Session, secret: str, user: User) -> str:
    if user.totp_version:  # 재등록: 옛 인증 수단으로 만든 세션을 끝낸다(삭제 지시 아님)
        s.execute(update(LoginSession).where(LoginSession.user_id == user.id, LoginSession.revoked_at.is_(None))
                  .values(revoked_at=func.now(), revoked_reason="totp_reset"))
    user.totp_version, user.totp_step = user.totp_version + 1, 0
    audit(s, "cli", "totp_enrolled", user.id)
    return "Add to an authenticator app (shown once): " + totp_uri(totp_secret(secret, user.id, user.totp_version), user.email)


def run(s: Session, secret: str, command: str, email: str, name: str | None = None) -> str:
    email = normalize_email(email)
    if command == "create-operator":
        user = s.scalar(select(User).where(User.email == email))
        if not user:
            if not name:
                raise SystemExit("--name is required for a new account.")
            user = User(email=email, name=name, role="operator")
            s.add(user)
        else:
            s.execute(update(LoginSession).where(LoginSession.user_id == user.id, LoginSession.revoked_at.is_(None))
                      .values(revoked_at=func.now(), revoked_reason="role_changed"))
            user.role, user.active, user.deactivated_at = "operator", True, None
        s.flush()
        audit(s, "cli", "operator_assigned", user.id)
        out = enroll_totp(s, secret, user)
    elif command == "totp":
        out = enroll_totp(s, secret, user_by(s, email))
    else:  # login-code: 메일 발송기가 생기기 전의 첫 로그인 수단
        user = user_by(s, email)
        code, _ = issue_code(s, secret, keyed(secret, "email", email), user, "cli", "operator")
        audit(s, "cli", "login_code_issued", user.id)
        out = f"One-time code (10 minutes): {code}"
    s.commit()
    return out


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    parser.add_argument("command", choices=["create-operator", "totp", "login-code"])
    parser.add_argument("email")
    parser.add_argument("--name")
    args = parser.parse_args()
    secret = os.environ.get("KTX_SECRET_KEY", "")
    if len(secret) < 32:
        raise SystemExit("Set KTX_SECRET_KEY to the server's key (32+ characters).")
    with Session(create_engine(os.environ["DATABASE_URL"])) as s:
        print(run(s, secret, args.command, args.email, args.name))


if __name__ == "__main__":
    main()
