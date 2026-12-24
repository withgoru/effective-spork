from uuid import UUID

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .common import (
    Principal, check_not_deleted, check_not_reviewed, check_written_before_deactivation, current_client, fail, link_cohort,
    live_evaluation, lock, principal, session,
)
from .models import Answer, AnswerWrite, Deletion, Evaluation, Photo, Review, SurveyVersion
from .schemas import (
    AnswerIn, AnswerOut, AnswerResult, AnswersIn, AnswersOut, Conflict, Displaced, EvaluationFull,
    EvaluationIn, EvaluationList, EvaluationOut, PhotoOut, ReviewOut, canonical,
)

router = APIRouter(prefix="/api/evaluations")


def out(e: Evaluation) -> EvaluationOut:
    return EvaluationOut(id=e.id, surveyId=e.survey_id, surveyVersion=e.survey_version, createdAt=e.created_at,
                         updatedAt=e.updated_at, lastStage=e.last_stage, lastQuestion=e.last_question)


def review_of(s: Session, e: Evaluation) -> ReviewOut | None:
    """평가자에게는 지금 상태와 사유만 보여준다(판정한 사람은 주지 않는다)."""
    if not e.review_status:
        return None
    last = s.scalar(select(Review).where(Review.evaluation_id == e.id).order_by(Review.id.desc()).limit(1))
    return ReviewOut(status=e.review_status, submissionId=e.reviewed_submission_id, reasonCode=last.reason_code,
                     reason=last.reason, at=int(last.at.timestamp() * 1000))


def photo_out(p: Photo) -> PhotoOut:
    return PhotoOut(id=p.id, stageId=p.stage_id, questionId=p.question_id, name=p.name, type=p.type, size=p.size,
                    addedAt=p.added_at, sha256=p.sha256)


@router.put("/{evaluation_id}")
def put_evaluation(evaluation_id: UUID, body: EvaluationIn, response: Response, s: Session = Depends(session), who: Principal = Depends(principal)) -> EvaluationOut:
    client = who.id
    lock(s, f"evaluation:{evaluation_id}")
    check_not_deleted(s, "evaluation", evaluation_id)
    e = s.get(Evaluation, evaluation_id)
    if e:
        if e.owner_id != client:
            raise fail(404, "unknown_evaluation")
        if (e.survey_id, e.survey_version) != (body.surveyId, body.surveyVersion):
            raise fail(409, "survey_mismatch")
        if body.updatedAt >= e.updated_at and not e.review_status:
            e.updated_at, e.last_stage, e.last_question = body.updatedAt, body.lastStage, body.lastQuestion
    else:
        check_written_before_deactivation(who, body.createdAt)
        if not s.get(SurveyVersion, (body.surveyId, body.surveyVersion)):
            raise fail(422, "unknown_survey")
        e = Evaluation(id=evaluation_id, owner_id=client, survey_id=body.surveyId, survey_version=body.surveyVersion,
                       created_at=body.createdAt, updated_at=body.updatedAt, last_stage=body.lastStage, last_question=body.lastQuestion)
        link_cohort(s, e, client)
        s.add(e)
        response.status_code = 201
    result = out(e)
    s.commit()
    return result


@router.delete("/{evaluation_id}", status_code=204)
def delete_evaluation(evaluation_id: UUID, s: Session = Depends(session), client: str = Depends(current_client)) -> None:
    lock(s, f"evaluation:{evaluation_id}")
    e = s.get(Evaluation, evaluation_id)
    if e and e.owner_id != client:
        raise fail(404, "unknown_evaluation")
    # 서버가 받은 적이 없어도 기록한다. 늦게 도착하는 초안을 막아야 한다.
    if not s.get(Deletion, (evaluation_id, "evaluation")):
        if e:
            check_not_reviewed(e)
        s.add(Deletion(id=evaluation_id, kind="evaluation", owner_id=client, evaluation_id=evaluation_id))
        s.commit()


@router.get("")
def list_evaluations(s: Session = Depends(session), client: str = Depends(current_client)) -> EvaluationList:
    deleted = select(Deletion.id).where(Deletion.kind == "evaluation", Deletion.owner_id == client)
    rows = s.scalars(select(Evaluation).where(Evaluation.owner_id == client, Evaluation.id.not_in(deleted)).order_by(Evaluation.updated_at.desc()))
    return EvaluationList(evaluations=[out(e) for e in rows], deletedIds=list(s.scalars(deleted)))


