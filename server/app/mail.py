"""로그인 코드 메일. 실제 발송기(Resend)는 아직 없고 시험·개발용만 있다."""

import logging
import os
from pathlib import Path
from typing import Protocol
from uuid import uuid4


class Mailer(Protocol):
    def send_code(self, email: str, code: str) -> None: ...


class NoMailer:
    def send_code(self, email: str, code: str) -> None:
        # 코드와 주소는 기록에 남기지 않는다
        logging.getLogger("uvicorn.error").warning("No mail sender configured; login code was not sent.")


class OutboxMailer:
    """개발용: 메일 대신 소유자만 읽는 파일로 쓴다."""

    def __init__(self, directory: Path):
        self.directory = directory

    def send_code(self, email: str, code: str) -> None:
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd = os.open(self.directory / f"{uuid4()}.txt", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(f"To: {email}\nCode: {code}\n")


class MemoryMailer:
    """시험용."""

    def __init__(self):
        self.sent: list[tuple[str, str]] = []

    def send_code(self, email: str, code: str) -> None:
        self.sent.append((email, code))
