"""일반 설문(ARCHITECTURE §5): 관리자가 만들고 평가자가 한 번 답한다. 기명·익명.

익명 설문에서 지키는 것(API.md '익명 설문'):
- 사람마다의 행·응답 ID·시각·IP·세션을 저장하지 않는다. 설문마다 한 행(GeneralAnonymous)뿐이다.
- 답은 문항별로 흩어 값 순서로 정렬한다. 한 사람의 답끼리 이을 수 없다.
- 마감 뒤에, 5건 이상일 때만, 필터 없이 연다. 마감한 설문은 다시 열지 않는다(전후를 비교하지 못하게).
- 감사 기록과 앱 로그에 응답을 남기지 않는다.
"""

import io
from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response
from openpyxl import Workbook
from pydantic import Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .common import (Principal, audit, check_written_before_deactivation, fail, lock, now, principal, session, staff)
from .definition import MAX_DEFINITION_BYTES, GeneralDefinition, general_publish_errors
from .models import (Cohort, CohortMember, GeneralAnonymous, GeneralDraft, GeneralResponse, GeneralSurvey, User)
from .push import send_due_surveys
from .review import cell_value, kst, safe_cell, sensitive
from .schemas import Millis, Strict, TooLarge, canonical, storable
from .validation import CHOICES, answerable, empty, problem

router = APIRouter(prefix="/api/general-surveys")

# 익명 설문은 응답이 이보다 적으면 열지 않고, 대상이 이보다 적으면 배포하지 않는다(§5.3)
MIN_RESPONSES = 5
MAX_ANSWERS_BYTES = 256 * 1024
# 2100년까지
Time = Annotated[int, Field(ge=0, le=4_102_444_800_000, strict=True)]
Answers = dict[str, Any]


class SurveyIn(Strict):
    baseRev: Annotated[int, Field(ge=0)]  # 새로 만들 때 0
    draft: dict[str, Any]
    anonymous: bool
    cohortIds: Annotated[list[UUID], Field(min_length=1, max_length=50)] | None = None  # 없으면 평가자 모두
    opensAt: Time | None = None  # 없으면 배포한 때
    closesAt: Time | None = None  # 없으면 직접 마감할 때까지


class PublishIn(Strict):
    rev: Annotated[int, Field(ge=1)]


class DraftAnswersIn(Strict):
    baseRev: Annotated[int, Field(ge=0)]
    answers: Answers
    writtenAt: Millis  # 기기 시각. 비활성 계정인지 가르는 데만 쓰고 저장하지 않는다


class ResponseIn(Strict):
    answers: Answers
    writtenAt: Millis


def ms(at: datetime | None) -> int | None:
    return None if at is None else int(at.timestamp() * 1000)


def at(millis: int | None) -> datetime | None:
    return None if millis is None else datetime.fromtimestamp(millis / 1000, timezone.utc)


def closed(x: GeneralSurvey) -> bool:
    return x.closes_at is not None and x.closes_at <= now()


def find(s: Session, id: UUID) -> GeneralSurvey:
    survey = s.get(GeneralSurvey, id)
    if not survey:
        raise fail(404, "unknown_survey")
    return survey


def locked(s: Session, id: UUID) -> GeneralSurvey:
    """설문의 쓰기와 결과 읽기를 줄 세운다. 마감 직전의 응답이 결과를 본 뒤에 들어오지 않는다."""
    lock(s, f"general:{id}")
    return find(s, id)


def audience(s: Session, cohort_ids: list[UUID] | None) -> set[UUID]:
    query = select(User.id).where(User.role == "evaluator", User.active)
    if cohort_ids is not None:
        query = query.where(User.id.in_(select(CohortMember.user_id).where(CohortMember.cohort_id.in_(cohort_ids))))
    return set(s.scalars(query))


def targeted(s: Session, x: GeneralSurvey, user_id: UUID) -> bool:
    return x.cohort_ids is None or s.scalar(select(CohortMember.user_id).where(
        CohortMember.user_id == user_id, CohortMember.cohort_id.in_(x.cohort_ids)).limit(1)) is not None


