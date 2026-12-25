"""general surveys (named and anonymous)"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0010'
down_revision = '0009'


def when(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False)


def ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], [f'{target}.id'], name=op.f(f'fk_{table}_{column}'))


def upgrade() -> None:
    op.create_table('general_surveys',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('draft', postgresql.JSONB(), nullable=False),
    sa.Column('anonymous', sa.Boolean(), nullable=False),
    sa.Column('cohort_ids', postgresql.ARRAY(sa.Uuid()), nullable=True),
    when('opens_at'),
    when('closes_at'),
    sa.Column('rev', sa.Integer(), nullable=False),
    when('published_at'),
    when('pushed_at'),
    now('created_at'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_general_surveys'))
    )
    op.create_table('general_drafts',
    sa.Column('survey_id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('answers', postgresql.JSONB(), nullable=False),
    sa.Column('rev', sa.Integer(), nullable=False),
    ref('general_drafts', 'survey_id', 'general_surveys'),
    ref('general_drafts', 'user_id', 'users'),
    sa.PrimaryKeyConstraint('survey_id', 'user_id', name=op.f('pk_general_drafts'))
    )
    op.create_table('general_responses',
    sa.Column('survey_id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('answers', postgresql.JSONB(), nullable=False),
    now('submitted_at'),
    ref('general_responses', 'survey_id', 'general_surveys'),
    ref('general_responses', 'user_id', 'users'),
    sa.PrimaryKeyConstraint('survey_id', 'user_id', name=op.f('pk_general_responses'))
    )
    op.create_table('general_anonymous',
    sa.Column('survey_id', sa.Uuid(), nullable=False),
    sa.Column('participants', postgresql.ARRAY(sa.Uuid()), nullable=False),
    sa.Column('tallies', postgresql.JSONB(), nullable=False),
    ref('general_anonymous', 'survey_id', 'general_surveys'),
    sa.PrimaryKeyConstraint('survey_id', name=op.f('pk_general_anonymous'))
    )


def downgrade() -> None:
    for name in ('general_anonymous', 'general_responses', 'general_drafts', 'general_surveys'):
        op.drop_table(name)
