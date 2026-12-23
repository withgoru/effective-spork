"""uvicorn app.main:create_app --factory"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import evaluations, photos, submissions, surveys
from .config import Settings, load_settings
from .storage import FileStorage, LocalStorage

MAX_JSON_BYTES = 2 * 1024 * 1024
LOOPBACK = {"127.0.0.1", "::1"}


class Guard:
    """인증이 없는 동안 이 컴퓨터의 요청만 받는다. 본문 크기도 읽기 전에 제한한다."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def reject(status: int, code: str):
            await JSONResponse({"detail": {"code": code}}, status)(scope, receive, send)

        if not scope.get("client") or scope["client"][0] not in LOOPBACK:
            return await reject(403, "dev_server_is_loopback_only")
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
                message["headers"] = [*message["headers"], (b"x-insecure-dev-auth", b"1"),
                                      (b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff")]
            await send(message)

        await self.app(scope, replay, mark)


async def invalid_request(request: Request, error: RequestValidationError) -> JSONResponse:
    # 보낸 값은 돌려주지 않는다(개인정보, 그리고 NaN은 JSON으로 다시 쓸 수 없다)
    fields = [{"loc": list(e["loc"]), "type": e["type"]} for e in error.errors()]
    return JSONResponse({"detail": {"code": "invalid_request", "fields": fields}}, 422)


def create_app(settings: Settings | None = None, files: FileStorage | None = None) -> FastAPI:
    settings = settings or load_settings()
    logging.getLogger("uvicorn.error").warning("INSECURE DEV SERVER: no authentication. Use fake data only.")
    app = FastAPI(title="KTX monitoring API (INSECURE DEV, no authentication)", version="0.1.0")
    app.state.settings = settings
    app.state.sessions = sessionmaker(create_engine(settings.database_url, pool_pre_ping=True))
    app.state.files = files or LocalStorage(settings.files_dir)
    app.add_middleware(Guard)
    # DNS 리바인딩으로 다른 사이트가 이 서버를 부르지 못하게 한다
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    app.add_exception_handler(RequestValidationError, invalid_request)
    for module in (surveys, evaluations, photos, submissions):
        app.include_router(module.router)
    return app
