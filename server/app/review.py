"""관리자·운영자의 제출본 열람, 확정·불인정과 해제, 기수 지정, 내보내기.

제출 전 초안은 보여주지 않는다. 모든 내용은 지금 답이 아니라 제출본에서 읽는다.
"""

import io
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from pydantic import AfterValidator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .common import Principal, audit, fail, lock, operator, session, staff, uuid_or_none
from .models import Cohort, CohortMember, Deletion, Evaluation, Review, Submission, SurveyVersion, User
from .schemas import Strict
from .submissions import millis
from .validation import CHOICES, answerable, chosen_labels, invisible

router = APIRouter(prefix="/api/review")

# 사유 코드는 운영 측 확인 전의 값이다(§7 자동 점검 항목 + 기타)
ReasonCode = Literal["no_receipt", "late", "duplicate_ticket", "missing_items", "other"]
REASON_LABELS = {"no_receipt": "영수증 없음", "late": "기한 초과", "duplicate_ticket": "중복 승차권",
                 "missing_items": "빠진 항목", "other": "기타"}
STATUS_LABELS = {"submitted": "제출", "confirmed": "확정", "rejected": "불인정"}
Status = Literal["submitted", "confirmed", "rejected"]
KST = timezone(timedelta(hours=9))
TICKET_COLUMNS = (("inspectedAt", "점검일시"), ("inspector", "점검자"), ("from", "승차역"), ("to", "하차역"),
                  ("route", "노선"), ("trainType", "열차 종류"), ("trainNumber", "열차번호"))
SCALE = ["매우미흡", "미흡", "보통", "우수", "매우우수"]


def _reason(value: str) -> str:
    value = value.strip()
    if invisible(value) or len(value) > 2000 or any(c < " " and c not in "\n\r\t" for c in value):
        raise ValueError("a reason is required")
    value.encode()  # 짝 없는 서로게이트는 저장할 수 없다
    return value


Reason = Annotated[str, AfterValidator(_reason)]


class ConfirmIn(Strict):
    submissionId: UUID


class RejectIn(ConfirmIn):
    reasonCode: ReasonCode
    reason: Reason


class UndoIn(ConfirmIn):
    reason: Reason


class CohortAssign(Strict):
    cohortId: UUID


@dataclass(frozen=True)
class Filters:
    cohort_id: Annotated[UUID | None, Query(alias="cohortId")] = None
    owner_id: Annotated[UUID | None, Query(alias="ownerId")] = None
    route: Annotated[str | None, Query(max_length=100)] = None
    since: Annotated[date | None, Query(alias="from")] = None  # 탑승일
    until: Annotated[date | None, Query(alias="to")] = None
    status: Status | None = None


@dataclass
class Row:
    evaluation: Evaluation
    submission: Submission  # 확정·불인정한 제출본, 없으면 최신 제출본

    @property
    def status(self) -> str:
        return self.evaluation.review_status or "submitted"

    def answers(self) -> dict[tuple[str, str], object]:
        return {(a["stageId"], a["questionId"]): a["value"] for a in self.submission.answers}

    def ticket(self) -> dict:
        value = self.answers().get(("ticket", "ticket"))
        return value if isinstance(value, dict) else {}


def submitted_rows(s: Session, f: Filters) -> list[Row]:
    deleted = select(Deletion.id).where(Deletion.kind == "evaluation")
    query = select(Evaluation).where(Evaluation.latest_submitted_at.is_not(None), Evaluation.id.not_in(deleted))
    if f.cohort_id:
        query = query.where(Evaluation.cohort_id == f.cohort_id)
    if f.owner_id:
        query = query.where(Evaluation.owner_id == str(f.owner_id))
    rows = []
    for e in s.scalars(query.order_by(Evaluation.first_submitted_at, Evaluation.id)):
        row = Row(e, shown_submission(s, e))
        ticket = row.ticket()
        day = str(ticket.get("inspectedAt", ""))[:10]
        if ((f.status and row.status != f.status) or (f.route and ticket.get("route") != f.route)
                or (f.since and not day >= f.since.isoformat())
                or (f.until and not (day and day <= f.until.isoformat()))):
            continue
        rows.append(row)
    return rows


def shown_submission(s: Session, e: Evaluation) -> Submission:
    if e.reviewed_submission_id:
        return s.get(Submission, e.reviewed_submission_id)
    return s.scalar(select(Submission).where(Submission.evaluation_id == e.id)
                    .order_by(Submission.received_at.desc(), Submission.id.desc()).limit(1))


