# 동기화·제출 API 계약 (0.1)

**개발 전용: 인증 없음.** 모든 요청은 하나의 고정된 소유자(`INSECURE-DEV-CLIENT`)로 처리하고, 응답에 `X-Insecure-Dev-Auth: 1`이 붙습니다. 4단계에서 로그인이 들어오면 `401`이 추가됩니다. 클라이언트는 아직 토큰이나 쿠키를 보내지 않습니다.

- 경로는 `/api`로 시작합니다. 서버는 `Host`가 `localhost`/`127.0.0.1`이고 loopback에서 온 요청만 받습니다. CORS 헤더는 없으므로 같은 출처(개발 서버의 `/api` 프록시)로 부르세요.
- 이름은 `web/src/lib/storage/db.ts`와 같습니다. 시각(`createdAt`, `updatedAt`, `addedAt`)은 기기의 epoch ms 정수입니다.
- ID: 평가·사진·기기는 UUID(`crypto.randomUUID()`). 설문·단계·문항 ID는 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.
- 알 수 없는 필드는 `422`입니다(설문 정의 제외).
- **모든 `PUT`과 `DELETE`는 그대로 다시 보내도 안전합니다.** `2xx`를 받기 전에는 휴대폰에서 지우지 마세요.

## 보내는 순서

설문 정의 → 평가 → 답·사진 → 제출. 사진은 답과 따로 보내고 실패한 것만 다시 보냅니다.

## 설문 정의

`PUT /api/surveys/{id}/versions/{version}` — 본문은 `schema.ts`의 `Survey`. `201` 새로 저장, `200` 같은 내용. 내용이 다르면 `409 survey_immutable`(버전을 올려야 합니다). 최대 512KB.
`GET` 같은 경로 — 정의 또는 `404 unknown_survey`.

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

앱(`web/src/lib/sync/pull.ts`)은 열 때, 돌아올 때, 연결될 때, "지금 보내기"에서 보내기 전에 `GET /api/evaluations`, 평가별 `GET`과 `GET …/submissions`로 비교합니다.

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

본문은 파일 바이트 그대로(multipart 아님), `Content-Type`은 `image/jpeg|png|webp|heic|heif`(HEIC·HEIF의 `ftyp` 주 브랜드는 `heic`, `heix`, `hevc`, `heim`, `mif1`, `msf1`). 최대 10MB, 평가당 50장(넘으면 `409 too_many_photos`). `201` 새로 저장, `200` 재전송. 응답은 위 `photos` 항목입니다. 같은 `photoId`로 내용·위치가 다르면 `409 photo_mismatch`, 삭제한 ID면 `410 photo_deleted`. `stageId`가 없는 옛 로컬 기록은 `stageFor()`로 정해서 보내세요. `name`은 255자 이하, 제어 문자 불가. 서버는 EXIF(위치정보)를 지우지 않습니다. 앱은 사진을 JPEG로 새로 만들어(긴 변 2000px, 가로는 720px 밑으로 줄이지 않음) 위치정보를 없앤 뒤에만 보냅니다.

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
- 필수 문항이 채워졌는지는 아직 서버에서 검사하지 않습니다.
- 제출본에 든 사진의 파일은 사진을 지워도 남습니다.

`GET /api/evaluations/{id}/submissions` — `{"firstReceivedAt", "latestReceivedAt", "submissions": [{"id", "receivedAt", "submittedAt", "answers": [{stageId, questionId, value, serverRev}], "photos": […]}]}`

## 오류

`{"detail": {"code": "…"}}`. `422 invalid_request`에는 `fields: [{"loc", "type"}]`가 붙고, 보낸 값은 돌려주지 않습니다.

| 상태 | code | 클라이언트 |
|---|---|---|
| 404 | `unknown_evaluation` | 평가를 먼저 `PUT` |
| 410 | `evaluation_deleted`, `photo_deleted` | 그만 보냄. **미전송 내용은 휴대폰에서 지우지 말고 이용자에게 알림** |
| 409 / 422 | `survey_immutable`, `survey_mismatch`, `local_rev_reused`, `photo_mismatch`, `too_many_photos`, `unknown_survey`, `revision_mismatch`, `missing_photo`, `submission_mismatch`, `invalid_request` 등 | 같은 요청의 재시도로 해결되지 않음. 내용은 휴대폰에 보존. 답 묶음은 나눠서 다시 보냄 |
| 413 / 415 | `too_large`, `unsupported_type` | 위와 같음 |
| 5xx, 연결 실패 | | 나중에 같은 요청 |

## 아직 없음

로그인, 기수, 확정·불인정, 기한 표시, 기수 종료 후 보류.