def participants(s: Session, x: GeneralSurvey) -> set[UUID]:
    if not x.published_at:
        return set()
    if x.anonymous:
        return set(s.get(GeneralAnonymous, x.id).participants)
    return set(s.scalars(select(GeneralResponse.user_id).where(GeneralResponse.survey_id == x.id)))


def answered(s: Session, x: GeneralSurvey, user_id: UUID) -> bool:
    if x.anonymous:
        return user_id in s.get(GeneralAnonymous, x.id).participants
    return s.get(GeneralResponse, (x.id, user_id)) is not None


def mine(s: Session, x: GeneralSurvey, who: Principal) -> bool:
    """평가자에게 보이는 설문인지(열렸고 대상이거나 이미 답함). 아니면 없는 것과 같다."""
    if who.role != "evaluator" or not x.published_at or x.opens_at > now():
        return False
    user = UUID(who.id)
    return targeted(s, x, user) or answered(s, x, user)


def for_evaluator(s: Session, id: UUID, who: Principal) -> GeneralSurvey:
    if who.role != "evaluator":
        raise fail(403, "forbidden")
    survey = locked(s, id)
    if not mine(s, survey, who):
        raise fail(404, "unknown_survey")
    return survey


def brief(x: GeneralSurvey) -> dict:
    return {"id": str(x.id), "title": x.draft["title"], "anonymous": x.anonymous, "opensAt": ms(x.opens_at),
            "closesAt": ms(x.closes_at), "closed": closed(x)}


def staff_view(s: Session, x: GeneralSurvey) -> dict:
    done = participants(s, x)
    # 익명은 응답자를 합치지 않는다. 합치면 한 사람을 기수에서 뺐을 때 invited가 줄지 않는 것으로 답했는지 드러난다.
    invited = audience(s, x.cohort_ids) | (set() if x.anonymous else done)
    return brief(x) | {"rev": x.rev, "publishedAt": ms(x.published_at),
                       "cohortIds": None if x.cohort_ids is None else [str(c) for c in x.cohort_ids],
                       "responses": len(done), "invited": len(invited)}


def parse_definition(value: dict) -> dict:
    try:
        parsed = GeneralDefinition.model_validate(storable(value, MAX_DEFINITION_BYTES))
    except ValidationError as e:
        fields = [{"loc": list(x["loc"]), "type": x["type"]} for x in e.errors()]
        raise HTTPException(422, {"code": "invalid_definition", "fields": fields[:50]})
    except TooLarge:
        raise fail(422, "definition_too_large")
    except ValueError:
        raise fail(422, "invalid_definition")
    return parsed.model_dump(exclude_unset=True, exclude_none=True)


def questions(definition: dict) -> list[tuple[dict, dict]]:
    """(단계, 답이 있는 문항)."""
    return [(stage, q) for stage in definition["stages"] for q in answerable(stage["questions"])]


def check_answers(definition: dict, answers: Answers) -> Answers:
    """모르는 문항 ID와 저장할 수 없는 값을 거절한다."""
    known = {q["id"] for _, q in questions(definition)}
    if not set(answers) <= known:
        raise fail(422, "unknown_question")
    try:
        storable(answers, MAX_ANSWERS_BYTES)
    except TooLarge:
        raise fail(413, "too_large")
    except ValueError:
        raise fail(422, "invalid_answers")
    return answers


def normalized(definition: dict, answers: Answers) -> Answers:
    """검사를 통과한 답을 정해진 모양으로 다시 만든다. 빈 답은 버린다.

    값 안에 다른 것(기기 시각, 식별자 등)이 섞여 저장되지 않게, 아는 필드만 옮긴다.
    """
    check_answers(definition, answers)
    missing = [{"stageId": stage["id"], "questionId": q["id"], "problem": found}
               for stage, q in questions(definition) if (found := problem(q, answers.get(q["id"]), False))]
    if missing:
        raise HTTPException(422, {"code": "missing_required", "items": missing})
    out = {}
    for _, q in questions(definition):
        value, kind = answers.get(q["id"]), q["type"]
        if kind == "rating" and isinstance(value, dict) and value.get("notApplicable") is True:
            out[q["id"]] = {"score": None, "notApplicable": True, "reason": value["reason"].strip()}
        elif empty(kind, value):
            continue
        elif kind == "rating":
            out[q["id"]] = {"score": int(value["score"]), "notApplicable": False, "reason": ""}
        elif kind in CHOICES:
            order = [o["id"] for o in q["options"]]
            out[q["id"]] = {"selected": sorted(value["selected"], key=order.index), "other": value.get("other")}
        elif kind == "scale":
            out[q["id"]] = int(value)
        else:
            out[q["id"]] = value
    return out


