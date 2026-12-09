"""Read-only financial calculations for the agent's direct database tools.

This module ports the deterministic backend read engine to Python. It keeps the
backend response shapes, envelopes, field names, and rounding rules so prompts,
tool narration, and the UI continue to understand tool output unchanged.

Only SELECT statements are used. Every query is scoped to the authenticated
user id supplied by the backend for the current agent turn.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .database import FinancialDatabase
from .merchant_rules import (
    is_known_recurring_merchant,
    is_known_subscription_merchant,
    merchant_key_for,
)
from .models import (
    Budget,
    BudgetCategory,
    FinancialAccount,
    SavingsGoal,
    StatementImport,
    Transaction,
)
from .periods import (
    Window,
    is_supported_period,
    month_label,
    percent_change,
    period_window,
    previous_window,
    recent_complete_months,
    round2,
    today_utc,
)

DATA_SOURCE = "imported_statements"
SNAPSHOT_FRESHNESS_MINUTES = 30
NO_DATA_MESSAGE = (
    "No confirmed bank statement transactions are available yet. Upload and confirm a "
    "statement to unlock financial intelligence."
)
DISCLAIMER = (
    "Derived only from transactions the user confirmed from uploaded bank statements. "
    "No bank connection or payment action is involved."
)
DATA_STATE_DISCLAIMER = (
    "Derived from transactions the user confirmed from uploaded bank statements. "
    "No bank connection or payment action is involved."
)
CURRENCY = "INR"
REFUND_WINDOW_DAYS = 120
TRANSFER_WINDOW_DAYS = 4
EPSILON = 2.220446049250313e-16


class FinancialReads(Protocol):
    """The nine read operations exposed to the agent tools."""

    async def get_financial_overview(self, user_id: str) -> dict[str, Any]: ...

    async def get_expense_summary(self, user_id: str, period: str) -> dict[str, Any]: ...

    async def get_category_breakdown(
        self, user_id: str, period: str, limit: int
    ) -> dict[str, Any]: ...

    async def compare_spending_periods(
        self, user_id: str, period_a: str, period_b: str
    ) -> dict[str, Any]: ...

    async def get_recurring_payments(
        self, user_id: str, lookback_months: int, include_income: bool
    ) -> dict[str, Any]: ...

    async def get_budget_status(
        self, user_id: str, month: str | None, budget_id: str | None
    ) -> dict[str, Any]: ...

    async def get_savings_goals(self, user_id: str) -> dict[str, Any]: ...

    async def get_financial_insights(self, user_id: str) -> dict[str, Any]: ...

    async def search_transactions(
        self,
        user_id: str,
        *,
        query: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        direction: str | None = None,
        financial_role: str | None = None,
        min_amount: float | None = None,
        max_amount: float | None = None,
        sort: str = "date_desc",
        limit: int = 20,
        offset: int = 0,
    ) -> dict[str, Any]: ...


class FinancialDataError(RuntimeError):
    """A controlled read failure whose details stay in service logs."""


@dataclass
class TransactionRecord:
    id: str
    statement_import_id: str
    financial_account_id: str | None
    category_id: str | None
    transaction_date: date
    description: str
    normalized_description: str
    direction: str
    amount: float
    signed_amount: float
    balance_after: float | None
    row_index: int
    merchant_name: str | None
    merchant_key: str | None
    financial_role: str | None
    is_transfer: bool
    is_refund: bool
    refund_of_transaction_id: str | None
    is_duplicate: bool
    metadata: dict[str, Any]
    created_at: datetime
    updated_at: datetime
    category_slug: str | None
    category_name: str | None


@dataclass
class AccountRecord:
    id: str
    name: str
    institution_name: str | None
    masked_account_number: str | None
    account_type: str
    currency: str
    created_at: datetime


@dataclass
class BudgetCategoryRecord:
    category_slug: str
    limit_amount: float
    category_name: str | None


@dataclass
class BudgetRecord:
    id: str
    name: str
    month: date
    currency: str
    total_limit: float | None
    notes: str | None
    status: str
    created_at: datetime
    updated_at: datetime
    categories: list[BudgetCategoryRecord] = field(default_factory=list)


@dataclass
class SavingsGoalRecord:
    id: str
    name: str
    target_amount: float
    current_amount: float
    currency: str
    target_date: date | None
    monthly_contribution: float | None
    status: str
    notes: str | None
    created_at: datetime
    updated_at: datetime


@dataclass
class Ledger:
    user_id: str
    transactions: list[TransactionRecord]
    accounts: list[AccountRecord]
    import_count: int
    fingerprint: str
    data_state: dict[str, Any]


def _js_iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    value = value.astimezone(UTC)
    return value.strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}Z"


def _iso_timestamp(value: datetime) -> str:
    return _js_iso(value) or ""


def _iso_date(value: date) -> str:
    return value.isoformat()


def _as_float(value: Any) -> float:
    return float(value or 0)


def _round2(value: float) -> float:
    return round2(value)


def _js_round(value: float) -> float:
    return float(math.floor(value + 0.5))


def format_inr_number(value: float) -> str:
    """Format like JavaScript's ``Number.toLocaleString("en-IN")``.

    Default fraction limits are used: up to three decimal places, no trailing
    zeros. Grouping is the Indian 2-2-3 pattern.
    """
    decimal_value = Decimal(str(value)).quantize(Decimal("0.001"), rounding="ROUND_HALF_UP")
    text = format(decimal_value, "f")
    negative = text.startswith("-")
    if negative:
        text = text[1:]
    integer, _, fraction = text.partition(".")
    fraction = fraction.rstrip("0")
    if len(integer) > 3:
        head, tail = integer[:-3], integer[-3:]
        groups: list[str] = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        integer = ",".join([*groups, tail])
    result = integer + (f".{fraction}" if fraction else "")
    return f"-{result}" if negative else result


def _category_slug(transaction: TransactionRecord) -> str | None:
    return transaction.category_slug


def _category_name(transaction: TransactionRecord) -> str:
    return transaction.category_name or "Uncategorised"


def is_transfer_transaction(transaction: TransactionRecord) -> bool:
    return bool(
        transaction.is_transfer
        or transaction.financial_role == "transfer"
        or _category_slug(transaction) == "transfers"
    )


def is_refund_transaction(transaction: TransactionRecord) -> bool:
    return bool(
        transaction.is_refund
        or transaction.financial_role == "refund"
        or _category_slug(transaction) == "refunds"
    )


def is_investment_transaction(transaction: TransactionRecord) -> bool:
    return bool(
        transaction.financial_role == "investment" or _category_slug(transaction) == "investments"
    )


def is_income_transaction(transaction: TransactionRecord) -> bool:
    if is_refund_transaction(transaction) or is_transfer_transaction(transaction):
        return False
    if is_investment_transaction(transaction):
        return False
    return transaction.direction == "credit" and (
        transaction.financial_role == "income"
        or not transaction.financial_role
        or _category_slug(transaction) in ("salary", "other")
    )


def is_spending_transaction(transaction: TransactionRecord) -> bool:
    return (
        transaction.direction == "debit"
        and not is_transfer_transaction(transaction)
        and not is_investment_transaction(transaction)
        and not is_refund_transaction(transaction)
    )


def transaction_ref(transaction: TransactionRecord) -> dict[str, Any]:
    return {
        "transaction_id": transaction.id,
        "transaction_date": _iso_date(transaction.transaction_date),
        "description": str(transaction.description or "")[:120],
        "amount": _round2(transaction.amount),
        "direction": transaction.direction,
        "category": _category_name(transaction),
        "merchant": transaction.merchant_name,
    }


_TRANSACTION_ROLE_PREDICATES = {
    "income": is_income_transaction,
    "expense": is_spending_transaction,
    "transfer": is_transfer_transaction,
    "investment": is_investment_transaction,
    "refund": is_refund_transaction,
}


def transaction_role(transaction: TransactionRecord) -> str:
    """Return the effective role that summaries assign to one transaction."""
    for role in ("transfer", "refund", "investment", "income", "expense"):
        if _TRANSACTION_ROLE_PREDICATES[role](transaction):
            return role
    return transaction.financial_role or "other"


def search_transaction_ref(transaction: TransactionRecord) -> dict[str, Any]:
    """Return the row detail needed for transaction-level answers."""
    return {
        "transaction_id": transaction.id,
        "transaction_date": _iso_date(transaction.transaction_date),
        "description": str(transaction.description or "")[:200],
        "merchant": transaction.merchant_name,
        "category": _category_name(transaction),
        "amount": _round2(transaction.amount),
        "signed_amount": _round2(transaction.signed_amount),
        "direction": transaction.direction,
        "financial_role": transaction_role(transaction),
        "balance_after": (
            _round2(transaction.balance_after) if transaction.balance_after is not None else None
        ),
    }


def _parse_search_date(value: str | None, label: str) -> date | None:
    if value is None:
        return None
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError) as error:
        raise FinancialDataError(f"Invalid {label} date: {value}") from error


def _query_amount(text: str) -> float | None:
    cleaned = text.strip().replace("₹", "").replace(",", "").replace(" ", "")
    if not cleaned:
        return None
    try:
        value = float(cleaned)
    except ValueError:
        return None
    if value < 0:
        return None
    if value.is_integer() and 1900 <= value <= 2100:
        # A bare year is a date reference, not an amount.
        return None
    return value


def _transaction_search_text(transaction: TransactionRecord) -> str:
    return " ".join(
        (
            transaction.description,
            transaction.normalized_description,
            transaction.merchant_name or "",
            transaction.merchant_key or "",
            _category_name(transaction),
            transaction.category_slug or "",
            transaction.financial_role or "",
            transaction.direction,
            _iso_date(transaction.transaction_date),
            transaction.transaction_date.strftime("%d/%m/%Y"),
            transaction.transaction_date.strftime("%d-%m-%Y"),
            f"{transaction.amount:.2f}",
            f"{transaction.amount:.0f}",
        )
    ).lower()


def _matches_search_query(transaction: TransactionRecord, query: str) -> bool:
    """Match free text against statement fields, dates, and exact amounts.

    A query that is only a number (for example ``45000`` or ``₹45,000``)
    matches the transaction amount directly, so amount follow-ups do not
    depend on the amount appearing in the narration text.
    """
    tokens = query.lower().split()
    if not tokens:
        return True
    amount = _query_amount(query)
    if amount is not None:
        return abs(transaction.amount - amount) < 0.01
    haystack = _transaction_search_text(transaction)
    for token in tokens:
        token_amount = _query_amount(token)
        if token_amount is not None:
            if abs(transaction.amount - token_amount) >= 0.01:
                return False
        elif token not in haystack:
            return False
    return True


def _in_window(transaction: TransactionRecord, window: Window) -> bool:
    return window.start <= transaction.transaction_date <= window.end


def _filter_window(
    transactions: list[TransactionRecord], window: Window
) -> list[TransactionRecord]:
    return [row for row in transactions if _in_window(row, window)]


def _days_between(left: date, right: date) -> int:
    return abs((right - left).days)


def _add_days(value: date, days: int) -> date:
    return value + timedelta(days=days)


def _add_months_clamped(value: date, months: int) -> date:
    target_index = value.month - 1 + months
    year = value.year + target_index // 12
    month = target_index % 12 + 1
    last_day = _month_last_day(year, month)
    return date(year, month, min(value.day, last_day))


def _add_months_js(value: date, months: int) -> date:
    """Match JavaScript ``setUTCMonth`` overflow rather than clamping."""
    target_index = value.month - 1 + months
    year = value.year + target_index // 12
    month = target_index % 12 + 1
    first = date(year, month, 1)
    return first + timedelta(days=value.day - 1)


def _month_last_day(year: int, month: int) -> int:
    if month == 12:
        following = date(year + 1, 1, 1)
    else:
        following = date(year, month + 1, 1)
    return (following - timedelta(days=1)).day


def _date_utc_js(year: int, month_index: int, day: int) -> date:
    normalized_year = year + month_index // 12
    normalized_month = month_index % 12 + 1
    return date(normalized_year, normalized_month, 1) + timedelta(days=day - 1)


def _month_diff(start: date, end: date) -> int:
    return (
        (end.year - start.year) * 12
        + (end.month - start.month)
        + (0 if end.day >= start.day else -1)
    )


def _median(values: list[float]) -> float:
    if not values:
        return 0
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2 == 0:
        return (ordered[middle - 1] + ordered[middle]) / 2
    return ordered[middle]


def _link_refunds(transactions: list[TransactionRecord]) -> None:
    refunds = sorted(
        (row for row in transactions if row.direction == "credit" and is_refund_transaction(row)),
        key=lambda row: row.transaction_date,
    )
    debits = [row for row in transactions if row.direction == "debit"]
    used: set[str] = set()

    for refund in refunds:
        if refund.refund_of_transaction_id:
            used.add(refund.refund_of_transaction_id)
            continue
        refund_key = merchant_key_for(refund.description, refund.merchant_key)
        refund_amount = refund.amount
        candidates = [
            debit
            for debit in debits
            if debit.id not in used
            and debit.transaction_date <= refund.transaction_date
            and _days_between(debit.transaction_date, refund.transaction_date) <= REFUND_WINDOW_DAYS
            and abs(debit.amount - refund_amount) <= 1
            and merchant_key_for(debit.description, debit.merchant_key) == refund_key
        ]
        candidates.sort(key=lambda row: row.transaction_date, reverse=True)
        if not candidates:
            continue
        original = candidates[0]
        refund.refund_of_transaction_id = original.id
        used.add(original.id)


def _merchant_key(transaction: TransactionRecord) -> str:
    return merchant_key_for(transaction.description, transaction.merchant_key)


def summarize_transactions(
    transactions: list[TransactionRecord], window: Window | None = None
) -> dict[str, Any]:
    gross_spending = 0.0
    refund_total = 0.0
    income = 0.0
    investments = 0.0
    transfers = 0.0
    spending_count = 0
    income_count = 0
    transfer_count = 0
    investment_count = 0
    categories: dict[str, dict[str, Any]] = {}
    income_categories: dict[str, dict[str, Any]] = {}
    merchants: dict[str, dict[str, Any]] = {}
    debits: list[TransactionRecord] = []
    refunds: list[TransactionRecord] = []
    by_id = {row.id: row for row in transactions}

    for row in transactions:
        amount = row.amount

        if is_transfer_transaction(row):
            transfers += amount
            transfer_count += 1
            continue

        if is_investment_transaction(row):
            investments += amount if row.direction == "debit" else -amount
            investment_count += 1
            continue

        if is_refund_transaction(row) and row.direction == "credit":
            refund_total += amount
            refunds.append(row)
            original = by_id.get(row.refund_of_transaction_id or "")
            category_slug = (
                original.category_slug if original and original.category_slug else row.category_slug
            )
            category_name = (
                original.category_name if original and original.category_name else row.category_name
            )
            key = category_slug or "refunds"
            existing = categories.get(key)
            if existing is None:
                existing = {
                    "slug": key,
                    "name": category_name or "Refunds & Reversals",
                    "gross": 0.0,
                    "refunds": 0.0,
                    "amount": 0.0,
                    "count": 0,
                }
                categories[key] = existing
            existing["refunds"] += amount
            existing["amount"] = _round2(existing["gross"] - existing["refunds"])
            continue

        if is_income_transaction(row):
            income += amount
            income_count += 1
            key = row.category_slug or "other"
            existing = income_categories.get(key)
            if existing is None:
                existing = {
                    "slug": key,
                    "name": _category_name(row),
                    "amount": 0.0,
                    "count": 0,
                }
                income_categories[key] = existing
            existing["amount"] += amount
            existing["count"] += 1
            continue

        if is_spending_transaction(row):
            gross_spending += amount
            spending_count += 1
            debits.append(row)
            key = row.category_slug or "other"
            existing = categories.get(key)
            if existing is None:
                existing = {
                    "slug": key,
                    "name": _category_name(row),
                    "gross": 0.0,
                    "refunds": 0.0,
                    "amount": 0.0,
                    "count": 0,
                }
                categories[key] = existing
            existing["gross"] += amount
            existing["amount"] = _round2(existing["gross"] - existing["refunds"])
            existing["count"] += 1

            key = _merchant_key(row)
            merchant = merchants.get(key)
            if merchant is None:
                merchant = {
                    "key": key,
                    "name": row.merchant_name or key,
                    "amount": 0.0,
                    "count": 0,
                    "category": _category_name(row),
                }
                merchants[key] = merchant
            merchant["amount"] += amount
            merchant["count"] += 1

    category_list = []
    for category in categories.values():
        category_list.append(
            {
                **category,
                "gross": _round2(category["gross"]),
                "refunds": _round2(category["refunds"]),
                "amount": _round2(category["amount"]),
            }
        )
    category_list = [
        category for category in category_list if category["amount"] != 0 or category["count"] > 0
    ]
    category_list.sort(key=lambda category: -category["amount"])

    merchant_list = [
        {**merchant, "amount": _round2(merchant["amount"])} for merchant in merchants.values()
    ]
    merchant_list.sort(key=lambda merchant: -merchant["amount"])

    income_list = [
        {**category, "amount": _round2(category["amount"])}
        for category in income_categories.values()
    ]
    income_list.sort(key=lambda category: -category["amount"])

    total_spending = _round2(gross_spending - refund_total)
    net_savings = _round2(income - total_spending)
    if income > 0:
        savings_rate = _round2((net_savings / income) * 100)
    elif total_spending == 0:
        savings_rate = 0
    else:
        savings_rate = None
    largest_expense = max(debits, key=lambda row: row.amount) if debits else None

    return {
        "currency": CURRENCY,
        "period": window.period if window else None,
        "period_label": window.label if window else None,
        "start_date": window.start_date if window else None,
        "end_date": window.end_date if window else None,
        "gross_spending": _round2(gross_spending),
        "refund_total": _round2(refund_total),
        "total_spending": total_spending,
        "income": _round2(income),
        "investments": _round2(max(investments, 0)),
        "investment_redemptions": _round2(max(-investments, 0)),
        "transfers": _round2(transfers),
        "net_savings": net_savings,
        "savings_rate_percent": savings_rate,
        "transaction_count": len(transactions),
        "spending_transaction_count": spending_count,
        "income_transaction_count": income_count,
        "transfer_transaction_count": transfer_count,
        "investment_transaction_count": investment_count,
        "refund_count": len(refunds),
        "average_expense": _round2(gross_spending / spending_count) if spending_count > 0 else 0,
        "categories": category_list,
        "income_categories": income_list,
        "merchants": merchant_list,
        "largest_expense": transaction_ref(largest_expense) if largest_expense else None,
        "largest_merchant": merchant_list[0] if merchant_list else None,
        "transaction_refs": [transaction_ref(row) for row in debits[:50]],
        "refund_refs": [transaction_ref(row) for row in refunds[:25]],
    }


def _period_comparison(current: dict[str, Any], previous: dict[str, Any]) -> dict[str, Any]:
    return {
        "current_total": current["total_spending"],
        "previous_total": previous["total_spending"],
        "difference": _round2(current["total_spending"] - previous["total_spending"]),
        "percent_change": percent_change(current["total_spending"], previous["total_spending"]),
        "higher_period": (
            "equal"
            if current["total_spending"] == previous["total_spending"]
            else "current"
            if current["total_spending"] > previous["total_spending"]
            else "previous"
        ),
    }


def _category_comparison(current: dict[str, Any], previous: dict[str, Any]) -> list[dict[str, Any]]:
    previous_by_slug = {category["slug"]: category for category in previous["categories"]}
    comparison = []
    for category in current["categories"]:
        before = previous_by_slug.get(category["slug"])
        before_amount = before["amount"] if before else 0
        comparison.append(
            {
                "slug": category["slug"],
                "category": category["name"],
                "amount": category["amount"],
                "gross_amount": category["gross"],
                "refunds": category["refunds"],
                "transaction_count": category["count"],
                "share_percent": _round2((category["amount"] / current["total_spending"]) * 100)
                if current["total_spending"] > 0
                else 0,
                "previous_amount": before_amount,
                "difference": _round2(category["amount"] - before_amount),
                "percent_change": percent_change(category["amount"], before_amount),
            }
        )
    return comparison


def _fingerprint(transactions: list[TransactionRecord]) -> str:
    import_counts: dict[str, int] = {}
    for row in transactions:
        import_counts[row.statement_import_id] = import_counts.get(row.statement_import_id, 0) + 1
    import_shape = "|".join(sorted(f"{key}:{value}" for key, value in import_counts.items()))
    material = {
        "row_count": len(transactions),
        "last_updated": _js_iso(max((row.updated_at for row in transactions), default=None)),
        "last_created": _js_iso(max((row.created_at for row in transactions), default=None)),
        "max_id": max((row.id for row in transactions), default=None),
        "first_date": min((row.transaction_date for row in transactions), default=None)
        and _iso_date(min(row.transaction_date for row in transactions)),
        "last_date": max((row.transaction_date for row in transactions), default=None)
        and _iso_date(max(row.transaction_date for row in transactions)),
        "signed_total": _round2(sum(row.signed_amount for row in transactions)),
        "import_shape": import_shape,
    }
    encoded = json.dumps(material, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _data_state(transactions: list[TransactionRecord], now: datetime) -> dict[str, Any]:
    count = len(transactions)
    latest = max((row.transaction_date for row in transactions), default=None)
    earliest = min((row.transaction_date for row in transactions), default=None)
    age_days = max(0, (today_utc(now) - latest).days) if latest is not None else None
    return {
        "transaction_count": count,
        "earliest_transaction_date": _iso_date(earliest) if earliest else None,
        "latest_transaction_date": _iso_date(latest) if latest else None,
        "latest_data_age_days": age_days,
        "data_completeness": (
            "empty"
            if count == 0
            else "outdated"
            if age_days is not None and age_days > 45
            else "current"
        ),
        "disclaimer": DATA_STATE_DISCLAIMER,
        "checked_at": _iso_timestamp(now),
    }


def _enriched_data_state(transactions: list[TransactionRecord], now: datetime) -> dict[str, Any]:
    state = _data_state(transactions, now)
    return {
        **state,
        "loaded_transaction_count": len(transactions),
        "calculated_from": "confirmed_imported_transactions",
        "calculation_version": "phase5-v1",
    }


def _freshness(fingerprint: str, now: datetime) -> dict[str, Any]:
    valid_until = now + timedelta(minutes=SNAPSHOT_FRESHNESS_MINUTES)
    return {
        "generated_at": _iso_timestamp(now),
        "valid_until": _iso_timestamp(valid_until),
        "source_fingerprint": fingerprint,
        "freshness_minutes": SNAPSHOT_FRESHNESS_MINUTES,
        "stale": False,
        "calculation_version": "phase5-v1",
        "cached": False,
    }


def _base_envelope(ledger: Ledger, now: datetime, extra: dict[str, Any]) -> dict[str, Any]:
    state = ledger.data_state
    return {
        "data_source": DATA_SOURCE if state["transaction_count"] > 0 else "none",
        "synthetic": False,
        "currency": CURRENCY,
        "as_of": state["latest_transaction_date"] or today_utc(now).isoformat(),
        "disclaimer": DISCLAIMER,
        "source_fingerprint": ledger.fingerprint,
        "data_state": state,
        **extra,
    }


def _with_freshness(payload: dict[str, Any], ledger: Ledger, now: datetime) -> dict[str, Any]:
    return {**payload, "freshness": _freshness(ledger.fingerprint, now)}


class FinancialReadService:
    """SQLAlchemy-backed implementation of :class:`FinancialReads`."""

    def __init__(self, database: FinancialDatabase) -> None:
        self._database = database

    @property
    def database(self) -> FinancialDatabase:
        return self._database

    @staticmethod
    def _now() -> datetime:
        return datetime.now(UTC)

    @staticmethod
    def _user_uuid(user_id: str) -> UUID:
        try:
            return UUID(str(user_id))
        except (TypeError, ValueError) as error:
            raise FinancialDataError("Invalid authenticated user id") from error

    async def _load_ledger(self, session: AsyncSession, user_id: str, now: datetime) -> Ledger:
        user_uuid = self._user_uuid(user_id)
        transaction_statement = (
            select(Transaction)
            .where(
                Transaction.user_id == user_uuid,
                Transaction.status == "imported",
            )
            .options(selectinload(Transaction.category))
            .order_by(Transaction.transaction_date.asc(), Transaction.row_index.asc())
        )
        transaction_rows = list((await session.scalars(transaction_statement)).all())

        account_statement = (
            select(FinancialAccount)
            .where(FinancialAccount.user_id == user_uuid)
            .order_by(FinancialAccount.created_at.asc())
        )
        account_rows = list((await session.scalars(account_statement)).all())

        import_count = int(
            (
                await session.scalar(
                    select(func.count())
                    .select_from(StatementImport)
                    .where(
                        StatementImport.user_id == user_uuid,
                        StatementImport.status == "imported",
                    )
                )
            )
            or 0
        )

        records = [self._transaction_record(row) for row in transaction_rows]
        _link_refunds(records)
        accounts = [
            AccountRecord(
                id=str(row.id),
                name=row.name,
                institution_name=row.institution_name,
                masked_account_number=row.account_number_masked,
                account_type=row.account_type,
                currency=row.currency,
                created_at=row.created_at,
            )
            for row in account_rows
        ]
        return Ledger(
            user_id=user_id,
            transactions=records,
            accounts=accounts,
            import_count=import_count,
            fingerprint=_fingerprint(records),
            data_state=_enriched_data_state(records, now),
        )

    @staticmethod
    def _transaction_record(row: Transaction) -> TransactionRecord:
        return TransactionRecord(
            id=str(row.id),
            statement_import_id=str(row.statement_import_id),
            financial_account_id=(
                str(row.financial_account_id) if row.financial_account_id else None
            ),
            category_id=str(row.category_id) if row.category_id else None,
            transaction_date=row.transaction_date,
            description=row.description,
            normalized_description=row.normalized_description,
            direction=row.direction,
            amount=_as_float(row.amount),
            signed_amount=_as_float(row.signed_amount),
            balance_after=(_as_float(row.balance_after) if row.balance_after is not None else None),
            row_index=row.row_index,
            merchant_name=row.merchant_name,
            merchant_key=row.merchant_key,
            financial_role=row.financial_role,
            is_transfer=bool(row.is_transfer),
            is_refund=bool(row.is_refund),
            refund_of_transaction_id=(
                str(row.refund_of_transaction_id) if row.refund_of_transaction_id else None
            ),
            is_duplicate=bool(row.is_duplicate),
            metadata=dict(row.metadata_json or {}),
            created_at=row.created_at,
            updated_at=row.updated_at,
            category_slug=row.category.slug if row.category else None,
            category_name=row.category.name if row.category else None,
        )

    @staticmethod
    def _account_summary(ledger: Ledger) -> list[dict[str, Any]]:
        summaries = []
        for account in ledger.accounts:
            account_rows = [
                row for row in ledger.transactions if row.financial_account_id == account.id
            ]
            summary = summarize_transactions(account_rows)
            balance_rows = [row for row in account_rows if row.balance_after is not None]
            balance_rows.sort(key=lambda row: (row.transaction_date, row.row_index), reverse=True)
            balance_row = balance_rows[0] if balance_rows else None
            summaries.append(
                {
                    "id": account.id,
                    "name": account.name,
                    "institution_name": account.institution_name,
                    "masked_account_number": account.masked_account_number,
                    "account_type": account.account_type,
                    "currency": account.currency,
                    "balance": _round2(
                        balance_row.balance_after
                        if balance_row
                        else sum(row.signed_amount for row in account_rows)
                    ),
                    "transaction_count": len(account_rows),
                    "income": summary["income"],
                    "spending": summary["total_spending"],
                    "net_savings": summary["net_savings"],
                    "latest_transaction_date": (
                        _iso_date(account_rows[-1].transaction_date) if account_rows else None
                    ),
                }
            )
        return summaries

    def _search_transactions_payload(
        self,
        ledger: Ledger,
        *,
        query: str | None,
        start_date: str | None,
        end_date: str | None,
        direction: str | None,
        financial_role: str | None,
        min_amount: float | None,
        max_amount: float | None,
        sort: str,
        limit: int,
        offset: int,
        now: datetime,
    ) -> dict[str, Any]:
        if direction not in (None, "credit", "debit"):
            raise FinancialDataError(f"Unsupported transaction direction: {direction}")
        role_predicate = (
            _TRANSACTION_ROLE_PREDICATES.get(financial_role) if financial_role else None
        )
        if financial_role and role_predicate is None:
            raise FinancialDataError(f"Unsupported financial role: {financial_role}")
        if sort not in ("date_desc", "date_asc", "amount_desc", "amount_asc"):
            raise FinancialDataError(f"Unsupported transaction sort order: {sort}")
        start = _parse_search_date(start_date, "start")
        end = _parse_search_date(end_date, "end")
        if start and end and start > end:
            raise FinancialDataError("start_date must be on or before end_date")
        if min_amount is not None and max_amount is not None and min_amount > max_amount:
            raise FinancialDataError("min_amount must be less than or equal to max_amount")

        state = ledger.data_state
        filters = {
            "query": query,
            "start_date": _iso_date(start) if start else None,
            "end_date": _iso_date(end) if end else None,
            "direction": direction,
            "financial_role": financial_role,
            "min_amount": _round2(min_amount) if min_amount is not None else None,
            "max_amount": _round2(max_amount) if max_amount is not None else None,
            "sort": sort,
        }
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "filters": filters,
                "matched_count": 0,
                "returned_count": 0,
                "limit": limit,
                "offset": offset,
                "has_more": False,
                "credit_total": 0,
                "debit_total": 0,
                "net_total": 0,
                "transactions": [],
                "data_state": state,
            }

        matching = []
        for row in ledger.transactions:
            if start and row.transaction_date < start:
                continue
            if end and row.transaction_date > end:
                continue
            if direction and row.direction != direction:
                continue
            if role_predicate and not role_predicate(row):
                continue
            if min_amount is not None and row.amount < min_amount:
                continue
            if max_amount is not None and row.amount > max_amount:
                continue
            if query and not _matches_search_query(row, query):
                continue
            matching.append(row)

        if sort == "date_asc":
            matching.sort(key=lambda row: (row.transaction_date, row.row_index))
        elif sort == "amount_desc":
            matching.sort(
                key=lambda row: (row.amount, row.transaction_date, row.row_index),
                reverse=True,
            )
        elif sort == "amount_asc":
            matching.sort(key=lambda row: (row.amount, row.transaction_date, row.row_index))
        else:
            matching.sort(
                key=lambda row: (row.transaction_date, row.row_index),
                reverse=True,
            )

        page = matching[offset : offset + limit]
        credit_total = sum(row.amount for row in matching if row.direction == "credit")
        debit_total = sum(row.amount for row in matching if row.direction == "debit")
        payload: dict[str, Any] = {
            "filters": filters,
            "matched_count": len(matching),
            "returned_count": len(page),
            "limit": limit,
            "offset": offset,
            "has_more": offset + len(page) < len(matching),
            "credit_total": _round2(credit_total),
            "debit_total": _round2(debit_total),
            "net_total": _round2(credit_total - debit_total),
            "transactions": [search_transaction_ref(row) for row in page],
        }
        if not matching:
            payload["message"] = "No transactions matched the supplied filters."
        return _with_freshness(_base_envelope(ledger, now, payload), ledger, now)

    def _overview_payload(self, ledger: Ledger, now: datetime) -> dict[str, Any]:
        state = ledger.data_state
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "data_state": state,
                "overview": None,
                "accounts": [],
            }

        window = period_window("current_month", now)
        current = summarize_transactions(_filter_window(ledger.transactions, window), window)
        accounts = self._account_summary(ledger)
        assets = _round2(sum(account["balance"] for account in accounts if account["balance"] > 0))
        liabilities = _round2(
            abs(sum(account["balance"] for account in accounts if account["balance"] < 0))
        )
        return _with_freshness(
            _base_envelope(
                ledger,
                now,
                {
                    "period": {
                        "key": window.period,
                        "label": window.label,
                        "start_date": window.start_date,
                        "end_date": window.end_date,
                    },
                    "overview": {
                        "net_worth": _round2(assets - liabilities),
                        "assets": assets,
                        "liabilities": liabilities,
                        "monthly_income": current["income"],
                        "monthly_spending": current["total_spending"],
                        "gross_spending": current["gross_spending"],
                        "refunds": current["refund_total"],
                        "monthly_investments": current["investments"],
                        "monthly_savings": current["net_savings"],
                        "savings_rate_percent": current["savings_rate_percent"],
                        "spending_transaction_count": current["spending_transaction_count"],
                        "top_category": (
                            current["categories"][0]["name"] if current["categories"] else None
                        ),
                        "largest_expense": current["largest_expense"],
                    },
                    "accounts": accounts,
                    "imported_transaction_count": state["transaction_count"],
                    "import_count": ledger.import_count,
                    "cash_flow": {
                        "inflow": current["income"],
                        "outflow": current["total_spending"],
                        "investments": current["investments"],
                        "net": current["net_savings"],
                    },
                },
            ),
            ledger,
            now,
        )

    def _expense_summary_payload(
        self, ledger: Ledger, period: str, now: datetime
    ) -> dict[str, Any]:
        if not is_supported_period(period):
            raise FinancialDataError(f"Unsupported financial period: {period}")
        window = period_window(period, now)
        previous = previous_window(period, now)
        state = ledger.data_state
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "period": window.period,
                "period_label": window.label,
                "start_date": window.start_date,
                "end_date": window.end_date,
                "data_state": state,
                "summary": None,
            }

        current = summarize_transactions(_filter_window(ledger.transactions, window), window)
        before = summarize_transactions(_filter_window(ledger.transactions, previous), previous)
        largest = sorted(
            (
                row
                for row in _filter_window(ledger.transactions, window)
                if is_spending_transaction(row)
            ),
            key=lambda row: -row.amount,
        )[:5]
        return _with_freshness(
            _base_envelope(
                ledger,
                now,
                {
                    "period": window.period,
                    "period_label": window.label,
                    "start_date": window.start_date,
                    "end_date": window.end_date,
                    "total_spending": current["total_spending"],
                    "gross_spending": current["gross_spending"],
                    "refund_total": current["refund_total"],
                    "investment_total": current["investments"],
                    "transaction_count": current["spending_transaction_count"],
                    "average_transaction": current["average_expense"],
                    "top_category": (
                        current["categories"][0]["name"] if current["categories"] else None
                    ),
                    "top_merchant": current["largest_merchant"],
                    "largest_expenses": [transaction_ref(row) for row in largest],
                    "previous_period": previous.period,
                    "previous_period_label": previous.label,
                    "previous_start_date": previous.start_date,
                    "previous_end_date": previous.end_date,
                    "previous_total_spending": before["total_spending"],
                    "change_percent": percent_change(
                        current["total_spending"], before["total_spending"]
                    ),
                    "change_amount": _round2(current["total_spending"] - before["total_spending"]),
                    "comparison": _period_comparison(current, before),
                    "income": current["income"],
                    "net_savings": current["net_savings"],
                    "savings_rate_percent": current["savings_rate_percent"],
                    "transaction_refs": current["transaction_refs"],
                    "refund_refs": current["refund_refs"],
                    "summary": current,
                },
            ),
            ledger,
            now,
        )

    def _category_breakdown_payload(
        self, ledger: Ledger, period: str, limit: int, now: datetime
    ) -> dict[str, Any]:
        if not is_supported_period(period):
            raise FinancialDataError(f"Unsupported financial period: {period}")
        window = period_window(period, now)
        state = ledger.data_state
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "period": window.period,
                "period_label": window.label,
                "data_state": state,
                "total_spending": 0,
                "categories": [],
            }

        previous = previous_window(period, now)
        current = summarize_transactions(_filter_window(ledger.transactions, window), window)
        before = summarize_transactions(_filter_window(ledger.transactions, previous), previous)
        categories = _category_comparison(current, before)[:limit]
        return _with_freshness(
            _base_envelope(
                ledger,
                now,
                {
                    "period": window.period,
                    "period_label": window.label,
                    "start_date": window.start_date,
                    "end_date": window.end_date,
                    "total_spending": current["total_spending"],
                    "gross_spending": current["gross_spending"],
                    "refund_total": current["refund_total"],
                    "transaction_count": current["spending_transaction_count"],
                    "categories": categories,
                    "unlisted_category_count": max(len(current["categories"]) - len(categories), 0),
                    "comparison_period": previous.period,
                    "comparison_label": previous.label,
                },
            ),
            ledger,
            now,
        )

    def _comparison_payload(
        self, ledger: Ledger, period_a: str, period_b: str, now: datetime
    ) -> dict[str, Any]:
        for period in (period_a, period_b):
            if not is_supported_period(period):
                raise FinancialDataError(f"Unsupported financial period: {period}")
        window_a = period_window(period_a, now)
        window_b = period_window(period_b, now)
        state = ledger.data_state
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "period_a": None,
                "period_b": None,
                "by_category": [],
                "data_state": state,
            }

        first = summarize_transactions(_filter_window(ledger.transactions, window_a), window_a)
        second = summarize_transactions(_filter_window(ledger.transactions, window_b), window_b)
        comparison = _category_comparison(first, second)
        comparison.sort(key=lambda category: -abs(category["difference"]))
        return _with_freshness(
            _base_envelope(
                ledger,
                now,
                {
                    "period_a": {
                        "period": window_a.period,
                        "label": window_a.label,
                        "start_date": window_a.start_date,
                        "end_date": window_a.end_date,
                        "total_spending": first["total_spending"],
                        "transaction_count": first["spending_transaction_count"],
                        "income": first["income"],
                    },
                    "period_b": {
                        "period": window_b.period,
                        "label": window_b.label,
                        "start_date": window_b.start_date,
                        "end_date": window_b.end_date,
                        "total_spending": second["total_spending"],
                        "transaction_count": second["spending_transaction_count"],
                        "income": second["income"],
                    },
                    "difference": _round2(first["total_spending"] - second["total_spending"]),
                    "percent_change": percent_change(
                        first["total_spending"], second["total_spending"]
                    ),
                    "higher_period": (
                        "equal"
                        if first["total_spending"] == second["total_spending"]
                        else "period_a"
                        if first["total_spending"] > second["total_spending"]
                        else "period_b"
                    ),
                    "by_category": comparison,
                },
            ),
            ledger,
            now,
        )

    def _trend_payload(self, ledger: Ledger, months: int, now: datetime) -> dict[str, Any]:
        state = ledger.data_state
        if state["transaction_count"] == 0:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "message": NO_DATA_MESSAGE,
                "months": [],
                "data_state": state,
            }

        windows = recent_complete_months(months, now)
        month_rows = []
        for window in windows:
            summary = summarize_transactions(_filter_window(ledger.transactions, window), window)
            month_rows.append(
                {
                    "month": window.start_date[:7],
                    "label": window.label,
                    "start_date": window.start_date,
                    "end_date": window.end_date,
                    "income": summary["income"],
                    "gross_spending": summary["gross_spending"],
                    "refunds": summary["refund_total"],
                    "spending": summary["total_spending"],
                    "investments": summary["investments"],
                    "net_savings": summary["net_savings"],
                    "savings_rate_percent": summary["savings_rate_percent"],
                    "transaction_count": summary["spending_transaction_count"],
                }
            )
        totals = {
            "income": _round2(sum(month["income"] for month in month_rows)),
            "spending": _round2(sum(month["spending"] for month in month_rows)),
            "net_savings": _round2(sum(month["net_savings"] for month in month_rows)),
        }
        totals["average_monthly_savings"] = _round2(totals["net_savings"] / len(month_rows))
        return _with_freshness(
            _base_envelope(
                ledger,
                now,
                {
                    "months": month_rows,
                    "totals": totals,
                },
            ),
            ledger,
            now,
        )

    def _recurring_payload(
        self, ledger: Ledger, lookback_months: int, include_income: bool, now: datetime
    ) -> dict[str, Any]:
        today = today_utc(now)
        cutoff = _date_utc_js(today.year, today.month - 1 - lookback_months, today.day)
        scoped = [
            row
            for row in ledger.transactions
            if row.transaction_date >= cutoff
            and not row.is_duplicate
            and not is_transfer_transaction(row)
            and not is_refund_transaction(row)
            and (row.direction == "debit" or (include_income and row.financial_role == "income"))
        ]

        groups: dict[str, list[TransactionRecord]] = {}
        for row in scoped:
            key = f"{row.direction}:{row.merchant_key or row.normalized_description or 'unknown'}"
            groups.setdefault(key, []).append(row)

        recurring = [
            detected
            for detected in (
                self._detect_recurring_group(group, now=now, include_income=include_income)
                for group in groups.values()
            )
            if detected is not None
        ]
        recurring.sort(
            key=lambda item: (
                item["kind"] == "income",
                -item["monthly_equivalent"],
            )
        )

        active = [item for item in recurring if item["status"] == "active"]
        subscriptions = [item for item in active if item["is_subscription"]]
        emis = [item for item in active if item["is_emi"]]
        income = [item for item in active if item["is_income"]]
        bills = [
            item
            for item in active
            if not item["is_subscription"] and not item["is_emi"] and not item["is_income"]
        ]

        def total(items: list[dict[str, Any]]) -> float:
            return _round2(sum(item["monthly_equivalent"] for item in items))

        as_of = _iso_date(today)
        return {
            "data_source": DATA_SOURCE if ledger.transactions else "none",
            "synthetic": False,
            "currency": CURRENCY,
            "period_label": f"Last {lookback_months} months",
            "start_date": _iso_date(cutoff),
            "end_date": as_of,
            "as_of": as_of,
            "disclaimer": DISCLAIMER,
            "message": (
                None
                if ledger.transactions
                else "Upload and confirm a bank statement to detect recurring payments."
            ),
            "recurring_payments": recurring,
            "summary": {
                "detected_count": len(recurring),
                "active_count": len(active),
                "subscription_monthly_total": total(subscriptions),
                "emi_monthly_total": total(emis),
                "bill_monthly_total": total(bills),
                "income_monthly_total": total(income),
                "committed_monthly_total": total([*subscriptions, *emis, *bills]),
                "subscription_count": len(subscriptions),
                "emi_count": len(emis),
                "regular_income_count": len(income),
            },
            "calculation": {
                "lookback_months": lookback_months,
                "method": (
                    "repeated merchant amounts at a regular cadence over at least two occurrences"
                ),
                "references_are_transaction_ids": True,
            },
        }

    @staticmethod
    def _detect_recurring_group(
        transactions: list[TransactionRecord], *, now: datetime, include_income: bool
    ) -> dict[str, Any] | None:
        if len(transactions) < 2:
            return None
        sample = transactions[0]
        if not include_income and sample.direction == "credit":
            return None
        if sample.direction == "credit" and sample.financial_role != "income":
            return None
        if is_transfer_transaction(sample) or is_refund_transaction(sample):
            return None
        if sample.direction == "debit" and is_investment_transaction(sample):
            return None

        ordered = sorted(transactions, key=lambda row: row.transaction_date)
        intervals = [
            _days_between(ordered[index - 1].transaction_date, ordered[index].transaction_date)
            for index in range(1, len(ordered))
        ]
        if not intervals or any(interval < 4 for interval in intervals):
            return None
        cadence = _cadence_for(intervals)
        if cadence is None:
            return None

        amounts = [row.amount for row in ordered]
        average_amount = sum(amounts) / len(amounts)
        variance = (
            math.sqrt(sum((amount - average_amount) ** 2 for amount in amounts) / len(amounts))
            / average_amount
            if average_amount > 0
            else 0
        )
        known = is_known_recurring_merchant(sample.merchant_key)
        if len(amounts) < 3 and variance > 0.08 and not known:
            return None
        if variance > 0.35:
            return None

        last = ordered[-1]
        next_expected = _next_expected_date(last.transaction_date, cadence)
        today = today_utc(now)
        days_until_next = _js_round((next_expected - today).days)
        interval_floor = _add_days(today, -_js_round(cadence["average_interval_days"] * 1.75))
        status = "possibly_ended" if last.transaction_date < interval_floor else "active"
        kind = _recurring_kind_for(sample)
        typical_amount = _round2(_median(amounts))
        confidence = min(
            0.99,
            _round2(
                0.55
                + min(len(ordered), 6) * 0.06
                + (0.15 if known else 0)
                + (0.1 if variance <= 0.05 else 0.04)
            ),
        )

        return {
            "merchant_key": sample.merchant_key,
            "merchant_name": sample.merchant_name or sample.merchant_key,
            "category": _category_name(sample),
            "kind": kind,
            "direction": sample.direction,
            "cadence": cadence["name"],
            "average_interval_days": cadence["average_interval_days"],
            "typical_amount": typical_amount,
            "latest_amount": _round2(amounts[-1]),
            "monthly_equivalent": _round2(typical_amount * cadence["monthly_factor"]),
            "currency": CURRENCY,
            "occurrence_count": len(ordered),
            "first_seen": _iso_date(ordered[0].transaction_date),
            "last_seen": _iso_date(last.transaction_date),
            "next_expected_date": _iso_date(next_expected),
            "days_until_next": days_until_next,
            "status": status,
            "amount_variability_percent": (_round2(variance * 100) if average_amount > 0 else 0),
            "confidence": confidence,
            "is_subscription": kind == "subscription",
            "is_emi": kind == "emi",
            "is_income": kind == "income",
            "transaction_refs": [transaction_ref(row) for row in ordered[-6:]],
            "calculation": {
                "method": "same merchant, stable amount, regular date interval",
                "occurrences": len(ordered),
                "interval_median_days": _round2(_median(intervals)),
                "amount_median": typical_amount,
            },
        }

    def _budget_status_payload(
        self,
        ledger: Ledger,
        budgets: list[BudgetRecord],
        *,
        budget_id: str | None,
        month: str | None,
        now: datetime,
    ) -> dict[str, Any]:
        target: BudgetRecord | None = None
        if budget_id:
            target = next((budget for budget in budgets if budget.id == budget_id), None)
        else:
            month_start = _normalize_month(month, now)
            target = next((budget for budget in budgets if budget.month == month_start), None)
        if target is None:
            return {
                "budget": None,
                "message": "No budget exists for that month.",
                "alerts": [],
                "history": [],
            }

        window = period_window(_budget_month_key(target.month), now)
        summary = summarize_transactions(_filter_window(ledger.transactions, window), window)
        history = self._budget_history(ledger, target, budgets, now)
        return {
            "budget": self._budget_with_actuals(target, summary, window, now),
            "history": history,
            "data_state": {
                "transaction_count": len(ledger.transactions),
                "has_data": bool(ledger.transactions),
                "start_date": window.start_date,
                "end_date": window.end_date,
                "as_of": _iso_date(today_utc(now)),
            },
            "calculation": {
                "actual_spending": "net of refunds; transfers and investments excluded",
                "utilization_formula": "actual_spending / limit_amount * 100",
                "comparison_is_partial_period": _budget_month_key(target.month)
                == _iso_date(today_utc(now))[:7],
            },
        }

    @staticmethod
    def _budget_with_actuals(
        budget: BudgetRecord,
        summary: dict[str, Any],
        window: Window,
        now: datetime,
    ) -> dict[str, Any]:
        actual_by_slug = {
            category["slug"]: {
                "amount": category["amount"],
                "gross": category["gross"],
                "refunds": category["refunds"],
            }
            for category in summary["categories"]
        }
        categories = []
        for entry in budget.categories:
            actual = actual_by_slug.get(entry.category_slug)
            spent = _round2(actual["amount"] if actual else 0)
            limit = _round2(entry.limit_amount)
            utilization = _round2((spent / limit) * 100) if limit > 0 else 100 if spent > 0 else 0
            categories.append(
                {
                    "category_slug": entry.category_slug,
                    "category": entry.category_name or entry.category_slug,
                    "limit_amount": limit,
                    "actual_spending": spent,
                    "gross_spending": _round2(actual["gross"] if actual else 0),
                    "refunds": _round2(actual["refunds"] if actual else 0),
                    "remaining": _round2(limit - spent),
                    "utilization_percent": utilization,
                    "status": (
                        "exceeded"
                        if spent > limit
                        else "approaching"
                        if utilization >= 80
                        else "on_track"
                    ),
                }
            )
        categories.sort(key=lambda category: -category["actual_spending"])

        category_limit = _round2(sum(entry.limit_amount for entry in budget.categories))
        total_limit = category_limit if budget.total_limit is None else _round2(budget.total_limit)
        budgeted_actual = _round2(sum(category["actual_spending"] for category in categories))
        total_actual = summary["total_spending"]
        total_utilization = (
            _round2((total_actual / total_limit) * 100)
            if total_limit > 0
            else 100
            if total_actual > 0
            else 0
        )
        alerts = []
        if total_utilization >= 100:
            alerts.append(
                {
                    "severity": "exceeded",
                    "category_slug": None,
                    "category": "Total budget",
                    "message": "Total spending has reached or exceeded the monthly budget.",
                    "actual_spending": total_actual,
                    "limit_amount": total_limit,
                    "utilization_percent": total_utilization,
                }
            )
        elif total_utilization >= 80:
            alerts.append(
                {
                    "severity": "approaching",
                    "category_slug": None,
                    "category": "Total budget",
                    "message": "Total spending has reached at least 80% of the monthly budget.",
                    "actual_spending": total_actual,
                    "limit_amount": total_limit,
                    "utilization_percent": total_utilization,
                }
            )
        for category in categories:
            if category["status"] == "exceeded":
                alerts.append(
                    {
                        "severity": "exceeded",
                        "category_slug": category["category_slug"],
                        "category": category["category"],
                        "message": f"{category['category']} is over its monthly limit.",
                        "actual_spending": category["actual_spending"],
                        "limit_amount": category["limit_amount"],
                        "utilization_percent": category["utilization_percent"],
                    }
                )
            elif category["status"] == "approaching":
                alerts.append(
                    {
                        "severity": "approaching",
                        "category_slug": category["category_slug"],
                        "category": category["category"],
                        "message": (
                            f"{category['category']} has used at least 80% of its monthly limit."
                        ),
                        "actual_spending": category["actual_spending"],
                        "limit_amount": category["limit_amount"],
                        "utilization_percent": category["utilization_percent"],
                    }
                )

        return {
            **_budget_dto(budget),
            "total_limit": total_limit,
            "category_limit_total": category_limit,
            "actual_spending": total_actual,
            "budgeted_category_spending": budgeted_actual,
            "unbudgeted_spending": _round2(total_actual - budgeted_actual),
            "remaining": _round2(total_limit - total_actual),
            "utilization_percent": total_utilization,
            "status": (
                "archived"
                if budget.status == "archived"
                else "exceeded"
                if total_actual > total_limit
                else "approaching"
                if total_utilization >= 80
                else "on_track"
            ),
            "current_period": {
                "month": _budget_month_key(budget.month),
                "label": month_label(budget.month),
                "start_date": window.start_date,
                "end_date": window.end_date,
                "as_of": _iso_date(today_utc(now)),
            },
            "categories": categories,
            "alerts": alerts,
            "transaction_count": summary["spending_transaction_count"],
            "is_based_on_current_data": _budget_month_key(budget.month)
            <= _iso_date(today_utc(now))[:7],
        }

    def _budget_history(
        self,
        ledger: Ledger,
        budget: BudgetRecord,
        budgets: list[BudgetRecord],
        now: datetime,
    ) -> list[dict[str, Any]]:
        previous_budgets = [
            candidate
            for candidate in budgets
            if candidate.month < budget.month and candidate.status == "active"
        ]
        previous_budgets.sort(key=lambda candidate: candidate.month, reverse=True)
        history = []
        for previous in previous_budgets[:3]:
            window = period_window(_budget_month_key(previous.month), now)
            summary = summarize_transactions(_filter_window(ledger.transactions, window), window)
            actual = _round2(summary["total_spending"])
            limit = (
                _round2(sum(entry.limit_amount for entry in previous.categories))
                if previous.total_limit is None
                else _round2(previous.total_limit)
            )
            history.append(
                {
                    "month": _budget_month_key(previous.month),
                    "label": month_label(previous.month),
                    "total_limit": limit,
                    "actual_spending": actual,
                    "utilization_percent": (
                        _round2((actual / limit) * 100) if limit > 0 else 100 if actual > 0 else 0
                    ),
                    "status": (
                        "exceeded"
                        if actual > limit
                        else "approaching"
                        if limit > 0 and actual / limit >= 0.8
                        else "on_track"
                    ),
                }
            )
        return history

    def _list_budgets_payload(
        self, ledger: Ledger, budgets: list[BudgetRecord], limit: int, now: datetime
    ) -> dict[str, Any]:
        if not budgets:
            return {"budgets": [], "history": []}
        payload = []
        for budget in budgets[:limit]:
            window = period_window(_budget_month_key(budget.month), now)
            summary = summarize_transactions(_filter_window(ledger.transactions, window), window)
            payload.append(self._budget_with_actuals(budget, summary, window, now))
        return {
            "budgets": payload,
            "data_state": {
                "transaction_count": len(ledger.transactions),
                "has_data": bool(ledger.transactions),
            },
        }

    def _goals_payload(
        self, ledger: Ledger, goals: list[SavingsGoalRecord], now: datetime
    ) -> dict[str, Any]:
        trend = self._trend_payload(ledger, 6, now)
        recent_average = _trend_average(trend)
        rows = []
        for goal in goals:
            progress = _progress_for(goal, now, recent_average)
            rows.append(
                {
                    **_goal_dto(goal),
                    **progress,
                    "scenario": _scenario_for(goal, recent_average, now),
                }
            )
        total_target = _round2(sum(goal["target_amount"] for goal in rows))
        total_saved = _round2(sum(goal["current_amount"] for goal in rows))
        return {
            "goals": rows,
            "summary": {
                "total_goals": len(rows),
                "active_goals": len([goal for goal in rows if goal["status"] == "active"]),
                "completed_goals": len([goal for goal in rows if goal["is_complete"]]),
                "total_target": total_target,
                "total_saved": total_saved,
                "overall_progress_percent": (
                    _round2((total_saved / total_target) * 100) if total_target > 0 else 0
                ),
            },
            "data_state": trend.get("data_state"),
        }

    def _insights_payload(
        self,
        ledger: Ledger,
        budgets: list[BudgetRecord],
        goals: list[SavingsGoalRecord],
        now: datetime,
    ) -> dict[str, Any]:
        overview = self._overview_payload(ledger, now)
        current = self._expense_summary_payload(ledger, "current_month", now)
        previous = self._expense_summary_payload(ledger, "last_month", now)
        trend = self._trend_payload(ledger, 6, now)
        recurring = self._recurring_payload(ledger, 6, True, now)
        budget_payload = self._list_budgets_payload(ledger, budgets, 2, now)
        goals_payload = self._goals_payload(ledger, goals, now)

        if overview["data_source"] == "none" or not current["summary"]:
            return {
                "data_source": "none",
                "synthetic": False,
                "currency": CURRENCY,
                "generated_at": _iso_timestamp(now),
                "period": None,
                "insights": [],
                "message": (
                    "Financial insights will appear after at least one bank statement "
                    "is imported and confirmed."
                ),
                "detected_patterns": [],
                "recommendations": [],
                "data_state": overview.get("data_state"),
            }

        insights = []
        period = {
            "key": current["period"],
            "label": current["period_label"],
            "start_date": current["start_date"],
            "end_date": current["end_date"],
        }
        previous_period = {
            "key": previous["period"],
            "label": previous.get("previous_period_label") or previous["period_label"],
            "start_date": previous.get("previous_start_date"),
            "end_date": previous.get("previous_end_date"),
        }

        if previous["total_spending"] > 0:
            difference = _round2(current["total_spending"] - previous["total_spending"])
            change = percent_change(current["total_spending"], previous["total_spending"])
            if abs(change) >= 10:
                increased = difference > 0
                first_category = (
                    current["summary"]["categories"][0]
                    if current["summary"]["categories"]
                    else None
                )
                insights.append(
                    _insight(
                        id=f"spending-change-{current['period']}",
                        type_="detected",
                        category="spending",
                        title=(
                            "Monthly spending increased"
                            if increased
                            else "Monthly spending decreased"
                        ),
                        detail=(
                            f"Net spending was ₹{format_inr_number(current['total_spending'])} "
                            f"in {current['period_label']}, "
                            f"{'up' if increased else 'down'} {abs(change)}% from "
                            f"{previous_period['label']}."
                        ),
                        severity="warning" if increased else "positive",
                        period=period,
                        evidence={
                            "current_total": current["total_spending"],
                            "previous_total": previous["total_spending"],
                            "difference": difference,
                            "percent_change": change,
                            "calculation": (
                                "current period net spending minus previous period net spending"
                            ),
                            "transaction_ids": [
                                item["transaction_id"]
                                for item in current.get("largest_expenses") or []
                            ],
                        },
                        recommendation=(
                            {
                                "action": (
                                    "Review the largest categories before the next billing cycle."
                                ),
                                "category_slug": (
                                    first_category["slug"] if first_category else None
                                ),
                                "suggested_step": (
                                    f"Set a monthly limit for {first_category['name']}."
                                    if first_category
                                    else None
                                ),
                            }
                            if increased
                            else None
                        ),
                    )
                )

        categories = self._category_breakdown_payload(ledger, "current_month", 10, now)
        increases = [
            category
            for category in categories.get("categories") or []
            if category["previous_amount"] > 0 and category["difference"] > 0
        ]
        increases.sort(key=lambda category: -category["difference"])
        top_increase = increases[0] if increases else None
        if top_increase and top_increase["percent_change"] >= 20:
            insights.append(
                _insight(
                    id=(f"category-increase-{current['period']}-{top_increase['slug']}"),
                    type_="detected",
                    category="category",
                    title=f"{top_increase['category']} spending is rising",
                    detail=(
                        f"{top_increase['category']} spending rose "
                        f"{top_increase['percent_change']}% to "
                        f"₹{format_inr_number(top_increase['amount'])} from "
                        f"₹{format_inr_number(top_increase['previous_amount'])} in the "
                        "comparison period."
                    ),
                    severity="warning",
                    period=period,
                    evidence={
                        "category_slug": top_increase["slug"],
                        "current_amount": top_increase["amount"],
                        "previous_amount": top_increase["previous_amount"],
                        "difference": top_increase["difference"],
                        "percent_change": top_increase["percent_change"],
                        "calculation": (
                            "category amount in current period minus previous period amount"
                        ),
                    },
                    recommendation={
                        "action": (
                            f"Review {top_increase['category']} transactions and set a "
                            "category budget if the increase was not planned."
                        ),
                        "category_slug": top_increase["slug"],
                    },
                )
            )

        recurring_summary = recurring.get("summary") or {}
        if recurring_summary.get("subscription_count", 0) > 0:
            subscription_count = recurring_summary["subscription_count"]
            insights.append(
                _insight(
                    id=f"subscriptions-{current['period']}",
                    type_="detected",
                    category="recurring",
                    title="Recurring subscriptions detected",
                    detail=(
                        f"{subscription_count} subscription"
                        f"{'' if subscription_count == 1 else 's'} total about "
                        f"₹{format_inr_number(recurring_summary['subscription_monthly_total'])} "
                        "per month."
                    ),
                    severity="info",
                    period={
                        "key": "last_6_months",
                        "label": recurring["period_label"],
                        "start_date": recurring["start_date"],
                        "end_date": recurring["end_date"],
                    },
                    evidence={
                        "method": ("repeated merchant and amount with a regular cadence"),
                        "subscription_monthly_total": recurring_summary[
                            "subscription_monthly_total"
                        ],
                        "recurring_payments": [
                            item
                            for item in recurring["recurring_payments"]
                            if item["is_subscription"]
                        ][:10],
                        "transaction_ids": [
                            ref["transaction_id"]
                            for item in recurring["recurring_payments"]
                            if item["is_subscription"]
                            for ref in item["transaction_refs"]
                        ][:20],
                    },
                    recommendation={
                        "action": (
                            "Review subscriptions you no longer use before the next renewal."
                        ),
                        "suggested_step": (
                            "Cancel any subscription that no longer provides value."
                        ),
                    },
                )
            )

        if recurring_summary.get("committed_monthly_total", 0) > 0 and current["income"] > 0:
            share = _round2(
                (recurring_summary["committed_monthly_total"] / current["income"]) * 100
            )
            if share >= 25:
                insights.append(
                    _insight(
                        id=f"committed-share-{current['period']}",
                        type_="detected",
                        category="recurring",
                        title="Committed payments use a large share of income",
                        detail=(
                            "Detected recurring bills, EMIs and subscriptions total about "
                            f"{share}% of this month's income."
                        ),
                        severity="warning" if share >= 40 else "info",
                        period=period,
                        evidence={
                            "committed_monthly_total": recurring_summary["committed_monthly_total"],
                            "monthly_income": current["income"],
                            "share_percent": share,
                            "calculation": (
                                "recurring monthly equivalents divided by monthly income"
                            ),
                        },
                        recommendation={
                            "action": (
                                "Keep a buffer for fixed commitments before discretionary spending."
                            ),
                            "is_ideation": True,
                        },
                    )
                )

        if current["refund_total"] > 0:
            insights.append(
                _insight(
                    id=f"refunds-{current['period']}",
                    type_="detected",
                    category="refunds",
                    title="Refunds reduced net spending",
                    detail=(
                        f"₹{format_inr_number(current['refund_total'])} of refunds or "
                        "reversals were netted against spending and are not counted as "
                        "income."
                    ),
                    severity="info",
                    period=period,
                    evidence={
                        "refund_total": current["refund_total"],
                        "gross_spending": current["gross_spending"],
                        "net_spending": current["total_spending"],
                        "refund_refs": current.get("refund_refs") or [],
                        "transaction_ids": [
                            item["transaction_id"] for item in current.get("refund_refs") or []
                        ],
                    },
                )
            )

        budget = (budget_payload.get("budgets") or [None])[0]
        if budget and budget.get("alerts"):
            exceeded = next(
                (alert for alert in budget["alerts"] if alert["severity"] == "exceeded"),
                None,
            )
            alert = exceeded or budget["alerts"][0]
            insights.append(
                _insight(
                    id=f"budget-alert-{budget['id']}-{alert['severity']}",
                    type_="detected",
                    category="budget",
                    title=("Budget exceeded" if exceeded else "Budget approaching its limit"),
                    detail=alert["message"],
                    severity="warning" if exceeded else "info",
                    period=period,
                    evidence={
                        "budget_id": budget["id"],
                        "actual_spending": alert["actual_spending"],
                        "limit_amount": alert["limit_amount"],
                        "utilization_percent": alert["utilization_percent"],
                        "calculation": ("actual monthly spending divided by the budget limit"),
                    },
                )
            )

        active_goal = next(
            (
                goal
                for goal in goals_payload.get("goals") or []
                if goal["status"] == "active" and not goal["is_complete"] and goal["target_date"]
            ),
            None,
        )
        if active_goal and active_goal["pace_status"] == "behind":
            insights.append(
                _insight(
                    id=f"goal-pace-{active_goal['id']}",
                    type_="detected",
                    category="savings_goal",
                    title="Savings goal pace is behind plan",
                    detail=(
                        f"{active_goal['name']} needs about "
                        f"₹{format_inr_number(active_goal['required_monthly_to_meet_target'])} "
                        "per month to reach its target date."
                    ),
                    severity="info",
                    period=period,
                    evidence={
                        "goal_id": active_goal["id"],
                        "remaining_amount": active_goal["remaining_amount"],
                        "months_until_target": active_goal["months_until_target"],
                        "required_monthly_to_meet_target": active_goal[
                            "required_monthly_to_meet_target"
                        ],
                        "planned_monthly_contribution": active_goal["monthly_contribution"],
                        "calculation": (
                            "remaining amount divided by whole months until the target date"
                        ),
                    },
                    recommendation={
                        "action": (
                            "Increase the monthly contribution or choose a later target date."
                        ),
                        "scenario": active_goal["scenario"],
                    },
                )
            )

        months = trend.get("months") or []
        if len(months) >= 3:
            positive_months = len([month for month in months if month["net_savings"] > 0])
            if positive_months == len(months):
                insights.append(
                    _insight(
                        id="positive-savings-streak",
                        type_="detected",
                        category="savings",
                        title="Positive savings across recent months",
                        detail=(
                            "Income exceeded expenses in each of the last "
                            f"{len(months)} complete months."
                        ),
                        severity="positive",
                        period={
                            "key": "last_6_months",
                            "label": "Recent complete months",
                            "start_date": months[0]["start_date"],
                            "end_date": months[-1]["end_date"],
                        },
                        evidence={
                            "months": [
                                {
                                    "month": month["month"],
                                    "income": month["income"],
                                    "spending": month["spending"],
                                    "net_savings": month["net_savings"],
                                }
                                for month in months
                            ],
                            "average_monthly_savings": trend["totals"]["average_monthly_savings"],
                            "calculation": (
                                "count of complete months where income exceeded spending"
                            ),
                        },
                    )
                )

        if not insights:
            insights.append(
                _insight(
                    id=f"baseline-{current['period']}",
                    type_="detected",
                    category="overview",
                    title="A baseline is being established",
                    detail=(
                        "There are not yet enough complete months to identify a strong "
                        "spending pattern. Keep importing statements to build a baseline."
                    ),
                    severity="info",
                    period=period,
                    evidence={
                        "imported_transaction_count": (overview.get("data_state") or {}).get(
                            "loaded_transaction_count", 0
                        ),
                        "complete_months": len(months),
                    },
                )
            )

        recommendations = [
            {
                "insight_id": item["id"],
                "category": item["category"],
                **item["recommendation"],
                "evidence_summary": item["evidence"],
            }
            for item in insights
            if item.get("recommendation")
        ]

        return {
            "data_source": overview["data_source"],
            "synthetic": False,
            "currency": CURRENCY,
            "generated_at": _iso_timestamp(now),
            "as_of": overview["as_of"],
            "period": period,
            "insights": insights,
            "detected_patterns": [item for item in insights if item["type"] == "detected"],
            "recommendations": recommendations,
            "data_state": overview["data_state"],
            "calculation": {
                "method": "deterministic backend aggregation and pattern detection",
                "complete_months_used_for_baseline": len(months),
                "current_month_is_partial": True,
                "references_are_transaction_ids": True,
            },
            "disclaimer": (
                "Detected patterns describe the imported data. Recommendations are "
                "suggestions, not guarantees or personalised financial advice."
            ),
            "source_fingerprint": ledger.fingerprint,
        }

    async def get_financial_overview(self, user_id: str) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._overview_payload(ledger, now)

    async def get_expense_summary(self, user_id: str, period: str) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._expense_summary_payload(ledger, period, now)

    async def get_category_breakdown(self, user_id: str, period: str, limit: int) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._category_breakdown_payload(ledger, period, limit, now)

    async def compare_spending_periods(
        self, user_id: str, period_a: str, period_b: str
    ) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._comparison_payload(ledger, period_a, period_b, now)

    async def get_recurring_payments(
        self, user_id: str, lookback_months: int, include_income: bool
    ) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._recurring_payload(ledger, lookback_months, include_income, now)

    async def get_budget_status(
        self, user_id: str, month: str | None, budget_id: str | None
    ) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
            budgets = await self._load_budgets(session, user_id)
        return self._budget_status_payload(
            ledger, budgets, budget_id=budget_id, month=month, now=now
        )

    async def get_savings_goals(self, user_id: str) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
            goals = await self._load_goals(session, user_id)
        return self._goals_payload(ledger, goals, now)

    async def get_financial_insights(self, user_id: str) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
            budgets = await self._load_budgets(session, user_id)
            goals = await self._load_goals(session, user_id)
        return self._insights_payload(ledger, budgets, goals, now)

    async def search_transactions(
        self,
        user_id: str,
        *,
        query: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        direction: str | None = None,
        financial_role: str | None = None,
        min_amount: float | None = None,
        max_amount: float | None = None,
        sort: str = "date_desc",
        limit: int = 20,
        offset: int = 0,
    ) -> dict[str, Any]:
        now = self._now()
        async with self._database.session() as session:
            ledger = await self._load_ledger(session, user_id, now)
        return self._search_transactions_payload(
            ledger,
            query=query,
            start_date=start_date,
            end_date=end_date,
            direction=direction,
            financial_role=financial_role,
            min_amount=min_amount,
            max_amount=max_amount,
            sort=sort,
            limit=limit,
            offset=offset,
            now=now,
        )

    async def _load_budgets(self, session: AsyncSession, user_id: str) -> list[BudgetRecord]:
        user_uuid = self._user_uuid(user_id)
        statement = (
            select(Budget)
            .where(Budget.user_id == user_uuid)
            .options(selectinload(Budget.categories).selectinload(BudgetCategory.category))
            .order_by(Budget.month.desc())
        )
        rows = list((await session.scalars(statement)).all())
        return [
            BudgetRecord(
                id=str(row.id),
                name=row.name,
                month=row.month,
                currency=row.currency,
                total_limit=(_as_float(row.total_limit) if row.total_limit is not None else None),
                notes=row.notes,
                status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                categories=[
                    BudgetCategoryRecord(
                        category_slug=entry.category_slug,
                        limit_amount=_as_float(entry.limit_amount),
                        category_name=entry.category.name if entry.category else None,
                    )
                    for entry in row.categories
                ],
            )
            for row in rows
        ]

    async def _load_goals(self, session: AsyncSession, user_id: str) -> list[SavingsGoalRecord]:
        user_uuid = self._user_uuid(user_id)
        statement = (
            select(SavingsGoal)
            .where(SavingsGoal.user_id == user_uuid)
            .order_by(SavingsGoal.created_at.asc())
        )
        rows = list((await session.scalars(statement)).all())
        return [
            SavingsGoalRecord(
                id=str(row.id),
                name=row.name,
                target_amount=_as_float(row.target_amount),
                current_amount=_as_float(row.current_amount),
                currency=row.currency,
                target_date=row.target_date,
                monthly_contribution=(
                    _as_float(row.monthly_contribution)
                    if row.monthly_contribution is not None
                    else None
                ),
                status=row.status,
                notes=row.notes,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ]


def _cadence_for(intervals: list[int]) -> dict[str, Any] | None:
    if not intervals:
        return None
    average = sum(intervals) / len(intervals)
    cadences = (
        {"name": "weekly", "min": 5, "max": 9, "monthly_factor": 4.33},
        {"name": "monthly", "min": 20, "max": 40, "monthly_factor": 1},
        {"name": "quarterly", "min": 75, "max": 105, "monthly_factor": 1 / 3},
        {"name": "yearly", "min": 330, "max": 400, "monthly_factor": 1 / 12},
    )
    matched = next(
        (cadence for cadence in cadences if cadence["min"] <= average <= cadence["max"]),
        None,
    )
    if matched is None:
        return None
    tolerance = 7 if matched["name"] == "monthly" else 12
    if any(abs(interval - average) > tolerance for interval in intervals):
        return None
    return {
        **matched,
        "average_interval_days": _round2(average * 10) / 10,
    }


def _next_expected_date(value: date, cadence: dict[str, Any]) -> date:
    name = cadence["name"]
    if name == "weekly":
        return value + timedelta(days=7)
    if name == "monthly":
        return _add_months_clamped(value, 1)
    if name == "quarterly":
        return _add_months_clamped(value, 3)
    if name == "yearly":
        return _add_months_clamped(value, 12)
    return value + timedelta(days=_js_round(cadence["average_interval_days"]))


def _recurring_kind_for(transaction: TransactionRecord) -> str:
    hint = (transaction.metadata.get("classification") or {}).get("recurring_hint")
    if hint:
        return str(hint)
    if (
        is_known_subscription_merchant(transaction.merchant_key)
        or transaction.category_slug == "entertainment"
    ):
        return "subscription"
    if re.search(r"emi|loan|instal?ment", transaction.description or "", re.IGNORECASE):
        return "emi"
    if transaction.financial_role == "income":
        return "income"
    if transaction.category_slug in ("housing", "utilities", "fees"):
        return "bill"
    return "regular"


def _normalize_month(value: str | None, now: datetime) -> date:
    today = today_utc(now)
    if not value:
        return date(today.year, today.month, 1)
    text = str(value)[:10]
    match = re.fullmatch(r"(\d{4})-(\d{2})(?:-(\d{2}))?", text)
    if not match:
        raise FinancialDataError("Budget month must use YYYY-MM or YYYY-MM-DD.")
    year = int(match.group(1))
    month = int(match.group(2))
    if month < 1 or month > 12:
        raise FinancialDataError("Budget month is invalid.")
    return date(year, month, 1)


def _budget_month_key(value: date) -> str:
    return value.isoformat()[:7]


def _budget_dto(budget: BudgetRecord) -> dict[str, Any]:
    return {
        "id": budget.id,
        "name": budget.name,
        "month": _budget_month_key(budget.month),
        "currency": budget.currency,
        "total_limit": (_round2(budget.total_limit) if budget.total_limit is not None else None),
        "notes": budget.notes,
        "status": budget.status,
        "created_at": _js_iso(budget.created_at),
        "updated_at": _js_iso(budget.updated_at),
    }


def _goal_dto(goal: SavingsGoalRecord) -> dict[str, Any]:
    return {
        "id": goal.id,
        "name": goal.name,
        "target_amount": _round2(goal.target_amount),
        "current_amount": _round2(goal.current_amount),
        "currency": goal.currency,
        "target_date": _iso_date(goal.target_date) if goal.target_date else None,
        "monthly_contribution": (
            _round2(goal.monthly_contribution) if goal.monthly_contribution is not None else None
        ),
        "status": goal.status,
        "notes": goal.notes,
        "created_at": _js_iso(goal.created_at),
        "updated_at": _js_iso(goal.updated_at),
    }


def _progress_for(
    goal: SavingsGoalRecord, now: datetime, recent_average_savings: float | None
) -> dict[str, Any]:
    target = goal.target_amount
    current = goal.current_amount
    remaining = _round2(max(target - current, 0))
    progress = (
        _round2(min((current / target) * 100, 100))
        if target > 0
        else 100
        if current >= target
        else 0
    )
    today = today_utc(now)
    months_remaining = None
    required_monthly = None
    projected_completion_date = None
    on_track = None
    if goal.target_date:
        months_remaining = max(_month_diff(today, goal.target_date), 0)
        required_monthly = (
            _round2(remaining / months_remaining)
            if months_remaining > 0
            else remaining
            if remaining > 0
            else 0
        )
        if goal.monthly_contribution and goal.monthly_contribution > 0:
            months_needed = math.ceil(remaining / goal.monthly_contribution)
            projected_completion_date = _add_months_js(today, months_needed)
            on_track = projected_completion_date <= goal.target_date

    pace_status = "no_target_date"
    if goal.status == "completed" or remaining == 0:
        pace_status = "completed"
    elif goal.status == "paused":
        pace_status = "paused"
    elif goal.status == "cancelled":
        pace_status = "cancelled"
    elif goal.target_date and on_track is True:
        pace_status = "on_track"
    elif goal.target_date and on_track is False:
        pace_status = "behind"
    elif goal.target_date and on_track is None:
        pace_status = "contribution_not_set"
    elif not goal.target_date:
        pace_status = "no_target_date"

    return {
        "progress_percent": progress,
        "remaining_amount": remaining,
        "is_complete": remaining == 0,
        "target_date": _iso_date(goal.target_date) if goal.target_date else None,
        "months_until_target": months_remaining,
        "required_monthly_to_meet_target": required_monthly,
        "projected_completion_date": (
            _iso_date(projected_completion_date) if projected_completion_date else None
        ),
        "on_track_for_target_date": on_track,
        "pace_status": pace_status,
    }


def _scenario_for(
    goal: SavingsGoalRecord, recent_average_savings: float | None, now: datetime
) -> dict[str, Any]:
    progress = _progress_for(goal, now, recent_average_savings)
    remaining = progress["remaining_amount"]
    monthly_savings = None if recent_average_savings is None else _round2(recent_average_savings)
    months = None
    if remaining == 0:
        months = 0
    elif monthly_savings and monthly_savings > 0:
        months = math.ceil(remaining / monthly_savings)
    return {
        "recent_average_monthly_savings": monthly_savings,
        "months_to_target_at_recent_pace": months,
        "projected_date_at_recent_pace": (
            _iso_date(_add_months_js(today_utc(now), months)) if months is not None else None
        ),
        "assumption": (
            "Illustrative only. It applies the average net savings of recent complete "
            "months and assumes that pattern continues; income, expenses and "
            "contributions can change."
        ),
        "is_guarantee": False,
    }


def _trend_average(trend: dict[str, Any]) -> float | None:
    totals = trend.get("totals")
    if not isinstance(totals, dict):
        return None
    value = totals.get("average_monthly_savings")
    return float(value) if isinstance(value, (int, float)) else None


def _insight(
    *,
    id: str,
    type_: str,
    category: str,
    title: str,
    detail: str,
    severity: str = "info",
    period: dict[str, Any],
    evidence: dict[str, Any],
    recommendation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload = {
        "id": id,
        "type": type_,
        "category": category,
        "title": title,
        "detail": detail,
        "severity": severity,
        "period": period,
        "evidence": {
            **evidence,
            "derivation": evidence.get(
                "derivation",
                "Calculated by the backend from confirmed imported transactions.",
            ),
            "references_are_transaction_ids": bool(evidence.get("transaction_ids")),
        },
    }
    if recommendation:
        payload["recommendation"] = {
            **recommendation,
            "is_guarantee": False,
            "disclaimer": (
                "A suggestion based on the observed pattern, not a prediction or guarantee."
            ),
        }
    return payload
