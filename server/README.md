# 서버 (FastAPI + PostgreSQL)

> **로그인이 없습니다. 배포하지 마세요. 가짜 데이터만 넣으세요.**
> `KTX_INSECURE_DEV_AUTH=1`이 없으면 시작하지 않고, Cloud Run에서는 있어도 시작하지 않습니다.
> 이 컴퓨터(loopback)에서 온 요청만 받습니다. 프록시나 터널 뒤에 두면 이 제한이 무력해지니 그렇게 하지 마세요.
> 로그인은 4단계에서 만듭니다.

API 계약은 [API.md](API.md)에 있습니다.

## 실행

PostgreSQL 16과 [uv](https://docs.astral.sh/uv/)가 필요합니다. 명령은 `server/`에서 실행합니다.

```sh
createdb ktx_dev
export DATABASE_URL=postgresql+psycopg:///ktx_dev
uv run alembic upgrade head
KTX_INSECURE_DEV_AUTH=1 uv run uvicorn app.main:create_app --factory
```

파일은 `FILES_DIR`(기본 `.data/files`)에 저장합니다.

앱에서 보내 보려면 `web/`에서 `KTX_SYNC=1 npm run dev`를 실행합니다(`/api`를 `http://127.0.0.1:8000`으로 넘깁니다. 다른 주소는 `KTX_API_URL`). `KTX_SYNC` 없이 만든 앱(공개 배포)에는 전송 기능이 없습니다. 함께 시험: `DATABASE_URL=… npm run test:sync`.

## 시험

시험은 DB의 `public` 스키마를 **지우고** 다시 만듭니다. 이름이 `_test`로 끝나는 DB만 받습니다.

```sh
createdb ktx_test
uv run pytest            # 다른 DB: TEST_DATABASE_URL=postgresql+psycopg://…/…_test
```

구조를 바꾸면 `uv run alembic revision --autogenerate -m 이름`으로 마이그레이션을 추가합니다.
