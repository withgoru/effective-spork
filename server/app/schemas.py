"""요청·응답 모양. 필드 이름은 web/src/lib/storage/db.ts와 같다."""

import json
import re
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

MAX_VALUE_BYTES = 64 * 1024

Slug = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
Millis = Annotated[int, Field(ge=0, lt=10**14, strict=True)]
Version = Annotated[int, Field(ge=1, le=2**31 - 1, strict=True)]


def _number(text: str) -> int | float:
    d = Decimal(text)
    return int(d) if d == d.to_integral_value() else float(text)


def canonical(value: Any) -> str:
    """JSON 값 비교용. Python의 ==는 true와 1을 같다고 하므로 쓰지 않는다.

    정수인 수는 표기와 무관하게 같게 만든다. JSONB는 1e+21로 보낸 값을 1000000000000000000000으로 돌려준다.
    """
    text = json.dumps(value, ensure_ascii=False, allow_nan=False)
    return json.dumps(json.loads(text, parse_float=_number), sort_keys=True, ensure_ascii=False, separators=(",", ":"))


class TooLarge(ValueError):
    pass


def storable(value: Any, limit: int = MAX_VALUE_BYTES) -> Any:
    """PostgreSQL JSONB에 넣을 수 있고 크기가 제한 안인 값."""
    try:
        text = canonical(value)
        size = len(text.encode())  # 짝 없는 서로게이트는 여기서 실패한다
    except (ValueError, RecursionError) as e:
        raise ValueError("not a storable JSON value") from e
    if size > limit:
        raise TooLarge(f"value is larger than {limit} bytes")
    if re.search(r"(?<!\\)(?:\\\\)*\\u0000", text):
        raise ValueError("NUL characters are not allowed")
    return value


JsonValue = Annotated[Any, AfterValidator(storable)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Question(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: Slug
    type: Literal["rating", "short", "long", "photo", "ticket"]
    label: Annotated[str, Field(max_length=500)]
    required: bool


class Stage(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: Slug
    name: Annotated[str, Field(max_length=200)]
    questions: Annotated[list[Question], Field(max_length=200)]


class SurveyDefinition(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: Slug
    version: Version
    title: Annotated[str, Field(max_length=200)]
    stages: Annotated[list[Stage], Field(min_length=1, max_length=50)]


class EvaluationIn(Strict):
    surveyId: Slug
    surveyVersion: Version
    createdAt: Millis
    updatedAt: Millis
    lastStage: Slug | None = None
    lastQuestion: Slug | None = None


class AnswerIn(Strict):
    stageId: Slug
    questionId: Slug
    value: JsonValue
    localRev: Annotated[int, Field(ge=1, le=2**31 - 1, strict=True)]
    baseServerRev: Annotated[int, Field(ge=0, le=2**31 - 1, strict=True)]
    updatedAt: Millis


class AnswersIn(Strict):
    deviceId: UUID
    answers: Annotated[list[AnswerIn], Field(min_length=1, max_length=200)]


class SubmittedAnswer(Strict):
    """기기가 서버에 있다고 확인받은 답. localRev는 그 값을 보낸 쓰기다."""

    stageId: Slug
    questionId: Slug
    serverRev: Annotated[int, Field(ge=1, le=2**31 - 1, strict=True)]
    localRev: Annotated[int, Field(ge=1, le=2**31 - 1, strict=True)]


class SubmissionIn(Strict):
    deviceId: UUID
    submittedAt: Millis
    answers: Annotated[list[SubmittedAnswer], Field(max_length=1000)]
    photos: Annotated[list[UUID], Field(max_length=50)]


class Displaced(BaseModel):
    serverRev: int
    value: Any


class AnswerResult(BaseModel):
    stageId: str
    questionId: str
    localRev: int
    serverRev: int
    status: Literal["applied", "unchanged", "superseded"]
    displaced: Displaced | None


class AnswersOut(BaseModel):
    results: list[AnswerResult]


class EvaluationOut(BaseModel):
    id: UUID
    surveyId: str
    surveyVersion: int
    createdAt: int
    updatedAt: int
    lastStage: str | None
    lastQuestion: str | None


class AnswerOut(BaseModel):
    stageId: str
    questionId: str
    value: Any
    serverRev: int
    updatedAt: int


class PhotoOut(BaseModel):
    id: UUID
    stageId: str
    questionId: str
    name: str
    type: str
    size: int
    addedAt: int
    sha256: str


class Conflict(BaseModel):
    stageId: str
    questionId: str
    serverRev: int
    deviceId: UUID  # 덮어쓴 쪽
    displaced: Displaced


class ReviewOut(BaseModel):
    status: Literal["confirmed", "rejected"]
    submissionId: UUID
    reasonCode: str | None
    reason: str | None
    at: int


class EvaluationFull(BaseModel):
    evaluation: EvaluationOut
    answers: list[AnswerOut]
    photos: list[PhotoOut]
    deletedPhotoIds: list[UUID]
    conflicts: list[Conflict]
    review: ReviewOut | None


class EvaluationList(BaseModel):
    evaluations: list[EvaluationOut]
    deletedIds: list[UUID]


class SubmissionOut(BaseModel):
    id: UUID
    receivedAt: int  # 서버 도착 시각(ms)
    firstReceivedAt: int
    latestReceivedAt: int


class SnapshotAnswer(BaseModel):
    stageId: str
    questionId: str
    value: Any
    serverRev: int


class SubmissionSnapshot(BaseModel):
    id: UUID
    receivedAt: int
    submittedAt: int  # 기기 시각
    answers: list[SnapshotAnswer]
    photos: list[PhotoOut]


class SubmissionList(BaseModel):
    firstReceivedAt: int | None
    latestReceivedAt: int | None
    submissions: list[SubmissionSnapshot]
