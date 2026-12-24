from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Path, Response
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .common import Principal, audit, current_client, fail, lock, principal, session, staff
from .definition import MAX_DEFINITION_BYTES, Draft, blank_draft, fixed_structure, publish_errors
from .models import Survey, SurveyVersion
from .schemas import Slug, Strict, SurveyDefinition, TooLarge, Version, canonical, storable

router = APIRouter(prefix="/api/surveys", dependencies=[Depends(current_client)])
# 설문 구성. 개발 모드에는 없다(main.py).
editor = APIRouter(prefix="/api/surveys", dependencies=[Depends(staff)])
PATH = "/{survey_id}/versions/{version}"
SurveyId = Annotated[str, Path(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
VersionPath = Annotated[int, Path(ge=1, le=2**31 - 1)]


@router.put(PATH)
def put_survey(survey_id: SurveyId, version: VersionPath, definition: Annotated[dict[str, Any], Body()], response: Response, s: Session = Depends(session), who: Principal = Depends(principal)) -> dict[str, Any]:
    try:
        storable(definition, 512 * 1024)
    except TooLarge:
        raise fail(422, "definition_too_large")
    except ValueError:
        raise fail(422, "invalid_definition")
    lock(s, f"survey:{survey_id}")
    old = s.get(SurveyVersion, (survey_id, version))
    # 앱은 평가를 보내기 전에 받아 둔 정의를 그대로 다시 보낸다. 편집기가 배포한 정의도 여기서 끝난다.
    if old and canonical(old.definition) == canonical(definition):
        return old.definition
    try:
        parsed = SurveyDefinition.model_validate(definition)
    except ValidationError:
        raise fail(422, "invalid_definition")
    if (parsed.id, parsed.version) != (survey_id, version):
        raise fail(422, "definition_id_mismatch")
    if old:
        raise fail(409, "survey_immutable")
    # 설문 구성은 관리자·운영자만
    if who.role not in ("admin", "operator", "dev") or not who.active:
        raise fail(403, "forbidden")
    if s.get(Survey, survey_id):
        raise fail(409, "survey_managed")  # 편집기의 설문은 배포로만 버전이 는다
    s.add(SurveyVersion(id=survey_id, version=version, definition=definition))
    s.commit()
    response.status_code = 201
    return definition


@router.get(PATH)
def get_survey(survey_id: SurveyId, version: VersionPath, s: Session = Depends(session)) -> dict[str, Any]:
    survey = s.get(SurveyVersion, (survey_id, version))
    if not survey:
        raise fail(404, "unknown_survey")
    return survey.definition


class CopyFrom(Strict):
    id: Slug
    version: Version


class SurveyIn(Strict):
    title: str | None = None
    copyFrom: CopyFrom | None = None


class DraftIn(Strict):
    baseRev: Version
    draft: dict[str, Any]


class PublishIn(Strict):
    rev: Version


def parse_draft(value: dict) -> dict:
    """모양만 검사한다. 빈 제목 같은 것은 배포할 때 본다."""
    try:
        parsed = Draft.model_validate(storable(value, MAX_DEFINITION_BYTES))
    except ValidationError as e:
        fields = [{"loc": list(x["loc"]), "type": x["type"]} for x in e.errors()]
        raise HTTPException(422, {"code": "invalid_definition", "fields": fields[:50]})
    except TooLarge:
        raise fail(422, "definition_too_large")
    except ValueError:
        raise fail(422, "invalid_definition")
    draft = parsed.model_dump(exclude_unset=True, exclude_none=True)
    if not fixed_structure(draft):
        raise fail(422, "fixed_structure")
    return draft


def versions(s: Session, id: str) -> list[SurveyVersion]:
    return list(s.scalars(select(SurveyVersion).where(SurveyVersion.id == id).order_by(SurveyVersion.version)))


def find(s: Session, id: str) -> Survey:
    survey = s.get(Survey, id)
    if not survey:
        raise fail(404, "unknown_survey")
    return survey


def summary(survey: Survey, latest: int | None) -> dict:
    return {"id": survey.id, "title": survey.draft["title"], "rev": survey.rev, "publishedRev": survey.published_rev,
            "latestVersion": latest, "updatedAt": int(survey.updated_at.timestamp() * 1000)}


def detail(s: Session, survey: Survey) -> dict:
    s.refresh(survey)
    published = versions(s, survey.id)
    return summary(survey, published[-1].version if published else None) | {
        "draft": survey.draft,
        "versions": [{"version": v.version, "publishedAt": int(v.received_at.timestamp() * 1000)} for v in published]}


@editor.get("")
def list_surveys(s: Session = Depends(session)) -> dict:
    latest = dict(s.execute(select(SurveyVersion.id, func.max(SurveyVersion.version)).group_by(SurveyVersion.id)).all())
    rows = s.scalars(select(Survey).order_by(Survey.created_at, Survey.id))
    return {"surveys": [summary(x, latest.get(x.id)) for x in rows]}


@editor.post("", status_code=201)
def create_survey(body: SurveyIn, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    if body.copyFrom:
        source = find(s, body.copyFrom.id)
        published = s.get(SurveyVersion, (source.id, body.copyFrom.version))
        if not published:
            raise fail(404, "unknown_survey")
        draft = {k: v for k, v in published.definition.items() if k not in ("id", "version")}
    else:
        draft = blank_draft("")
    if body.title is not None:
        draft["title"] = body.title
    survey = Survey(id=f"s-{uuid4().hex}", draft=parse_draft(draft), rev=1)
    s.add(survey)
    s.flush()
    audit(s, who.id, "survey_created", survey.id, copyFrom=body.copyFrom and body.copyFrom.model_dump())
    result = detail(s, survey)
    s.commit()
    return result


@editor.get("/{survey_id}")
def get_draft(survey_id: SurveyId, s: Session = Depends(session)) -> dict:
    return detail(s, find(s, survey_id))


@editor.put("/{survey_id}/draft")
def put_draft(survey_id: SurveyId, body: DraftIn, s: Session = Depends(session)) -> dict:
    draft = parse_draft(body.draft)
    lock(s, f"survey:{survey_id}")
    survey = find(s, survey_id)
    if canonical(survey.draft) != canonical(draft):  # 같으면 재전송이다
        if body.baseRev != survey.rev:
            raise HTTPException(409, {"code": "draft_outdated", "rev": survey.rev})
        survey.draft, survey.rev, survey.updated_at = draft, survey.rev + 1, func.now()
        s.flush()
    result = detail(s, survey)
    s.commit()
    return result


@editor.post("/{survey_id}/publish")
def publish(survey_id: SurveyId, body: PublishIn, response: Response, who: Principal = Depends(staff),
            s: Session = Depends(session)) -> dict:
    lock(s, f"survey:{survey_id}")
    survey = find(s, survey_id)
    published = versions(s, survey_id)
    if body.rev != survey.published_rev:  # 같으면 재전송이다
        if body.rev != survey.rev:
            raise HTTPException(409, {"code": "draft_outdated", "rev": survey.rev})
        latest = published[-1].definition if published else None
        # 고쳤다가 되돌려 마지막 배포본과 같으면 새 버전을 만들지 않는다
        if not latest or canonical(survey.draft | {"id": survey_id, "version": latest["version"]}) != canonical(latest):
            errors = publish_errors(survey.draft, [v.definition for v in published])
            if errors:
                raise HTTPException(422, {"code": "not_publishable", "errors": errors})
            number = published[-1].version + 1 if published else 1
            s.add(SurveyVersion(id=survey_id, version=number, definition=survey.draft | {"id": survey_id, "version": number}))
            s.flush()
            audit(s, who.id, "survey_published", survey_id, version=number)
            response.status_code = 201
        survey.published_rev = survey.rev
        s.flush()
    result = detail(s, survey)
    s.commit()
    return result
