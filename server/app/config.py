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
    # 앞에 둔 신뢰하는 프록시의 수. 0이면 접속한 주소를 그대로 쓴다.
    proxy_hops: int = 0
    # 웹 푸시. 공개 키가 없으면 앱이 구독하지 않고, 비밀 키가 없으면 실제로 보내지 않는다.
    vapid_public: str = ""
    vapid_private: str = ""
    vapid_subject: str = ""
    push_outbox: Path | None = None
    # 있어야 POST /api/push/due를 쓴다
    push_cron_token: str = ""
    # 평가 등록 기한: 평가일로부터 며칠(Asia/Seoul). 일수는 운영 측 확인 전
    submit_days: int = 5


def push_settings(env, deployed: bool) -> dict:
    """모두 없으면 푸시를 쓰지 않는다. 일부만 있으면 시작하지 않는다(시험용 outbox는 공개 키만)."""
    public, private, subject = (env.get(f"KTX_VAPID_{n}", "") for n in ("PUBLIC_KEY", "PRIVATE_KEY", "SUBJECT"))
    outbox, token = env.get("KTX_PUSH_OUTBOX"), env.get("KTX_PUSH_CRON_TOKEN", "")
    if outbox and deployed:
        raise RuntimeError("KTX_PUSH_OUTBOX is for development. Not allowed in a deployment.")
    if not outbox and (public or private or subject):
        if not (public and private and subject.startswith(("mailto:", "https:"))):
            raise RuntimeError("Set KTX_VAPID_PUBLIC_KEY, KTX_VAPID_PRIVATE_KEY and KTX_VAPID_SUBJECT (mailto: or https:) together.")
    if token and len(token) < 32:
        raise RuntimeError("KTX_PUSH_CRON_TOKEN must be 32+ random characters.")
    return {"vapid_public": public, "vapid_private": private, "vapid_subject": subject,
            "push_outbox": Path(outbox) if outbox else None, "push_cron_token": token}


def load_settings() -> Settings:
    env = os.environ
    deployed = bool(env.get("K_SERVICE"))
    dev = env.get(DEV_FLAG) == "1"
    if dev and deployed:
        raise RuntimeError(f"Running on Cloud Run: {DEV_FLAG} is not allowed in a deployment.")
    days = env.get("KTX_SUBMIT_DAYS", "5")
    if not days.isdecimal() or int(days) > 365:
        raise RuntimeError("KTX_SUBMIT_DAYS must be a number from 0 to 365.")
    common = {"files_dir": Path(env.get("FILES_DIR", ".data/files")), "submit_days": int(days)}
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
    hops = env.get("KTX_TRUSTED_PROXY_HOPS", "0")
    if not hops.isdecimal() or int(hops) > 5:
        raise RuntimeError("KTX_TRUSTED_PROXY_HOPS must be a number from 0 to 5.")
    return Settings(
        **push_settings(env, deployed),
        database_url=env["DATABASE_URL"], secret_key=secret, allowed_hosts=hosts,
        cookie_name=env.get("KTX_SESSION_COOKIE", Settings.cookie_name),
        mail_outbox=Path(outbox) if outbox else None,
        staff_totp=env.get("KTX_STAFF_TOTP") != "off", proxy_hops=int(hops), **common,
    )
