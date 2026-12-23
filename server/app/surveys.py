from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Path, Response
from pydantic import ValidationError
from sqlalchemy.orm import Session

from .common import current_client, fail, lock, session
from .models import SurveyVersion
from .schemas import SurveyDefinition, Version, canonical, storable

router = APIRouter(prefix="/api/surveys", dependencies=[Depends(current_client)])
PATH = "/{survey_id}/versions/{version}"
SurveyId = Annotated[str, Path(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
VersionPath = Annotated[int, Path(ge=1, le=2**31 - 1)]


@router.put(PATH)
def put_survey(survey_id: SurveyId, version: VersionPath, definition: Annotated[dict[str, Any], Body()], response: Response, s: Session = Depends(session)) -> dict[str, Any]:
    try:
        parsed = SurveyDefinition.model_validate(storable(definition, 512 * 1024))
    except (ValueError, ValidationError):
        raise fail(422, "invalid_definition")
    if (parsed.id, parsed.version) != (survey_id, version):
        raise fail(422, "definition_id_mismatch")
    lock(s, f"survey:{survey_id}:{version}")
    old = s.get(SurveyVersion, (survey_id, version))
    if old:
        if canonical(old.definition) != canonical(definition):
            raise fail(409, "survey_immutable")
        return old.definition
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
