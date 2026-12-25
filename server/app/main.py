"""uvicorn app.main:create_app --factory"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import auth, cohorts, dashboard, evaluations, general, inquiries, notices, photos, push, review, submissions, surveys, users
from .config import Settings, load_settings
from .mail import Mailer, NoMailer, OutboxMailer
from .storage import FileStorage, LocalStorage

MAX_JSON_BYTES = 2 * 1024 * 1024
LOOPBACK = {"127.0.0.1", "::1"}


class Guard:
    """본문 크기를 읽기 전에 제한한다.

    인증 없는 개발 모드에서는 이 컴퓨터의 요청만 받고, 로그인 모드에서는 다른 사이트의 쓰기(CSRF)를 막는다.
    """

    def __init__(self, app, dev: bool):
        self.app = app
        self.dev = dev

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def reject(status: int, code: str):
            await JSONResponse({"detail": {"code": code}}, status)(scope, receive, send)

        if self.dev:
            if not scope.get("client") or scope["client"][0] not in LOOPBACK:
                return await reject(403, "dev_server_is_loopback_only")
        elif scope["method"] not in ("GET", "HEAD", "OPTIONS"):
            # 다른 출처는 CORS 없이 이 헤더를 붙일 수 없다
            headers = dict(scope["headers"])
            if headers.get(b"x-ktx-request") != b"1" or headers.get(b"sec-fetch-site", b"same-origin") not in (b"same-origin", b"none"):
                return await reject(403, "csrf_check_failed")
        is_photo = scope["method"] == "PUT" and "/photos/" in scope["path"]
        limit = photos.MAX_PHOTO_BYTES if is_photo else MAX_JSON_BYTES
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            if len(body) > limit:
                return await reject(413, "too_large")
            if not message.get("more_body"):
                break
        replayed = False

        async def replay():
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        async def mark(message):
            if message["type"] == "http.response.start":
                message["headers"] = [*message["headers"], *([(b"x-insecure-dev-auth", b"1")] if self.dev else []),
                                      (b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff")]
            await send(message)

        await self.app(scope, replay, mark)


async def invalid_request(request: Request, error: RequestValidationError) -> JSONResponse:
    # 보낸 값은 돌려주지 않는다(개인정보, 그리고 NaN은 JSON으로 다시 쓸 수 없다)
    fields = [{"loc": list(e["loc"]), "type": e["type"]} for e in error.errors()]
    return JSONResponse({"detail": {"code": "invalid_request", "fields": fields}}, 422)


def push_sender(settings: Settings) -> push.PushSender:
    if settings.push_outbox:
        return push.OutboxPush(settings.push_outbox)
    if settings.vapid_private:
        return push.WebPush(settings.vapid_private, settings.vapid_subject)
    return push.SinkPush()


def create_app(settings: Settings | None = None, files: FileStorage | None = None, mailer: Mailer | None = None,
               sender: push.PushSender | None = None) -> FastAPI:
    settings = settings or load_settings()
    dev = bool(settings.client_id)
    if dev:
        logging.getLogger("uvicorn.error").warning("INSECURE DEV SERVER: no authentication. Use fake data only.")
        app = FastAPI(title="KTX monitoring API (INSECURE DEV, no authentication)", version="0.1.0")
    else:
        app = FastAPI(title="KTX monitoring API", version="0.1.0", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    # DB 오류 기록에 SQL의 값이 남지 않게 한다. 익명 응답과 보낸 사람이 한 요청에 있다.
    app.state.sessions = sessionmaker(create_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True))
    app.state.files = files or LocalStorage(settings.files_dir)
    app.state.mailer = mailer or (OutboxMailer(settings.mail_outbox) if settings.mail_outbox else NoMailer())
    app.state.push = sender or push_sender(settings)
    app.add_middleware(Guard, dev=dev)
    # DNS 리바인딩으로 다른 사이트가 이 서버를 부르지 못하게 한다
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"] if dev else list(settings.allowed_hosts))
    app.add_exception_handler(RequestValidationError, invalid_request)
    # 개발 모드에는 계정·로그인·기수·공지·문의 API가 없다
    account_routes = () if dev else (auth, users, cohorts, review, dashboard, notices, inquiries, push, general)
    for module in (surveys, evaluations, photos, submissions, *account_routes):
        app.include_router(module.router)
    if not dev:
        app.include_router(surveys.editor)
    return app
