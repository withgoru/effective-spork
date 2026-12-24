"""login failure kind"""

from alembic import op
import sqlalchemy as sa

revision = '0005'
down_revision = '0004'


def upgrade() -> None:
    op.add_column('login_failures', sa.Column('kind', sa.String(), server_default='email', nullable=False))


def downgrade() -> None:
    op.drop_column('login_failures', 'kind')
