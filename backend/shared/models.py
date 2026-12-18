"""SQLAlchemy ORM models — matches PRD §10 data model exactly."""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Integer, Text, Boolean, ForeignKey,
    DateTime, func, CheckConstraint, Index, UniqueConstraint, text
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .database import Base


class Organizer(Base):
    __tablename__ = "organizers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(Text, unique=True, nullable=False)
    password = Column(Text, nullable=False)  # bcrypt hashed
    name = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    events = relationship("Event", back_populates="organizer", cascade="all, delete-orphan")


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint("total_inventory > 0", name="ck_events_inventory_positive"),
        Index("idx_events_organizer", "organizer_id"),
        Index("idx_events_slug", "slug"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organizer_id = Column(UUID(as_uuid=True), ForeignKey("organizers.id", ondelete="CASCADE"), nullable=False)
    name = Column(Text, nullable=False)
    slug = Column(Text, unique=True, nullable=False)
    venue = Column(Text)
    description = Column(Text)
    banner_url = Column(Text)
    starts_at = Column(DateTime(timezone=True))
    total_inventory = Column(Integer, nullable=False)
    price_paise = Column(Integer, nullable=False, default=0)  # 0 = free
    status = Column(Text, nullable=False, default="draft")  # draft|live|paused|sold_out|ended
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organizer = relationship("Organizer", back_populates="events")
    inventory = relationship("Inventory", back_populates="event", uselist=False, cascade="all, delete-orphan")
    orders = relationship("Order", back_populates="event")


class Inventory(Base):
    __tablename__ = "inventory"

    event_id = Column(UUID(as_uuid=True), ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    available_count = Column(Integer, nullable=False)
    version = Column(Integer, nullable=False, default=0)  # optimistic lock column

    event = relationship("Event", back_populates="inventory")


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(Text, unique=True, nullable=False)
    name = Column(Text)
    password_hash = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    orders = relationship("Order", back_populates="user")


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        Index("idx_orders_user", "user_id"),
        Index("idx_orders_event", "event_id"),
        Index("idx_orders_status", "status"),
        Index("idx_orders_expires", "expires_at", postgresql_where="status = 'PENDING'"),
        Index(
            "uq_orders_pending_user_event",
            "user_id",
            "event_id",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    event_id = Column(UUID(as_uuid=True), ForeignKey("events.id"), nullable=False)
    status = Column(Text, nullable=False, default="PENDING")  # PENDING|CONFIRMED|EXPIRED|FAILED
    idempotency_key = Column(Text, unique=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    confirmed_at = Column(DateTime(timezone=True))
    expires_at = Column(DateTime(timezone=True))

    user = relationship("User", back_populates="orders")
    event = relationship("Event", back_populates="orders")
    payment = relationship("Payment", back_populates="order", uselist=False)
    notification_logs = relationship("NotificationLog", back_populates="order")


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        Index("idx_payments_order", "order_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_id = Column(UUID(as_uuid=True), ForeignKey("orders.id"), unique=True, nullable=False)
    stripe_payment_intent_id = Column(Text, unique=True)
    status = Column(Text)
    idempotency_key = Column(Text, unique=True, nullable=False)
    amount_paise = Column(Integer)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    order = relationship("Order", back_populates="payment")


class NotificationLog(Base):
    __tablename__ = "notification_log"
    __table_args__ = (
        Index("idx_notif_order", "order_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_id = Column(UUID(as_uuid=True), ForeignKey("orders.id"))
    type = Column(Text, nullable=False)       # confirmation | sellout
    recipient = Column(Text, nullable=False)
    resend_id = Column(Text)                  # Resend message ID for dedup
    sent_at = Column(DateTime(timezone=True), server_default=func.now())

    order = relationship("Order", back_populates="notification_logs")
