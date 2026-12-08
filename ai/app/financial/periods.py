"""Financial period windows and comparison helpers.

Ported from backend/src/modules/financial/periods.js so the AI service can
calculate the same windows without calling the backend. All dates are UTC dates
and all comparisons use inclusive start/end dates.
"""

from __future__ import annotations

import calendar
import math
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

PERIODS = (
    "current_month",
    "last_month",
    "last_30_days",
    "last_3_months",
    "last_6_months",
    "last_12_months",
    "current_year",
    "last_year",
)

NAMED_LABELS = {
    "last_30_days": "Last 30 days",
    "last_3_months": "Last 3 months",
    "last_6_months": "Last 6 months",
    "last_12_months": "Last 12 months",
    "current_year": "This year",
    "last_year": "Last year",
}

_MONTH_PATTERN = re.compile(r"^\d{4}-(?:0[1-9]|1[0-2])$")
_YEAR_PATTERN = re.compile(r"^\d{4}$")


@dataclass(frozen=True)
class Window:
    period: str
    start: date
    end: date
    label: str

    @property
    def start_date(self) -> str:
        return self.start.isoformat()

    @property
    def end_date(self) -> str:
        return self.end.isoformat()

    @property
    def key(self) -> str:
        return f"{self.start_date}:{self.end_date}"


def today_utc(now: datetime | None = None) -> date:
    current = now or datetime.now(UTC)
    if current.tzinfo is not None:
        current = current.astimezone(UTC)
    return current.date()


def month_key(value: date) -> str:
    return value.isoformat()[:7]


def month_label(value: date) -> str:
    return f"{calendar.month_name[value.month]} {value.year}"


def is_supported_period(period: str) -> bool:
    return (
        period in PERIODS
        or bool(_MONTH_PATTERN.fullmatch(period))
        or bool(_YEAR_PATTERN.fullmatch(period))
    )


def _normalize_year_month(year: int, month_index: int) -> tuple[int, int]:
    normalized_year = year + (month_index // 12)
    normalized_month = month_index % 12
    return normalized_year, normalized_month


def _month_bounds(year: int, month_index: int) -> tuple[date, date]:
    normalized_year, normalized_month = _normalize_year_month(year, month_index)
    start = date(normalized_year, normalized_month + 1, 1)
    last_day = calendar.monthrange(normalized_year, normalized_month + 1)[1]
    return start, date(normalized_year, normalized_month + 1, last_day)


def _make_window(period: str, start: date, end: date, label: str) -> Window:
    return Window(period=period, start=start, end=end, label=label)


def period_window(period: str, now: datetime | None = None) -> Window:
    if not is_supported_period(period):
        raise ValueError(f"Unsupported financial period: {period}")

    today = today_utc(now)

    if period == "current_month":
        start, _ = _month_bounds(today.year, today.month - 1)
        return _make_window(period, start, today, month_label(start))

    if period == "last_month":
        start, end = _month_bounds(today.year, today.month - 2)
        return _make_window(period, start, end, month_label(start))

    if period == "last_30_days":
        start = today - timedelta(days=29)
        return _make_window(period, start, today, NAMED_LABELS[period])

    if period == "current_year":
        return _make_window(period, date(today.year, 1, 1), today, NAMED_LABELS[period])

    if period == "last_year":
        year = today.year - 1
        return _make_window(
            period,
            date(year, 1, 1),
            date(year, 12, 31),
            NAMED_LABELS[period],
        )

    if period.startswith("last_"):
        months = int(period.split("_")[1])
        start, _ = _month_bounds(today.year, today.month - months)
        return _make_window(period, start, today, NAMED_LABELS[period])

    month_match = _MONTH_PATTERN.fullmatch(period)
    if month_match:
        year, month = (int(part) for part in period.split("-"))
        start, end = _month_bounds(year, month - 1)
        capped = today if year == today.year and month == today.month else end
        return _make_window(f"month:{period}", start, capped, month_label(start))

    year = int(period)
    start = date(year, 1, 1)
    end = today if year == today.year else date(year, 12, 31)
    return _make_window(f"year:{period}", start, end, str(year))


def _shift_month_key(now: datetime, offset_months: int) -> str:
    today = today_utc(now)
    year, month_index = _normalize_year_month(today.year, today.month - 1 + offset_months)
    return f"{year:04d}-{month_index + 1:02d}"


def previous_period(period: str, now: datetime | None = None) -> str:
    today = today_utc(now)
    if period == "current_month":
        return "last_month"
    if period == "last_month":
        return _shift_month_key(now or datetime.now(UTC), -2)
    if period == "last_30_days":
        return "last_month"
    if period == "current_year":
        return "last_year"
    if period == "last_year":
        return str(today.year - 2)
    if period.startswith("last_"):
        return "last_30_days"
    if _MONTH_PATTERN.fullmatch(period):
        year, month = (int(part) for part in period.split("-"))
        previous_year, previous_month = _normalize_year_month(year, month - 2)
        return f"{previous_year:04d}-{previous_month + 1:02d}"
    if _YEAR_PATTERN.fullmatch(period):
        return str(int(period) - 1)
    return "last_month"


def previous_window(period: str, now: datetime | None = None) -> Window:
    current = period_window(period, now)
    today = today_utc(now)

    if current.period.startswith(("month:", "year:")):
        return period_window(previous_period(period, now), now)

    if period in ("current_month", "last_month"):
        return period_window(previous_period(period, now), now)

    if period == "last_30_days":
        end = current.start - timedelta(days=1)
        start = end - timedelta(days=29)
        return _make_window("previous_30_days", start, end, "Previous 30 days")

    if period == "current_year":
        return period_window("last_year", now)

    if period == "last_year":
        year = today.year - 2
        return _make_window("previous_year", date(year, 1, 1), date(year, 12, 31), str(year))

    if period.startswith("last_"):
        months = int(period.split("_")[1])
        end = current.start - timedelta(days=1)
        start, _ = _month_bounds(end.year, end.month - months)
        return _make_window(f"previous_{period}", start, end, f"Previous {months} months")

    return period_window("last_month", now)


def percent_change(current: float, previous: float) -> float:
    if not previous:
        return 0
    return js_round(((current - previous) / previous) * 10000) / 100


def recent_complete_months(count: int, now: datetime | None = None) -> list[Window]:
    today = today_utc(now)
    windows: list[Window] = []
    for offset in range(1, count + 1):
        start, end = _month_bounds(today.year, today.month - 1 - offset)
        windows.append(_make_window(f"month:{month_key(start)}", start, end, month_label(start)))
    windows.reverse()
    return windows


def days_in_window(window: Window) -> int:
    return (window.end - window.start).days + 1


def js_round(value: float) -> float:
    """Match JavaScript Math.round for the values used by the financial engine."""
    return float(math.floor(float(value) + 0.5))


def round2(value: float) -> float:
    return js_round((float(value) + 2.220446049250313e-16) * 100) / 100