# ── 관리 ──────────────────────────────────────────────────


@router.put("/{survey_id}")
def save(survey_id: UUID, body: SurveyIn, response: Response, who: Principal = Depends(staff),
         s: Session = Depends(session)) -> dict:
    """만들기와 배포 전 고치기. 내용이 같으면 재전송이다."""
    draft = parse_definition(body.draft)
    cohort_ids = None if body.cohortIds is None else sorted(set(body.cohortIds))
    lock(s, f"general:{survey_id}")
    x = s.get(GeneralSurvey, survey_id)
    # 시작 시각을 비워 보낸 설문은 배포하면서 채워지므로, 배포 뒤의 재전송에서는 비운 것과 견주지 않는다
    same = (x is not None and canonical(x.draft) == canonical(draft)
            and (x.anonymous, x.cohort_ids, ms(x.closes_at)) == (body.anonymous, cohort_ids, body.closesAt)
            and (ms(x.opens_at) == body.opensAt or (x.published_at is not None and body.opensAt is None)))
    if not same:
        if x and x.published_at:
            raise fail(409, "survey_published")
        if body.baseRev != (x.rev if x else 0):
            raise HTTPException(409, {"code": "draft_outdated", "rev": x.rev if x else 0})
        for id in cohort_ids or []:
            if not s.get(Cohort, id):
                raise fail(422, "unknown_cohort")
        if not x:
            x = GeneralSurvey(id=survey_id, rev=0)
            s.add(x)
            audit(s, who.id, "general_survey_created", survey_id)
            response.status_code = 201
        x.draft, x.anonymous, x.cohort_ids = draft, body.anonymous, cohort_ids
        x.opens_at, x.closes_at, x.rev = at(body.opensAt), at(body.closesAt), x.rev + 1
        s.flush()
    result = staff_view(s, x) | {"draft": x.draft}
    s.commit()
    return result