def owner_names(s: Session, rows: list[Row]) -> dict[str, str]:
    ids = {uuid_or_none(r.evaluation.owner_id) for r in rows} - {None}  # 개발 모드에서 만든 평가는 이름이 없다
    return {str(u.id): u.name for u in s.scalars(select(User).where(User.id.in_(ids)))}


def deadline_flags(row: Row, days: int) -> tuple[bool, bool]:
    """(기한 초과, 기한 후 수정). 저장하지 않고 서버 도착 시각(KST 날짜)으로 계산한다.

    평가일(점검일시의 날짜)에서 days일째 되는 날까지 도착하면 기한 안이다. 평가일을 읽지 못하면 표시하지 않는다.
    """
    try:
        day = date.fromisoformat(str(row.ticket().get("inspectedAt", ""))[:10])
    except ValueError:
        return False, False
    first, latest = row.evaluation.first_submitted_at, row.evaluation.latest_submitted_at
    over = lambda t: (t.astimezone(KST).date() - day).days > days
    return over(first), latest > first and over(latest)


def summary(row: Row, names: dict[str, str], days: int) -> dict:
    e, ticket = row.evaluation, row.ticket()
    late, edited_late = deadline_flags(row, days)
    return {"id": str(e.id), "ownerId": e.owner_id, "ownerName": names.get(e.owner_id), "cohortId": e.cohort_id and str(e.cohort_id),
            "status": row.status, "submissionId": str(row.submission.id), "late": late, "editedLate": edited_late,
            "firstReceivedAt": millis(e.first_submitted_at), "latestReceivedAt": millis(e.latest_submitted_at),
            **{key: ticket.get(key) for key, _ in TICKET_COLUMNS}}


def find_submitted(s: Session, id: UUID) -> Evaluation:
    """제출한 적 없는 평가는 있는지도 알리지 않는다. 쓰기와 겹치지 않게 평가를 잠근다."""
    lock(s, f"evaluation:{id}")
    e = s.get(Evaluation, id)
    if not e or e.latest_submitted_at is None or s.get(Deletion, (id, "evaluation")):
        raise fail(404, "unknown_evaluation")
    return e


def detail(s: Session, e: Evaluation) -> dict:
    row = Row(e, shown_submission(s, e))
    submissions = s.scalars(select(Submission).where(Submission.evaluation_id == e.id)
                            .order_by(Submission.received_at, Submission.id))
    history = s.scalars(select(Review).where(Review.evaluation_id == e.id).order_by(Review.id))
    return summary(row, owner_names(s, [row]), s.info["submit_days"]) | {
        "surveyId": e.survey_id, "surveyVersion": e.survey_version,
        "submissions": [{"id": str(x.id), "receivedAt": millis(x.received_at), "submittedAt": x.device_submitted_at,
                         "answers": x.answers, "photos": x.photos} for x in submissions],
        "history": [{"action": r.action, "submissionId": str(r.submission_id), "reasonCode": r.reason_code,
                     "reason": r.reason, "actor": r.actor, "at": millis(r.at)} for r in history],
    }


