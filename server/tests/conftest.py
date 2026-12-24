import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, make_url, text

from app.config import Settings
from app.main import create_app
from app.models import Base

SERVER = Path(__file__).parent.parent
URL = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg:///ktx_test")
SURVEY = {
    "id": "trial", "version": 3, "title": "시험",
    "stages": [{"id": "end", "name": "마무리", "questions": [
        {"id": "opinion", "type": "long", "label": "의견", "required": True},
        {"id": "ticket-photo", "type": "photo", "label": "사진", "required": False},
    ]}],
}


@pytest.fixture(scope="session")
def engine():
    # 시험은 표를 비우므로 이름이 _test로 끝나는 DB만 받는다
    assert make_url(URL).database.endswith("_test"), "TEST_DATABASE_URL must name a *_test database"
    os.environ["DATABASE_URL"] = URL
    engine = create_engine(URL)
    with engine.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    config = Config(SERVER / "alembic.ini")
    config.set_main_option("script_location", str(SERVER / "migrations"))
    command.upgrade(config, "head")
    yield engine
    # 같은 DB를 web의 test:sync가 쓸 수 있게, 시험용 설문(trial v3)을 남기지 않는다
    truncate(engine)
    engine.dispose()


def truncate(engine):
    with engine.begin() as c:
        c.execute(text(f"TRUNCATE {', '.join(Base.metadata.tables)}"))


@pytest.fixture
def client(engine, tmp_path):
    truncate(engine)
    app = create_app(Settings(URL, tmp_path, "INSECURE-DEV-CLIENT"))
    with TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000)) as client:
        client.files_dir = tmp_path
        yield client
    app.state.sessions.kw["bind"].dispose()


@pytest.fixture
def evaluation(client):
    assert client.put("/api/surveys/trial/versions/3", json=SURVEY).status_code == 201
    id = str(uuid4())
    body = {"surveyId": "trial", "surveyVersion": 3, "createdAt": 1, "updatedAt": 1}
    assert client.put(f"/api/evaluations/{id}", json=body).status_code == 201
    return f"/api/evaluations/{id}"
