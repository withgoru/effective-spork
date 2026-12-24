from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from test_answers import A, B, answer, one

JPEG = b"\xff\xd8\xff123"
TICKET = {"id": "ticket", "name": "승차권", "when": "always", "questions": [{"id": "ticket", "type": "ticket", "label": "승차권", "required": True}]}


def claim(question="opinion", server=1, local=1, stage="end"):
    return {"stageId": stage, "questionId": question, "serverRev": server, "localRev": local}


def submit(client, evaluation, *answers, id=None, photos=(), device=A):
    body = {"deviceId": device, "submittedAt": 9, "answers": list(answers), "photos": list(photos)}
    return client.put(f"{evaluation}/submissions/{id or uuid4()}", json=body)


def listed(client, evaluation):
    return client.get(f"{evaluation}/submissions").json()


def add_photo(client, evaluation):
    id = str(uuid4())
    url = f"{evaluation}/photos/{id}?stageId=end&questionId=ticket-photo&addedAt=1"
    assert client.put(url, content=JPEG, headers={"Content-Type": "image/jpeg"}).status_code == 201
    return id


def test_snapshots_are_immutable_and_retries_are_idempotent(client, evaluation):
    assert listed(client, evaluation) == {"firstReceivedAt": None, "latestReceivedAt": None, "submissions": []}
    one(client, evaluation, A, "first")
    photo, id = add_photo(client, evaluation), str(uuid4())
    first = submit(client, evaluation, claim(), id=id, photos=[photo])
    assert first.status_code == 201, first.text
    first = first.json()
    assert first["receivedAt"] == first["firstReceivedAt"] == first["latestReceivedAt"]

    one(client, evaluation, A, "second", local=2, base=1)
    assert client.delete(f"{evaluation}/photos/{photo}").status_code == 204
    # 답과 사진이 바뀐 뒤의 재전송도 같은 제출본
    again = submit(client, evaluation, claim(), id=id, photos=[photo])
    assert (again.status_code, again.json()) == (200, first)
    r = submit(client, evaluation, claim(server=2, local=2), id=id)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "submission_mismatch"

    second = submit(client, evaluation, claim(server=2, local=2)).json()
    assert second["firstReceivedAt"] == first["receivedAt"]
    assert second["latestReceivedAt"] == second["receivedAt"] > first["receivedAt"]
    s = listed(client, evaluation)
    assert [[a["value"] for a in x["answers"]] for x in s["submissions"]] == [["first"], ["second"]]
    assert [len(x["photos"]) for x in s["submissions"]] == [1, 0]
    assert s["submissions"][0]["submittedAt"] == 9
    # 제출본에 든 사진의 파일은 남는다
    assert (client.files_dir / photo).exists()


def test_rejects_what_it_does_not_hold(client, evaluation):
    def code(r):
        assert r.status_code == 409, r.text
        return r.json()["detail"]["code"]

    assert code(submit(client, evaluation, claim())) == "revision_mismatch"
    one(client, evaluation, A, "mine")
    assert code(submit(client, evaluation, claim(server=2))) == "revision_mismatch"
    assert code(submit(client, evaluation, claim(local=2))) == "revision_mismatch"
    assert code(submit(client, evaluation, claim(), device=B)) == "revision_mismatch"
    assert code(submit(client, evaluation, claim(), photos=[str(uuid4())])) == "missing_photo"
    one(client, evaluation, B, "theirs", base=1)
    r = submit(client, evaluation, claim())
    assert r.json()["detail"]["answers"] == [{"stageId": "end", "questionId": "opinion"}]
    # 같은 기기의 더 나중 쓰기에 밀린(superseded) 값은 지금 개정 번호를 대도 받지 않는다
    one(client, evaluation, A, "newer", local=5, base=2)
    assert one(client, evaluation, A, "older", local=4)["status"] == "superseded"
    assert code(submit(client, evaluation, claim(server=3, local=4))) == "revision_mismatch"
    assert listed(client, evaluation)["submissions"] == []


def test_hidden_stages_are_left_out(client):
    stage = lambda id, when, **more: {"id": id, "name": id, "when": when, "questions": [{"id": "q", "type": "long", "label": "q", "required": False}], **more}
    survey = {"id": "v2", "version": 1, "title": "t", "stages": [
        TICKET, stage("before", "boardedAtOrigin"), stage("stop", "intermediate", repeatable=True), stage("after", "alightedAtTerminus")]}
    assert client.put("/api/surveys/v2/versions/1", json=survey).status_code == 201
    evaluation = f"/api/evaluations/{uuid4()}"
    assert client.put(evaluation, json={"surveyId": "v2", "surveyVersion": 1, "createdAt": 1, "updatedAt": 1}).status_code == 201
    slots = [("before", "q"), ("stop-1", "q"), ("after", "q"), ("ticket", "ticket")]
    values = ["b", "s", "a", {"inspectedAt": "2026-12-01T09:00", "inspector": "갑", "from": "서울", "to": "부산", "route": "경부선", "trainType": "KTX",
                             "trainNumber": "1", "boardedAtOrigin": False, "alightedAtTerminus": True}]
    items = [{**answer(v, question=q), "stageId": s} for (s, q), v in zip(slots, values)]
    assert client.put(f"{evaluation}/answers", json={"deviceId": A, "answers": items}).status_code == 200
    assert submit(client, evaluation, *[claim(q, stage=s) for s, q in slots]).status_code == 201
    assert [a["stageId"] for a in listed(client, evaluation)["submissions"][0]["answers"]] == ["after", "ticket"]


def test_concurrent_retries_make_one_snapshot(client, evaluation):
    one(client, evaluation, A, "a")
    id = str(uuid4())
    with ThreadPoolExecutor(6) as pool:
        codes = sorted(pool.map(lambda _: submit(client, evaluation, claim(), id=id).status_code, range(6)))
    assert codes == [200] * 5 + [201]
    assert len(listed(client, evaluation)["submissions"]) == 1


def test_deleted_evaluation(client, evaluation):
    client.delete(evaluation)
    assert submit(client, evaluation).status_code == 410
