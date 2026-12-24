from uuid import uuid4

import pytest

from conftest import SURVEY

BODY = {"surveyId": "trial", "surveyVersion": 3, "createdAt": 1, "updatedAt": 1}
JPEG = b"\xff\xd8\xff" + b"0" * 100
QUERY = {"stageId": "end", "questionId": "ticket-photo", "name": "승차권.jpg", "addedAt": 7}


def put_photo(client, url, data=JPEG, type="image/jpeg", **query):
    return client.put(url, content=data, headers={"Content-Type": type}, params={**QUERY, **query})


def test_survey_is_immutable(client):
    url = "/api/surveys/trial/versions/3"
    assert client.get(url).status_code == 404
    assert client.put(url, json=SURVEY).status_code == 201
    assert client.put(url, json=SURVEY).status_code == 200
    assert client.put(url, json={**SURVEY, "title": "changed"}).status_code == 409
    assert client.get(url).json() == SURVEY
    assert client.put("/api/surveys/trial/versions/4", json=SURVEY).status_code == 422


def test_evaluation_upsert(client, evaluation):
    assert client.put(evaluation, json={**BODY, "updatedAt": 9, "lastStage": "end"}).status_code == 200
    assert client.put(evaluation, json=BODY).json()["updatedAt"] == 9  # 늦게 온 옛 값
    assert client.put(evaluation, json={**BODY, "surveyVersion": 4}).status_code == 409
    assert client.put(f"/api/evaluations/{uuid4()}", json={**BODY, "surveyVersion": 4}).json()["detail"]["code"] == "unknown_survey"
    assert len(client.get("/api/evaluations").json()["evaluations"]) == 1


def test_deleted_evaluation_blocks_old_drafts(client, evaluation):
    assert [client.delete(evaluation).status_code for _ in range(2)] == [204, 204]
    assert client.put(evaluation, json=BODY).status_code == 410
    assert client.get(evaluation).status_code == 410
    answers = {"deviceId": str(uuid4()), "answers": [{"stageId": "end", "questionId": "opinion", "value": "x", "localRev": 1, "baseServerRev": 0, "updatedAt": 1}]}
    assert client.put(f"{evaluation}/answers", json=answers).status_code == 410
    assert put_photo(client, f"{evaluation}/photos/{uuid4()}").status_code == 410
    listed = client.get("/api/evaluations").json()
    assert listed["evaluations"] == [] and listed["deletedIds"] == [evaluation.rsplit("/", 1)[1]]
    # 서버가 받은 적 없는 평가도 막는다
    unseen = f"/api/evaluations/{uuid4()}"
    assert client.delete(unseen).status_code == 204
    assert client.put(unseen, json=BODY).status_code == 410


def test_photo_upload_retry_and_delete(client, evaluation):
    url = f"{evaluation}/photos/{uuid4()}"
    assert put_photo(client, url).status_code == 201
    assert put_photo(client, url).status_code == 200
    assert put_photo(client, url, data=JPEG + b"1").status_code == 409
    assert client.get(f"{url}/content").content == JPEG
    assert client.get(evaluation).json()["photos"][0]["name"] == "승차권.jpg"
    assert [client.delete(url).status_code for _ in range(2)] == [204, 204]
    assert list(client.files_dir.iterdir()) == []
    assert put_photo(client, url).status_code == 410
    assert client.get(f"{url}/content").status_code == 410
    full = client.get(evaluation).json()
    assert full["photos"] == [] and full["deletedPhotoIds"] == [url.rsplit("/", 1)[1]]


def test_photo_delete_before_upload_and_wrong_evaluation(client, evaluation):
    early = f"{evaluation}/photos/{uuid4()}"
    assert client.delete(early).status_code == 204
    assert put_photo(client, early).status_code == 410
    id = str(uuid4())
    other = f"/api/evaluations/{id}"
    client.put(other, json=BODY)
    photo = str(uuid4())
    put_photo(client, f"{evaluation}/photos/{photo}")
    assert client.delete(f"{other}/photos/{photo}").status_code == 404
    assert client.get(f"{other}/photos/{photo}/content").status_code == 404
    assert put_photo(client, f"{other}/photos/{photo}").status_code == 409


@pytest.mark.parametrize("brand", [b"heic", b"heix", b"hevc", b"heim", b"mif1", b"msf1"])
def test_accepts_heif_brands(client, evaluation, brand):
    data = b"\0\0\0\x18ftyp" + brand + b"\0" * 12
    for type in ("image/heic", "image/heif"):
        assert put_photo(client, f"{evaluation}/photos/{uuid4()}", data=data, type=type).status_code == 201


def test_photo_validation(client, evaluation):
    url = f"{evaluation}/photos/{uuid4()}"
    assert put_photo(client, url, data=b"<svg/>").status_code == 415
    assert put_photo(client, url, type="image/svg+xml").status_code == 415
    assert put_photo(client, url, data=JPEG + b"0" * (10 * 1024 * 1024)).status_code == 413
    assert put_photo(client, url, stageId="a/b").status_code == 422
    assert put_photo(client, url, name="a\nb").status_code == 422
    assert put_photo(client, f"{evaluation}/photos/not-a-uuid").status_code == 422
    assert put_photo(client, f"/api/evaluations/{uuid4()}/photos/{uuid4()}").status_code == 404
