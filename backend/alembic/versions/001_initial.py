"""Initial schema — FlashGate PRD v2.0

Revision ID: 001_initial
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '001_initial'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enable UUID extension
    op.execute('CREATE EXTENSION IF NOT EXISTS "pgcrypto"')

    # Organizers
    op.create_table(
        'organizers',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('email', sa.Text(), unique=True, nullable=False),
        sa.Column('password', sa.Text(), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # Events
    op.create_table(
        'events',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('organizer_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('organizers.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('slug', sa.Text(), unique=True, nullable=False),
        sa.Column('venue', sa.Text()),
        sa.Column('description', sa.Text()),
        sa.Column('banner_url', sa.Text()),
        sa.Column('starts_at', sa.DateTime(timezone=True)),
        sa.Column('total_inventory', sa.Integer(), nullable=False),
        sa.Column('price_paise', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('status', sa.Text(), nullable=False, server_default='draft'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint('total_inventory > 0', name='ck_events_inventory_positive'),
    )
    op.create_index('idx_events_organizer', 'events', ['organizer_id'])
    op.create_index('idx_events_slug', 'events', ['slug'])

    # Inventory (optimistic lock target — separate table for isolation)
    op.create_table(
        'inventory',
        sa.Column('event_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('events.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('available_count', sa.Integer(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='0'),
    )

    # Users (buyers)
    op.create_table(
        'users',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('email', sa.Text(), unique=True, nullable=False),
        sa.Column('name', sa.Text()),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # Orders
    op.create_table(
        'orders',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('event_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('events.id'), nullable=False),
        sa.Column('status', sa.Text(), nullable=False, server_default='PENDING'),
        sa.Column('idempotency_key', sa.Text(), unique=True, nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('confirmed_at', sa.DateTime(timezone=True)),
        sa.Column('expires_at', sa.DateTime(timezone=True)),
    )
    op.create_index('idx_orders_user', 'orders', ['user_id'])
    op.create_index('idx_orders_event', 'orders', ['event_id'])
    op.create_index('idx_orders_status', 'orders', ['status'])
    op.execute(
        "CREATE INDEX idx_orders_expires ON orders (expires_at) WHERE status = 'PENDING'"
    )

    # Payments
    op.create_table(
        'payments',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('order_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('orders.id'), unique=True, nullable=False),
        sa.Column('stripe_payment_intent_id', sa.Text(), unique=True),
        sa.Column('status', sa.Text()),
        sa.Column('idempotency_key', sa.Text(), unique=True, nullable=False),
        sa.Column('amount_paise', sa.Integer()),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index('idx_payments_order', 'payments', ['order_id'])

    # Notification log
    op.create_table(
        'notification_log',
        sa.Column('id', postgresql.UUID(as_uuid=True), server_default=sa.text('gen_random_uuid()'), primary_key=True),
        sa.Column('order_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('orders.id')),
        sa.Column('type', sa.Text(), nullable=False),
        sa.Column('recipient', sa.Text(), nullable=False),
        sa.Column('resend_id', sa.Text()),
        sa.Column('sent_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index('idx_notif_order', 'notification_log', ['order_id'])

    # Row Level Security for multi-tenancy defense-in-depth
    op.execute("ALTER TABLE events ENABLE ROW LEVEL SECURITY")
    op.execute("""
        CREATE POLICY events_organizer_isolation ON events
        USING (organizer_id = current_setting('app.current_organizer_id', true)::uuid)
    """)


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS events_organizer_isolation ON events")
    op.drop_table('notification_log')
    op.drop_table('payments')
    op.drop_table('orders')
    op.drop_table('users')
    op.drop_table('inventory')
    op.drop_table('events')
    op.drop_table('organizers')
