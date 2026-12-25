import io
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Audit, Evaluation, Submission
from app.review import KST, Row, deadline_flags

from test_auth import add, app, code_of, login  # noqa: F401  (app은 fixture)

JPEG = b"\xff\xd8\xff123"


def q(id, type, required=True):
    return {"id": id, "type": type, "label": id, "required": required}


SURVEY = {"id": "r", "version": 1, "title": "t", "stages": [
    {"id": "ticket", "name": "승차권", "when": "always", "questions": [q("ticket", "ticket")]},
    {"id": "before", "name": "출발 전", "when": "boardedAtOrigin", "questions": [q("hidden", "long")]},
    {"id": "during", "name": "운행 중", "when": "always", "questions": [q("crew-name", "short"), q("score", "rating")]},
    {"id": "end", "name": "마무리", "when": "always", "questions": [q("photo", "photo"), q("opinion", "long")]},
]}
TICKET = {"inspectedAt": "2026-12-01T09:00", "inspector": "=HYPERLINK(\"x\")", "from": "서울", "to": "부산", "route": "경부선",
          "trainType": "KTX", "trainNumber": "001", "boardedAtOrigin": False, "alightedAtTerminus": True}
GOOD = {("ticket", "ticket"): TICKET, ("during", "crew-name"): "승무원A", ("during", "score"): {"score": 4, "notApplicable": False, "reason": ""},
        ("end", "opinion"): "+1+1"}


class Phone:
    def __init__(self, client):
        self.client, self.device, self.revs = client, str(uuid4()), {}
        self.id = str(uuid4())
        self.url = f"/api/evaluations/{self.id}"
        self.photo = str(uuid4())

    def create(self):
        return self.client.put(self.url, json={"surveyId": "r", "surveyVersion": 1, "createdAt": 1, "updatedAt": 1})

    def write(self, values):
        items = []
        for (stage, question), value in values.items():
            local, server = self.revs.get((stage, question), (0, 0))
            items.append({"stageId": stage, "questionId": question, "value": value, "localRev": local + 1,
                          "baseServerRev": server, "updatedAt": 1})
        self.body = {"deviceId": self.device, "answers": items}
        r = self.client.put(f"{self.url}/answers", json=self.body)
        if r.status_code == 200:
            for x in r.json()["results"]:
                self.revs[x["stageId"], x["questionId"]] = (x["localRev"], x["serverRev"])
        return r

    def put_photo(self, id=None):
        return self.client.put(f"{self.url}/photos/{id or self.photo}?stageId=end&questionId=photo&addedAt=1",
                               content=JPEG, headers={"Content-Type": "image/jpeg"})

    def submit(self, id=None, photos=None):
        self.submission = id or str(uuid4())
        return self.client.put(f"{self.url}/submissions/{self.submission}", json={
            "deviceId": self.device, "submittedAt": 1, "photos": [self.photo] if photos is None else photos,
            "answers": [{"stageId": s, "questionId": q_, "localRev": local, "serverRev": server}
                        for (s, q_), (local, server) in self.revs.items()]})

    def full(self):
        assert self.create().status_code == 201
        assert self.write(GOOD).status_code == 200
        assert self.put_photo().status_code == 201
        assert self.submit().status_code == 201
        return self


def setup(app, engine):
    ids = {name: add(engine, f"{name}@x.kr", role) for name, role in
           (("a", "evaluator"), ("admin", "admin"), ("op", "operator"))}
    admin, op = login(app, engine, "admin@x.kr"), login(app, engine, "op@x.kr")
    a = login(app, engine, "a@x.kr")
    assert admin.put("/api/surveys/r/versions/1", json=SURVEY).status_code == 201
    return ids, a, admin, op


def cohort(admin, user, name="1기", start=True):
    id = admin.post("/api/cohorts", json={"name": name}).json()["id"]
    assert admin.post(f"/api/cohorts/{id}/members", json={"userIds": [user]}).status_code == 204
    if start:
        admin.post(f"/api/cohorts/{id}/start")
    return id


def test_required_items_are_checked(app, engine):
    _, a, _, _ = setup(app, engine)
    p = Phone(a)
    p.create()
    bad = {("ticket", "ticket"): TICKET | {"route": " "}, ("during", "crew-name"): " \u00a0\u3000",
           ("during", "score"): {"score": None, "notApplicable": True, "reason": "  "}, ("end", "opinion"): None}
    p.write(bad)
    r = p.submit(photos=[])
    assert r.status_code == 422 and code_of(r) == "missing_required", r.text
    assert {(i["questionId"], i["problem"]) for i in r.json()["detail"]["items"]} == {
        ("ticket", "empty"), ("crew-name", "empty"), ("score", "reason"), ("photo", "empty"), ("opinion", "empty")}
    assert a.get(f"{p.url}/submissions").json()["submissions"] == []
    # 숨은 단계의 필수 문항은 요구하지 않는다
    p.write(GOOD)
    p.put_photo()
    assert p.submit().status_code == 201


