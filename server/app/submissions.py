"""제출: 기기가 확인받은 답·사진이 서버에 그대로 있을 때만 제출본을 남긴다."""

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .common import check_not_reviewed, current_client, fail, link_cohort, live_evaluation, lock, session
from .evaluations import photo_out
from .models import Answer, AnswerWrite, Deletion, Photo, Submission, SurveyVersion
from .schemas import (
    SnapshotAnswer, SubmissionIn, SubmissionList, SubmissionOut, SubmissionSnapshot, canonical,
)
from .validation import missing_items

router = APIRouter(prefix="/api/evaluations/{evaluation_id}/submissions")


def millis(t: datetime) -> int:
    return int(t.timestamp() * 1000)


def visible_stages(definition: dict, ticket: object) -> dict[str, dict]:
    """제출에 들어가는 단계의 stageId → 정의. web의 visibleStages(survey, ticket)와 같다."""
    ticket = ticket if isinstance(ticket, dict) else {}
    shown = {
        "boardedAtOrigin": ticket.get("boardedAtOrigin") is True,
        "alightedAtTerminus": ticket.get("alightedAtTerminus") is True,
        # 종착역에서 내렸으면 version 2의 stop-1 답이 남아 있어도 뺀다
        "intermediate": ticket.get("alightedAtTerminus") is False,
    }
    return {f"{stage['id']}-1" if stage.get("repeatable") else stage["id"]: stage
            for stage in definition["stages"] if shown.get(stage.get("when"), True)}


@router.put("/{submission_id}")
def put_submission(evaluation_id: UUID, submission_id: UUID, body: SubmissionIn, response: Response,
                   s: Session = Depends(session), client: str = Depends(current_client)) -> SubmissionOut:
    lock(s, f"evaluation:{evaluation_id}")
    e = live_evaluation(s, evaluation_id, client)
    lock(s, f"submission:{submission_id}")
    request = body.model_dump(mode="json")
    submission = s.get(Submission, submission_id)
    if submission:
        # 재전송: 그 뒤에 답이 바뀌었어도 처음 만든 제출본이 답이다
        if submission.evaluation_id != evaluation_id or canonical(submission.request) != canonical(request):
            raise fail(409, "submission_mismatch")
    else:
        check_not_reviewed(e)
        claimed = {(a.stageId, a.questionId): a for a in body.answers}
        if len(claimed) != len(body.answers) or len(set(body.photos)) != len(body.photos):
            raise fail(422, "duplicate_item")
        answers, stale = {}, []
        for slot, claim in claimed.items():
            current = s.get(Answer, (evaluation_id, *slot))
            write = s.get(AnswerWrite, (evaluation_id, *slot, body.deviceId, claim.localRev))
            # 이 기기가 보낸 값이 지금 서버의 값이어야 한다
            if current and write and write.status != "superseded" and write.server_rev == current.server_rev == claim.serverRev:
                answers[slot] = current
            else:
                stale.append({"stageId": slot[0], "questionId": slot[1]})
        if stale:
            raise HTTPException(409, {"code": "revision_mismatch", "answers": stale})
        deleted = select(Deletion.id).where(Deletion.kind == "photo", Deletion.evaluation_id == evaluation_id)
        photos = list(s.scalars(select(Photo).where(
            Photo.evaluation_id == evaluation_id, Photo.id.in_(body.photos), Photo.id.not_in(deleted)).order_by(Photo.added_at, Photo.id)))
        if len(photos) != len(body.photos):
            raise fail(409, "missing_photo")

        ticket = answers.get(("ticket", "ticket"))
        visible = visible_stages(s.get(SurveyVersion, (e.survey_id, e.survey_version)).definition, ticket and ticket.value)
        missing = missing_items(list(visible.items()), {slot: a.value for slot, a in answers.items()},
                                {(p.stage_id, p.question_id) for p in photos})
        if missing:
            raise HTTPException(422, {"code": "missing_required", "items": missing})
        link_cohort(s, e, client)
        submission = Submission(
            id=submission_id, evaluation_id=evaluation_id, device_id=body.deviceId, device_submitted_at=body.submittedAt, request=request,
            answers=[{"stageId": a.stage_id, "questionId": a.question_id, "value": a.value, "serverRev": a.server_rev}
                     for slot, a in sorted(answers.items()) if slot[0] in visible],
            photos=[photo_out(p).model_dump(mode="json") for p in photos if p.stage_id in visible],
        )
        s.add(submission)
        s.flush()
        e.first_submitted_at = func.coalesce(type(e).first_submitted_at, submission.received_at)
        e.latest_submitted_at = func.greatest(type(e).latest_submitted_at, submission.received_at)
        s.flush()
        response.status_code = 201
    result = SubmissionOut(id=submission.id, receivedAt=millis(submission.received_at),
                           firstReceivedAt=millis(e.first_submitted_at), latestReceivedAt=millis(e.latest_submitted_at))
    s.commit()
    return result


@router.get("")
def list_submissions(evaluation_id: UUID, s: Session = Depends(session), client: str = Depends(current_client)) -> SubmissionList:
    e = live_evaluation(s, evaluation_id, client)
    rows = s.scalars(select(Submission).where(Submission.evaluation_id == evaluation_id).order_by(Submission.received_at, Submission.id))
    return SubmissionList(
        firstReceivedAt=e.first_submitted_at and millis(e.first_submitted_at),
        latestReceivedAt=e.latest_submitted_at and millis(e.latest_submitted_at),
        submissions=[SubmissionSnapshot(id=r.id, receivedAt=millis(r.received_at), submittedAt=r.device_submitted_at,
                                        answers=[SnapshotAnswer(**a) for a in r.answers], photos=r.photos) for r in rows],
    )
