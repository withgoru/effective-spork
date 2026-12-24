"""edit, delete and schedule notices"""

from alembic import op
import sqlalchemy as sa

revision = '0008'
down_revision = '0007'


def at(name: str, default: str = 'now()') -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text(default), nullable=False)


def when(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True)


def number(name: str) -> sa.Column:
    return sa.Column(name, sa.Integer(), server_default='1', nullable=False)


def upgrade() -> None:
    op.add_column('notices', at('publish_at'))
    op.execute('UPDATE notices SET publish_at = created_at')  # 이미 보낸 것은 보낸 때에 발행했다
    op.add_column('notices', number('revision'))
    op.add_column('notices', number('confirm_revision'))
    op.add_column('notices', sa.Column('created_digest', sa.String(), nullable=True))
    op.add_column('notices', when('edited_at'))
    op.add_column('notices', when('deleted_at'))
    op.add_column('notices', sa.Column('deleted_by', sa.Uuid(), nullable=True))
    op.create_foreign_key(op.f('fk_notices_deleted_by'), 'notices', 'users', ['deleted_by'], ['id'])
    op.create_table('notice_edits',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('notice_id', sa.Uuid(), nullable=False),
    sa.Column('editor_id', sa.Uuid(), nullable=False),
    at('received_at'),
    sa.ForeignKeyConstraint(['notice_id'], ['notices.id'], name=op.f('fk_notice_edits_notice_id')),
    sa.ForeignKeyConstraint(['editor_id'], ['users.id'], name=op.f('fk_notice_edits_editor_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_notice_edits'))
    )
    op.create_index(op.f('ix_notice_edits_notice_id'), 'notice_edits', ['notice_id'])


def downgrade() -> None:
    op.drop_index(op.f('ix_notice_edits_notice_id'), table_name='notice_edits')
    op.drop_table('notice_edits')
    op.drop_constraint(op.f('fk_notices_deleted_by'), 'notices', type_='foreignkey')
    for name in ('deleted_by', 'deleted_at', 'edited_at', 'created_digest', 'confirm_revision', 'revision', 'publish_at'):
        op.drop_column('notices', name)