@router.post("/{survey_id}/publish")
def publish(survey_id: UUID, body: PublishIn, request: Request, background: BackgroundTasks,
            who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    x = locked(s, survey_id)
    if not x.published_at:
        if body.rev != x.rev:
            raise HTTPException(409, {"code": "draft_outdated", "rev": x.rev})
        errors = general_publish_errors(x.draft)
        if errors:
            raise HTTPException(422, {"code": "not_publishable", "errors": errors})
        opens = max(x.opens_at or now(), now())
        if x.closes_at and x.closes_at <= opens:
            raise fail(422, "invalid_period")
        for id in x.cohort_ids or []:
            if s.get(Cohort, id).status == "ended":
                raise fail(409, "cohort_ended")
        if x.anonymous:
            if len(audience(s, x.cohort_ids)) < MIN_RESPONSES:
                raise fail(422, "audience_too_small")
            s.add(GeneralAnonymous(survey_id=x.id, participants=[], tallies={}))
        x.opens_at, x.published_at = opens, now()
        audit(s, who.id, "general_survey_published", x.id, anonymous=x.anonymous)
        s.flush()
    result = staff_view(s, x) | {"draft": x.draft}
    s.commit()
    # 나중에 여는 것은 때가 되어 /api/push/due가 부를 때 나간다
    background.add_task(send_due_surveys, request.app.state.sessions, request.app.state.push)
    return result


@router.post("/{survey_id}/close")
def close(survey_id: UUID, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """지금 마감한다. 되돌릴 수 없다."""
    x = locked(s, survey_id)
    if not x.published_at:
        raise fail(409, "survey_not_published")
    if not closed(x):
        x.closes_at = now()
        audit(s, who.id, "general_survey_closed", x.id)
        s.flush()
    result = staff_view(s, x) | {"draft": x.draft}
    s.commit()
    return result


@router.get("")
def list_surveys(who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    query = select(GeneralSurvey).order_by(GeneralSurvey.created_at.desc(), GeneralSurvey.id)
    if who.role != "evaluator":
        return {"surveys": [staff_view(s, x) for x in s.scalars(query)]}
    rows = s.scalars(query.where(GeneralSurvey.published_at.is_not(None), GeneralSurvey.opens_at <= now()))
    return {"surveys": [brief(x) | {"answered": answered(s, x, UUID(who.id))} for x in rows if mine(s, x, who)]}


@router.get("/{survey_id}")
def get_survey(survey_id: UUID, who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    if who.role != "evaluator":
        x = find(s, survey_id)
        return staff_view(s, x) | {"draft": x.draft}
    x = for_evaluator(s, survey_id, who)
    user = UUID(who.id)
    result = brief(x) | {"definition": x.draft, "answered": answered(s, x, user)}
    if not x.anonymous:
        sent, draft = s.get(GeneralResponse, (x.id, user)), s.get(GeneralDraft, (x.id, user))
        result |= {"response": sent and {"answers": sent.answers, "submittedAt": ms(sent.submitted_at)},
                   "draftAnswers": draft and {"answers": draft.answers, "rev": draft.rev}}
    return result


# ── 답하기 ────────────────────────────────────────────────


@router.put("/{survey_id}/draft-answers")
def save_draft(survey_id: UUID, body: DraftAnswersIn, who: Principal = Depends(principal),
               s: Session = Depends(session)) -> dict:
    """기명 설문의 자동 저장. 검사하지 않고, 관리자에게 보여주지 않는다."""
    x = for_evaluator(s, survey_id, who)
    if x.anonymous:
        raise fail(409, "anonymous_no_draft")
    user = UUID(who.id)
    if answered(s, x, user):
        raise fail(409, "already_answered")
    if closed(x):
        raise fail(409, "survey_closed")
    answers = check_answers(x.draft, body.answers)
    draft = s.get(GeneralDraft, (x.id, user))
    if not draft or canonical(draft.answers) != canonical(answers):
        check_written_before_deactivation(who, body.writtenAt)
        if body.baseRev != (draft.rev if draft else 0):
            raise HTTPException(409, {"code": "draft_outdated", "rev": draft.rev if draft else 0})
        if not draft:
            draft = GeneralDraft(survey_id=x.id, user_id=user, rev=0)
            s.add(draft)
        draft.answers, draft.rev = answers, draft.rev + 1
        s.flush()
    result = {"rev": draft.rev}
    s.commit()
    return result


@router.put("/{survey_id}/response")
def respond(survey_id: UUID, body: ResponseIn, response: Response, who: Principal = Depends(principal),
            s: Session = Depends(session)) -> dict:
    """한 사람에 한 번. 201 저장, 200 이미 답함(재전송). 감사 기록을 남기지 않는다."""
    x = for_evaluator(s, survey_id, who)
    user = UUID(who.id)
    if x.anonymous:
        box = s.get(GeneralAnonymous, x.id)
        if user in box.participants:
            # 무엇을 보냈는지 저장하지 않으므로 견주지 않는다
            return {"answered": True}
    elif sent := s.get(GeneralResponse, (x.id, user)):
        if canonical(sent.answers) != canonical(normalized(x.draft, body.answers)):
            raise fail(409, "response_mismatch")
        return {"answered": True}
    if closed(x):
        raise fail(409, "survey_closed")
    check_written_before_deactivation(who, body.writtenAt)
    answers = normalized(x.draft, body.answers)
    if x.anonymous:
        tallies = dict(box.tallies)
        for id, value in answers.items():
            tallies[id] = sorted([*tallies.get(id, []), value], key=canonical)
        box.participants, box.tallies = sorted([*box.participants, user]), tallies
    else:
        s.add(GeneralResponse(survey_id=x.id, user_id=user, answers=answers))
        draft = s.get(GeneralDraft, (x.id, user))
        if draft:
            s.delete(draft)
    s.commit()
    response.status_code = 201
    return {"answered": True}


# ── 결과 ──────────────────────────────────────────────────


def released(s: Session, x: GeneralSurvey) -> str | None:
    """결과를 열지 않는 이유. None이면 연다."""
    if not x.published_at:
        return "not_published"
    if x.anonymous and not closed(x):
        return "open"
    if x.anonymous and len(participants(s, x)) < MIN_RESPONSES:
        return "too_few"
    return None


def named_rows(s: Session, x: GeneralSurvey) -> list[tuple[User, GeneralResponse]]:
    return s.execute(select(User, GeneralResponse).join(GeneralResponse, GeneralResponse.user_id == User.id)
                     .where(GeneralResponse.survey_id == x.id).order_by(User.name, User.email)).all()


def values_by_question(s: Session, x: GeneralSurvey, rows: list) -> dict[str, list]:
    if x.anonymous:
        return s.get(GeneralAnonymous, x.id).tallies
    found: dict[str, list] = {}
    for _, sent in rows:
        for id, value in sent.answers.items():
            found.setdefault(id, []).append(value)
    return found


def aggregate(question: dict, values: list) -> dict:
    """선택·척도·평가는 건수, 나머지는 값 목록."""
    kind, counts, texts = question["type"], {}, []
    if kind in CHOICES:
        counts = {o["id"]: 0 for o in question["options"]}
        for v in values:
            for id in v["selected"]:
                counts[id] += 1
            if v.get("other") is not None:
                texts.append(v["other"])
    elif kind == "scale":
        counts = {str(n): values.count(n) for n in range(question["min"], question["max"] + 1)}
    elif kind == "rating":
        counts = {str(n): sum(v["score"] == n for v in values) for n in range(1, 6)}
        counts["notApplicable"] = sum(v["notApplicable"] for v in values)
        texts = [v["reason"] for v in values if v["notApplicable"]]
    else:
        texts = values
    return {"answered": len(values), "counts": counts, "values": sorted(texts, key=canonical)}


@router.get("/{survey_id}/results")
def results(survey_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """필터가 없다. 익명 설문은 마감 뒤 5건 이상일 때만 내용을 준다."""
    x = locked(s, survey_id)
    hidden = released(s, x)
    result = staff_view(s, x) | {"hidden": hidden}
    if hidden:
        return result
    rows = [] if x.anonymous else named_rows(s, x)
    values = values_by_question(s, x, rows)
    result["questions"] = [{"stageId": stage["id"], "questionId": q["id"], "type": q["type"], "label": q["label"],
                            **aggregate(q, values.get(q["id"], []))} for stage, q in questions(x.draft)]
    if not x.anonymous:
        result["responders"] = [{"userId": str(u.id), "name": u.name, "submittedAt": ms(r.submitted_at),
                                 "answers": r.answers} for u, r in rows]
    return result


@router.get("/{survey_id}/export")
def export(survey_id: UUID, include_sensitive: Annotated[bool, Query(alias="includeSensitive")] = False,
           who: Principal = Depends(staff), s: Session = Depends(session)) -> Response:
    """기명은 사람당 한 행. 익명은 사람별 행이 없고 문항·답·건수만 적는다."""
    x = locked(s, survey_id)
    hidden = released(s, x)
    if hidden:
        raise fail(409, f"results_{hidden}")
    rows = [] if x.anonymous else named_rows(s, x)
    shown = [(stage, q) for stage, q in questions(x.draft) if include_sensitive or not sensitive(q)]
    book = Workbook()
    sheet = book.active
    sheet.title = "설문"

    def add(*cells: object) -> None:
        sheet.append([safe_cell(c) for c in cells])

    if x.anonymous:
        values = values_by_question(s, x, rows)
        add("단계", "문항", "답", "건수")
        for stage, q in shown:
            counted: dict[str, list] = {}
            for value in values.get(q["id"], []):
                counted.setdefault(canonical(value), []).append(value)
            for _, same in sorted(counted.items()):
                add(stage["name"], q["label"], cell_value(q, same[0], 0), len(same))
    else:
        add("이름", "제출(KST)", *(f"{stage['name']} - {q['label']}" for stage, q in shown))
        for user, sent in rows:
            add(user.name, kst(sent.submitted_at), *(cell_value(q, sent.answers.get(q["id"]), 0) for _, q in shown))
    out = io.BytesIO()
    book.save(out)
    audit(s, who.id, "export", f"general_survey:{x.id}", count=len(participants(s, x)), includeSensitive=include_sensitive)
    s.commit()
    return Response(out.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="survey.xlsx"'})
