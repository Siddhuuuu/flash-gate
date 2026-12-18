"""Add buyer password_hash and partial unique index on pending orders.

Revision ID: 002_security_and_constraints
Revises: 001_initial
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = "002_security_and_constraints"
down_revision = "001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("password_hash", sa.Text(), nullable=True))
    op.create_index(
        "uq_orders_pending_user_event",
        "orders",
        ["user_id", "event_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING'"),
    )


def downgrade() -> None:
    op.drop_index("uq_orders_pending_user_event", table_name="orders")
    op.drop_column("users", "password_hash")
