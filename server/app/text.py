"""사람이 쓴 글의 길이·문자 제한."""

import re
from typing import Annotated

from pydantic import AfterValidator, Field

from .validation import invisible


def _clean(value: str) -> str:
    value.encode()  # 짝 없는 서로게이트는 저장할 수 없다(UnicodeEncodeError는 ValueError)
    if invisible(value):
        raise ValueError("blank")
    return value


# 한 줄: 제어 문자와 줄바꿈 문자(U+0085, U+2028, U+2029) 불가. 여러 줄: 탭과 줄바꿈만 허용
Title = Annotated[str, Field(max_length=200, pattern=r"^[^\x00-\x1f\x7f\x85\u2028\u2029]+$"), AfterValidator(_clean)]


def _body(value: str) -> str:
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", value):
        raise ValueError("control characters are not allowed")
    return _clean(value)


Message = Annotated[str, Field(max_length=4000), AfterValidator(_body)]
NoticeBody = Annotated[str, Field(max_length=10000), AfterValidator(_body)]
