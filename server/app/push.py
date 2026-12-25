"""웹 푸시(ARCHITECTURE §8): 구독 저장과 발송. 대상은 평가자뿐이다.

푸시에는 종류와 ID만 담는다. 문구는 앱(service-worker.js)에 정해져 있어 제목·본문·이름이 잠금 화면에 뜨지 않는다.
전달은 보장하지 않는다(앱 안 표시가 기준). 보내기에 실패해도 다시 보내지 않는다.
"""

import hmac
import ipaddress
import json
import logging
import os
from base64 import urlsafe_b64decode
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Protocol
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import requests
from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, EllipticCurvePublicKey
from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, sessionmaker

from .common import LIFETIMES, Principal, fail, lock, now, principal, session, staff
from .models import CohortMember, GeneralSurvey, LoginSession, Notice, PushSubscription, User
from .schemas import Strict

router = APIRouter(prefix="/api/push")

# 서버는 구독 주소로 직접 요청하므로, 알려진 푸시 서비스만 받는다(SSRF 방지). 하위 도메인은 점으로 시작한다.
PUSH_HOSTS = ("fcm.googleapis.com", "android.googleapis.com", ".push.services.mozilla.com",
              ".push.apple.com", ".notify.windows.com")
# 휴대폰이 꺼져 있을 때 푸시 서비스가 들고 있는 시간
TTL = 24 * 3600
TIMEOUT = 10
# 예약 발행을 알리는 작업이 이보다 오래 멈췄으면, 지난 공지는 알리지 않는다
STALE = timedelta(days=1)


def b64url(value: str) -> bytes:
    return urlsafe_b64decode(value + "=" * (-len(value) % 4))


def check_endpoint(value: str) -> str:
    if len(value) > 2000 or any(c <= " " or c > "~" or c == "\\" for c in value):
        raise ValueError("bad endpoint")
    url = urlsplit(value)
    host = url.hostname or ""
    # netloc이 호스트(와 443)뿐이어야 한다. 사용자 정보나 다른 포트로 다르게 읽히지 않게 한다.
    if url.scheme != "https" or url.netloc.lower() not in (host, f"{host}:443") or url.fragment:
        raise ValueError("bad endpoint")
    if not any(host.endswith(h) if h.startswith(".") else host == h for h in PUSH_HOSTS):
        raise ValueError("unknown push service")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return value
    raise ValueError("bad endpoint")


def check_public_key(value: str) -> str:
    raw = b64url(value)
    if len(raw) != 65:
        raise ValueError("bad key")
    EllipticCurvePublicKey.from_encoded_point(SECP256R1(), raw)
    return value


def check_auth(value: str) -> str:
    if len(value) > 32 or len(b64url(value)) != 16:
        raise ValueError("bad key")
    return value


class Keys(Strict):
    p256dh: Annotated[str, AfterValidator(check_public_key)]
    auth: Annotated[str, AfterValidator(check_auth)]


class SubscriptionIn(Strict):
    endpoint: Annotated[str, AfterValidator(check_endpoint)]
    keys: Keys


# ── 발송기 ────────────────────────────────────────────────


@dataclass(frozen=True)
class Target:
    endpoint: str
    p256dh: str
    auth: str


class PushSender(Protocol):
    def send(self, target: Target, payload: str) -> bool:
        """구독이 없어졌으면(404·410) False. 그 밖의 실패는 예외."""


class SinkPush:
    """기본값·시험용. 아무 데도 보내지 않고 마지막 몇 건만 둔다."""

    def __init__(self):
        self.sent: deque[tuple[str, str]] = deque(maxlen=1000)
        self.gone: set[str] = set()

    def send(self, target: Target, payload: str) -> bool:
        self.sent.append((target.endpoint, payload))
        return target.endpoint not in self.gone


