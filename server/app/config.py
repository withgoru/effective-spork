"""환경 변수 설정.

인증 없는 개발 모드는 KTX_INSECURE_DEV_AUTH=1일 때만이고 배포 환경에서는 시작하지 않는다.
그 밖에는 로그인을 쓰며, 비밀 키와 허용 호스트가 없으면 시작하지 않는다.
"""

import os
from dataclasses import dataclass
from pathlib import Path

DEV_FLAG = "KTX_INSECURE_DEV_AUTH"


@dataclass(frozen=True)
class Settings:
    database_url: str
    files_dir: Path
    # 있으면 인증 없는 개발 모드(모든 요청이 이 소유자), 없으면 로그인
    client_id: str | None = None
    secret_key: str = ""
    allowed_hosts: tuple[str, ...] = ("localhost", "127.0.0.1")
    cookie_name: str = "__Host-ktx_session"
    mail_outbox: Path | None = None
    staff_totp: bool = True


def load_settings() -> Settings:
    env = os.environ
    deployed = bool(env.get("K_SERVICE"))
    dev = env.get(DEV_FLAG) == "1"
    if dev and deployed:
        raise RuntimeError(f"Running on Cloud Run: {DEV_FLAG} is not allowed in a deployment.")
    common = {"files_dir": Path(env.get("FILES_DIR", ".data/files"))}
    if dev:
        return Settings(database_url=env["DATABASE_URL"], client_id="INSECURE-DEV-CLIENT", **common)
    secret = env.get("KTX_SECRET_KEY", "")
    hosts = tuple(h.strip() for h in env.get("KTX_ALLOWED_HOSTS", "").split(",") if h.strip())
    if len(secret) < 32 or not hosts or "*" in hosts:
        raise RuntimeError(
            "Set KTX_SECRET_KEY (32+ random characters) and KTX_ALLOWED_HOSTS. "
            f"For local development without login only, set {DEV_FLAG}=1 and use fake data."
        )
    outbox = env.get("KTX_MAIL_OUTBOX")
    if outbox and deployed:
        raise RuntimeError("KTX_MAIL_OUTBOX writes login codes to files. Not allowed in a deployment.")
    return Settings(
        database_url=env["DATABASE_URL"], secret_key=secret, allowed_hosts=hosts,
        cookie_name=env.get("KTX_SESSION_COOKIE", Settings.cookie_name),
        mail_outbox=Path(outbox) if outbox else None,
        staff_totp=env.get("KTX_STAFF_TOTP") != "off", **common,
    )