@router.get("/{evaluation_id}")
def get_evaluation(evaluation_id: UUID, s: Session = Depends(session), client: str = Depends(current_client)) -> EvaluationFull:
    lock(s, f"evaluation:{evaluation_id}")  # 답과 사진을 한 시점으로 읽는다
    e = live_evaluation(s, evaluation_id, client)
    answers = s.scalars(select(Answer).where(Answer.evaluation_id == e.id).order_by(Answer.stage_id, Answer.question_id))
    deleted = list(s.scalars(select(Deletion.id).where(Deletion.kind == "photo", Deletion.evaluation_id == e.id)))
    photos = s.scalars(select(Photo).where(Photo.evaluation_id == e.id, Photo.id.not_in(deleted)).order_by(Photo.added_at, Photo.id))
    conflicts = s.scalars(select(AnswerWrite).where(AnswerWrite.evaluation_id == e.id, AnswerWrite.displaced_rev.is_not(None))
                          .order_by(AnswerWrite.received_at, AnswerWrite.server_rev))
    return EvaluationFull(
        evaluation=out(e),
        answers=[AnswerOut(stageId=a.stage_id, questionId=a.question_id, value=a.value, serverRev=a.server_rev, updatedAt=a.updated_at) for a in answers],
        photos=[photo_out(p) for p in photos],
        deletedPhotoIds=deleted,
        conflicts=[Conflict(stageId=w.stage_id, questionId=w.question_id, serverRev=w.server_rev,
                            deviceId=w.device_id, displaced=Displaced(serverRev=w.displaced_rev, value=w.displaced_value)) for w in conflicts],
        review=review_of(s, e),
    )


def result_of(w: AnswerWrite) -> AnswerResult:
    displaced = None if w.displaced_rev is None else Displaced(serverRev=w.displaced_rev, value=w.displaced_value)
    return AnswerResult(stageId=w.stage_id, questionId=w.question_id, localRev=w.local_rev, serverRev=w.server_rev,
                        status=w.status, displaced=displaced)


def apply_answer(s: Session, evaluation: Evaluation, device_id: UUID, item: AnswerIn, who: Principal) -> AnswerResult:
    evaluation_id = evaluation.id
    slot = (evaluation_id, item.stageId, item.questionId)
    # 재전송: 다시 적용하지 않고 처음 결과를 돌려준다. 그사이 다른 기기가 쓴 값을 덮지 않는다.
    seen = s.get(AnswerWrite, (*slot, device_id, item.localRev))
    if seen:
        if canonical(seen.value) != canonical(item.value):
            raise fail(409, "local_rev_reused")
        return result_of(seen)
    check_not_reviewed(evaluation)

    current = s.get(Answer, slot)
    newest = s.scalar(select(func.max(AnswerWrite.local_rev)).where(
        AnswerWrite.evaluation_id == evaluation_id, AnswerWrite.stage_id == item.stageId,
        AnswerWrite.question_id == item.questionId, AnswerWrite.device_id == device_id))
    write = AnswerWrite(evaluation_id=evaluation_id, stage_id=item.stageId, question_id=item.questionId, device_id=device_id,
                        local_rev=item.localRev, base_server_rev=item.baseServerRev, value=item.value,
                        displaced_rev=None, displaced_value=None)
    if current and newest and item.localRev < newest:
        write.status = "superseded"  # 같은 기기의 더 나중 값을 이미 받았다
    elif current and canonical(current.value) == canonical(item.value):
        write.status = "unchanged"
    else:
        check_written_before_deactivation(who, item.updatedAt)
        write.status = "applied"
        if not current:
            current = Answer(evaluation_id=evaluation_id, stage_id=item.stageId, question_id=item.questionId, server_rev=0)
            s.add(current)
        elif current.device_id != device_id and current.server_rev != item.baseServerRev:
            write.displaced_rev, write.displaced_value = current.server_rev, current.value
        current.value, current.device_id, current.updated_at = item.value, device_id, item.updatedAt
        current.server_rev += 1
        current.received_at = func.now()
    if write.status == "superseded":
        # 현재 개정 번호를 주면 안 된다. 이 기기가 본 적 없는 다른 기기의 값까지 본 것으로 여겨 조용히 덮게 된다.
        write.server_rev = s.get(AnswerWrite, (*slot, device_id, newest)).server_rev
    else:
        write.server_rev = current.server_rev
    s.add(write)
    s.flush()
    return result_of(write)


@router.put("/{evaluation_id}/answers")
def put_answers(evaluation_id: UUID, body: AnswersIn, s: Session = Depends(session), who: Principal = Depends(principal)) -> AnswersOut:
    lock(s, f"evaluation:{evaluation_id}")
    evaluation = live_evaluation(s, evaluation_id, who.id)
    results = [apply_answer(s, evaluation, body.deviceId, item, who) for item in body.answers]
    s.commit()
    return AnswersOut(results=results)
