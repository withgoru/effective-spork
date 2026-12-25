"""대시보드 집계(#112). 지표는 임시이며 나중에 바뀐다(ARCHITECTURE.md §7).

지표 하나 = 함수 하나. 바꾸려면 TILES·CHARTS 목록에서 함수를 고치거나 넣고 빼면 된다.
화면은 받은 모양(타일, 막대, 등급 분포)대로 그리기만 하므로 web은 고치지 않아도 된다.
점수를 세는 법(RULES)은 화면에 그대로 보인다. 계산을 바꾸면 함께 고친다.
"""

from collections import Counter
from dataclasses import dataclass, field
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .common import Principal, session, staff
from .models import SurveyVersion
from .review import SCALE, Filters, Row, owner_names, submitted_rows, summary
from .validation import answerable, is_date

router = APIRouter(prefix="/api/review")

LOW = 2  # 이 점수 이하를 '미흡 이하'로 센다
PENDING_SHOWN = 5

SUMMARY = "점수에는 검토 대기 평가를 넣고, 불인정 평가와 점검불가 답은 뺍니다."
RULES = [
    "서버에 한 번이라도 제출된 평가만 셉니다. 작성 중인 것과 지운 것은 넣지 않습니다.",
    "내용은 확정·불인정한 제출본에서, 아직 검토하지 않았으면 가장 최근 제출본에서 읽습니다.",
    "점수는 5단계 등급 문항과 평가 묶음의 항목입니다(매우미흡 1점 ~ 매우우수 5점). 척도·선택 문항은 넣지 않습니다.",
    "검토 대기 평가의 점수는 넣고, 불인정한 평가의 점수는 뺍니다. 건수에는 둘 다 들어갑니다.",
    "점검불가와 답하지 않은 문항은 평균과 비율의 분모에서 뺍니다.",
    "평균은 평가별 평균이 아니라 문항 답 하나하나의 평균입니다.",
    "설문 버전이 달라도 문항 ID가 같으면 같은 문항으로 합치고, 이름은 가장 새 버전의 것을 씁니다. ID가 다른 설문의 문항은 따로 셉니다.",
    "기수를 고르면 그 기수로 지정된 평가만 셉니다. 기수가 미지정인 평가는 '전체'에만 들어갑니다.",
]


@dataclass
class Score:
    """불인정이 아닌 평가의 등급 답 하나."""

    item: tuple[str, str]  # (설문 ID, 문항 ID)
    stage: str
    route: str | None
    value: int | None  # None은 점검불가


@dataclass
class Data:
    rows: list[Row]  # 제출한 평가 전부(불인정 포함)
    names: dict[str, str]
    scores: list[Score] = field(default_factory=list)
    stages: dict[str, str] = field(default_factory=dict)  # 단계 ID → 이름, 설문의 순서
    items: dict[tuple[str, str], str] = field(default_factory=dict)  # 문항 → '단계: 문구'

    @property
    def valid(self) -> list[Row]:
        return [r for r in self.rows if r.status != "rejected"]


def load(s: Session, rows: list[Row]) -> Data:
    data = Data(rows, owner_names(s, rows))
    keys = sorted({(r.evaluation.survey_id, r.evaluation.survey_version) for r in rows}, key=lambda k: (k[1], k[0]))
    definitions = {k: s.scalar(select(SurveyVersion.definition).where(SurveyVersion.id == k[0], SurveyVersion.version == k[1]))
                   for k in keys}
    ratings: dict[tuple, dict[tuple[str, str], tuple[str, str]]] = {}  # 버전 → (stageId, questionId) → (단계, 문항)
    for key in keys:  # 새 버전의 이름이 옛 이름을 덮는다
        found = ratings[key] = {}
        for stage in definitions[key]["stages"]:
            stage_id = f"{stage['id']}-1" if stage.get("repeatable") else stage["id"]
            for q in answerable(stage["questions"]):
                if q["type"] == "rating":
                    found[stage_id, q["id"]] = (stage["id"], q["id"])
                    data.stages[stage["id"]] = stage["name"]
                    data.items[key[0], q["id"]] = f"{stage['name']}: {q['label']}"
    order = [stage["id"] for k in reversed(keys) for stage in definitions[k]["stages"]]
    data.stages = {id: data.stages[id] for id in dict.fromkeys(order) if id in data.stages}
    for row in data.valid:
        key = (row.evaluation.survey_id, row.evaluation.survey_version)
        answers = row.answers()
        for slot, (stage, question) in ratings[key].items():
            value = answers.get(slot)
            if not isinstance(value, dict):
                continue
            if value.get("notApplicable") is True:
                score = None
            elif type(value.get("score")) in (int, float) and value["score"] in (1, 2, 3, 4, 5):
                score = int(value["score"])
            else:
                continue
            data.scores.append(Score((key[0], question), stage, row.ticket().get("route"), score))
    return data