def test_review_and_undo(app, engine):
    _, a, admin, op = setup(app, engine)
    draft = Phone(a)
    draft.create()
    p = Phone(a).full()
    first = p.submission
    url = f"/api/review/evaluations/{p.id}"
    assert [e["id"] for e in admin.get("/api/review/evaluations").json()["evaluations"]] == [p.id]
    assert admin.get(f"/api/review/evaluations/{draft.id}").status_code == 404
    assert a.get("/api/review/evaluations").status_code == 403
    assert a.get(url).status_code == 403 and a.post(f"{url}/confirm", json={"submissionId": first}).status_code == 403
    assert admin.get(f"{url}/photos/{p.photo}/content").content == JPEG

    # 제출 전 수정은 관리자에게 보이지 않는다
    p.write({("end", "opinion"): "고친 초안"})
    shown = admin.get(url).json()
    assert "고친 초안" not in str(shown)
    assert p.submit().status_code == 201
    second = p.submission
    assert code_of(admin.post(f"{url}/confirm", json={"submissionId": first})) == "submission_outdated"

    for reason in ("", "  \n ", "\u200b\u3164"):
        r = admin.post(f"{url}/reject", json={"submissionId": second, "reasonCode": "other", "reason": reason})
        assert r.status_code == 422, reason
    assert admin.post(f"{url}/reject", json={"submissionId": second, "reasonCode": "nope", "reason": "x"}).status_code == 422
    reject = {"submissionId": second, "reasonCode": "no_receipt", "reason": "영수증 확인 불가"}
    assert admin.post(f"{url}/reject", json=reject).json()["status"] == "rejected"
    assert admin.post(f"{url}/reject", json=reject).status_code == 200  # 재전송
    assert code_of(admin.post(f"{url}/confirm", json={"submissionId": second})) == "already_reviewed"
    mine = a.get(p.url).json()["review"]
    assert (mine["status"], mine["reason"]) == ("rejected", "영수증 확인 불가") and "actor" not in mine

    # 판정 뒤에는 바꾸지 못하지만, 이미 받은 것의 재전송은 된다
    sent = p.body
    assert a.put(f"{p.url}/answers", json=sent).status_code == 200
    assert p.put_photo().status_code == 200
    assert p.submit(id=second).status_code == 200
    assert p.create().status_code == 200
    for r in (p.write({("end", "opinion"): "바꿈"}), p.put_photo(str(uuid4())), a.delete(f"{p.url}/photos/{p.photo}"),
              p.submit(), a.delete(p.url)):
        assert (r.status_code, code_of(r)) == (409, "evaluation_reviewed")

    undo = {"submissionId": second, "reason": "잘못 판정"}
    assert admin.post(f"{url}/undo", json=undo).status_code == 403
    assert op.post(f"{url}/undo", json=undo | {"reason": " "}).status_code == 422
    assert op.post(f"{url}/undo", json=undo).json()["status"] == "submitted"
    assert op.post(f"{url}/undo", json=undo).status_code == 200
    assert code_of(op.post(f"{url}/undo", json=undo | {"submissionId": first})) == "not_reviewed"
    assert admin.post(f"{url}/confirm", json={"submissionId": second}).status_code == 200
    assert [h["action"] for h in admin.get(url).json()["history"]] == ["rejected", "undone", "confirmed"]
    with Session(engine) as s:
        assert {"evaluation_rejected", "evaluation_undone", "evaluation_confirmed"} <= set(s.scalars(select(Audit.action)))


def test_cohort_link_and_unresolved(app, engine):
    ids, a, admin, op = setup(app, engine)
    early = Phone(a).full()  # 기수가 없을 때 도착
    one = cohort(admin, ids["a"])
    p = Phone(a).full()
    assert admin.get(f"/api/review/evaluations/{p.id}").json()["cohortId"] == one
    assert admin.get(f"/api/review/evaluations/{early.id}").json()["cohortId"] is None
    two = cohort(admin, ids["a"], "2기")
    unclear = Phone(a).full()  # 운영 중 기수가 둘
    assert admin.get(f"/api/review/evaluations/{unclear.id}").json()["cohortId"] is None

    def open_in(id):
        return [m["submitted"] for m in admin.get(f"/api/cohorts/{id}/unresolved").json()["members"]]

    # 연결된 것은 그 기수에만, 정하지 못한 것은 걸칠 수 있는 모든 기수에 센다
    assert (open_in(one), open_in(two)) == ([2], [1])
    url = f"/api/review/evaluations/{unclear.id}"
    assert code_of(admin.put(f"{url}/cohort", json={"cohortId": str(uuid4())})) == "unknown_cohort"
    assert admin.put(f"{url}/cohort", json={"cohortId": one}).status_code == 200
    assert (open_in(one), open_in(two)) == ([2], [])
    assert admin.put(f"{url}/cohort", json={"cohortId": two}).status_code == 403
    assert op.put(f"{url}/cohort", json={"cohortId": two}).status_code == 200
    assert (open_in(one), open_in(two)) == ([1], [1])

    for phone, id in ((p, one), (unclear, two)):
        assert code_of(admin.post(f"/api/cohorts/{id}/end", json={})) == "unresolved_evaluations"
        admin.post(f"/api/review/evaluations/{phone.id}/confirm", json={"submissionId": phone.submission})
        assert open_in(id) == []
        assert admin.post(f"/api/cohorts/{id}/end", json={}).status_code == 200


