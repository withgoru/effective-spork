from types import SimpleNamespace

from sqlalchemy.orm import Session

from app.dashboard import monthly
from app.models import SurveyVersion

from test_auth import app  # noqa: F401  (fixture)
from test_review import GOOD, SURVEY, Phone, cohort, q, setup

URL = "/api/review/dashboard"


def rating(score, na=False):
    return {"score": score, "notApplicable": na, "reason": "없음" if na else ""}


def submit(client, values, version=1):
    p = Phone(client)
    assert client.put(p.url, json={"surveyId": "r", "surveyVersion": version, "createdAt": 1, "updatedAt": 1}).status_code == 201
    assert p.write(GOOD | values).status_code == 200
    assert p.put_photo().status_code == 201
    assert p.submit().status_code == 201, p.id
    return p


def tiles(body):
    return {t["id"]: t["value"] for t in body["tiles"]}


def chart(body, id):
    return next(c for c in body["charts"] if c["id"] == id)


def test_dashboard_counts(app, engine):
    ids, a, admin, _ = setup(app, engine)
    # 버전 2: 같은 ID의 문항은 문구가 바뀌어도 합치고, 평가 묶음의 항목도 점수다
    v2 = {**SURVEY, "version": 2, "stages": [dict(s) for s in SURVEY["stages"]]}
    v2["stages"][2] = {"id": "during", "name": "운행 중", "when": "always", "questions": [
        q("crew-name", "short"), q("score", "rating") | {"label": "새 문구"},
        {"id": "g", "type": "group", "label": "묶음", "required": True, "items": [{"id": "item", "label": "항목"}]}]}
    with Session(engine) as db:  # 평가 묶음은 편집기의 배포본에만 있어 바로 넣는다
        db.add(SurveyVersion(id="r", version=2, definition=v2))
        db.commit()
    empty = admin.get(URL).json()
    assert tiles(empty)["total"] == "0건" and tiles(empty)["average"] == "-"
    assert all(c["rows"] == [] for c in empty["charts"]) and empty["pending"] == {"count": 0, "rows": []}

    one = cohort(admin, ids["a"])
    first = submit(a, {("during", "score"): rating(2)})
    second = submit(a, {("during", "score"): rating(5), ("during", "item"): rating(None, True)}, version=2)
    rejected = submit(a, {("during", "score"): rating(1)})
    draft = Phone(a)
    draft.create()
    draft.write(GOOD)  # 제출하지 않은 것은 세지 않는다
    assert admin.post(f"/api/review/evaluations/{rejected.id}/reject", json={
        "submissionId": rejected.submission, "reasonCode": "other", "reason": "가짜"}).status_code == 200
    assert admin.post(f"/api/review/evaluations/{second.id}/confirm", json={"submissionId": second.submission}).status_code == 200

    body = admin.get(URL, params={"cohortId": one}).json()
    assert tiles(body) == {"total": "3건", "submitted": "1건", "confirmed": "1건", "rejected": "1건", "people": "1명",
                           "average": "3.50", "na": "1건"}
    # 불인정(1점)은 점수에서 빠지고, 점검불가는 분모에서 빠진다
    assert chart(body, "stages")["rows"] == [{"label": "운행 중", "counts": [0, 1, 0, 0, 1], "na": 1}]
    assert chart(body, "routes")["rows"] == [{"label": "경부선 (2건)", "value": 3.5, "text": "3.50"}]
    assert chart(body, "low")["rows"] == [{"label": "운행 중: 새 문구", "value": 50.0, "text": "50.0% (1/2)"}]
    assert chart(body, "months")["rows"] == [{"label": "2026년 12월", "value": 3, "text": "3"}]
    assert chart(body, "people")["rows"][0]["value"] == 3
    assert [e["id"] for e in body["pending"]["rows"]] == [first.id] and body["pending"]["count"] == 1

    other = cohort(admin, ids["a"], "2기", start=False)
    assert tiles(admin.get(URL, params={"cohortId": other}).json())["total"] == "0건"
    assert tiles(admin.get(URL).json())["total"] == "3건"
    assert a.get(URL).status_code == 403


def test_dashboard_is_not_in_dev_mode(client):
    assert client.get(URL).status_code == 404


def test_monthly_skips_dates_that_are_not_dates():
    rows = [SimpleNamespace(ticket=lambda day=day: {"inspectedAt": day}) for day in ("2026-03-02", "2026-0²-01", None)]
    assert [r["label"] for r in monthly(SimpleNamespace(rows=rows))["rows"]] == ["2026년 3월"]
