"""편집기가 만드는 설문 정의의 모양과 배포 검사. 형식은 API.md '설문 정의 형식'."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .schemas import Slug
from .validation import invisible

# 모니터링 평가의 단계는 고정이다(§5.2). 편집할 수 있는 것은 이름과 문항뿐이다.
STAGES = (("ticket", "승차권 정보", "always"), ("before", "출발 전", "boardedAtOrigin"), ("during", "운행 중", "always"),
          ("stop", "도중 하차역", "intermediate"), ("after", "도착 후", "alightedAtTerminus"), ("end", "마무리", "always"))
TICKET_QUESTION = {"id": "ticket", "type": "ticket", "label": "승차권 정보", "required": True}
MAX_DEFINITION_BYTES = 500 * 1024  # 배포본(id·version 추가)을 앱이 다시 PUT할 때의 한도 512KB 아래

Text = Annotated[str, Field(max_length=500)]  # 임시 저장에서는 비어 있어도 된다


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Entry(Model):
    """선택지와 평가 묶음의 항목."""

    id: Slug
    label: Text


class Base(Model):
    id: Slug
    label: Text
    required: bool


class Answerable(Base):
    hint: Text | None = None
    sensitive: bool | None = None  # 승무원 정보처럼 내보내기에서 기본 제외


class Plain(Answerable):
    type: Literal["short", "long", "number", "date", "time", "rating", "photo"]


class Choice(Answerable):
    type: Literal["single", "multi", "dropdown"]
    options: Annotated[list[Entry], Field(max_length=50)]
    other: bool | None = None  # "기타" 직접 입력


class Scale(Answerable):
    type: Literal["scale"]
    min: Annotated[int, Field(ge=0, le=1)]
    max: Annotated[int, Field(ge=2, le=10)]
    minLabel: Text | None = None
    maxLabel: Text | None = None


class Group(Answerable):
    type: Literal["group"]
    items: Annotated[list[Entry], Field(max_length=50)]


class Info(Base):
    type: Literal["info"]
    text: Annotated[str, Field(max_length=5000)]


class TicketCard(Base):
    type: Literal["ticket"]


Question = Annotated[Plain | Choice | Scale | Group | Info | TicketCard, Field(discriminator="type")]


class Stage(Model):
    id: Slug
    name: Annotated[str, Field(max_length=200)]
    when: Literal["always", "boardedAtOrigin", "alightedAtTerminus", "intermediate"]
    questions: Annotated[list[Question], Field(max_length=200)]


class Draft(Model):
    title: Annotated[str, Field(max_length=200)]
    description: Annotated[str, Field(max_length=2000)] | None = None
    stages: list[Stage]


def blank_draft(title: str) -> dict:
    return {"title": title, "stages": [
        {"id": id, "name": name, "when": when, "questions": [dict(TICKET_QUESTION)] if id == "ticket" else []}
        for id, name, when in STAGES]}


def fixed_structure(draft: dict) -> bool:
    """단계의 ID·순서·표시 조건과 승차권 단계가 그대로인지. 임시 저장에도 요구한다."""
    stages = draft["stages"]
    if [(s["id"], s["when"]) for s in stages] != [(id, when) for id, _, when in STAGES]:
        return False
    return stages[0]["questions"] == [TICKET_QUESTION] \
        and not any(q["type"] == "ticket" for s in stages[1:] for q in s["questions"])


def answer_types(definition: dict) -> dict[str, str]:
    """답 ID(문항, 평가 묶음의 항목) → 답의 모양."""
    shapes = {"dropdown": "single"}
    found = {}
    for stage in definition["stages"]:
        for q in stage["questions"]:
            if q["type"] == "group":
                found |= {item["id"]: "rating" for item in q["items"]}
            elif q["type"] != "info":
                found[q["id"]] = shapes.get(q["type"], q["type"])
    return found


def publish_errors(draft: dict, published: list[dict]) -> list[dict]:
    """배포를 막는 문제. published는 이 설문의 이전 배포본들이다."""
    errors: list[dict] = []
    ids: set[str] = set()
    before = {id: kind for definition in published for id, kind in answer_types(definition).items()}

    def report(code: str, stage: str | None = None, question: str | None = None) -> None:
        errors.append({"code": code, "stageId": stage, "questionId": question})

    if invisible(draft["title"]):
        report("title_required")
    for stage in draft["stages"]:
        if invisible(stage["name"]):
            report("stage_name_required", stage["id"])
        for q in stage["questions"]:
            where = stage["id"], q["id"]
            if q["type"] == "info":
                if invisible(q["label"]) and invisible(q["text"]):
                    report("info_empty", *where)
            elif invisible(q["label"]):
                report("label_required", *where)
            entries = q.get("options", q.get("items"))
            if entries is not None:
                if not entries:
                    report("options_required" if "options" in q else "items_required", *where)
                if any(invisible(e["label"]) for e in entries):
                    report("entry_label_required", *where)
            if "options" in q and len({e["id"] for e in entries}) != len(entries):
                report("duplicate_id", *where)
            for id in [q["id"], *(item["id"] for item in q.get("items", []))]:
                if id in ids:
                    report("duplicate_id", *where)
                ids.add(id)
    # 같은 ID의 답은 버전이 달라도 같은 모양이어야 내보내기·집계가 섞이지 않는다
    for stage in draft["stages"]:
        for id, kind in answer_types({"stages": [stage]}).items():
            if before.get(id, kind) != kind:
                report("type_changed", stage["id"], id)
    return errors


# ── 일반 설문: 단계 이름과 수를 자유롭게 하는 것 말고는 문항 형식이 같다 ──


class GeneralPlain(Answerable):
    # 사진·승차권은 없다. 익명 응답에 파일(위치·촬영 정보)을 붙이지 않는다.
    type: Literal["short", "long", "number", "date", "time", "rating"]


GeneralQuestion = Annotated[GeneralPlain | Choice | Scale | Group | Info, Field(discriminator="type")]


class GeneralStage(Model):
    id: Slug
    name: Annotated[str, Field(max_length=200)]
    when: Literal["always"]
    questions: Annotated[list[GeneralQuestion], Field(max_length=200)]


class GeneralDefinition(Model):
    title: Annotated[str, Field(max_length=200)]
    description: Annotated[str, Field(max_length=2000)] | None = None
    stages: Annotated[list[GeneralStage], Field(min_length=1, max_length=20)]


def general_publish_errors(draft: dict) -> list[dict]:
    errors = publish_errors(draft, [])
    ids = [s["id"] for s in draft["stages"]]
    if len(set(ids)) != len(ids):
        errors.append({"code": "duplicate_id", "stageId": None, "questionId": None})
    if not answer_types(draft):
        errors.append({"code": "no_questions", "stageId": None, "questionId": None})
    return errors
