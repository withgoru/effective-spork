"""제출 내용 검사. 단계·항목 규칙은 web/src/lib/survey의 missingItems·ticketComplete와 같다."""

import unicodedata

TICKET_TEXTS = ("inspectedAt", "inspector", "from", "to", "route", "trainType", "trainNumber")
TICKET_FLAGS = ("boardedAtOrigin", "alightedAtTerminus")
# 유니코드 분류는 글자이지만 화면에는 빈칸으로 보인다
INVISIBLE = "\u115f\u1160\u2800\u3164\uffa0"


# JavaScript의 String.trim()이 지우는 문자. 답의 빈 값은 앱의 missingItems와 똑같이 판정한다.
JS_SPACE = "\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def blank(value: object) -> bool:
    """답이 비었는지: 글자가 아니거나 공백만 있는 값."""
    return not isinstance(value, str) or not value.strip(JS_SPACE)


def invisible(value: object) -> bool:
    """글자가 아니거나, 공백·제어·폭 없는 문자만 있는 값. 판정 사유처럼 남이 읽을 글에 쓴다."""
    return not isinstance(value, str) or all(unicodedata.category(c)[0] in "ZC" or c in INVISIBLE for c in value)


def problem(question: dict, value: object, has_photo: bool) -> str | None:
    """empty: 필수인데 비었다. reason: 점검불가를 골랐는데 사유가 없다."""
    kind, required = question["type"], question["required"]
    if kind == "rating":
        rating = value if isinstance(value, dict) else {}
        if rating.get("notApplicable") is True:
            return "reason" if blank(rating.get("reason")) else None
        score = rating.get("score")
        return "empty" if required and not (type(score) in (int, float) and score in (1, 2, 3, 4, 5)) else None
    if not required:
        return None
    if kind == "photo":
        filled = has_photo
    elif kind == "ticket":
        ticket = value if isinstance(value, dict) else {}
        filled = (all(not blank(ticket.get(k)) for k in TICKET_TEXTS)
                  and all(isinstance(ticket.get(k), bool) for k in TICKET_FLAGS))
    else:
        filled = not blank(value)
    return None if filled else "empty"


def missing_items(stages: list[tuple[str, dict]], answers: dict[tuple[str, str], object], photos: set[tuple[str, str]]) -> list[dict]:
    """stages는 보이는 단계의 (stageId, 정의). photos는 제출에 든 사진의 (stageId, questionId)."""
    return [{"stageId": stage_id, "questionId": q["id"], "problem": found}
            for stage_id, stage in stages for q in stage["questions"]
            if (found := problem(q, answers.get((stage_id, q["id"])), (stage_id, q["id"]) in photos))]
