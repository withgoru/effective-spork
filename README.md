# effective-spork

열차 안 서비스를 점검하고 결과를 모으는 웹앱(PWA)입니다. 네이버 폼으로 하던 체크리스트의 두 가지 문제를 풉니다.

- 다른 앱에 다녀오면 작성하던 내용이 사라집니다.
- 설문을 원하는 대로 구성할 수 없습니다.

## 지금 상태

- 첫 버전의 기능(개발 1~6단계)과 배포 전 검수에서 나온 코드 수정([#116](https://github.com/withgoru/effective-spork/issues/116))은 끝났습니다.
- **정식 서버는 아직 배포하지 않았습니다.** 실제 휴대폰에서의 확인도 끝나지 않았습니다([#40](https://github.com/withgoru/effective-spork/issues/40)).
- 공개 시험판: https://withgoru.github.io/effective-spork/
  - 서버와 로그인이 없고, 입력한 내용은 그 기기에만 저장됩니다.
  - **가짜 데이터만 입력하세요.** 실제 개인정보나 업무 데이터는 넣지 않습니다.

## 할 수 있는 일

아래는 서버와 함께 만든 빌드 기준입니다. 공개 시험판에는 평가 작성만 있습니다.

| 사용자 | 하는 일 |
|---|---|
| 평가자 | 이메일 접속 코드로 로그인, 영수증 읽기(기기 안에서)와 승차권 확인, 단계별 평가와 사진, 자동 저장·이어쓰기, 제출, 공지·문의, 일반·익명 설문 응답, 푸시 알림 |
| 관리자 | 평가 열람과 확정·불인정, 엑셀 내보내기, 대시보드, 설문 편집·배포, 기수 관리, 공지(예약 발행)·문의, 일반 설문 |
| 운영자 | 관리자의 일에 더해 계정 등록·접속 코드 발급, 기기 로그인 관리(원격 로그아웃), 확정·불인정 해제, 기수 강제 종료 |

자세한 권한은 [ARCHITECTURE.md 2절](ARCHITECTURE.md#2-사용자와-권한)에 있습니다.

## 폴더

| 폴더 | 내용 |
|---|---|
| `web/` | 앱(SvelteKit, shadcn-svelte, Dexie). 정적 파일로 빌드 |
| `server/` | API(FastAPI, PostgreSQL, Alembic) |
| `mockups/app/` | 옛 화면 시안(갱신하지 않음) |
| `.agents/skills/` | 디자인 지침 Modern Web Guidance(외부 자료) |
| `.github/workflows/` | 자동 검사와 시험판 배포 |

## 켜 보기

Node 22, Python 3.13 이상, [uv](https://docs.astral.sh/uv/), PostgreSQL 16이 필요합니다. 앱만 볼 때는 Node만 있으면 됩니다.

앱만(서버 없음):

```bash
cd web
npm ci
npm run dev
```

주소는 `http://localhost:5173/effective-spork/`처럼 `/effective-spork/` 경로가 붙습니다.

서버와 함께: [server/README.md](server/README.md)대로 서버를 켠 뒤 `web/`에서 실행합니다.

```bash
KTX_SYNC=1 npm run dev
```

`/api` 요청은 `http://127.0.0.1:8000`으로 넘어갑니다(다른 주소는 `KTX_API_URL`).

### 두 가지 빌드

| | 공개 시험판(기본) | `KTX_SYNC=1` |
|---|---|---|
| 서버 | 없음 | 필요 |
| 로그인, 전송·제출 | 없음 | 있음 |
| 관리 화면, 공지·문의, 일반 설문, 푸시 | 없음 | 있음 |
| 앱 이름 | '시험판'을 붙임 | 서비스 이름만(정식 이름은 미정) |

## 시험

| 위치 | 명령 | 내용 |
|---|---|---|
| `web/` | `npm run check` | 타입 검사(처음이면 `npm run build`를 먼저) |
| `web/` | `npm test` | 단위 시험 |
| `web/` | `npm run test:e2e` | 브라우저 시험(서버 없음) |
| `web/` | `DATABASE_URL=… npm run test:sync` | 앱과 진짜 서버를 함께 시험 |
| `server/` | `uv run pytest` | 서버 시험 |

- 브라우저 시험 전에 `web/`에서 한 번 `npx playwright install chromium`.
- `test:sync`는 **매번 새로 만든 시험용 DB**를 `DATABASE_URL`로 지정합니다(예: `postgresql+psycopg:///ktx_sync`). 지정하지 않으면 `ktx_dev`를 씁니다. 전에 쓴 DB에서는 실패할 수 있습니다.
- `uv run pytest`는 이름이 `_test`로 끝나는 DB의 내용을 **지우고** 다시 만듭니다([server/README.md](server/README.md#시험)).
- `test:e2e`와 `test:sync`는 `web/build`를 덮어씁니다.

## 배포

`main`에 올리면 **공개 시험판만** GitHub Pages에 자동 배포됩니다(저장소를 옮기면 **Settings → Pages → Source**를 **GitHub Actions**로 한 번 설정). 정식 서버는 아직 배포 구성(컨테이너, 배포 스크립트)이 없습니다. 남은 일은 [server/README.md의 '배포 전 할 일'](server/README.md#배포-전-할-일)에 있습니다.

## 작업 방식

이슈 → 브랜치와 PR → 리뷰 → 머지. 커밋과 PR 제목은 [Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/)를 따릅니다. PR에서는 바뀐 폴더에 따라 `web`, `server`, `sync` 검사가 돕니다.

## 문서

| 문서 | 내용 |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | 결정과 이유, 아직 없는 것 |
| [server/API.md](server/API.md) | API 계약 |
| [server/README.md](server/README.md) | 서버 실행, 환경 변수, 배포 전 할 일 |
| [REQUESTS.md](REQUESTS.md) | 운영 측에 확인할 것 |

## 남은 일

- 배포 전 결정과 배포 작업: [#116](https://github.com/withgoru/effective-spork/issues/116)
- 실제 휴대폰 시험: [#40](https://github.com/withgoru/effective-spork/issues/40)
- 실제 영수증으로 읽기 정확도 확인: [#11](https://github.com/withgoru/effective-spork/issues/11)
- 운영 측 확인: [REQUESTS.md](REQUESTS.md)
