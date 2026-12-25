# API 계약 (0.1)

[보내는 순서](#보내는-순서) · [설문 정의](#설문-정의) · [설문 편집·배포 (관리자·운영자)](#설문-편집배포-관리자운영자) · [평가](#평가) · [답](#답) · [서버 값 받아 오기](#서버-값-받아-오기) · [서버를 복구했거나 내용을 잃은 뒤](#서버를-복구했거나-내용을-잃은-뒤) · [사진](#사진) · [제출](#제출) · [오류](#오류) · [로그인과 세션](#로그인과-세션) · [계정 (관리자·운영자)](#계정-관리자운영자) · [기수](#기수) · [확정·불인정 (관리자·운영자)](#확정불인정-관리자운영자) · [내보내기 (관리자·운영자)](#내보내기-관리자운영자) · [대시보드 (관리자·운영자)](#대시보드-관리자운영자) · [공지](#공지) · [문의](#문의) · [푸시 알림](#푸시-알림) · [일반 설문](#일반-설문) · [아직 없음](#아직-없음)

서버에는 두 가지 모드가 있습니다.

- **로그인 모드**(기본): 아래 [로그인과 세션](#로그인과-세션)의 쿠키가 필요합니다. 평가·답·사진·제출은 **로그인한 사람의 것만** 보이고 저장됩니다.
- **개발 모드**(`KTX_INSECURE_DEV_AUTH=1`, 시험용): 인증 없이 모든 요청을 하나의 소유자(`INSECURE-DEV-CLIENT`)로 처리하고 응답에 `X-Insecure-Dev-Auth: 1`이 붙습니다. `Host`가 `localhost`/`127.0.0.1`인 loopback 요청만 받습니다. 로그인·계정·기수·공지·문의 API는 없습니다(`404`). 배포 환경에서는 시작하지 않습니다.

- 경로는 `/api`로 시작합니다. CORS 헤더는 없으므로 같은 출처(개발 서버의 `/api` 프록시)로 부르세요.
- 로그인 모드에서 `GET`이 아닌 **모든 요청**(로그인, 사진 업로드 포함)에는 `X-KTX-Request: 1` 헤더가 필요합니다. 없거나 `Sec-Fetch-Site`가 다른 사이트면 `403 csrf_check_failed`. `fetch`는 `credentials: 'same-origin'`(기본값)이면 됩니다.
- 이름은 `web/src/lib/storage/db.ts`와 같습니다. 시각(`createdAt`, `updatedAt`, `addedAt`)은 기기의 epoch ms 정수입니다.
- ID: 평가·사진·기기는 UUID(`crypto.randomUUID()`). 설문·단계·문항 ID는 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
- 알 수 없는 필드는 `422`입니다(설문 정의 제외).
- **모든 `PUT`과 `DELETE`는 그대로 다시 보내도 안전합니다.** `2xx`를 받기 전에는 휴대폰에서 지우지 마세요.

## 보내는 순서

설문 정의 → 평가 → 답·사진 → 제출. 사진은 답과 따로 보내고 실패한 것만 다시 보냅니다.

## 설문 정의

`PUT /api/surveys/{id}/versions/{version}` — 편집기 이전부터 있는 등록 방법입니다. [편집기의 설문](#설문-편집배포-관리자운영자)에는 같은 배포본의 재전송만 됩니다(다른 내용은 `409 survey_immutable`, 없는 버전은 `409 survey_managed`). 로그인 모드에서 **새 정의는 관리자·운영자만** 저장합니다(평가자는 `403 forbidden`). 이미 있는 것과 같은 정의를 다시 보내면 누구나 `200`이므로 앱의 전송 순서는 그대로입니다. 평가자가 쓰기 전에 관리자가 먼저 등록해야 합니다. 본문은 `schema.ts`의 `Survey`(문항 유형은 `rating`·`short`·`long`·`photo`·`ticket`). `201` 새로 저장, `200` 같은 내용. 내용이 다르면 `409 survey_immutable`(버전을 올려야 합니다). 최대 512KB(`422 definition_too_large`).
`GET` 같은 경로 — 정의 또는 `404 unknown_survey`.

## 설문 편집·배포 (관리자·운영자)

개발 모드에는 없습니다. 설문마다 **임시 저장본**(`draft`) 하나와 **배포본**(버전 1, 2, …) 여러 개가 있습니다. 배포본은 고치거나 지울 수 없고, 평가는 처음 만든 `surveyId`·`surveyVersion`을 끝까지 씁니다(검사·제출·내보내기 모두 그 정의). 서버를 만들 때 앱 내장 설문(`trial` v3)과 같은 문항 ID의 설문 `monitoring` 버전 1이 들어 있습니다. 기존 `trial` 정의와 평가는 그대로이며 이 목록에 나오지 않습니다.

| 요청 | 내용 |
|---|---|
| `GET /api/surveys` | `{"surveys": [{id, title, rev, publishedRev, latestVersion, updatedAt}]}`. `rev != publishedRev`면 배포하지 않은 수정이 있습니다. `title`은 임시 저장본의 것 |
| `POST /api/surveys` `{"title"?, "copyFrom"?: {"id", "version"}}` | `201`. 빈 양식, 또는 배포본의 복사(문항 ID 유지). ID는 서버가 만듭니다. 재전송하면 하나 더 생깁니다. `404 unknown_survey` |
| `GET /api/surveys/{id}` | 위 목록 항목 + `draft`, `versions: [{version, publishedAt}]` |
| `PUT /api/surveys/{id}/draft` `{"baseRev", "draft"}` | 전체를 바꿉니다. 내용이 같으면 그대로 `200`(재전송). `baseRev`가 지금 `rev`가 아니면 `409 draft_outdated`(`detail.rev`). `422 invalid_definition`(`fields`), `422 fixed_structure`, `422 definition_too_large`(500KB 초과) |
| `POST /api/surveys/{id}/publish` `{"rev"}` | 그 `rev`의 임시 저장본을 새 버전으로 배포합니다. `201` 새 버전, `200` 재전송이거나 마지막 배포본과 같음. 응답은 상세(`latestVersion`). `409 draft_outdated`, `422 not_publishable`(`errors: [{code, stageId, questionId}]`) |
| `PUT /api/cohorts/{id}/survey` `{"surveyId", "version"}` | 기수에서 새 평가에 쓸 배포본. `422 unknown_survey`, `409 cohort_ended` |

배포본은 `GET /api/surveys/{id}/versions/{version}`으로 읽습니다(로그인한 누구나). 새 버전을 배포해도 기수의 지정은 바뀌지 않습니다. 기수 응답의 `survey: {surveyId, version} | null`이 새 평가에 쓸 설문입니다(평가자는 `GET /api/cohorts`). 서버는 새 평가가 이 값을 따르는지 검사하지 않습니다.

### 설문 정의 형식

```json
{"id": "monitoring", "version": 1, "title": "…", "description": "…",
 "stages": [{"id": "ticket", "name": "승차권 정보", "when": "always", "questions": [
   {"id": "ticket", "type": "ticket", "label": "승차권 정보", "required": true}]}, …]}
```

`draft`는 여기서 `id`·`version`을 뺀 것입니다. 적힌 것 밖의 필드는 거절합니다. `?`는 없어도 되는 필드입니다(`null`로 보내면 저장하지 않음). 타입은 그대로여야 합니다(`"true"`는 `true`가 아님).

| | 필드 |
|---|---|
| 정의 | `title`(200자), `description?`(2000자), `stages` |
| 단계 | `id`, `name`(200자, 탭 이름), `when`, `questions`(200개 이하) |
| 모든 문항 | `id`, `type`, `label`(500자), `required` |

**단계는 아래 여섯 개가 이 순서로 고정**이고 `name`만 바꿀 수 있습니다: `ticket`(`always`), `before`(`boardedAtOrigin`), `during`(`always`), `stop`(`intermediate`), `after`(`alightedAtTerminus`), `end`(`always`). `ticket` 단계의 문항은 위 예의 하나뿐이며 그대로여야 합니다. 문항이 없는 단계도 됩니다. 표시 조건은 승차권 답의 `boardedAtOrigin === true`, `alightedAtTerminus === true`, `alightedAtTerminus === false`(`intermediate`)입니다.

문항 ID와 평가 묶음의 항목 ID는 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`이고 **설문 전체에서 하나뿐**이어야 합니다. 선택지 ID는 그 문항 안에서 하나뿐이면 됩니다. 문구를 고치거나 옮겨도 ID는 그대로 두고, 새 문항·복제한 문항에는 새 ID를 주세요. **유형을 바꾸면 새 ID**를 주세요. 이전 버전과 답 모양이 다르면 배포가 거절됩니다(`single`↔`dropdown`은 같은 모양).

문항(`info`·`ticket` 제외)에는 `hint?`(500자), `sensitive?`(불리언; 내보내기에서 기본 제외. ID가 `crew-`로 시작해도 같음)를 둘 수 있습니다.

| `type` | 추가 필드 | 답 `value` | 모양이 맞는 값(`required`가 채워진 것) |
|---|---|---|---|
| `short`, `long` | | 글자 | 공백이 아닌 글자 |
| `number` | | JSON 수. 비었으면 `null` | 수(글자 `"3"`은 아님) |
| `date` | | `"YYYY-MM-DD"` | 실제로 있는 날짜 |
| `time` | | `"HH:mm"` | `00:00`~`23:59` |
| `single`, `dropdown` | `options: [{id, label}]`(50개 이하), `other?` | `{"selected": ["선택지 ID"], "other": null}` | `selected`와 `other`를 합쳐 정확히 하나 |
| `multi` | 위와 같음 | 위와 같음 | 합쳐 하나 이상 |
| `scale` | `min`(0·1), `max`(2~10), `minLabel?`, `maxLabel?` | 정수 | `min`~`max` |
| `rating` | | `{"score": 1~5 \| null, "notApplicable": bool, "reason": "…"}` | 점수가 있거나 점검불가. **점검불가에 사유가 없으면 필수가 아니어도 빠진 것** |
| `group` | `items: [{id, label}]`(50개 이하) | 답이 없습니다. **항목마다** `questionId` = 항목 ID인 `rating` 답 | 모든 항목(`required`는 묶음에 적용) |
| `photo` | | 답이 없습니다. 사진의 `questionId` | 사진 1장 이상 |
| `info` | `text`(5000자). `required`는 `false`, `label`은 제목(비어도 됨) | 없음 | |
| `ticket` | | `ticket.ts`의 `Ticket` | 모든 칸 |

`other`(직접 입력)는 문항의 `other: true`일 때만 글자이고, 고르지 않았으면 `null`입니다.

#### 제출 때의 답 검사 (휴대폰도 같게)

제출에 들어가는 보이는 단계의 문항(평가 묶음은 항목마다)에만 합니다. **답 저장(`PUT …/answers`)은 검사하지 않으므로** 쓰는 중인 값은 무엇이든 저장됩니다. 위에서부터 처음 맞는 것이 결과입니다.

1. `info`는 검사하지 않습니다. `photo`는 `required`인데 사진이 없으면 `empty`, `ticket`은 `required`인데 안 채운 칸이 있으면 `empty`.
2. `rating`에서 `notApplicable`이 `true`면 `reason`이 빈 글자(또는 글자가 아님)일 때 `reason`, 아니면 통과(`score`는 보지 않음).
3. **빈 답**이면 `required`일 때만 `empty`. 빈 답: 답 행이 없음, `null`, 공백만 있는 글자(JavaScript `trim()` 기준), `rating`의 `score`가 `null`(또는 없음)이고 `notApplicable`이 `false`(또는 없음), 선택 문항의 `selected`가 `[]`(또는 `null`·없음)이고 `other`가 `null`(또는 없음).
4. 비어 있지 않은데 위 표의 모양이 아니면 **`required`가 아니어도** `invalid`. 예: `2026-02-30`, `25:00`, 범위 밖·정수가 아닌 척도, 글자로 보낸 수, `other: ""`(기타를 켜고 비움), `other: false`인 문항의 `other`, 없는 선택지 ID, 겹친 ID, `single`에 두 개, `notApplicable`이 불리언이 아닌 `rating`.

선택 문항의 모양: `selected`는 선택지 ID의 겹치지 않는 배열(`other`만 골라도 `[]`를 보냄), `other`는 `null`이거나 공백이 아닌 글자. `date`의 연도는 `0001`~`9999`.

임시 저장은 모양만 검사해서 빈 `label`·`name`, 빈 `options`·`items`, 겹친 ID도 저장합니다. 배포할 때 검사하는 `errors[].code`: `title_required`, `stage_name_required`, `label_required`, `info_empty`(`info`의 제목과 내용이 모두 빔), `options_required`, `items_required`, `entry_label_required`, `duplicate_id`, `type_changed`.

## 평가

`PUT /api/evaluations/{id}`

```json
{"surveyId": "trial", "surveyVersion": 3, "createdAt": 1, "updatedAt": 2, "lastStage": "end", "lastQuestion": "opinion"}
```

`lastStage`, `lastQuestion`은 없거나 `null`이어도 됩니다. `201`/`200`, 본문은 저장된 평가(`id` 포함). `updatedAt`이 저장된 것보다 오래되면 `updatedAt`·`last*`는 바꾸지 않습니다. 설문을 바꾸면 `409 survey_mismatch`, 정의가 없으면 `422 unknown_survey`.

`DELETE /api/evaluations/{id}` — `204`. 서버가 받은 적 없는 ID도 삭제 기록을 남깁니다. 이후 이 평가에 대한 요청(삭제 재전송 제외)은 `410 evaluation_deleted`입니다. 되돌리는 API는 없습니다.

`GET /api/evaluations` — `{"evaluations": [평가…], "deletedIds": [uuid…]}`

`GET /api/evaluations/{id}`

```json
{"evaluation": {…},
 "answers": [{"stageId": "end", "questionId": "opinion", "value": "…", "serverRev": 2, "updatedAt": 5}],
 "photos": [{"id": "…", "stageId": "end", "questionId": "ticket-photo", "name": "a.jpg", "type": "image/jpeg", "size": 3, "addedAt": 7, "sha256": "…"}],
 "deletedPhotoIds": ["…"],
 "conflicts": [{"stageId": "end", "questionId": "opinion", "serverRev": 2, "deviceId": "uuid", "displaced": {"serverRev": 1, "value": "밀린 값"}}]}
```

`conflicts`는 지금까지의 모든 충돌입니다. 응답을 잃었어도 여기서 확인할 수 있습니다. 읽음 표시는 아직 없으니 `(stageId, questionId, serverRev)`로 구분하세요. `deviceId`는 **덮어쓴** 기기, `displaced.value`는 밀린 값입니다. `deviceId`가 자기 것이 아니면 이 기기의 값이 덮였을 수 있으니, 현재 값(`answers`)과 비교해서 알리세요.

## 답

`PUT /api/evaluations/{id}/answers`

```json
{"deviceId": "uuid",
 "answers": [{"stageId": "end", "questionId": "opinion", "value": "…", "localRev": 3, "baseServerRev": 1, "updatedAt": 5}]}
```

- **`deviceId`는 새로 필요합니다.** 처음에 한 번 만들어 `meta`에 저장하세요. IndexedDB를 지우면 새로 만들어야 합니다.
- `(평가, stageId, questionId, deviceId, localRev)`가 쓰기 하나를 가리킵니다. 같은 `localRev`로 다른 값을 보내면 `409 local_rev_reused`이고 묶음 전체가 저장되지 않습니다. 값이 같은지는 JSON 값으로 비교합니다. 수는 표기가 달라도(`1e21`과 `1000000000000000000000`, `1.0`과 `1`) 같고, `true`와 `1`은 다릅니다.
- `value`는 JSON 값(`null` 가능), 문항당 64KB 이하, NUL 문자 불가. 묶음은 1~200개, 본문 2MB 이하.
- `serverRev`는 문항마다 1부터 셉니다. `baseServerRev`는 이 기기가 마지막으로 본 값(처음은 0)입니다.

응답 `200`, 보낸 순서대로:

```json
{"results": [{"stageId": "end", "questionId": "opinion", "localRev": 3, "serverRev": 2, "status": "applied", "displaced": null}]}
```

| `status` | 뜻 |
|---|---|
| `applied` | 저장했고 `serverRev`가 올랐습니다 |
| `unchanged` | 이미 같은 값이라 개정 번호가 그대로입니다 |
| `superseded` | 이 기기의 더 큰 `localRev`를 이미 받아서 무시했습니다. `serverRev`는 현재 값이 아니라 이 기기의 가장 큰 `localRev` 쓰기가 받았던 번호입니다 |

`displaced`가 `{"serverRev", "value"}`이면 **충돌**입니다: 다른 기기의 값을 보지 못한 채(`baseServerRev`가 다름) 덮었습니다. 보낸 값이 적용됐고 밀린 값은 서버에 남습니다. 이용자에게 알리세요. 서버에 마지막으로 **도착한** 값이 이깁니다(기기 시각은 보지 않음).

클라이언트 처리: 그 행을 `ackedRev = max(ackedRev, localRev)`, `baseServerRev = max(baseServerRev, serverRev)`로 갱신합니다. 보내는 동안 `localRev`가 더 올랐으면 `localRev > ackedRev`라서 다음에 다시 갑니다.

재전송에는 처음과 같은 결과가 옵니다. 그사이 다른 기기가 썼을 수 있으니 현재 값은 `GET`으로 확인하세요.

**응답을 잃은 뒤**에 더 큰 `localRev`를 보내면, 앞서 보낸 값이 다른 기기의 값을 밀어냈어도 `displaced`가 `null`일 수 있습니다. 응답을 잃은 적이 있으면 `GET`의 `conflicts`를 확인하세요.

**묶음은 전부 저장되거나 전부 거부됩니다.** 잘못된 답 하나 때문에 `422`·`409`·`413`이 오면 아무것도 저장되지 않습니다. 묶음을 나눠 다시 보내 문제의 답만 휴대폰에 남기고 나머지는 보내세요.

## 서버 값 받아 오기

- `localRev > ackedRev`인 행(미전송 수정)은 **절대 덮어쓰지 마세요.** 그 행의 `baseServerRev`도 올리지 않아야 다음 전송에서 충돌을 알 수 있습니다.
- 그 밖의 행은 값을 받아 넣고 `baseServerRev = serverRev`로 둡니다. 휴대폰에 있던 답을 바꿀 때는 이전 답을 알림에 남깁니다.

앱(`web/src/lib/sync/pull.ts`)은 열 때, 돌아올 때, 연결될 때, "지금 보내기"에서 `GET /api/evaluations`, 평가별 `GET`과 `GET …/submissions`로 비교합니다. 답과 사진은 비교를 기다리지 않고 **먼저 보내고**, 제출은 그 평가를 비교한 뒤에 보냅니다.

- 휴대폰에 없는 평가·답·사진은 받아 넣습니다.
- 다른 기기에서 지운 사진은 휴대폰에 남기고 알립니다.
- 서버에서 받은 답은 이 기기가 보낸 기록이 없으므로, 제출을 누르면 `localRev`를 올려 한 번 보냅니다.

## 서버를 복구했거나 내용을 잃은 뒤

서버의 내용이 휴대폰이 확인받은 것보다 뒤처지면 휴대폰의 것을 다시 보냅니다. 답은 `serverRev < baseServerRev`이거나 답이 없는 것으로, 사진과 제출은 목록에 없는 것으로 압니다(삭제 기록이 있는 사진은 제외).

- 보냈던 평가가 `404`면 그 평가의 답·사진을 모두 다시 보냅니다.
- 답은 `localRev`를 올리고 `baseServerRev = 0`으로 다시 보냅니다. 같은 `localRev`로 다른 값을 보내면 거절되고, 0이면 다른 기기의 값을 덮을 때 `displaced`로 알 수 있습니다.
- 사라진 제출은 '제출 완료'로 두지 않고 다시 제출해 달라고 알립니다(자동으로 다시 제출하지 않음).

알아낼 수 없는 것: 복구 뒤에 다른 기기가 써서 개정 번호가 휴대폰이 아는 것보다 커진 문항은 새 답으로 받습니다(이전 답은 알림에 남음). DB 행은 있는데 사진 파일만 잃은 경우는 알 수 없습니다.

## 사진

`PUT /api/evaluations/{id}/photos/{photoId}?stageId=…&questionId=…&addedAt=…&name=…`

**보낼 바이트를 먼저 휴대폰에 저장하세요.** 압축하면 그 결과를 저장한 뒤 보내고, 재시도에도 같은 바이트를 보냅니다. 다시 압축해 바이트가 달라지면 `409 photo_mismatch`가 됩니다.

본문은 파일 바이트 그대로(multipart 아님), `Content-Type`은 `image/jpeg|png|webp|heic|heif`(HEIC·HEIF의 `ftyp` 주 브랜드는 `heic`, `heix`, `hevc`, `heim`, `mif1`, `msf1`). 최대 10MB, 평가당 50장(넘으면 `409 too_many_photos`). `201` 새로 저장, `200` 재전송. 응답은 위 `photos` 항목입니다. 같은 `photoId`로 내용·위치가 다르면 `409 photo_mismatch`, 삭제한 ID면 `410 photo_deleted`. `stageId`가 없는 옛 로컬 기록은 `stageFor()`로 정해서 보내세요. `name`은 255자 이하, 제어 문자 불가. 서버는 EXIF(위치정보)를 지우지 않습니다. 앱은 사진을 JPEG로 새로 만들어(긴 변 2000px, 가로는 720px 밑으로 줄이지 않음) 위치정보를 없앤 뒤에만 보냅니다. 휴대폰의 원본은 서버가 `2xx`로 확인한 뒤에 지웁니다.

`GET …/photos/{photoId}/content` — 파일.
`DELETE …/photos/{photoId}` — `204`. 업로드 전에 지운 ID도 기록해서 늦은 업로드를 막습니다. 파일은 서버에서도 지웁니다. 다른 평가의 사진이면 `404 unknown_photo`.

## 제출

`PUT /api/evaluations/{id}/submissions/{submissionId}` — `submissionId`는 누를 때 기기가 만드는 UUID입니다. 그 평가의 답·사진을 모두 확인받은 뒤에 보냅니다.

```json
{"deviceId": "uuid", "submittedAt": 9,
 "answers": [{"stageId": "end", "questionId": "opinion", "serverRev": 2, "localRev": 3}],
 "photos": ["uuid"]}
```

- `answers`·`photos`는 제출에 넣을 것 전부입니다. 숨은 단계는 빼고 보냅니다. 서버도 승차권 답을 보고 숨은 단계를 뺍니다(종착역에서 내렸으면 version 2의 `stop-1` 포함).
- 답마다 이 기기의 `localRev` 쓰기가 받은 `serverRev`가 **지금 서버의 값**이어야 합니다. 아니면 `409 revision_mismatch`이고 `detail.answers`에 해당 `{stageId, questionId}`가 옵니다. 서버에 없거나 지운 사진이 있으면 `409 missing_photo`. 거절되면 아무것도 남지 않습니다.
- `201`이면 바뀌지 않는 제출본을 새로 남깁니다. 같은 ID와 같은 본문의 재전송은 그 뒤에 답이 바뀌었어도 `200`, 본문이 다르면 `409 submission_mismatch`. **재전송에는 처음 본문을 그대로 보내세요.**
- 응답: `{"id", "receivedAt", "firstReceivedAt", "latestReceivedAt"}`(서버 도착 시각, ms). `submittedAt`(기기 시각)은 참고용입니다. 2xx를 받기 전에는 '제출 완료'가 아닙니다.
- 새 제출은 필수 항목을 서버에서도 검사합니다(앱의 `missingItems`와 같은 규칙: 보이는 단계의 필수 문항, 승차권의 모든 칸, 필수 사진, 점검불가의 사유, 그리고 [답의 모양](#제출-때의-답-검사-휴대폰도-같게). JavaScript `trim()`으로 지우고 남는 것이 없으면 빈 것. 폭 없는 공백 U+200B 등은 글자로 봅니다). 빠지면 `422 missing_required`와 `detail.items: [{stageId, questionId, problem: "empty"|"reason"|"invalid"}]`. 아무것도 남지 않습니다.
- 제출본에 든 사진의 파일은 사진을 지워도 남습니다.

`GET /api/evaluations/{id}/submissions` — `{"firstReceivedAt", "latestReceivedAt", "submissions": [{"id", "receivedAt", "submittedAt", "answers": [{stageId, questionId, value, serverRev}], "photos": […]}]}`

## 오류

`{"detail": {"code": "…"}}`. `422 invalid_request`에는 `fields: [{"loc", "type"}]`가 붙고, 보낸 값은 돌려주지 않습니다.

| 상태 | code | 클라이언트 |
|---|---|---|
| 404 | `unknown_evaluation` | 평가를 먼저 `PUT` |
| 410 | `evaluation_deleted`, `photo_deleted` | 그만 보냄. **미전송 내용은 휴대폰에서 지우지 말고 이용자에게 알림** |
| 409 / 422 | `account_inactive_new_content`, `survey_immutable`, `survey_mismatch`, `local_rev_reused`, `photo_mismatch`, `too_many_photos`, `unknown_survey`, `revision_mismatch`, `missing_photo`, `submission_mismatch`, `invalid_request`, `missing_required`, `evaluation_reviewed` 등 | 같은 요청의 재시도로 해결되지 않음. 내용은 휴대폰에 보존. 답 묶음은 나눠서 다시 보냄 |
| 413 / 415 | `too_large`, `unsupported_type` | 위와 같음 |
| 5xx, 연결 실패 | | 나중에 같은 요청 |

## 로그인과 세션

직접 가입은 없습니다. 운영자 계정은 서버의 명령(`app.cli`)으로만 지정합니다.

`POST /api/login/code` `{"email"}` — 항상 `202 {}`. 등록 여부를 알려주지 않습니다. 이메일당 60초에 한 번·시간당 5번, IP당 시간당 30번을 넘으면 `429 too_many_requests`(등록 여부와 무관). 메일 코드는 6자리, 10분, 1회용이고 새 코드를 만들면 이전 메일 코드는 못 씁니다. 메일 발송기는 아직 없습니다.

`POST /api/login`

```json
{"email": "…", "code": "123456", "deviceId": "uuid", "totp": "123456", "wipedSessionIds": []}
```

- `code`는 메일 코드(6자리) 또는 운영자 발급 코드(8자리). 같은 입력창이며 6자리나 8자리를 받습니다. `deviceId`는 이 휴대폰에서 계속 같은 값이며, 서버는 이 값으로 아직 따르지 않은 삭제 지시를 찾습니다. 답 전송의 `deviceId`(IndexedDB를 지우면 새로 만듦)와 달라도 됩니다. `totp`는 관리자·운영자만, `wipedSessionIds`는 삭제 지시를 따른 뒤에만 보냅니다.
- `200`: `{"userId", "email", "name", "role": "evaluator|admin|operator", "active", "sessionId", "expiresAt"}`와 세션 쿠키(`__Host-ktx_session`; HttpOnly, Secure, SameSite=Strict). 토큰은 본문에 없고 앱이 읽거나 저장하지 않습니다.
- `401 invalid_code`(틀림·만료·사용함·5번 초과·미등록을 구분하지 않음), `429 too_many_attempts`.
- 실패는 코드 종류마다 따로 셉니다. 메일 코드: 이메일당 하루 20번, IP당 시간당 50번, 코드당 5번. 운영자 코드: IP당 시간당 50번만(이메일별·코드별 한도가 없어 남이 틀려도 막히지 않습니다). 운영자 코드를 맞힌 뒤의 TOTP 실패는 그 코드에 5번까지입니다.
- 관리자·운영자: 코드가 맞으면 `401 totp_required`(같은 코드에 `totp`를 더해 다시 보냄), `401 invalid_totp`, `403 totp_not_enrolled`(서버에서 `app.cli totp` 필요).
- **다른 `userId`의 휴대폰 내용을 새 로그인으로 보내지 마세요.** 만료 후 다른 사람이 로그인하면 `userId`가 다릅니다.

`GET /api/session` — 로그인 응답과 같은 본문. 앱을 열거나 다시 연결할 때 먼저 부르세요.
`POST /api/session/logout` — `204`. 이 기기의 세션을 끝냅니다. 만료된 세션도 됩니다. 휴대폰 내용 삭제(§3 확인창)는 앱이 합니다.

수명: 평가자는 마지막 사용 후 90일. 관리자·운영자는 마지막 사용 후 12시간, 로그인 후 최대 7일.

### 삭제 지시와 그 밖의 401

**휴대폰 내용을 지우는 조건은 하나입니다: 상태 `401`이고 `detail.code`가 `session_revoked_wipe`.** 어떤 API에서든 올 수 있습니다.

```json
{"detail": {"code": "session_revoked_wipe", "userId": "uuid", "sessionId": "uuid"}}
```

| code (401) | 뜻 | 휴대폰 |
|---|---|---|
| `session_revoked_wipe` | 운영자의 원격 로그아웃 | `userId`의 내용을 보내지 않은 것까지 삭제 |
| `session_expired` | 기간 만료 | **지우지 않음.** 다시 로그인 |
| `session_invalid` | 로그아웃·대체·역할 변경·TOTP 재등록·모르는 토큰 | **지우지 않음.** 다시 로그인 |
| `login_required` | 쿠키 없음 | **지우지 않음** |
| `account_inactive` | 비활성 계정(유예 지남) | **지우지 않음** |

그 밖의 상태·코드, 5xx, 연결 실패, 본문을 읽을 수 없는 응답에서도 **절대 지우지 않습니다.**

- 원격 로그아웃한 세션의 요청은 **전부 거절되고 아무것도 저장되지 않습니다**(답·사진·삭제·제출). 휴대폰에만 있던 내용은 삭제와 함께 사라집니다. 로그아웃 처리가 끝난 뒤에는 처리 중이던 요청도 저장되지 않습니다. 그 전에 서버가 받은 것은 남습니다.
- 지운 뒤 `POST /api/session/wiped` `{"sessionId"}` — `204`. 알리기 전까지 같은 응답이 계속 옵니다(응답을 잃어도 다시 지시됨). 다시 지워도 안전해야 합니다. `409 not_revoked`.
- 쿠키를 잃었거나 알리지 못한 기기는 `POST /api/login`이 코드 확인 뒤 `session_revoked_wipe`를 줍니다(코드는 소모되지 않음). 지운 뒤 `wipedSessionIds`에 `sessionId`를 넣어 같은 코드로 다시 보냅니다. 여러 건이면 누적합니다.
- 오프라인인 휴대폰에는 연결될 때까지 내용이 남습니다.

## 계정 (관리자·운영자)

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/users` | 관리자·운영자 | `{"users": [{id, name, email, role, active}]}` |
| `POST /api/users` `{"users": [{name, email, role?}]}` | 운영자 | 1~200명, `role`은 `evaluator`(기본)·`admin`. 전부 등록(`201`)하거나 하나도 안 함. `409 email_taken`(`emails`), `422 duplicate_item`. 확인 화면은 앱에서 만듭니다 |
| `PATCH /api/users/{id}` `{name?, role?, active?}` | 운영자 | 역할을 바꾸면 그 계정은 다시 로그인(삭제 지시 아님). 운영자 계정은 `403 operator_is_server_managed` |
| `POST /api/users/{id}/login-code` | 운영자 | `201 {"code", "expiresAt"}`. 8자리, 1회용, 10분. 운영자 계정 대상은 `403`, 비활성은 `409 user_inactive` |
| `GET /api/users/{id}/sessions` | 운영자 | `{"sessions": [{id, deviceId, userAgent, state, createdAt, lastUsedAt}]}`. `state`: `active`·`expired`·`wipe_pending`·`wiped`. 직접 로그아웃한 세션은 없음 |
| `POST /api/users/{id}/sessions/{sessionId}/revoke` | 운영자 | 원격 로그아웃(삭제 지시). 되돌릴 수 없음. 만료된 세션에도 됨. 그 계정의 안 쓴 접속 코드도 무효. `404 unknown_session`, `409 session_already_ended` |

## 기수

상태 `preparing` → `running` → `ended`. 응답의 기수는 `{id, name, status, forced, endedAt, survey}`(`survey`는 [설문 편집·배포](#설문-편집배포-관리자운영자)).

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/cohorts` | 로그인 | 관리자·운영자는 전체, 평가자는 자기 기수 |
| `POST /api/cohorts` `{"name"}` | 관리자·운영자 | `201` |
| `GET /api/cohorts/{id}` | 관리자·운영자 | 기수와 `members: [{id, name, email, active}]` |
| `POST /api/cohorts/{id}/members` `{"userIds"}` | 관리자·운영자 | `204`. 활성 평가자만(`422 not_an_evaluator`, `409 user_inactive`) |
| `DELETE /api/cohorts/{id}/members/{userId}` | 관리자·운영자 | `204`. 미해결 건이 있는 사람은 운영자만 |
| `POST /api/cohorts/{id}/start` | 관리자·운영자 | |
| `GET /api/cohorts/{id}/unresolved` | 관리자·운영자 | `{"members": [{userId, name, hasDraft, submitted, lastSeenAt}]}`. 초안은 존재만 알립니다 |
| `POST /api/cohorts/{id}/end` `{"force": false}` | 관리자·운영자, `force`는 운영자 | 미해결이 있으면 `409 unresolved_evaluations`(`members`). 종료하면 다른 진행 중(준비·운영) 기수가 없는 평가자를 비활성화합니다. `409 cohort_not_running` |

- 평가를 처음 받을 때(그때 없었으면 제출할 때) 평가자의 **운영 중 기수가 하나뿐이면** 그 기수에 연결합니다. 없거나 여럿이면 비워 두고 관리자가 정합니다(아래 확정·불인정). 늦게 온 것일 수 있어도 비워 둡니다: 평가자의 종료한 기수 중 평가를 만든 뒤(기기 시각과 서버 도착 시각 중 이른 쪽)에 끝났거나 끝난 지 14일이 안 된 것이 있는 경우.
- 미해결: 그 기수에 연결된 구성원의 평가 중 삭제하지 않았고 확정·불인정하지 않은 것. 기수가 비어 있는 평가는 기수를 만든 뒤 도착했으면 걸치는 모든 기수에서 셉니다.
- 비활성화된 평가자는 새로 로그인할 수 없지만, 기존 세션으로 **14일 동안** 비활성화 전에 써 둔 것을 보낼 수 있습니다. 그 뒤에는 `401 account_inactive`.
  - 서버는 한 번도 받지 않은 내용을 알 수 없으므로 **기기 시각**으로 가릅니다(1시간 여유): 새 평가의 `createdAt`, 값이 바뀌는 답의 `updatedAt`, 새 사진의 `addedAt`이 비활성화보다 뒤면 `409 account_inactive_new_content`. 휴대폰 내용은 지우지 마세요. 운영자가 계정을 다시 활성화하면 보낼 수 있습니다.
  - 이미 받은 것의 재전송, 기존 평가의 갱신, 제출, 삭제는 막지 않습니다.

## 확정·불인정 (관리자·운영자)

개발 모드에는 없습니다. **한 번이라도 제출한** 삭제하지 않은 평가만 보이며(그 밖에는 `404 unknown_evaluation`), 내용은 지금 답이 아니라 제출본에서 읽습니다.

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/review/evaluations` | 관리자·운영자 | `{"evaluations": [{id, ownerId, ownerName, cohortId, status, submissionId, firstReceivedAt, latestReceivedAt, late, editedLate, inspectedAt, inspector, from, to, route, trainType, trainNumber}]}`. 필터(모두 선택): `cohortId`, `ownerId`, `route`, `from`·`to`(탑승일 `YYYY-MM-DD`, 양끝 포함), `status`(`submitted`·`confirmed`·`rejected`) |
| `GET /api/review/evaluations/{id}` | 관리자·운영자 | 위 항목 + `surveyId`, `surveyVersion`, `submissions`, `history: [{action, submissionId, reasonCode, reason, actor, at}]` |
| `GET /api/review/evaluations/{id}/photos/{photoId}/content` | 관리자·운영자 | 제출본에 든 사진 |
| `POST …/{id}/confirm` `{"submissionId"}` | 관리자·운영자 | |
| `POST …/{id}/reject` `{"submissionId", "reasonCode", "reason"}` | 관리자·운영자 | `reasonCode`: `no_receipt`·`late`·`duplicate_ticket`·`missing_items`·`other`. `reason`은 필수(공백만이면 `422`, 2000자 이하) |
| `POST …/{id}/undo` `{"submissionId", "reason"}` | **운영자** | 확정·불인정 해제. 사유 필수 |
| `PUT …/{id}/cohort` `{"cohortId"}` | 관리자·운영자, 이미 정한 것을 옮기면 운영자 | 평가자가 구성원인 기수. 종료한 기수로, 또는 종료한 기수에서 옮기는 것은 운영자만(`409 cohort_ended`). `422 not_a_member`, `404 unknown_cohort` |

- `submissionId`는 판정하는 제출본입니다. 그사이 새 제출본이 왔으면 `409 submission_outdated`. 이미 다른 판정이 있으면 `409 already_reviewed`. 해제할 판정이 없으면 `409 not_reviewed`. 같은 요청의 재전송은 `200`입니다. 응답은 위 상세와 같습니다.
- 판정·해제·기수 지정은 감사 기록에 남습니다.
- 등록 기한: 평가일(`inspectedAt`의 날짜, 보여주는 제출본 기준)에서 `KTX_SUBMIT_DAYS`일(**기본 5**, 일수는 운영 측 확인 전)째 되는 날 끝(Asia/Seoul)까지입니다. 늦게 도착해도 받습니다. `late`(기한 초과)는 **최초** 제출의 서버 도착이, `editedLate`(기한 후 수정)는 최초 제출 뒤에 도착한 **마지막** 제출이 기한을 넘긴 것입니다. 저장하지 않고 읽을 때 계산하므로 설정을 바꾸면 지난 평가의 표시도 바뀝니다. 평가일을 읽지 못하면 둘 다 `false`입니다. 사진 첨부 기한은 따로 두지 않습니다.
- **판정한 평가는 바꿀 수 없습니다.** 새 답·사진, 사진 삭제, 새 제출, 평가 삭제는 `409 evaluation_reviewed`입니다. 이미 받은 것의 재전송은 전과 같이 성공합니다. 평가 `PUT`은 `200`이지만 바꾸지 않습니다. 휴대폰 내용은 지우지 마세요.
- 평가자의 `GET /api/evaluations/{id}`에는 `review: null | {status, submissionId, reasonCode, reason, at}`가 있습니다.

## 내보내기 (관리자·운영자)

`GET /api/review/export` — 위 목록과 같은 필터, 평가당 한 행의 `.xlsx`(판정한 제출본, 없으면 최신 제출본). `기한 초과`·`기한 후 수정` 열은 해당하면 `예`, 아니면 빈 칸입니다. 선택 문항은 알아볼 수 있는 선택지와 비어 있지 않은 기타 글을 적습니다. 최신 배포본에서 민감한 문항은 이전 버전의 답도 `includeCrew=true`일 때만 넣습니다(최신본에서 지운 문항은 각 버전의 표시를 따름). 열은 평가마다 자기 설문 버전의 정의에서 만들고 `설문 버전` 열이 있습니다. 그 버전에 없는 문항은 빈 칸이며, 단계 이름이나 문항 문구를 고치면 열이 나뉩니다. 이메일은 넣지 않습니다. 승무원 성명·인상착의(문항 ID가 `crew-`로 시작하거나 정의에 `sensitive: true`)는 `includeCrew=true`일 때만 넣습니다. 자유 글에 적힌 이름은 거르지 못합니다. `=`, `+`, `-`, `@`로 시작하는 글자는 앞에 `'`를 붙입니다(수식 주입 방지). 한 칸은 32767자에서 잘립니다. 내보낼 때마다 필터와 건수를 감사 기록에 남깁니다.

## 대시보드 (관리자·운영자)

`GET /api/review/dashboard?cohortId=`(없으면 전체 기수). 개발 모드에는 없습니다. 지표는 임시이며 `app/dashboard.py`의 `TILES`·`CHARTS` 함수를 고쳐 바꿉니다(화면은 그대로).

```json
{"summary": "…", "rules": ["세는 법…"],
 "tiles": [{"id": "total", "label": "제출된 평가", "value": "3건"}],
 "charts": [{"type": "bars", "id": "routes", "title": "…", "note": "…", "unit": "점", "valueLabel": "평균", "max": 5,
             "rows": [{"label": "경부선 (2건)", "value": 3.5, "text": "3.50"}]},
            {"type": "distribution", "id": "stages", "title": "…", "note": "…", "scale": ["매우미흡", "…"],
             "rows": [{"label": "운행 중", "counts": [0, 1, 0, 0, 1], "na": 1}]}],
 "pending": {"count": 1, "rows": [평가 목록의 항목]}}
```

세는 법(화면에도 `rules`로 보임):

- 한 번이라도 제출한 삭제하지 않은 평가만 셉니다. 내용은 판정한 제출본, 없으면 최신 제출본입니다.
- 점수는 `rating` 문항과 평가 묶음 항목(1~5점). `scale`·선택 문항은 넣지 않습니다.
- 검토 대기의 점수는 넣고 불인정의 점수는 뺍니다. 건수(타일·월별·평가자별)에는 불인정도 들어갑니다.
- 점검불가와 빈 답은 분모에서 뺍니다. 평균은 답 하나하나의 평균입니다.
- 설문 버전이 달라도 같은 설문의 같은 문항 ID는 합치고 이름은 가장 새 버전을 씁니다.
- `cohortId`를 주면 그 기수에 연결된 평가만 셉니다(미지정은 전체에만).
- `pending.rows`는 검토 대기 중 먼저 제출한 5건입니다.

## 공지

공지·문의의 시각(`createdAt`, `lastMessageAt`, `readAt`)은 **서버 시각**(ms)입니다. 로그인 모드에만 있습니다.

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/notices` | 로그인 | 발행 시각이 새 것부터 `{"notices": [{id, title, body, important, createdAt, readAt, revision, confirmRevision, editedAt}]}`. `createdAt`은 발행 시각, `readAt`은 내가 확인한 시각(안 했으면 `null`), `editedAt`은 발행한 뒤에 고친 시각(안 고쳤으면 `null`). 평가자에게는 발행 시각이 지난 것만. 관리자·운영자에게는 예약한 것도 주고 `scheduled`, `readCount`, `audienceCount`(활성 평가자 기준)를 더함. 지운 것은 누구에게도 없음 |
| `PUT /api/notices/{id}` `{"title", "body", "important", "publishAt"?}` | 관리자·운영자 | `id`는 기기가 만든 UUID. `publishAt`(ms)이 없거나 지난 시각이면 바로 발행. `201`, 처음과 같은 내용의 재전송은 `200`(그 뒤에 고쳤어도), 다르면 `409 notice_mismatch`, 지웠으면 `410 notice_deleted` |
| `PUT /api/notices/{id}/edits/{editId}` `{"title", "body", "important", "publishAt"?, "reconfirm"?, "baseRevision"}` | 관리자·운영자 | `editId`는 기기가 만든 UUID. `204`. 받은 `editId`의 재전송은 아무것도 바꾸지 않고 `204`. `baseRevision`이 지금 `revision`과 다르면 `409 notice_changed`. 예약 중이면 `publishAt`으로 다시 정하고(없으면 바로 발행), 발행한 뒤 앞으로의 시각을 주면 `409 notice_published`. `reconfirm`은 발행한 공지의 확인 기록을 지움. 지웠으면 `410 notice_deleted` |
| `DELETE /api/notices/{id}` | 관리자·운영자 | `204`(다시 보내도). 예약 취소도 이것. 제목·본문·확인 기록을 지우고 누가·언제 지웠는지만 남김. `404 unknown_notice` |
| `PUT /api/notices/{id}/read` `{"revision"}`(선택) | 로그인 | `204`. "확인했습니다". 다시 보내도 처음 시각 유지. `revision`은 본 판이며, `confirmRevision`보다 앞이면 세지 않고 `204`. 지웠거나 평가자에게 아직 발행 전이면 `404 unknown_notice` |
| `GET /api/notices/{id}/reads` | 관리자·운영자 | `{"users": [{userId, name, readAt}]}` 활성 평가자 전원. 지웠으면 `404 unknown_notice` |

`title`은 한 줄 200자(줄바꿈 문자 U+0085·U+2028·U+2029 불가), `body`는 10000자 이하(공백·폭 없는 문자만은 불가). 공지는 모든 계정에 보입니다(기수별 대상 없음).

## 문의

평가자 한 사람과 관리자·운영자 사이의 대화이며 **익명이 아닙니다**. 평가자는 자기 것만 보고 씁니다(남의 것은 `404 unknown_inquiry`). 관리자·운영자는 전부 봅니다.

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/inquiries` | 로그인 | 최근에 글이 온 것부터 `{"inquiries": [{id, title, createdAt, lastMessageAt, awaiting}]}`. `awaiting`은 답할 차례(`staff`·`evaluator`). 관리자·운영자에게는 `evaluatorId`, `evaluatorName`을 더함 |
| `GET /api/inquiries/{id}` | 로그인 | 위 항목 + `messages: [{id, from, mine, body, createdAt}]`(서버에 도착한 순서). `from`은 `evaluator`·`staff`. `authorName`은 관리자·운영자에게만 |
| `PUT /api/inquiries/{id}` `{"title", "message": {"id", "body", "createdAt"}, "evaluatorId"?}` | 로그인 | 스레드와 첫 글. 두 `id`는 기기가 만든 UUID. 관리자·운영자는 `evaluatorId` 필수(`422 evaluator_required`, `422 not_an_evaluator`, `409 user_inactive`), 평가자가 보내면 `403` |
| `PUT /api/inquiries/{id}/messages/{messageId}` `{"body", "createdAt"}` | 로그인 | 답장 |

- 두 `PUT`은 `201`(새로 저장), 그대로 재전송하면 `200`이며 응답은 `GET /api/inquiries/{id}`와 같습니다. 같은 ID에 다른 내용은 `409 inquiry_mismatch`·`message_mismatch`. 답장은 스레드를 서버가 받은 뒤에 보냅니다.
- 여기의 `createdAt`(요청)은 기기 시각이며, 비활성 계정이 비활성화 뒤에 쓴 글을 거절하는 데만 씁니다(`409 account_inactive_new_content`).
- `title`은 한 줄 200자(줄바꿈 문자 불가), `body`는 4000자 이하(공백·폭 없는 문자만은 불가). 글은 고치거나 지울 수 없습니다.
- 휴대폰의 보내지 않은 글은 로그아웃·원격 로그아웃 때 지웁니다(위 [삭제 지시](#삭제-지시와-그-밖의-401)). 원격 로그아웃한 세션의 요청은 저장되지 않습니다.

## 푸시 알림

웹 푸시. 받는 사람은 **활성 평가자**뿐이며 로그인 모드에만 있습니다. 앱 안 표시가 기준이고 푸시는 전달을 보장하지 않습니다(실패해도 다시 보내지 않음).

| 요청 | 권한 | 내용 |
|---|---|---|
| `GET /api/push` | 로그인 | `{"publicKey", "subscribed"}`. `publicKey`는 VAPID 공개 키(`null`이면 서버가 푸시를 보내지 않음), `subscribed`는 이 세션의 구독이 있는지 |
| `PUT /api/push/subscription` `{"endpoint", "keys": {"p256dh", "auth"}}` | 평가자 | `204`. 세션마다 하나. 같은 `endpoint`가 다른 세션에 있으면 옮김. `endpoint`는 알려진 푸시 서비스(Google·Mozilla·Apple·Windows)의 `https`만(`422`) |
| `DELETE /api/push/subscription` | 로그인 | `204` |
| `GET /api/push/missing` | 관리자·운영자 | `{"users": [{userId, name}]}` 푸시를 받을 수 없는 활성 평가자 |
| `POST /api/push/due` | `Authorization: Bearer <KTX_PUSH_CRON_TOKEN>` | 발행 시각이 된 예약 공지를 알림. `{"notices": n, "surveys": m}`. 예약해 열린 일반 설문도 알림. 여러 번 불러도 하나마다 한 번. 쓰기 요청이므로 `X-KTX-Request: 1`도 필요. 토큰을 설정하지 않으면 `404` |

푸시에 담는 것은 `{"kind": "notice|inquiry|survey", "id"?}`뿐입니다. `survey`에 `id`가 있으면 일반 설문입니다. 제목·본문·이름은 넣지 않고 문구는 앱에 있습니다.

| 알림 | 때 | 받는 사람 |
|---|---|---|
| `notice` | 공지 발행(예약은 `POST /api/push/due`가 불린 때). 수정·`reconfirm`은 알리지 않음. 발행 시각에서 하루 넘게 지난 것은 알리지 않음 | 모든 평가자 |
| `inquiry` | 관리자·운영자가 새 글(답장, 먼저 묻기)을 씀 | 그 평가자 |
| `survey`(`id` 있음) | 일반 설문이 열림(배포 또는 예약한 시작 시각. 시작에서 하루 넘게 지났거나 마감했으면 알리지 않음) | 대상 평가자 |
| `survey` | 설문이 지정된 기수를 시작하거나, 운영 중 기수의 설문을 **다른 설문**으로 바꿈(같은 설문의 새 버전은 알리지 않음) | 그 기수의 평가자 |

구독은 로그아웃, 원격 로그아웃, 비활성화(기수 종료 포함), 역할 변경, 같은 휴대폰의 새 로그인, 푸시 서비스의 `404`·`410`에서 지웁니다. 세션이 만료되면 보내지 않습니다.

## 일반 설문

관리자·운영자가 만들고 평가자가 **한 번** 답합니다. 로그인 모드에만 있습니다. 모니터링 설문(`/api/surveys`)과는 별개입니다. 시각은 서버의 ms.

### 정의

`{"title", "description"?, "stages": [{"id", "name", "when": "always", "questions": […]}]}`. 문항 형식과 답 `value`의 모양은 [설문 정의 형식](#설문-정의-형식)과 같되, 단계는 1~20개로 자유이고 `photo`·`ticket` 문항은 없습니다. 답은 `{questionId: value}`(평가 묶음은 항목 ID마다)입니다.

### 관리 (관리자·운영자)

| 요청 | 내용 |
|---|---|
| `PUT /api/general-surveys/{id}` `{"baseRev", "draft", "anonymous", "cohortIds"?, "opensAt"?, "closesAt"?}` | `id`는 기기가 만든 UUID. 새로 만들 때 `baseRev: 0`(`201`). 같은 내용의 재전송 `200`. `409 draft_outdated`(`rev`), `422 invalid_definition`·`unknown_cohort`. 배포 뒤에 다른 내용은 `409 survey_published`. `cohortIds`가 없으면 활성 평가자 모두 |
| `POST …/{id}/publish` `{"rev"}` | 배포. 정의·익명 여부·대상·기간이 굳습니다(고치려면 새 설문). `422 not_publishable`(`errors`, 문항이 없으면 `no_questions`)·`invalid_period`, `409 cohort_ended`. 익명은 대상이 5명 미만이면 `422 audience_too_small` |
| `POST …/{id}/close` | 지금 마감. **다시 열거나 마감을 늘릴 수 없습니다.** `409 survey_not_published` |
| `GET /api/general-surveys`, `GET …/{id}` | `{id, title, anonymous, opensAt, closesAt, closed, rev, publishedAt, cohortIds, responses, invited}` (+ 하나를 읽으면 `draft`). `invited`는 지금 대상인 활성 평가자(기명은 이미 답한 사람도 더함. 익명은 누가 답했는지에 따라 달라지지 않게 더하지 않아 `responses`보다 작을 수 있음) |
| `GET …/{id}/results` | 위 항목 + `hidden`. `null`이면 `questions: [{stageId, questionId, type, label, answered, counts, values}]`. `counts`는 선택지 ID·척도 값·평가 점수(`notApplicable`)별 건수, `values`는 글자·수·날짜와 기타 글·점검불가 사유(값 순서). 기명은 `responders: [{userId, name, submittedAt, answers}]`도. `hidden`이 `not_published`·`open`·`too_few`면 내용이 없습니다. 필터는 없습니다 |
| `GET …/{id}/export?includeSensitive=` | `.xlsx`. 기명은 사람당 한 행(이름, 이메일 없음), 익명은 `단계·문항·답·건수`만(사람별 행 없음). `sensitive` 문항은 `includeSensitive=true`일 때만. 수식 주입 방지는 평가 내보내기와 같습니다. 열 수 없으면 `409 results_…`. 감사 기록을 남깁니다 |

기명 설문의 결과는 진행 중에도 볼 수 있습니다.

### 답하기 (평가자)

대상이 아니거나 아직 열리지 않은 설문은 `404 unknown_survey`입니다. 대상은 요청할 때의 기수 구성원입니다.

| 요청 | 내용 |
|---|---|
| `GET /api/general-surveys` | 열린 것(마감한 것 포함) `{id, title, anonymous, opensAt, closesAt, closed, answered}` |
| `GET …/{id}` | 위 항목 + `definition`. 기명은 `response: {answers, submittedAt} \| null`, `draftAnswers: {answers, rev} \| null` |
| `PUT …/{id}/draft-answers` `{"baseRev", "answers", "writtenAt"}` | **기명만**(익명은 `409 anonymous_no_draft`, 초안은 휴대폰에만 둡니다). `{"rev"}`. 검사하지 않고 관리자에게 보이지 않습니다. `409 draft_outdated`(`rev`; `GET`으로 받아 맞춘 뒤 다시) |
| `PUT …/{id}/response` `{"answers", "writtenAt"}` | `201 {"answered": true}`. **이미 답했으면 `200`이며 아무것도 바꾸지 않습니다**(그만 보내고 '제출함'으로 표시). 기명에서 내용이 다르면 `409 response_mismatch`. 익명은 내용을 견줄 수 없습니다. `409 survey_closed`, `422 missing_required`(`items`)·`unknown_question`. 제출 뒤에는 고칠 수 없습니다 |

`writtenAt`은 기기 시각이며 [비활성 계정](#기수)을 가르는 데만 쓰고 저장하지 않습니다. 원격 로그아웃한 세션의 요청은 저장되지 않습니다. 모르는 필드는 답에서 버립니다.

### 익명 설문

**지키는 것**

- 저장하는 것은 설문마다 한 행뿐입니다: 답한 계정의 목록(두 번 답하지 않게, ID 순)과 문항별 답의 목록(값 순). 사람별 행, 응답 ID, 시각, IP, 세션 ID, 기기 ID가 없어 답과 계정을 잇거나 한 사람의 답끼리 이을 수 없습니다.
- 관리자에게는 누가 답했는지도 보여주지 않고 건수만 줍니다. 결과는 마감 뒤, 5건 이상일 때만, 필터 없이 엽니다. 마감한 설문은 다시 열지 않아 전후를 비교할 수 없습니다.
- 감사 기록과 앱 로그에 응답을 남기지 않습니다(DB 오류 기록에도 값이 남지 않게 함).

**지키지 못하는 것** (화면 문구는 "관리자에게 이름이 표시되지 않습니다"를 넘지 마세요)

- 서버를 운영·수정할 수 있는 사람: 요청 하나에 계정과 답이 함께 오므로, 코드를 바꾸거나 요청 본문을 기록하면 알 수 있습니다.
- DB 관리자·백업: 쓰기 전후의 행(WAL, 시점 복구, 정리 전의 옛 행)을 비교하면 누가 무엇을 더했는지 알 수 있습니다. PostgreSQL에서 SQL 값을 기록하는 설정(`log_statement`, `log_min_error_statement` 등)을 켜면 기록에도 남습니다.
- 접속 기록: 서버·Cloud Run 요청 로그에 IP와 시각, 설문 경로가 남아 **언제 냈는지**는 알 수 있습니다(답은 아님). 로그인 세션의 마지막 사용 시각도 갱신됩니다.
- 시각 맞춰 보기: 진행 중의 응답 건수(`responses`)를 지켜보면서, 운영자가 보는 세션의 `lastUsedAt`이나 관리자도 보는 기수 미해결 목록의 `lastSeenAt`(5분 넘게 지나야 갱신)과 맞춰 보면 누가 답했는지 추측할 수 있습니다. 내용은 마감 뒤에 섞여 열리지만, 응답이 적거나 답이 한쪽이면 드러날 수 있습니다.
- 내용: 자유 글의 말투·사실, 모두가 같은 답을 한 경우, 대상이 아주 적은 경우. 관리자·운영자가 대상 계정으로 직접 답을 채우면 남은 사람의 답이 드러납니다.

## 아직 없음

마감 임박 알림, 메일 발송, 보충 정보와 대화, 기수 종료 후 도착분 보류.
