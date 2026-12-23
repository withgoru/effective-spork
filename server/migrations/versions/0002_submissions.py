"""submissions"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0002'
down_revision = '0001'


def upgrade() -> None:
    op.add_column('evaluations', sa.Column('first_submitted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('evaluations', sa.Column('latest_submitted_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table('submissions',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('device_id', sa.Uuid(), nullable=False),
    sa.Column('device_submitted_at', sa.BigInteger(), nullable=False),
    sa.Column('request', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('answers', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('photos', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['evaluation_id'], ['evaluations.id'], name=op.f('fk_submissions_evaluation_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_submissions'))
    )
    op.create_index(op.f('ix_submissions_evaluation_id'), 'submissions', ['evaluation_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_submissions_evaluation_id'), table_name='submissions')
    op.drop_table('submissions')
    op.drop_column('evaluations', 'latest_submitted_at')
    op.drop_column('evaluations', 'first_submitted_at')