@router.get("/evaluations")
def list_submitted(f: Filters = Depends(), _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    rows = submitted_rows(s, f)
    names = owner_names(s, rows)
    return {"evaluations": [summary(r, names, s.info["submit_days"]) for r in rows]}


@router.get("/evaluations/{evaluation_id}")
def get_submitted(evaluation_id: UUID, _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    return detail(s, find_submitted(s, evaluation_id))


@router.get("/evaluations/{evaluation_id}/photos/{photo_id}/content")
def get_submitted_photo(evaluation_id: UUID, photo_id: UUID, request: Request, _: Principal = Depends(staff),
                        s: Session = Depends(session)) -> Response:
    find_submitted(s, evaluation_id)
    found = s.scalar(select(Submission.photos).where(
        Submission.evaluation_id == evaluation_id, Submission.photos.contains([{"id": str(photo_id)}])).limit(1))
    if not found:
        raise fail(404, "unknown_photo")
    media_type = next(p["type"] for p in found if p["id"] == str(photo_id))
    return Response(request.app.state.files.get(str(photo_id)), media_type=media_type, headers={"Content-Disposition": "attachment"})


def record(s: Session, who: Principal, e: Evaluation, action: str, submission_id: UUID, code: str | None = None,
           reason: str | None = None) -> None:
    s.add(Review(evaluation_id=e.id, submission_id=submission_id, action=action, reason_code=code, reason=reason, actor=who.id))
    audit(s, who.id, f"evaluation_{action}", e.id, submissionId=str(submission_id))


def decide(s: Session, who: Principal, evaluation_id: UUID, body: ConfirmIn, status: str, code: str | None = None,
           reason: str | None = None) -> dict:
    e = find_submitted(s, evaluation_id)
    if e.review_status:
        last = s.scalar(select(Review).where(Review.evaluation_id == e.id).order_by(Review.id.desc()).limit(1))
        # 같은 요청의 재전송만 성공이다. 다른 판정은 운영자가 해제한 뒤에 한다.
        if (e.review_status, e.reviewed_submission_id, last.reason_code, last.reason) != (status, body.submissionId, code, reason):
            raise fail(409, "already_reviewed")
    else:
        # 그사이 새 제출본이 왔으면 다시 보고 판정한다
        if shown_submission(s, e).id != body.submissionId:
            raise fail(409, "submission_outdated")
        e.review_status, e.reviewed_submission_id = status, body.submissionId
        record(s, who, e, status, body.submissionId, code, reason)
        s.flush()
    result = detail(s, e)
    s.commit()
    return result


@router.post("/evaluations/{evaluation_id}/confirm")
def confirm(evaluation_id: UUID, body: ConfirmIn, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    return decide(s, who, evaluation_id, body, "confirmed")


@router.post("/evaluations/{evaluation_id}/reject")
def reject(evaluation_id: UUID, body: RejectIn, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    return decide(s, who, evaluation_id, body, "rejected", body.reasonCode, body.reason)


@router.post("/evaluations/{evaluation_id}/undo")
def undo(evaluation_id: UUID, body: UndoIn, who: Principal = Depends(operator), s: Session = Depends(session)) -> dict:
    e = find_submitted(s, evaluation_id)
    if e.review_status and e.reviewed_submission_id == body.submissionId:
        e.review_status, e.reviewed_submission_id = None, None
        record(s, who, e, "undone", body.submissionId, reason=body.reason)
        s.flush()
    else:
        last = s.scalar(select(Review).where(Review.evaluation_id == e.id).order_by(Review.id.desc()).limit(1))
        if e.review_status or not last or (last.action, last.submission_id) != ("undone", body.submissionId):
            raise fail(409, "not_reviewed")
    result = detail(s, e)
    s.commit()
    return result


@router.put("/evaluations/{evaluation_id}/cohort")
def assign_cohort(evaluation_id: UUID, body: CohortAssign, who: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """자동으로 정하지 못한 평가의 기수를 정하거나 잘못 정한 것을 고친다. 초안은 보여주지 않으므로 제출한 평가만 된다.

    옮기기와 종료한 기수에 관한 것은 운영자만 한다.
    """
    e = find_submitted(s, evaluation_id)
    if e.cohort_id != body.cohortId:
        # 다른 기수로 옮기면 원래 기수의 종료 경고에서 빠지므로 운영자만
        if e.cohort_id:
            operator(who)
        cohort = s.get(Cohort, body.cohortId, with_for_update=True)
        if not cohort:
            raise fail(404, "unknown_cohort")
        current = e.cohort_id and s.get(Cohort, e.cohort_id)
        if who.role != "operator" and (cohort.status == "ended" or (current and current.status == "ended")):
            raise fail(409, "cohort_ended")
        owner = uuid_or_none(e.owner_id)
        if not owner or not s.get(CohortMember, (cohort.id, owner)):
            raise fail(422, "not_a_member")
        audit(s, who.id, "evaluation_cohort_set", e.id, cohortId=str(cohort.id), previous=e.cohort_id and str(e.cohort_id))
        e.cohort_id = cohort.id
        s.flush()
    result = detail(s, e)
    s.commit()
    return result


def safe_cell(value: object) -> object:
    """스프레드시트가 수식으로 읽을 수 있는 글자는 '를 붙인다(CSV로 다시 저장해 열어도 글자다)."""
    if not isinstance(value, str):
        return value
    value = ILLEGAL_CHARACTERS_RE.sub("", value)
    if value[:1] in ("\t", "\r", "\n") or value.lstrip()[:1] in tuple("=+-@＝＋－＠"):
        value = "'" + value
    return value[:32767]  # 엑셀 한 칸의 한도


def sensitive(question: dict) -> bool:
    """승무원 성명·인상착의."""
    return question["id"].startswith("crew-") or bool(question.get("sensitive"))


def cell_value(question: dict, value: object, photos: int) -> object:
    if question["type"] == "photo":
        return photos
    if question["type"] == "rating" and isinstance(value, dict):
        if value.get("notApplicable"):
            return f"점검불가 (사유: {value.get('reason', '')})"
        score = value.get("score")
        return SCALE[int(score) - 1] if score in (1, 2, 3, 4, 5) else None
    if question["type"] in CHOICES and isinstance(value, dict):
        return ", ".join(chosen_labels(question, value)) or None
    if question["type"] in ("number", "scale") and type(value) in (int, float) and abs(value) < 10**15:
        return value
    return value if value is None or isinstance(value, str) else str(value)


def question_columns(s: Session, rows: list[Row], include_crew: bool) -> tuple[list[tuple], list[dict]]:
    """열은 (stageId, questionId, 제목). 행마다 {열: 값}."""
    columns: dict[tuple, None] = {}
    values = []
    surveys: dict[tuple, dict] = {}
    # 최신 배포본에서 민감한 문항은 그 전 버전의 답도 뺀다
    hidden: dict[str, set[str]] = {}
    for row in rows:
        key = (row.evaluation.survey_id, row.evaluation.survey_version)
        definition = surveys.setdefault(key, s.get(SurveyVersion, key).definition)
        if key[0] not in hidden:
            latest = s.scalar(select(SurveyVersion.definition).where(SurveyVersion.id == key[0])
                              .order_by(SurveyVersion.version.desc()).limit(1))
            hidden[key[0]] = {q["id"] for stage in latest["stages"] for q in answerable(stage["questions"]) if sensitive(q)}
        answers, cells = row.answers(), {}
        for stage in definition["stages"]:
            stage_id = f"{stage['id']}-1" if stage.get("repeatable") else stage["id"]
            for q in answerable(stage["questions"]):
                if q["type"] == "ticket" or (not include_crew and (sensitive(q) or q["id"] in hidden[key[0]])):
                    continue
                column = (stage_id, q["id"], f"{stage['name']} - {q['label']}")
                columns[column] = None
                photos = sum((p["stageId"], p["questionId"]) == (stage_id, q["id"]) for p in row.submission.photos)
                cells[column] = cell_value(q, answers.get((stage_id, q["id"])), photos)
        values.append(cells)
    return list(columns), values


def kst(t: datetime) -> str:
    return t.astimezone(KST).strftime("%Y-%m-%d %H:%M:%S")


@router.get("/export")
def export(f: Filters = Depends(), include_crew: Annotated[bool, Query(alias="includeCrew")] = False,
           who: Principal = Depends(staff), s: Session = Depends(session)) -> Response:
    rows = submitted_rows(s, f)
    names = owner_names(s, rows)
    cohorts = {c.id: c.name for c in s.scalars(select(Cohort))}
    columns, values = question_columns(s, rows, include_crew)
    book = Workbook()
    sheet = book.active
    sheet.title = "평가"
    sheet.append([safe_cell(v) for v in (
        "평가 ID", "평가자", "기수", "설문 버전", "상태", "불인정 사유 구분", "불인정 사유", "최초 도착(KST)", "최근 도착(KST)", "기한 초과", "기한 후 수정",
        *(label for _, label in TICKET_COLUMNS), *(c[2] for c in columns))])
    for row, cells in zip(rows, values):
        e, ticket = row.evaluation, row.ticket()
        review = None
        if e.review_status == "rejected":
            review = s.scalar(select(Review).where(Review.evaluation_id == e.id).order_by(Review.id.desc()).limit(1))
        sheet.append([safe_cell(v) for v in (
            str(e.id), names.get(e.owner_id), cohorts.get(e.cohort_id), f"{e.survey_id} v{e.survey_version}", STATUS_LABELS[row.status],
            review and REASON_LABELS[review.reason_code], review and review.reason,
            kst(e.first_submitted_at), kst(e.latest_submitted_at),
            *("예" if flag else None for flag in deadline_flags(row, s.info["submit_days"])),
            *(ticket.get(key) if isinstance(ticket.get(key), str) else None for key, _ in TICKET_COLUMNS),
            *(cells.get(c) for c in columns))])
    out = io.BytesIO()
    book.save(out)
    audit(s, who.id, "export", "evaluations", count=len(rows), includeCrew=include_crew,
          filters={k: str(v) for k, v in vars(f).items() if v is not None})
    s.commit()
    return Response(out.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="evaluations.xlsx"'})
