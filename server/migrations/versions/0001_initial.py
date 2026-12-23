"""initial"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0001'
down_revision = None


def upgrade() -> None:
    op.create_table('deletions',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.String(), nullable=False),
    sa.Column('owner_id', sa.String(), nullable=False),
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id', 'kind', name=op.f('pk_deletions'))
    )
    op.create_table('survey_versions',
    sa.Column('id', sa.String(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('definition', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id', 'version', name=op.f('pk_survey_versions'))
    )
    op.create_table('evaluations',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('owner_id', sa.String(), nullable=False),
    sa.Column('survey_id', sa.String(), nullable=False),
    sa.Column('survey_version', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.BigInteger(), nullable=False),
    sa.Column('updated_at', sa.BigInteger(), nullable=False),
    sa.Column('last_stage', sa.String(), nullable=True),
    sa.Column('last_question', sa.String(), nullable=True),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['survey_id', 'survey_version'], ['survey_versions.id', 'survey_versions.version'], name=op.f('fk_evaluations_survey_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_evaluations'))
    )
    op.create_index(op.f('ix_evaluations_owner_id'), 'evaluations', ['owner_id'], unique=False)
    op.create_table('answer_writes',
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('stage_id', sa.String(), nullable=False),
    sa.Column('question_id', sa.String(), nullable=False),
    sa.Column('device_id', sa.Uuid(), nullable=False),
    sa.Column('local_rev', sa.Integer(), nullable=False),
    sa.Column('base_server_rev', sa.Integer(), nullable=False),
    sa.Column('value', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('status', sa.String(), nullable=False),
    sa.Column('server_rev', sa.Integer(), nullable=False),
    sa.Column('displaced_rev', sa.Integer(), nullable=True),
    sa.Column('displaced_value', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['evaluation_id'], ['evaluations.id'], name=op.f('fk_answer_writes_evaluation_id')),
    sa.PrimaryKeyConstraint('evaluation_id', 'stage_id', 'question_id', 'device_id', 'local_rev', name=op.f('pk_answer_writes'))
    )
    op.create_table('answers',
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('stage_id', sa.String(), nullable=False),
    sa.Column('question_id', sa.String(), nullable=False),
    sa.Column('value', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('server_rev', sa.Integer(), nullable=False),
    sa.Column('device_id', sa.Uuid(), nullable=False),
    sa.Column('updated_at', sa.BigInteger(), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['evaluation_id'], ['evaluations.id'], name=op.f('fk_answers_evaluation_id')),
    sa.PrimaryKeyConstraint('evaluation_id', 'stage_id', 'question_id', name=op.f('pk_answers'))
    )
    op.create_table('photos',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('stage_id', sa.String(), nullable=False),
    sa.Column('question_id', sa.String(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('type', sa.String(), nullable=False),
    sa.Column('size', sa.Integer(), nullable=False),
    sa.Column('sha256', sa.String(), nullable=False),
    sa.Column('added_at', sa.BigInteger(), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['evaluation_id'], ['evaluations.id'], name=op.f('fk_photos_evaluation_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_photos'))
    )
    op.create_index(op.f('ix_photos_evaluation_id'), 'photos', ['evaluation_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_photos_evaluation_id'), table_name='photos')
    op.drop_table('photos')
    op.drop_table('answers')
    op.drop_table('answer_writes')
    op.drop_index(op.f('ix_evaluations_owner_id'), table_name='evaluations')
    op.drop_table('evaluations')
    op.drop_table('survey_versions')
    op.drop_table('deletions')
