"""환경 변수 설정. 로그인(4단계)이 없으므로 개발 전용 플래그 없이는 시작하지 않는다."""

import os
from dataclasses import dataclass
from pathlib import Path

DEV_FLAG = "KTX_INSECURE_DEV_AUTH"


@dataclass(frozen=True)
class Settings:
    database_url: str
    files_dir: Path
    client_id: str


def load_settings() -> Settings:
    if os.environ.get(DEV_FLAG) != "1":
        raise RuntimeError(
            f"This server has NO authentication. It only starts with {DEV_FLAG}=1, "
            "for local development with fake data. Never deploy it."
        )
    if os.environ.get("K_SERVICE"):
        raise RuntimeError(f"Running on Cloud Run: {DEV_FLAG} is not allowed in a deployment.")
    return Settings(
        database_url=os.environ["DATABASE_URL"],
        files_dir=Path(os.environ.get("FILES_DIR", ".data/files")),
        client_id="INSECURE-DEV-CLIENT",
    )
