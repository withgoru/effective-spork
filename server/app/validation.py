"""제출 내용 검사. 단계·항목 규칙은 web/src/lib/survey의 missingItems·ticketComplete와 같다."""

import re
import unicodedata
from datetime import date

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


def is_date(value: object) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


CHOICES = ("single", "multi", "dropdown")


def chosen_labels(question: dict, value: dict) -> list[str]:
    """알아볼 수 있는 고른 것의 화면 글자. 내보내기용이라 나머지가 틀려도 버리지 않는다."""
    labels = {o["id"]: o["label"] for o in question["options"]}
    selected, other = value.get("selected"), value.get("other")
    found = [labels[x] for x in selected if isinstance(x, str) and x in labels] if isinstance(selected, list) else []
    return found + ([] if blank(other) else [f"기타: {other}"])


def empty(kind: str, value: object) -> bool:
    """답하지 않은 것. 비어 있지 않은 값은 필수가 아니어도 모양이 맞아야 한다."""
    if kind == "rating" and isinstance(value, dict):
        return value.get("score") is None and (value.get("notApplicable") is None or value.get("notApplicable") is False)
    if kind in CHOICES and isinstance(value, dict):
        return value.get("selected") in (None, []) and value.get("other") is None
    return value is None or (isinstance(value, str) and not value.strip(JS_SPACE))


def well_formed(question: dict, value: object) -> bool:
    """비어 있지 않은 답의 모양."""
    kind = question["type"]
    if kind == "rating":
        if not isinstance(value, dict) or not (value.get("notApplicable") is None or value.get("notApplicable") is False):
            return False
        return type(value.get("score")) in (int, float) and value["score"] in (1, 2, 3, 4, 5)
    if kind == "number":
        return type(value) in (int, float)
    if kind == "date":
        return is_date(value)
    if kind == "time":
        return isinstance(value, str) and re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", value) is not None
    if kind == "scale":
        return type(value) in (int, float) and question["min"] <= value <= question["max"] and value == int(value)
    if kind in CHOICES:
        if not isinstance(value, dict):
            return False
        ids = {o["id"] for o in question["options"]}
        selected, other = value.get("selected"), value.get("other")
        if not isinstance(selected, list) or not all(isinstance(x, str) and x in ids for x in selected) or len(set(selected)) != len(selected):
            return False
        if other is not None and (not question.get("other") or blank(other)):
            return False
        return kind == "multi" or len(selected) + (other is not None) == 1
    return isinstance(value, str)


def answerable(questions: list[dict]) -> list[dict]:
    """답이 저장되는 단위. 평가 묶음은 항목마다 평가 하나이고, 안내문은 답이 없다."""
    found = []
    for q in questions:
        if q["type"] == "group":
            found += [{"id": item["id"], "type": "rating", "label": f"{q['label']} - {item['label']}", "required": q["required"],
                       "sensitive": q.get("sensitive")} for item in q["items"]]
        elif q["type"] != "info":
            found.append(q)
    return found


def problem(question: dict, value: object, has_photo: bool) -> str | None:
    """empty: 필수인데 비었다. reason: 점검불가를 골랐는데 사유가 없다. invalid: 답의 모양이 틀렸다."""
    kind, required = question["type"], question["required"]
    if kind == "info":
        return None
    if kind == "photo":
        return "empty" if required and not has_photo else None
    if kind == "ticket":
        ticket = value if isinstance(value, dict) else {}
        filled = (all(not blank(ticket.get(k)) for k in TICKET_TEXTS)
                  and all(isinstance(ticket.get(k), bool) for k in TICKET_FLAGS))
        return "empty" if required and not filled else None
    if kind == "rating" and isinstance(value, dict) and value.get("notApplicable") is True:
        return "reason" if blank(value.get("reason")) else None
    if empty(kind, value):
        return "empty" if required else None
    return None if well_formed(question, value) else "invalid"


def missing_items(stages: list[tuple[str, dict]], answers: dict[tuple[str, str], object], photos: set[tuple[str, str]]) -> list[dict]:
    """stages는 보이는 단계의 (stageId, 정의). photos는 제출에 든 사진의 (stageId, questionId)."""
    return [{"stageId": stage_id, "questionId": q["id"], "problem": found}
            for stage_id, stage in stages for q in answerable(stage["questions"])
            if (found := problem(q, answers.get((stage_id, q["id"])), (stage_id, q["id"]) in photos))]
