"""review and cohort link"""

from alembic import op
import sqlalchemy as sa

revision = '0004'
down_revision = '0003'


def upgrade() -> None:
    op.add_column('evaluations', sa.Column('cohort_id', sa.Uuid(), nullable=True))
    op.add_column('evaluations', sa.Column('review_status', sa.String(), nullable=True))
    op.add_column('evaluations', sa.Column('reviewed_submission_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_evaluations_cohort_id'), 'evaluations', ['cohort_id'], unique=False)
    op.create_foreign_key(op.f('fk_evaluations_cohort_id'), 'evaluations', 'cohorts', ['cohort_id'], ['id'])
    op.create_table('reviews',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('evaluation_id', sa.Uuid(), nullable=False),
    sa.Column('submission_id', sa.Uuid(), nullable=False),
    sa.Column('action', sa.String(), nullable=False),
    sa.Column('reason_code', sa.String(), nullable=True),
    sa.Column('reason', sa.String(), nullable=True),
    sa.Column('actor', sa.String(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['evaluation_id'], ['evaluations.id'], name=op.f('fk_reviews_evaluation_id')),
    sa.ForeignKeyConstraint(['submission_id'], ['submissions.id'], name=op.f('fk_reviews_submission_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_reviews'))
    )
    op.create_index(op.f('ix_reviews_evaluation_id'), 'reviews', ['evaluation_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_reviews_evaluation_id'), table_name='reviews')
    op.drop_table('reviews')
    op.drop_constraint(op.f('fk_evaluations_cohort_id'), 'evaluations', type_='foreignkey')
    op.drop_index(op.f('ix_evaluations_cohort_id'), table_name='evaluations')
    op.drop_column('evaluations', 'reviewed_submission_id')
    op.drop_column('evaluations', 'review_status')
    op.drop_column('evaluations', 'cohort_id')