def test_export(app, engine):
    ids, a, admin, _ = setup(app, engine)
    one = cohort(admin, ids["a"])
    p = Phone(a).full()
    assert a.get("/api/review/export").status_code == 403

    def sheet(query=""):
        r = admin.get(f"/api/review/export{query}")
        assert r.status_code == 200, r.text
        ws = load_workbook(io.BytesIO(r.content)).active
        assert not any(c.data_type == "f" for row in ws.iter_rows() for c in row)
        rows = [list(x) for x in ws.iter_rows(values_only=True)]
        return [dict(zip(rows[0], x)) for x in rows[1:]]

    [row] = sheet()
    assert row["점검자"] == "'=HYPERLINK(\"x\")" and row["마무리 - opinion"] == "'+1+1"
    assert row["열차번호"] == "001" and row["운행 중 - score"] == "우수" and row["마무리 - photo"] == 1
    assert "운행 중 - crew-name" not in row and "승무원A" not in row.values()
    assert sheet("?includeCrew=true")[0]["운행 중 - crew-name"] == "승무원A"
    matching = f"?cohortId={one}&ownerId={ids['a']}&route=경부선&from=2026-12-01&to=2026-12-01&status=submitted"
    assert len(sheet(matching)) == 1
    for miss in (f"cohortId={uuid4()}", f"ownerId={uuid4()}", "route=호남선", "from=2026-12-02", "to=2026-11-30", "status=confirmed"):
        assert sheet(f"?{miss}") == [], miss
        assert admin.get(f"/api/review/evaluations?{miss}").json() == {"evaluations": []}
    with Session(engine) as s:
        assert s.scalar(select(Audit.detail).where(Audit.action == "export").limit(1))["count"] == 1


def test_deadline_boundary_is_seoul_midnight():
    def flags(first, latest, inspected="2026-12-01T09:00"):
        evaluation = Evaluation(first_submitted_at=datetime.fromisoformat(first), latest_submitted_at=datetime.fromisoformat(latest))
        return deadline_flags(Row(evaluation, Submission(answers=[{"stageId": "ticket", "questionId": "ticket", "value": {"inspectedAt": inspected}}])), 5)

    last, over = "2026-12-06T14:59:59+00:00", "2026-12-06T15:00:00+00:00"  # KST 12-06 23:59:59, 12-07 00:00
    assert flags(last, last) == (False, False)
    assert flags(last, over) == (False, True)
    assert flags(over, over) == (True, False)
    assert flags(over, "2026-12-08T00:00:00+00:00") == (True, True)
    assert flags(over, over, "모름") == (False, False)


def test_deadline_flags_in_list_detail_export(app, engine):
    _, a, admin, _ = setup(app, engine)
    today = datetime.now(KST).date()
    p = Phone(a)
    p.create()
    p.write(GOOD | {("ticket", "ticket"): TICKET | {"inspectedAt": f"{today - timedelta(days=8)}T09:00"}})
    p.put_photo()
    assert p.submit().status_code == 201

    def flags():
        [row] = admin.get("/api/review/evaluations").json()["evaluations"]
        shown = admin.get(f"/api/review/evaluations/{p.id}").json()
        cells = list(load_workbook(io.BytesIO(admin.get("/api/review/export").content)).active.iter_rows(values_only=True))
        exported = dict(zip(*cells))
        assert (shown["late"], shown["editedLate"]) == (row["late"], row["editedLate"])
        assert (exported["기한 초과"] == "예", exported["기한 후 수정"] == "예") == (row["late"], row["editedLate"])
        return row["late"], row["editedLate"]

    assert flags() == (True, False)  # 늦게 도착해도 받는다
    # 최초 제출이 기한 안에 도착했던 것으로 만들고 지금 다시 제출한다
    with Session(engine) as s:
        e = s.get(Evaluation, UUID(p.id))
        e.first_submitted_at = e.latest_submitted_at = e.first_submitted_at - timedelta(days=4)
        s.commit()
    assert flags() == (False, False)
    p.write({("end", "opinion"): "고침"})
    assert p.submit().status_code == 201
    assert flags() == (False, True)
