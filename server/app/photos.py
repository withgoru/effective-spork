import hashlib
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .common import (
    Principal, check_not_deleted, check_not_reviewed, check_written_before_deactivation, current_client, fail, live_evaluation,
    lock, principal, session,
)
from .evaluations import photo_out
from .models import Deletion, Photo, Submission
from .schemas import Millis, PhotoOut

MAX_PHOTO_BYTES = 10 * 1024 * 1024
# 화면은 문항당 5장까지다. 두 기기를 합쳐 넘을 수 있어 여기서는 남용만 막는다.
MAX_PHOTOS = 50
SLUG = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$"

router = APIRouter(prefix="/api/evaluations/{evaluation_id}/photos")

HEIF_BRANDS = (b"heic", b"heix", b"hevc", b"heim", b"mif1", b"msf1")

SIGNATURES = {
    "image/jpeg": lambda d: d.startswith(b"\xff\xd8\xff"),
    "image/png": lambda d: d.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda d: d[:4] == b"RIFF" and d[8:12] == b"WEBP",
    "image/heic": lambda d: d[4:8] == b"ftyp" and d[8:12] in HEIF_BRANDS,
    "image/heif": lambda d: d[4:8] == b"ftyp" and d[8:12] in HEIF_BRANDS,
}


async def raw_body(request: Request) -> bytes:
    return await request.body()


@router.put("/{photo_id}")
def put_photo(
    evaluation_id: UUID,
    photo_id: UUID,
    request: Request,
    response: Response,
    stage_id: Annotated[str, Query(alias="stageId", pattern=SLUG)],
    question_id: Annotated[str, Query(alias="questionId", pattern=SLUG)],
    added_at: Annotated[Millis, Query(alias="addedAt", strict=False)],
    name: Annotated[str, Query(max_length=255, pattern=r"^[^\x00-\x1f\x7f]*$")] = "",
    data: bytes = Depends(raw_body),
    s: Session = Depends(session),
    who: Principal = Depends(principal),
) -> PhotoOut:
    client = who.id
    content_type = request.headers.get("content-type", "").lower()
    if content_type not in SIGNATURES or not SIGNATURES[content_type](data):
        raise fail(415, "unsupported_type")
    if len(data) > MAX_PHOTO_BYTES:
        raise fail(413, "too_large")
    digest = hashlib.sha256(data).hexdigest()

    lock(s, f"evaluation:{evaluation_id}")
    evaluation = live_evaluation(s, evaluation_id, client)
    lock(s, f"photo:{photo_id}")
    check_not_deleted(s, "photo", photo_id)
    photo = s.get(Photo, photo_id)
    if photo:
        if (photo.evaluation_id, photo.sha256, photo.stage_id, photo.question_id) != (evaluation_id, digest, stage_id, question_id):
            raise fail(409, "photo_mismatch")
    else:
        check_not_reviewed(evaluation)
        check_written_before_deactivation(who, added_at)
        count = s.scalar(select(func.count()).select_from(Photo).where(
            Photo.evaluation_id == evaluation_id, Photo.id.not_in(select(Deletion.id).where(Deletion.kind == "photo"))))
        if count >= MAX_PHOTOS:
            raise fail(409, "too_many_photos")
        photo = Photo(id=photo_id, evaluation_id=evaluation_id, stage_id=stage_id, question_id=question_id, name=name,
                      type=content_type, size=len(data), sha256=digest, added_at=added_at)
        s.add(photo)
        response.status_code = 201
    # 파일을 먼저 쓴다. 재전송이면 다시 써서 빠진 파일을 채운다.
    request.app.state.files.put(str(photo_id), data)
    result = photo_out(photo)
    s.commit()
    return result


@router.get("/{photo_id}/content")
def get_photo(evaluation_id: UUID, photo_id: UUID, request: Request, s: Session = Depends(session), client: str = Depends(current_client)) -> Response:
    live_evaluation(s, evaluation_id, client)
    check_not_deleted(s, "photo", photo_id)
    photo = s.get(Photo, photo_id)
    if not photo or photo.evaluation_id != evaluation_id:
        raise fail(404, "unknown_photo")
    return Response(request.app.state.files.get(str(photo_id)), media_type=photo.type, headers={"Content-Disposition": "attachment"})


@router.delete("/{photo_id}", status_code=204)
def delete_photo(evaluation_id: UUID, photo_id: UUID, request: Request, s: Session = Depends(session), client: str = Depends(current_client)) -> None:
    lock(s, f"evaluation:{evaluation_id}")
    evaluation = live_evaluation(s, evaluation_id, client)
    lock(s, f"photo:{photo_id}")
    photo = s.get(Photo, photo_id)
    deletion = s.get(Deletion, (photo_id, "photo"))
    if (photo and photo.evaluation_id != evaluation_id) or (deletion and deletion.evaluation_id != evaluation_id):
        raise fail(404, "unknown_photo")
    if not deletion:
        check_not_reviewed(evaluation)
        s.add(Deletion(id=photo_id, kind="photo", owner_id=client, evaluation_id=evaluation_id))
        s.commit()
    # 기록이 남은 뒤에 파일을 지운다. 실패하면 재전송 때 다시 지운다.
    # 제출본에 든 사진의 파일은 남긴다. 제출본은 바뀌지 않아야 한다.
    if photo and not s.scalar(select(Submission.id).where(
            Submission.evaluation_id == evaluation_id, Submission.photos.contains([{"id": str(photo_id)}])).limit(1)):
        request.app.state.files.delete(str(photo_id))
