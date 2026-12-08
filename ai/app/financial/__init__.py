"""Read-only financial database access for the agent's read tools.

The AI service opens a dedicated PostgreSQL role with SELECT-only grants for the
eight financial read tools. Writes, approvals, audit records, and user-facing
financial APIs remain owned by the backend.
"""

from .database import FinancialDatabase
from .engine import (
    DATA_SOURCE,
    DISCLAIMER,
    NO_DATA_MESSAGE,
    FinancialDataError,
    FinancialReads,
    FinancialReadService,
    format_inr_number,
)
from .periods import (
    PERIODS,
    Window,
    is_supported_period,
    month_key,
    month_label,
    percent_change,
    period_window,
    previous_period,
    previous_window,
    recent_complete_months,
    round2,
    today_utc,
)

__all__ = [
    "DATA_SOURCE",
    "DISCLAIMER",
    "FinancialDataError",
    "FinancialDatabase",
    "FinancialReadService",
    "FinancialReads",
    "NO_DATA_MESSAGE",
    "PERIODS",
    "Window",
    "format_inr_number",
    "is_supported_period",
    "month_key",
    "month_label",
    "percent_change",
    "period_window",
    "previous_period",
    "previous_window",
    "recent_complete_months",
    "round2",
    "today_utc",
]
