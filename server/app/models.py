from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, ForeignKeyConstraint, MetaData, Uuid, func, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "pk": "pk_%(table_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "ix": "ix_%(table_name)s_%(column_0_name)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
        }
    )
    type_annotation_map = {datetime: DateTime(timezone=True), dict: JSONB}


received = lambda: mapped_column(server_default=func.now())  # noqa: E731


class SurveyVersion(Base):
    """배포한 정의는 고치지 않는다."""

    __tablename__ = "survey_versions"
    id: Mapped[str] = mapped_column(primary_key=True)
    version: Mapped[int] = mapped_column(primary_key=True)
    definition: Mapped[dict]
    received_at: Mapped[datetime] = received()


class Survey(Base):
    """편집기로 만드는 설문의 임시 저장본. 배포본은 survey_versions에 있고 id가 같다."""

    __tablename__ = "surveys"
    id: Mapped[str] = mapped_column(primary_key=True)
    draft: Mapped[dict]  # id·version이 없는 정의
    rev: Mapped[int]  # draft를 고칠 때마다 오른다
    published_rev: Mapped[int | None]  # 마지막으로 배포한 rev
    created_at: Mapped[datetime] = received()
    updated_at: Mapped[datetime] = received()


class Evaluation(Base):
    __tablename__ = "evaluations"
    __table_args__ = (ForeignKeyConstraint(["survey_id", "survey_version"], ["survey_versions.id", "survey_versions.version"]),)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_id: Mapped[str] = mapped_column(index=True)
    survey_id: Mapped[str]
    survey_version: Mapped[int]
    # 기기 시각(ms). 기한 판정에는 쓰지 않고 received_at을 쓴다.
    created_at: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[int] = mapped_column(BigInteger)
    last_stage: Mapped[str | None]
    last_question: Mapped[str | None]
    received_at: Mapped[datetime] = received()
    # 제출본이 처음·마지막으로 서버에 도착한 시각. 기한 표시는 이 값으로 계산한다(review.deadline_flags).
    first_submitted_at: Mapped[datetime | None]
    latest_submitted_at: Mapped[datetime | None]
    cohort_id: Mapped[UUID | None] = mapped_column(ForeignKey("cohorts.id"), index=True)  # 정하지 못하면 비움
    # 확정(confirmed)·불인정(rejected). 판정한 제출본을 함께 적는다. 이력은 reviews에 있다.
    review_status: Mapped[str | None]
    reviewed_submission_id: Mapped[UUID | None]


class Submission(Base):
    """제출할 때마다 하나씩 남기는 제출본. 만든 뒤에는 고치지 않는다."""

    __tablename__ = "submissions"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    evaluation_id: Mapped[UUID] = mapped_column(ForeignKey("evaluations.id"), index=True)
    device_id: Mapped[UUID]
    device_submitted_at: Mapped[int] = mapped_column(BigInteger)  # 참고용
    request: Mapped[dict]  # 받은 그대로. 같은 ID의 재전송인지 확인한다
    answers: Mapped[list] = mapped_column(JSONB)
    photos: Mapped[list] = mapped_column(JSONB)
    received_at: Mapped[datetime] = received()


class Deletion(Base):
    """삭제 기록. 늦게 도착한 옛 초안·사진을 막는다. 행과 답은 지우지 않는다(파기 정책 미정)."""

    __tablename__ = "deletions"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(primary_key=True)  # evaluation | photo
    owner_id: Mapped[str]
    evaluation_id: Mapped[UUID]
    received_at: Mapped[datetime] = received()


class Answer(Base):
    """평가+단계+문항당 한 행: 현재 값."""

    __tablename__ = "answers"
    evaluation_id: Mapped[UUID] = mapped_column(ForeignKey("evaluations.id"), primary_key=True)
    stage_id: Mapped[str] = mapped_column(primary_key=True)
    question_id: Mapped[str] = mapped_column(primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB, nullable=False)
    server_rev: Mapped[int]
    device_id: Mapped[UUID]  # 현재 값을 쓴 기기
    updated_at: Mapped[int] = mapped_column(BigInteger)
    received_at: Mapped[datetime] = received()


class AnswerWrite(Base):
    """받은 쓰기의 기록(추가만 한다). 값의 이력이며, 재전송에 같은 결과를 돌려주는 근거다."""

    __tablename__ = "answer_writes"
    evaluation_id: Mapped[UUID] = mapped_column(ForeignKey("evaluations.id"), primary_key=True)
    stage_id: Mapped[str] = mapped_column(primary_key=True)
    question_id: Mapped[str] = mapped_column(primary_key=True)
    device_id: Mapped[UUID] = mapped_column(primary_key=True)
    local_rev: Mapped[int] = mapped_column(primary_key=True)
    base_server_rev: Mapped[int]
    value: Mapped[dict] = mapped_column(JSONB, nullable=False)
    status: Mapped[str]
    server_rev: Mapped[int]
    # 이 쓰기가 다른 기기의 값을 밀어냈을 때만 채운다
    displaced_rev: Mapped[int | None]
    displaced_value: Mapped[dict | None] = mapped_column(JSONB(none_as_null=False))
    received_at: Mapped[datetime] = received()


class Photo(Base):
    __tablename__ = "photos"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    evaluation_id: Mapped[UUID] = mapped_column(ForeignKey("evaluations.id"), index=True)
    stage_id: Mapped[str]
    question_id: Mapped[str]
    name: Mapped[str]
    type: Mapped[str]
    size: Mapped[int]
    sha256: Mapped[str]
    added_at: Mapped[int] = mapped_column(BigInteger)
    received_at: Mapped[datetime] = received()


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(unique=True)  # 소문자로 저장한다
    name: Mapped[str]
    role: Mapped[str]  # evaluator | admin | operator. operator는 app.cli로만 만든다
    active: Mapped[bool] = mapped_column(server_default=text("true"))
    deactivated_at: Mapped[datetime | None]
    totp_version: Mapped[int] = mapped_column(server_default=text("0"))  # 0이면 미등록
    totp_step: Mapped[int] = mapped_column(BigInteger, server_default=text("0"))  # 마지막으로 쓴 구간
    created_at: Mapped[datetime] = received()


class LoginSession(Base):
    """행은 지우지 않는다. 원격 로그아웃한 기기가 언제 다시 와도 알아봐야 한다."""

    __tablename__ = "login_sessions"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(unique=True)
    device_id: Mapped[UUID] = mapped_column(index=True)
    user_agent: Mapped[str]
    created_at: Mapped[datetime] = received()
    last_used_at: Mapped[datetime] = received()
    revoked_at: Mapped[datetime | None]
    revoked_reason: Mapped[str | None]  # logout | remote | replaced | role_changed | totp_reset
    wiped_at: Mapped[datetime | None]  # 원격 로그아웃한 기기가 삭제를 알려 온 시각


class LoginCode(Base):
    """등록되지 않은 이메일의 요청도 같은 모양으로 남긴다(user_id 없음)."""

    __tablename__ = "login_codes"
    id: Mapped[int] = mapped_column(primary_key=True)
    email_key: Mapped[str] = mapped_column(index=True)
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    ip: Mapped[str] = mapped_column(index=True)
    kind: Mapped[str]  # email | operator
    code_hash: Mapped[str]
    attempts: Mapped[int] = mapped_column(server_default=text("0"))
    created_at: Mapped[datetime] = received()
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]


class LoginFailure(Base):
    __tablename__ = "login_failures"
    id: Mapped[int] = mapped_column(primary_key=True)
    email_key: Mapped[str] = mapped_column(index=True)
    ip: Mapped[str] = mapped_column(index=True)
    kind: Mapped[str] = mapped_column(server_default="email")  # 틀린 코드의 종류: email | operator
    at: Mapped[datetime] = received()


class Cohort(Base):
    __tablename__ = "cohorts"
    __table_args__ = (ForeignKeyConstraint(["survey_id", "survey_version"], ["survey_versions.id", "survey_versions.version"]),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    status: Mapped[str]  # preparing | running | ended
    # 새 평가에 쓰는 배포본. 둘 다 있거나 둘 다 없다
    survey_id: Mapped[str | None]
    survey_version: Mapped[int | None]
    ended_at: Mapped[datetime | None]
    forced: Mapped[bool] = mapped_column(server_default=text("false"))
    created_at: Mapped[datetime] = received()


class CohortMember(Base):
    __tablename__ = "cohort_members"
    cohort_id: Mapped[UUID] = mapped_column(ForeignKey("cohorts.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)


class Review(Base):
    """확정·불인정·해제 이력(추가만 한다)."""

    __tablename__ = "reviews"
    id: Mapped[int] = mapped_column(primary_key=True)
    evaluation_id: Mapped[UUID] = mapped_column(ForeignKey("evaluations.id"), index=True)
    submission_id: Mapped[UUID] = mapped_column(ForeignKey("submissions.id"))
    action: Mapped[str]  # confirmed | rejected | undone
    reason_code: Mapped[str | None]
    reason: Mapped[str | None]
    actor: Mapped[str]
    at: Mapped[datetime] = received()


class Audit(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor: Mapped[str]  # 사용자 ID 또는 "cli"
    action: Mapped[str]
    target: Mapped[str]
    detail: Mapped[dict]
    at: Mapped[datetime] = received()


class Notice(Base):
    """보낸 공지. 지우면 제목·본문을 비우고 누가 언제 지웠는지만 남긴다."""

    __tablename__ = "notices"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    title: Mapped[str]
    body: Mapped[str]
    important: Mapped[bool]
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = received()
    publish_at: Mapped[datetime] = received()  # 이 시각부터 평가자에게 보인다
    revision: Mapped[int] = mapped_column(server_default="1")  # 고칠 때마다 1씩
    confirm_revision: Mapped[int] = mapped_column(server_default="1")  # 이보다 앞 판의 "확인"은 세지 않는다
    created_digest: Mapped[str | None]  # 처음 보낸 내용. 고친 뒤에 온 재전송도 알아본다
    edited_at: Mapped[datetime | None]  # 발행한 뒤에 고친 시각
    pushed_at: Mapped[datetime | None]  # 푸시를 보내기로 한 시각. 있으면 다시 보내지 않는다
    deleted_at: Mapped[datetime | None]
    deleted_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))


class NoticeEdit(Base):
    """받은 수정. 재전송을 알아보고, 누가 언제 고쳤는지 남긴다. 내용은 두지 않는다."""

    __tablename__ = "notice_edits"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    notice_id: Mapped[UUID] = mapped_column(ForeignKey("notices.id"), index=True)
    editor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    received_at: Mapped[datetime] = received()


class NoticeRead(Base):
    __tablename__ = "notice_reads"
    notice_id: Mapped[UUID] = mapped_column(ForeignKey("notices.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    read_at: Mapped[datetime] = received()


class PushSubscription(Base):
    """이 로그인 세션의 브라우저로 보내는 웹 푸시 주소. 세션이 끝나면 지운다."""

    __tablename__ = "push_subscriptions"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    session_id: Mapped[UUID] = mapped_column(ForeignKey("login_sessions.id"), unique=True)
    endpoint: Mapped[str] = mapped_column(unique=True)
    p256dh: Mapped[str]
    auth: Mapped[str]
    created_at: Mapped[datetime] = received()


class Inquiry(Base):
    """문의 스레드: 평가자 한 사람과 관리자·운영자 사이의 대화."""

    __tablename__ = "inquiries"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    evaluator_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str]
    created_at: Mapped[datetime] = received()


class InquiryMessage(Base):
    __tablename__ = "inquiry_messages"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    inquiry_id: Mapped[UUID] = mapped_column(ForeignKey("inquiries.id"), index=True)
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    from_staff: Mapped[bool]  # 쓴 때의 입장. 역할이 바뀌어도 그대로다
    body: Mapped[str]
    # 순서를 정하는 값. 트랜잭션 시작이 아니라 잠금을 얻고 넣는 순간이어야 한다
    received_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())


class GeneralSurvey(Base):
    """일반 설문. 배포(published_at)한 뒤에는 정의·익명 여부·대상을 바꾸지 않는다."""

    __tablename__ = "general_surveys"
    id: Mapped[UUID] = mapped_column(primary_key=True)  # 기기가 만든다
    draft: Mapped[dict]  # 정의. 배포하면 그대로 배포본이다
    anonymous: Mapped[bool]
    cohort_ids: Mapped[list[UUID] | None] = mapped_column(ARRAY(Uuid))  # None이면 활성 평가자 모두
    opens_at: Mapped[datetime | None]
    closes_at: Mapped[datetime | None]
    rev: Mapped[int]
    published_at: Mapped[datetime | None]
    pushed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = received()


class GeneralDraft(Base):
    """기명 설문의 작성 중인 답. 익명 설문의 초안은 휴대폰에만 있다."""

    __tablename__ = "general_drafts"
    survey_id: Mapped[UUID] = mapped_column(ForeignKey("general_surveys.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    answers: Mapped[dict]
    rev: Mapped[int]


class GeneralResponse(Base):
    """기명 설문의 응답. 고치지 않는다."""

    __tablename__ = "general_responses"
    survey_id: Mapped[UUID] = mapped_column(ForeignKey("general_surveys.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    answers: Mapped[dict]
    submitted_at: Mapped[datetime] = received()


class GeneralAnonymous(Base):
    """익명 설문의 모든 것. 설문마다 한 행이며 배포할 때 만든다.

    사람마다의 행, 응답 ID, 시각을 두지 않는다. 누가 답했는지(participants)와 무엇을 답했는지(tallies)는
    각각 정렬해 두어 도착 순서가 남지 않고, 답은 문항별로 흩어 한 사람의 답끼리도 이을 수 없다.
    """

    __tablename__ = "general_anonymous"
    survey_id: Mapped[UUID] = mapped_column(ForeignKey("general_surveys.id"), primary_key=True)
    participants: Mapped[list[UUID]] = mapped_column(ARRAY(Uuid))
    tallies: Mapped[dict]  # {questionId: [답, …]}
