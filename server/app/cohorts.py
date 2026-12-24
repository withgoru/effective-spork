"""기수: 준비(preparing) → 운영(running) → 종료(ended). 종료해도 결과는 지우지 않는다."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session

from .common import Principal, audit, fail, now, operator, principal, session, staff
from .models import Cohort, CohortMember, Deletion, Evaluation, LoginSession, PushSubscription, Survey, SurveyVersion, User
from .push import drop, notify
from .schemas import Slug, Strict, Version
from .users import Name

router = APIRouter(prefix="/api/cohorts")


class CohortIn(Strict):
    name: Name


class Members(Strict):
    userIds: Annotated[list[UUID], Field(min_length=1, max_length=200)]


class SurveyRef(Strict):
    surveyId: Slug
    version: Version


class End(Strict):
    force: bool = False


def cohort_out(c: Cohort) -> dict:
    return {"id": str(c.id), "name": c.name, "status": c.status, "forced": c.forced,
            "survey": {"surveyId": c.survey_id, "version": c.survey_version} if c.survey_id else None,
            "endedAt": c.ended_at and int(c.ended_at.timestamp() * 1000)}


def find(s: Session, id: UUID, open_only: bool = False) -> Cohort:
    cohort = s.get(Cohort, id, with_for_update=True)
    if not cohort:
        raise fail(404, "unknown_cohort")
    if open_only and cohort.status == "ended":
        raise fail(409, "cohort_ended")
    return cohort


def members(s: Session, id: UUID) -> list[User]:
    return list(s.scalars(select(User).join(CohortMember, CohortMember.user_id == User.id)
                          .where(CohortMember.cohort_id == id).order_by(User.name, User.email)))


def unresolved(s: Session, cohort: Cohort, users: list[User]) -> list[dict]:
    """이 기수의 평가 중 삭제하지 않았고 확정·불인정하지 않은 것.

    기수를 정하지 못한 평가는 기수를 만든 뒤 도착했으면 센다(경고를 놓치지 않는 쪽).
    제출 전 초안은 존재만 알리고 건수·내용은 주지 않는다.
    """
    deleted = select(Deletion.id).where(Deletion.kind == "evaluation")
    ours = or_(Evaluation.cohort_id == cohort.id,
               and_(Evaluation.cohort_id.is_(None), Evaluation.received_at >= cohort.created_at))
    result = []
    for user in users:
        submitted = list(s.scalars(select(Evaluation.latest_submitted_at).where(
            Evaluation.owner_id == str(user.id), ours, Evaluation.review_status.is_(None), Evaluation.id.not_in(deleted))))
        if not submitted:
            continue
        seen = s.scalar(select(func.max(LoginSession.last_used_at)).where(LoginSession.user_id == user.id))
        result.append({"userId": str(user.id), "name": user.name, "hasDraft": None in submitted,
                       "submitted": sum(t is not None for t in submitted),
                       "lastSeenAt": seen and int(seen.timestamp() * 1000)})
    return result


def push_survey(s: Session, request: Request, background: BackgroundTasks, cohort_id: UUID) -> None:
    """기수의 평가자에게 새 설문을 알린다. 요청을 저장한 뒤에 나간다."""
    ids = [u.id for u in members(s, cohort_id)]
    background.add_task(notify, request.app.state.sessions, request.app.state.push, "survey", None, ids)


@router.get("")
def list_cohorts(who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    query = select(Cohort).order_by(Cohort.created_at)
    if who.role not in ("admin", "operator"):
        query = query.join(CohortMember).where(CohortMember.user_id == UUID(who.id))
    return {"cohorts": [cohort_out(c) for c in s.scalars(query)]}


@router.post("", status_code=201)
def create(body: CohortIn, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    cohort = Cohort(name=body.name, status="preparing")
    s.add(cohort)
    s.flush()
    audit(s, who.id, "cohort_created", cohort.id)
    result = cohort_out(cohort)
    s.commit()
    return result


@router.get("/{cohort_id}")
def get_cohort(cohort_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    cohort = find(s, cohort_id)
    return cohort_out(cohort) | {"members": [{"id": str(u.id), "name": u.name, "email": u.email, "active": u.active}
                                             for u in members(s, cohort_id)]}


@router.post("/{cohort_id}/members", status_code=204)
def add_members(cohort_id: UUID, body: Members, who: Principal = Depends(staff), s: Session = Depends(session)) -> None:
    find(s, cohort_id, open_only=True)
    have = {u.id for u in members(s, cohort_id)}
    for id in set(body.userIds) - have:
        user = s.get(User, id)
        if not user or user.role != "evaluator":
            raise fail(422, "not_an_evaluator")
        if not user.active:
            raise fail(409, "user_inactive")
        s.add(CohortMember(cohort_id=cohort_id, user_id=id))
        audit(s, who.id, "member_added", cohort_id, userId=str(id))
    s.commit()


@router.delete("/{cohort_id}/members/{user_id}", status_code=204)
def remove_member(cohort_id: UUID, user_id: UUID, who: Principal = Depends(staff), s: Session = Depends(session)) -> None:
    cohort = find(s, cohort_id, open_only=True)
    user = s.get(User, user_id)
    # 미해결 건이 있는 사람을 빼서 종료 경고를 피하는 것은 강제 보관과 같으므로 운영자만
    if user and who.role != "operator" and unresolved(s, cohort, [user]):
        raise fail(409, "unresolved_evaluations")
    s.execute(delete(CohortMember).where(CohortMember.cohort_id == cohort_id, CohortMember.user_id == user_id))
    audit(s, who.id, "member_removed", cohort_id, userId=str(user_id))
    s.commit()


@router.put("/{cohort_id}/survey")
def set_survey(cohort_id: UUID, body: SurveyRef, request: Request, background: BackgroundTasks,
               who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """이 기수에서 새로 만드는 평가의 설문. 이미 만든 평가는 자기 버전을 그대로 쓴다."""
    cohort = find(s, cohort_id, open_only=True)
    if not s.get(Survey, body.surveyId) or not s.get(SurveyVersion, (body.surveyId, body.version)):
        raise fail(422, "unknown_survey")
    if (cohort.survey_id, cohort.survey_version) != (body.surveyId, body.version):
        # 같은 설문의 새 버전(고쳐 배포)은 '새 설문'이 아니다. 준비 중인 기수는 시작할 때 알린다.
        if cohort.status == "running" and cohort.survey_id != body.surveyId:
            push_survey(s, request, background, cohort.id)
        cohort.survey_id, cohort.survey_version = body.surveyId, body.version
        audit(s, who.id, "cohort_survey_set", cohort.id, surveyId=body.surveyId, version=body.version)
    result = cohort_out(cohort)
    s.commit()
    return result


@router.post("/{cohort_id}/start")
def start(cohort_id: UUID, request: Request, background: BackgroundTasks, who: Principal = Depends(staff),
          s: Session = Depends(session)) -> dict:
    cohort = find(s, cohort_id, open_only=True)
    if cohort.status == "preparing":
        cohort.status = "running"
        audit(s, who.id, "cohort_started", cohort.id)
        if cohort.survey_id:
            push_survey(s, request, background, cohort.id)
    result = cohort_out(cohort)
    s.commit()
    return result


@router.get("/{cohort_id}/unresolved")
def get_unresolved(cohort_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    return {"members": unresolved(s, find(s, cohort_id), members(s, cohort_id))}


@router.post("/{cohort_id}/end")
def end(cohort_id: UUID, body: End, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    if body.force:
        operator(who)
    cohort = find(s, cohort_id)
    if cohort.status == "preparing":
        raise fail(409, "cohort_not_running")
    if cohort.status == "running":
        users = members(s, cohort_id)
        open_items = unresolved(s, cohort, users)
        if open_items and not body.force:
            raise HTTPException(409, {"code": "unresolved_evaluations", "members": open_items})
        cohort.status, cohort.ended_at, cohort.forced = "ended", now(), bool(open_items)
        s.flush()
        for user in users:
            other = s.scalar(select(Cohort.id).join(CohortMember).where(
                CohortMember.user_id == user.id, Cohort.status != "ended").limit(1))
            if not other and user.active and user.role == "evaluator":
                user.active, user.deactivated_at = False, now()
                drop(s, PushSubscription.user_id == user.id)
                audit(s, who.id, "deactivated", user.id, cohortId=str(cohort_id))
        audit(s, who.id, "cohort_ended", cohort.id, forced=cohort.forced)
    result = cohort_out(cohort)
    s.commit()
    return result
