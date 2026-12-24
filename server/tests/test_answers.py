from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

A, B = str(uuid4()), str(uuid4())


def answer(value, local=1, base=0, question="opinion"):
    return {"stageId": "end", "questionId": question, "value": value, "localRev": local, "baseServerRev": base, "updatedAt": 5}


def send(client, evaluation, device, *items):
    return client.put(f"{evaluation}/answers", json={"deviceId": device, "answers": list(items)})


def one(client, evaluation, device, *args, **kwargs):
    r = send(client, evaluation, device, answer(*args, **kwargs))
    assert r.status_code == 200, r.text
    return r.json()["results"][0]


def state(client, evaluation):
    return client.get(evaluation).json()


def test_revisions_and_retry(client, evaluation):
    first = one(client, evaluation, A, "a")
    assert (first["status"], first["serverRev"], first["displaced"]) == ("applied", 1, None)
    assert one(client, evaluation, A, "a") == first
    assert one(client, evaluation, A, "ab", local=2, base=1)["serverRev"] == 2
    assert state(client, evaluation)["answers"] == [{"stageId": "end", "questionId": "opinion", "value": "ab", "serverRev": 2, "updatedAt": 5}]


def test_same_question_conflict_applies_latest_and_keeps_displaced(client, evaluation):
    one(client, evaluation, A, "from a")
    result = one(client, evaluation, B, "from b")
    assert result["serverRev"] == 2 and result["displaced"] == {"serverRev": 1, "value": "from a"}
    s = state(client, evaluation)
    assert s["answers"][0]["value"] == "from b"
    assert s["conflicts"] == [{"stageId": "end", "questionId": "opinion", "serverRev": 2, "deviceId": B, "displaced": result["displaced"]}]


def test_late_retry_does_not_overwrite_another_device(client, evaluation):
    first = one(client, evaluation, A, "from a")
    one(client, evaluation, B, "from b", base=1)
    assert one(client, evaluation, A, "from a") == first
    assert state(client, evaluation)["answers"][0]["value"] == "from b"
    assert state(client, evaluation)["conflicts"] == []


def test_own_lost_response_is_not_a_conflict_and_old_writes_do_not_win(client, evaluation):
    one(client, evaluation, A, "1", local=1)
    assert one(client, evaluation, A, "3", local=3)["displaced"] is None
    old = one(client, evaluation, A, "2", local=2)
    assert (old["status"], old["serverRev"]) == ("superseded", 2)
    assert state(client, evaluation)["answers"][0]["value"] == "3"


def test_superseded_does_not_reveal_an_unseen_revision(client, evaluation):
    one(client, evaluation, A, "a3", local=3)
    one(client, evaluation, B, "from b", base=1)
    late = one(client, evaluation, A, "a2", local=2)
    assert (late["status"], late["serverRev"]) == ("superseded", 1)
    assert one(client, evaluation, A, "a2", local=2) == late
    edit = one(client, evaluation, A, "a4", local=4, base=late["serverRev"])
    assert edit["displaced"] == {"serverRev": 2, "value": "from b"}
    assert len(state(client, evaluation)["conflicts"]) == 1


def test_same_value_is_not_a_new_revision(client, evaluation):
    one(client, evaluation, A, True)
    same = one(client, evaluation, B, True)
    assert (same["status"], same["serverRev"], same["displaced"]) == ("unchanged", 1, None)
    assert one(client, evaluation, B, 1, local=2, base=1)["status"] == "applied"  # true != 1


def test_different_questions_and_null(client, evaluation):
    send(client, evaluation, A, answer({"score": 3, "notApplicable": False, "reason": ""}, question="q1"))
    send(client, evaluation, B, answer(None, question="q2"))
    assert [a["value"] for a in state(client, evaluation)["answers"]] == [{"score": 3, "notApplicable": False, "reason": ""}, None]


def test_reused_local_rev_rolls_back_the_whole_batch(client, evaluation):
    one(client, evaluation, A, "a")
    r = send(client, evaluation, A, answer("new", question="other"), answer("different"))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "local_rev_reused"
    assert len(state(client, evaluation)["answers"]) == 1


def test_concurrent_writes_are_serialized(client, evaluation):
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda i: one(client, evaluation, str(uuid4()), i), range(16)))
    assert sorted(r["serverRev"] for r in results) == list(range(1, 17))


@pytest.mark.parametrize("raw", ["NaN", '"a\\u0000b"', '"\\ud800"', '"' + "x" * 70000 + '"', "[" * 100000 + "]" * 100000],
                         ids=["nan", "nul", "surrogate", "large", "deep"])
def test_rejects_unstorable_values(client, evaluation, raw):
    body = '{"deviceId":"%s","answers":[{"stageId":"end","questionId":"opinion","value":%s,"localRev":1,"baseServerRev":0,"updatedAt":1}]}' % (A, raw)
    r = client.put(f"{evaluation}/answers", content=body, headers={"Content-Type": "application/json"})
    assert r.status_code in (400, 422), r.text


def test_literal_backslash_u0000_is_text(client, evaluation):
    assert one(client, evaluation, A, "\\u0000")["status"] == "applied"


@pytest.mark.parametrize("change", [{"localRev": 0}, {"localRev": "1"}, {"stageId": "../x"}, {"extra": 1}, {"baseServerRev": -1}])
def test_validates_types(client, evaluation, change):
    r = send(client, evaluation, A, {**answer("a"), **change})
    assert r.status_code == 422 and "input" not in r.text


# JSONB는 지수 표기의 큰 수를 정수로 풀어서 돌려준다
@pytest.mark.parametrize("value", [1e21, -1e21, 1.2345678901234567e25, 1e300, {"n": [1e21]}])
def test_large_number_resend_is_the_same_value(client, evaluation, value):
    first = one(client, evaluation, A, value)
    assert one(client, evaluation, A, value) == first
    assert one(client, evaluation, B, value)["status"] == "unchanged"
    stored = state(client, evaluation)["answers"][0]["value"]
    assert (float(stored["n"][0]) == 1e21) if isinstance(value, dict) else (float(stored) == value)
