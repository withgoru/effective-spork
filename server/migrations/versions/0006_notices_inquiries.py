"""notices and inquiry threads"""

from alembic import op
import sqlalchemy as sa

revision = '0006'
down_revision = '0005'


def at(name: str, default: str = 'now()') -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text(default), nullable=False)


def fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column], [f'{target}.id'], name=op.f(f'fk_{table}_{column}'))


def upgrade() -> None:
    op.create_table('notices',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    sa.Column('body', sa.String(), nullable=False),
    sa.Column('important', sa.Boolean(), nullable=False),
    sa.Column('author_id', sa.Uuid(), nullable=False),
    at('created_at'),
    fk('notices', 'author_id', 'users'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_notices'))
    )
    op.create_table('notice_reads',
    sa.Column('notice_id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    at('read_at'),
    fk('notice_reads', 'notice_id', 'notices'),
    fk('notice_reads', 'user_id', 'users'),
    sa.PrimaryKeyConstraint('notice_id', 'user_id', name=op.f('pk_notice_reads'))
    )
    op.create_table('inquiries',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('evaluator_id', sa.Uuid(), nullable=False),
    sa.Column('created_by', sa.Uuid(), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    at('created_at'),
    fk('inquiries', 'evaluator_id', 'users'),
    fk('inquiries', 'created_by', 'users'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_inquiries'))
    )
    op.create_index(op.f('ix_inquiries_evaluator_id'), 'inquiries', ['evaluator_id'], unique=False)
    op.create_table('inquiry_messages',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('inquiry_id', sa.Uuid(), nullable=False),
    sa.Column('author_id', sa.Uuid(), nullable=False),
    sa.Column('from_staff', sa.Boolean(), nullable=False),
    sa.Column('body', sa.String(), nullable=False),
    at('received_at', 'clock_timestamp()'),
    fk('inquiry_messages', 'inquiry_id', 'inquiries'),
    fk('inquiry_messages', 'author_id', 'users'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_inquiry_messages'))
    )
    op.create_index(op.f('ix_inquiry_messages_inquiry_id'), 'inquiry_messages', ['inquiry_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_inquiry_messages_inquiry_id'), table_name='inquiry_messages')
    op.drop_table('inquiry_messages')
    op.drop_index(op.f('ix_inquiries_evaluator_id'), table_name='inquiries')
    op.drop_table('inquiries')
    op.drop_table('notice_reads')
    op.drop_table('notices')