class OutboxPush:
    """개발용: 보내는 대신 파일로 쓴다."""

    def __init__(self, directory: Path):
        self.directory = directory

    def send(self, target: Target, payload: str) -> bool:
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd = os.open(self.directory / f"{uuid4()}.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump({"endpoint": target.endpoint, "payload": json.loads(payload)}, f)
        return True


class NoRedirects(requests.Session):
    """허용한 주소가 다른 곳(내부망 등)으로 넘겨도 따라가지 않는다."""

    def request(self, *args, **kwargs):
        kwargs["allow_redirects"] = False
        return super().request(*args, **kwargs)


class WebPush:
    def __init__(self, private_key: str, subject: str):
        self.private_key, self.subject = private_key, subject

    def send(self, target: Target, payload: str) -> bool:
        check_endpoint(target.endpoint)
        try:
            with NoRedirects() as http:
                response = webpush({"endpoint": target.endpoint, "keys": {"p256dh": target.p256dh, "auth": target.auth}},
                                   data=payload, vapid_private_key=self.private_key, vapid_claims={"sub": self.subject},
                                   ttl=TTL, timeout=TIMEOUT, requests_session=http)
        except WebPushException as e:
            if e.response is not None and e.response.status_code in (404, 410):
                return False
            raise
        if response.status_code >= 300:
            raise WebPushException(f"Push failed: {response.status_code}")
        return True


# ── 발송 ──────────────────────────────────────────────────


def drop(s: Session, *where) -> None:
    """그 조건의 구독을 지운다(로그아웃·원격 로그아웃·비활성화 등)."""
    s.execute(delete(PushSubscription).where(*where))


def reachable():
    """지금 알려도 되는 구독: 활성 평가자의, 끝나지 않은 세션."""
    idle = LIFETIMES["evaluator"][0]
    return (select(PushSubscription)
            .join(LoginSession, LoginSession.id == PushSubscription.session_id)
            .join(User, User.id == PushSubscription.user_id)
            .where(User.active, User.role == "evaluator", LoginSession.revoked_at.is_(None),
                   LoginSession.last_used_at > now() - idle))


def notify(sessions: sessionmaker, sender: PushSender, kind: str, id: object = None,
           users: list[UUID] | None = None) -> None:
    """users가 없으면 평가자 모두. 요청의 트랜잭션을 마친 뒤에 부른다."""
    payload = json.dumps({"kind": kind} | ({"id": str(id)} if id else {}))
    query = reachable()
    if users is not None:
        query = query.where(PushSubscription.user_id.in_(users))
    with sessions() as s:
        targets = [(row.id, Target(row.endpoint, row.p256dh, row.auth)) for row in s.scalars(query)]
    if not targets:
        return

    def send(item: tuple[UUID, Target]) -> UUID | None:
        try:
            return None if sender.send(item[1], payload) else item[0]
        except Exception as e:  # 한 사람의 실패가 다른 사람의 알림을 막지 않는다. 구독 주소는 기록하지 않는다.
            logging.getLogger("uvicorn.error").warning("Push not delivered: %s", type(e).__name__)
            return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        gone = [id for id in pool.map(send, targets) if id]
    if gone:
        with sessions() as s:
            drop(s, PushSubscription.id.in_(gone))
            s.commit()


def send_due(sessions: sessionmaker, sender: PushSender) -> int:
    """발행 시각이 지났고 아직 알리지 않은 공지를 알린다. 몇 번, 동시에 불러도 공지마다 한 번이다.

    먼저 '알림'으로 적고 보낸다: 도중에 꺼지면 다시 보내지 않는다(두 번 울리는 것보다 낫다).
    """
    with sessions() as s:
        claimed = s.execute(update(Notice)
                            .where(Notice.pushed_at.is_(None), Notice.deleted_at.is_(None), Notice.publish_at <= now())
                            .values(pushed_at=now())
                            .returning(Notice.id, Notice.publish_at)).all()
        s.commit()
    fresh = [id for id, at in claimed if at > now() - STALE]
    for id in fresh:
        notify(sessions, sender, "notice", id)
    return len(fresh)


def send_due_surveys(sessions: sessionmaker, sender: PushSender) -> int:
    """열린 일반 설문 중 아직 알리지 않은 것을 대상에게 알린다. 공지처럼 설문마다 한 번이다."""
    with sessions() as s:
        claimed = s.execute(update(GeneralSurvey)
                            .where(GeneralSurvey.pushed_at.is_(None), GeneralSurvey.published_at.is_not(None),
                                   GeneralSurvey.opens_at <= now())
                            .values(pushed_at=now())
                            .returning(GeneralSurvey.id, GeneralSurvey.opens_at, GeneralSurvey.closes_at,
                                       GeneralSurvey.cohort_ids)).all()
        s.commit()
        fresh = [(id, None if cohorts is None else list(s.scalars(
                    select(CohortMember.user_id).where(CohortMember.cohort_id.in_(cohorts)))))
                 for id, opens, closes, cohorts in claimed
                 if opens > now() - STALE and not (closes and closes <= now())]
    for id, users in fresh:
        notify(sessions, sender, "survey", id, users)
    return len(fresh)


# ── API ───────────────────────────────────────────────────


@router.get("")
def status(request: Request, who: Principal = Depends(principal), s: Session = Depends(session)) -> dict:
    """publicKey가 null이면 서버가 푸시를 보내지 않는다."""
    mine = s.scalar(select(PushSubscription.id).where(PushSubscription.session_id == who.session_id))
    return {"publicKey": request.app.state.settings.vapid_public or None, "subscribed": bool(mine)}


@router.put("/subscription", status_code=204)
def subscribe(body: SubscriptionIn, who: Principal = Depends(principal), s: Session = Depends(session)) -> None:
    """세션마다 하나. 같은 주소(같은 브라우저)가 다른 세션에 남아 있으면 옮긴다."""
    if who.role != "evaluator" or not who.active:
        raise fail(403, "forbidden")
    lock(s, f"push:{body.endpoint}")
    lock(s, f"push-session:{who.session_id}")
    drop(s, (PushSubscription.endpoint == body.endpoint) | (PushSubscription.session_id == who.session_id))
    s.add(PushSubscription(user_id=UUID(who.id), session_id=who.session_id, endpoint=body.endpoint,
                           p256dh=body.keys.p256dh, auth=body.keys.auth))
    s.commit()


@router.delete("/subscription", status_code=204)
def unsubscribe(who: Principal = Depends(principal), s: Session = Depends(session)) -> None:
    drop(s, PushSubscription.session_id == who.session_id)
    s.commit()


@router.get("/missing")
def missing(_: Principal = Depends(staff), s: Session = Depends(session)) -> dict:
    """푸시를 받을 수 없는 활성 평가자."""
    have = reachable().with_only_columns(PushSubscription.user_id)
    rows = s.execute(select(User.id, User.name).where(User.role == "evaluator", User.active, User.id.not_in(have))
                     .order_by(User.name, User.email))
    return {"users": [{"userId": str(id), "name": name} for id, name in rows]}


@router.post("/due")
def due(request: Request) -> dict:
    """예약 발행을 알리는 정기 작업이 부른다. 로그인 대신 KTX_PUSH_CRON_TOKEN을 쓴다."""
    token = request.app.state.settings.push_cron_token
    if not token:
        raise fail(404, "not_found")
    given = request.headers.get("authorization", "")
    if not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
        raise fail(401, "invalid_token")
    sessions, sender = request.app.state.sessions, request.app.state.push
    return {"notices": send_due(sessions, sender), "surveys": send_due_surveys(sessions, sender)}
