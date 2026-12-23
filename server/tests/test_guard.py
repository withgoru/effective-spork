import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient

from app.config import DEV_FLAG, load_settings
from app.models import Base


@pytest.mark.parametrize("env", [{}, {DEV_FLAG: "true"}, {DEV_FLAG: "1", "K_SERVICE": "api"}])
def test_refuses_to_start(monkeypatch, env):
    monkeypatch.delenv(DEV_FLAG, raising=False)
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg:///x")
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(RuntimeError):
        load_settings()


def test_only_local_requests(client):
    remote = TestClient(client.app, base_url="http://localhost", client=("192.168.0.9", 1))
    assert remote.get("/api/evaluations").status_code == 403
    assert client.get("/api/evaluations", headers={"Host": "evil.example"}).status_code == 400
    assert client.get("/api/evaluations").headers["x-insecure-dev-auth"] == "1"
    assert client.put("/api/surveys/a/versions/1", content=b" " * (3 * 1024 * 1024)).status_code == 413


def test_migrations_match_models(engine):
    with engine.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []
