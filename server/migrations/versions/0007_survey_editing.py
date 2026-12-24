"""survey editing, cohort survey; seed the built-in monitoring survey as version 1"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0007'
down_revision = '0005'  # 0006(#94)과 병렬로 만들었다. 합칠 때 '0006'으로 바꾼다.

SURVEY_ID = 'monitoring'


def rating(id: str, label: str) -> dict:
    return {'id': id, 'type': 'rating', 'label': label, 'required': True}


def note(id: str, label: str) -> dict:
    return {'id': id, 'type': 'long', 'label': label, 'required': False}


def crew(id: str, label: str, hint: str) -> dict:
    return {'id': id, 'type': 'short', 'label': label, 'hint': hint, 'required': True, 'sensitive': True}


def stage(id: str, name: str, when: str, *questions: dict) -> dict:
    return {'id': id, 'name': name, 'when': when, 'questions': list(questions)}


# 이 시점의 앱 내장 설문(web/src/lib/survey/schema.ts, trial v3)을 그대로 옮긴 것. 뒤에 고치지 않는다.
# 문항 ID가 같아 내보내기의 열이 이어진다. 기존 trial 정의와 평가는 건드리지 않는다.
DEFINITION = {'title': '열차 서비스 모니터링 평가', 'stages': [
    stage('ticket', '승차권 정보', 'always', {'id': 'ticket', 'type': 'ticket', 'label': '승차권 정보', 'required': True}),
    stage('before', '출발 전', 'boardedAtOrigin',
          rating('before-uniform', '지정 근무복 착용(청결, 단정)'),
          rating('before-ontime', '영접인사 시간 준수'),
          rating('before-greet', '인사(30도) 및 안내(바른자세, 적극성)'),
          rating('before-signal', '수신호 시행'),
          note('before-note', '출발역 기타 의견')),
    stage('during', '운행 중', 'always',
          crew('crew-name', '대상승무원 성명', '모르면 "미상"이라고 적어 주세요.'),
          crew('crew-look', '대상승무원 인상착의', '알아볼 수 있는 특징을 적어 주세요.'),
          rating('during-inquiry', '고객 문의사항 확인 및 응답'),
          rating('during-speech', '올바른 화법 및 정중한 응대'),
          rating('during-patrol', '객실 순회 적정성 및 목례(15도)'),
          rating('during-clean', '객실(선반 포함) 및 통로 청결'),
          rating('during-special', '특실 직접 서비스(2회: 출발 후, 대전·익산 출발 후)'),
          note('during-note', '운행중 기타 의견')),
    stage('stop', '도중 하차역', 'intermediate',
          rating('stop-alight', '우선하차'),
          rating('stop-door', '승강문·발판 지적확인'),
          rating('stop-greet', '인사(15도) 및 안내'),
          rating('stop-signal', '수신호'),
          rating('stop-announce', '안내방송 적의시행(방송품질 포함)'),
          note('stop-note', '도중 하차역 기타 의견')),
    stage('after', '도착 후', 'alightedAtTerminus',
          rating('after-alight', '우선하차'),
          rating('after-door', '승강문·발판 지적확인'),
          rating('after-greet', '인사(15도) 및 안내(바른자세, 적극성)'),
          rating('after-patrol', '종착순회(미하차 고객·유실물 확인)'),
          note('after-note', '도착후 기타 의견')),
    stage('end', '마무리', 'always',
          {'id': 'ticket-photo', 'type': 'photo', 'label': '승차권 사진 (최대 5장)', 'required': True},
          {'id': 'opinion', 'type': 'long', 'label': '점검자 의견 (없으면 "의견 없음")', 'required': True}),
]}


def upgrade() -> None:
    surveys = op.create_table('surveys',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('draft', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('rev', sa.Integer(), nullable=False),
        sa.Column('published_rev', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_surveys')))
    op.add_column('cohorts', sa.Column('survey_id', sa.String(), nullable=True))
    op.add_column('cohorts', sa.Column('survey_version', sa.Integer(), nullable=True))
    op.create_foreign_key(op.f('fk_cohorts_survey_id'), 'cohorts', 'survey_versions',
                          ['survey_id', 'survey_version'], ['id', 'version'])
    versions = sa.table('survey_versions', sa.column('id', sa.String), sa.column('version', sa.Integer),
                        sa.column('definition', postgresql.JSONB))
    # 누가 이미 이 ID를 썼으면 덮지 않고, 그 설문을 편집기에 넣지도 않는다
    if not op.get_bind().scalar(sa.select(sa.func.count()).select_from(versions).where(versions.c.id == SURVEY_ID)):
        op.bulk_insert(versions, [{'id': SURVEY_ID, 'version': 1, 'definition': DEFINITION | {'id': SURVEY_ID, 'version': 1}}])
        op.bulk_insert(surveys, [{'id': SURVEY_ID, 'draft': DEFINITION, 'rev': 1, 'published_rev': 1}])


def downgrade() -> None:
    # 배포본은 평가가 쓰고 있을 수 있어 남긴다
    op.drop_constraint(op.f('fk_cohorts_survey_id'), 'cohorts', type_='foreignkey')
    op.drop_column('cohorts', 'survey_version')
    op.drop_column('cohorts', 'survey_id')
    op.drop_table('surveys')
