# 서버 (FastAPI + PostgreSQL)

> **아직 배포하지 마세요. 가짜 데이터만 넣으세요.** 메일 발송기 등 [배포 전 할 일](#배포-전-할-일)이 남아 있습니다.
> `KTX_INSECURE_DEV_AUTH=1`은 로그인 없는 시험용 모드입니다. 이 컴퓨터(loopback)의 요청만 받고 Cloud Run에서는 시작하지 않습니다.
> 프록시나 터널 뒤에 두면 loopback 제한이 무력해지니 그렇게 하지 마세요.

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

## 로그인 모드

`KTX_INSECURE_DEV_AUTH` 없이 실행합니다.

| 환경 변수 | 내용 |
|---|---|
| `KTX_SECRET_KEY` | 필수, 32자 이상 난수. 바꾸면 접속 코드와 TOTP 등록이 모두 무효 |
| `KTX_ALLOWED_HOSTS` | 필수, 쉼표로 구분 |
| `KTX_MAIL_OUTBOX` | 개발용. 메일 대신 이 폴더에 코드를 파일로 씀(Cloud Run 금지). 없으면 메일을 보내지 않음 |
| `KTX_TRUSTED_PROXY_HOPS` | 앞에 둔 신뢰하는 프록시의 수(0~5, 기본 0). 아래 참고 |
| `KTX_STAFF_TOTP` | `off`면 관리자·운영자의 추가 인증(TOTP)을 끔 |
| `KTX_SESSION_COOKIE` | 쿠키 이름(기본 `__Host-ktx_session`) |
| `KTX_SUBMIT_DAYS` | 평가 등록 기한: 평가일(Asia/Seoul)로부터 며칠(0~365, **기본 5**. 일수는 운영 측 확인 전). `기한 초과`·`기한 후 수정` 표시에만 쓰고 늦은 제출도 받음(API.md '확정·불인정') |

### 푸시 알림

| 환경 변수 | 내용 |
|---|---|
| `KTX_VAPID_PUBLIC_KEY`, `KTX_VAPID_PRIVATE_KEY`, `KTX_VAPID_SUBJECT` | 셋을 함께 둠. 없으면 앱이 구독하지 않고 아무것도 보내지 않음. `SUBJECT`는 `mailto:` 또는 `https:` 연락처 |
| `KTX_PUSH_CRON_TOKEN` | 32자 이상 난수. `POST /api/push/due`의 토큰 |
| `KTX_PUSH_OUTBOX` | 개발용. 보내는 대신 폴더에 씀(Cloud Run 금지) |

키는 한 번 만들어 서버의 비밀 설정에 둡니다(저장소에 넣지 않음). 키를 바꾸면 앱을 다시 열 때 구독을 새로 만듭니다.

```sh
uv run python -m app.cli vapid-keys
```

**예약 공지의 알림**은 누가 불러야 나갑니다. 1~5분마다 둘 중 하나를 실행합니다(겹치거나 반복해도 공지마다 한 번).

```sh
uv run python -m app.cli push-due     # DATABASE_URL과 서버의 환경 변수 필요
curl -X POST https://<주소>/api/push/due -H "Authorization: Bearer $KTX_PUSH_CRON_TOKEN" -H "X-KTX-Request: 1"   # Cloud Scheduler 등
```

발송은 응답을 보낸 뒤에 합니다. Cloud Run의 '요청 중에만 CPU' 설정에서는 늦어지거나 빠질 수 있으니 배포 후 확인하세요.

첫 운영자와 추가 인증은 서버에서만 만듭니다(`DATABASE_URL`, `KTX_SECRET_KEY` 필요).

```sh
uv run python -m app.cli create-operator you@example.com --name 이름   # TOTP 주소를 한 번 출력
uv run python -m app.cli totp admin@example.com                        # 관리자 TOTP (재)등록
uv run python -m app.cli login-code you@example.com                    # 메일 없이 로그인할 1회용 코드
```

IP별 제한은 기본으로 접속한 주소를 씁니다. 프록시 뒤에서는 모든 사람이 같은 IP로 보여 한 사람의 실패가 모두를 막을 수 있으므로, `KTX_TRUSTED_PROXY_HOPS`에 `X-Forwarded-For`에 주소를 덧붙이는 프록시의 수를 넣습니다. 서버는 그 헤더의 **뒤에서** 그 번째 주소를 씁니다(앞쪽은 보낸 사람이 지어낼 수 있습니다).

- Cloud Run을 직접 열면 `1`일 것으로 예상합니다. 앞에 Firebase Hosting이나 부하 분산기를 두면 더 커집니다. **배포 후 실제 헤더로 확인하세요**(`login_failures.ip`에 자기 공인 IP가 남는지).
- 실제보다 크게 잡으면 IP를 지어낼 수 있습니다. 프록시를 거치지 않고 서버에 닿는 길이 있으면 0으로 두세요.
- `uvicorn --forwarded-allow-ips='*'`는 쓰지 마세요.

앱과 함께 손으로 써 보려면 `KTX_ALLOWED_HOSTS=localhost,127.0.0.1`과 `KTX_MAIL_OUTBOX`를 두고 실행한 뒤 `web/`에서 `KTX_SYNC=1 npm run dev`를 실행합니다(Chrome의 `http://localhost`). `npm run test:sync`는 로그인 없는 모드와 로그인 모드를 모두 시험합니다.

## 배포 전 할 일

배포 구성(컨테이너, 배포 스크립트)은 아직 없습니다.

- [ ] 접속 코드 메일 발송기(Resend) 연결
- [ ] 사진 저장을 로컬 디스크에서 Cloud Storage로
- [ ] 컨테이너 이미지와 배포 때의 `alembic upgrade head`
- [ ] 앱(`KTX_SYNC=1 npm run build`)과 `/api`를 같은 도메인에서 내주기, 도메인 확정
- [ ] 앱 경로 `/effective-spork`를 바꿀지 결정(`web/vite.config.js`)
- [ ] `Content-Security-Policy: frame-ancestors` 응답 헤더(앱의 meta CSP로는 안 됨)
- [ ] 비밀 값(`KTX_SECRET_KEY`, VAPID 키, cron 토큰, DB 주소)을 비밀 설정에 두기
- [ ] `KTX_TRUSTED_PROXY_HOPS`를 실제 헤더로 확인(위 '로그인 모드')
- [ ] 예약 공지·설문 알림을 1~5분마다 부르기(위 '푸시 알림')
- [ ] 첫 운영자 만들기(`app.cli create-operator`)
- [ ] 앱에 담긴 설문(`trial` version 4)을 직원이 서버에 먼저 등록. 안 하면 평가자의 전송이 `422 unknown_survey`로 거절됨
- [ ] DB와 파일의 백업, 복구 연습
- [ ] 실제 휴대폰에서 알림, 영수증 읽기, 홈 화면 설치 확인

## 시험

시험은 DB의 `public` 스키마를 **지우고** 다시 만듭니다. 이름이 `_test`로 끝나는 DB만 받습니다.

```sh
createdb ktx_test
uv run pytest            # 다른 DB: TEST_DATABASE_URL=postgresql+psycopg://…/…_test
```

구조를 바꾸면 `uv run alembic revision --autogenerate -m 이름`으로 마이그레이션을 추가합니다.
