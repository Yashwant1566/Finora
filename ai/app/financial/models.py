"""Read-only SQLAlchemy mappings for the financial tables owned by the backend.

The AI service never creates, migrates, or writes these tables. Only the
columns required by the eight read tools are mapped. Relationships use
``lazy="raise"`` so an accidental asynchronous lazy load fails loudly instead
of issuing hidden queries.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

JsonType = JSON().with_variant(JSONB, "postgresql")

# The backend migrations own these PostgreSQL enum types. ``create_type=False``
# makes these mappings strictly read-only even if metadata.create_all runs.
TransactionDirection = Enum(
    "debit",
    "credit",
    name="enum_transactions_direction",
    create_type=False,
)
TransactionStatus = Enum(
    "staged",
    "imported",
    "excluded",
    name="enum_transactions_status",
    create_type=False,
)
StatementImportStatus = Enum(
    "uploaded",
    "processing",
    "password_required",
    "needs_review",
    "imported",
    "failed",
    "deleted",
    name="enum_statement_imports_status",
    create_type=False,
)


class Base(DeclarativeBase):
    pass


class TransactionCategory(Base):
    __tablename__ = "transaction_categories"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    slug: Mapped[str] = mapped_column(String(60), nullable=False)
    color: Mapped[str | None] = mapped_column(String(20))
    icon: Mapped[str | None] = mapped_column(String(40))
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False)


class FinancialAccount(Base):
    __tablename__ = "financial_accounts"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    institution_name: Mapped[str | None] = mapped_column(String(120))
    account_type: Mapped[str] = mapped_column(String(32), nullable=False)
    account_number_masked: Mapped[str | None] = mapped_column(String(32))
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class StatementImport(Base):
    __tablename__ = "statement_imports"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    status: Mapped[str] = mapped_column(StatementImportStatus, nullable=False)


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    statement_import_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    financial_account_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True))
    category_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("transaction_categories.id")
    )
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    normalized_description: Mapped[str] = mapped_column(Text, nullable=False)
    direction: Mapped[str] = mapped_column(TransactionDirection, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    signed_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    balance_after: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(TransactionStatus, nullable=False)
    included: Mapped[bool] = mapped_column(Boolean, nullable=False)
    is_duplicate: Mapped[bool] = mapped_column(Boolean, nullable=False)
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    merchant_name: Mapped[str | None] = mapped_column(String(160))
    merchant_key: Mapped[str | None] = mapped_column(String(120))
    financial_role: Mapped[str | None] = mapped_column(String(24))
    is_transfer: Mapped[bool] = mapped_column(Boolean, nullable=False)
    is_refund: Mapped[bool] = mapped_column(Boolean, nullable=False)
    refund_of_transaction_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True))
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JsonType, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    category: Mapped[TransactionCategory | None] = relationship(lazy="raise")


class Budget(Base):
    __tablename__ = "budgets"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    month: Mapped[date] = mapped_column(Date, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    total_limit: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    categories: Mapped[list[BudgetCategory]] = relationship(lazy="raise")


class BudgetCategory(Base):
    __tablename__ = "budget_categories"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    budget_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("budgets.id"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    category_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("transaction_categories.id")
    )
    category_slug: Mapped[str] = mapped_column(String(60), nullable=False)
    limit_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    category: Mapped[TransactionCategory | None] = relationship(lazy="raise")


class SavingsGoal(Base):
    __tablename__ = "savings_goals"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    target_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    current_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    target_date: Mapped[date | None] = mapped_column(Date)
    monthly_contribution: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