def mean(values: list[int]) -> float | None:
    return sum(values) / len(values) if values else None


def scored(scores: list[Score]) -> list[int]:
    return [x.value for x in scores if x.value is not None]


def bar(label: str, value: float, text: str | None = None) -> dict:
    return {"label": label, "value": value, "text": text if text is not None else str(value)}


def bars(id: str, title: str, note: str, rows: list[dict], unit: str, value_label: str, top: float | None = None) -> dict:
    return {"type": "bars", "id": id, "title": title, "note": note, "rows": rows, "unit": unit, "valueLabel": value_label,
            "max": top}


# ── 타일 ────────────────────────────────────────────────────────────────

def tile(id: str, label: str, value: str) -> dict:
    return {"id": id, "label": label, "value": value}


def total(data: Data) -> dict:
    return tile("total", "제출된 평가", f"{len(data.rows)}건")


def status_tile(status: str, label: str):
    return lambda data: tile(status, label, f"{sum(r.status == status for r in data.rows)}건")


def people(data: Data) -> dict:
    return tile("people", "참여한 평가자", f"{len({r.evaluation.owner_id for r in data.rows})}명")


def average(data: Data) -> dict:
    value = mean(scored(data.scores))
    return tile("average", "평균 점수 (5점)", "-" if value is None else f"{value:.2f}")


def not_applicable(data: Data) -> dict:
    return tile("na", "점검불가 답", f"{sum(x.value is None for x in data.scores)}건")


TILES = [total, status_tile("submitted", "검토 대기"), status_tile("confirmed", "확정"), status_tile("rejected", "불인정"),
         people, average, not_applicable]


# ── 차트 ────────────────────────────────────────────────────────────────

def distribution(data: Data) -> dict:
    rows = []
    for stage, name in data.stages.items():
        counts = Counter(x.value for x in data.scores if x.stage == stage)
        if counts:
            rows.append({"label": name, "counts": [counts[n] for n in range(1, 6)], "na": counts[None]})
    return {"type": "distribution", "id": "stages", "title": "단계별 평가 등급 분포", "note": "점검불가를 뺀 비율입니다.",
            "scale": SCALE, "rows": rows}


def by_route(data: Data) -> dict:
    rows = []
    for route in sorted({r.ticket().get("route") or "" for r in data.valid}):
        value = mean(scored([x for x in data.scores if (x.route or "") == route]))
        if value is not None:
            count = sum((r.ticket().get("route") or "") == route for r in data.valid)
            rows.append(bar(f"{route or '노선 없음'} ({count}건)", value, f"{value:.2f}"))
    return bars("routes", "노선별 평균 점수", "괄호는 평가 건수입니다.", rows, "점", "평균", 5)


def low_items(data: Data) -> dict:
    found = []
    for item, label in data.items.items():
        values = scored([x for x in data.scores if x.item == item])
        low = sum(v <= LOW for v in values)
        if low:
            rate = low / len(values) * 100
            found.append((-rate, -low, label, bar(label, rate, f"{rate:.1f}% ({low}/{len(values)})")))
    return bars("low", "미흡 이하가 많은 문항", "상위 5개. 문항별 미흡·매우미흡 비율(해당 답/점수 답)입니다.",
                [row for *_, row in sorted(found, key=lambda x: x[:3])[:5]], "", "비율", 100)


def monthly(data: Data) -> dict:
    days = [str(r.ticket().get("inspectedAt") or "")[:10] for r in data.rows]
    rows = [bar(f"{m[:4]}년 {int(m[5:])}월", n) for m, n in sorted(Counter(d[:7] for d in days if is_date(d)).items())]
    return bars("months", "월별 평가 건수", "탑승일 기준, 불인정 포함", rows, "건", "건수")


def by_person(data: Data) -> dict:
    counts = Counter(r.evaluation.owner_id for r in data.rows)
    rows = sorted((bar(data.names.get(owner) or "알 수 없음", n) for owner, n in counts.items()),
                  key=lambda r: (-r["value"], r["label"]))
    return bars("people", "평가자별 평가 건수", "불인정 포함", rows, "건", "건수")


CHARTS = [distribution, by_route, low_items, monthly, by_person]


@router.get("/dashboard")
def dashboard(cohort_id: Annotated[UUID | None, Query(alias="cohortId")] = None,
              _: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    data = load(s, submitted_rows(s, Filters(cohort_id=cohort_id)))
    waiting = [r for r in data.rows if r.status == "submitted"]  # 먼저 제출한 것부터
    return {"summary": SUMMARY, "rules": RULES, "tiles": [make(data) for make in TILES], "charts": [make(data) for make in CHARTS],
            "pending": {"count": len(waiting), "rows": [summary(r, data.names, s.info["submit_days"]) for r in waiting[:PENDING_SHOWN]]}}
