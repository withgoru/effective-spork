"""파일 저장 인터페이스. 지금은 로컬 디스크, 나중에 Cloud Storage."""

import os
from pathlib import Path
from typing import Protocol
from uuid import uuid4


class FileStorage(Protocol):
    def put(self, key: str, data: bytes) -> None:
        """돌아오면 저장이 끝난 것이다. 같은 key는 덮어쓴다."""

    def get(self, key: str) -> bytes: ...

    def delete(self, key: str) -> None:
        """없어도 성공."""


class LocalStorage:
    """key는 서버가 만든 값(UUID)만 쓴다. 이용자가 보낸 이름을 경로에 넣지 않는다."""

    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    def put(self, key: str, data: bytes) -> None:
        temp = self.root / f".{uuid4().hex}.tmp"
        with temp.open("wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        temp.replace(self.root / key)
        directory = os.open(self.root, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    def get(self, key: str) -> bytes:
        return (self.root / key).read_bytes()

    def delete(self, key: str) -> None:
        (self.root / key).unlink(missing_ok=True)
