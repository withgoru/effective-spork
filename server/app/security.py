"""코드·토큰 해시와 TOTP(RFC 6238)."""

import base64
import hashlib
import hmac
import struct
import time


def keyed(secret: str, *parts: str) -> str:
    """비밀 키를 쓰는 해시. 6자리 코드는 DB가 새어도 키 없이는 맞춰 볼 수 없어야 한다."""
    return hmac.new(secret.encode(), "\x1f".join(parts).encode(), hashlib.sha256).hexdigest()


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()  # 256비트 난수라 키가 필요 없다


def totp_secret(secret: str, user_id: object, version: int) -> bytes:
    """DB에 비밀값을 두지 않고 서버 키에서 만든다. version을 올리면 새 값이 된다."""
    return bytes.fromhex(keyed(secret, "totp", str(user_id), str(version)))[:20]


def totp_at(key: bytes, step: int) -> str:
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 10**6:06d}"


def totp_step(key: bytes, code: str, after: int) -> int | None:
    """맞는 30초 구간(앞뒤 1칸 허용). 이미 쓴 구간(after 이하)은 받지 않는다."""
    now = int(time.time()) // 30
    for step in (now - 1, now, now + 1):
        if step > after and hmac.compare_digest(totp_at(key, step), code):
            return step
    return None


def totp_uri(key: bytes, email: str) -> str:
    return f"otpauth://totp/KTX:{email}?secret={base64.b32encode(key).decode()}&issuer=KTX"
