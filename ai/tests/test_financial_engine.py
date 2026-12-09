from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.financial import (
    FinancialDatabase,
    FinancialDataError,
    FinancialReadService,
    format_inr_number,
    percent_change,
    period_window,
    previous_window,
    recent_complete_months,
    round2,
)
from app.financial.models import (
    Base,
    Budget,
    BudgetCategory,
    FinancialAccount,
    SavingsGoal,
    StatementImport,
    Transaction,
    TransactionCategory,
)

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)
REAL_TODAY = datetime.now(UTC).date()
CURRENT_MONTH_START = REAL_TODAY.replace(day=1)
PREVIOUS_MONTH_END = CURRENT_MONTH_START - timedelta(days=1)
CURRENT_MONTH_KEY = CURRENT_MONTH_START.strftime("%Y-%m")


def category(category_id: UUID, user_id: UUID, slug: str, name: str) -> TransactionCategory:
    return TransactionCategory(
        id=category_id,
        user_id=user_id,
        name=name,
        slug=slug,
        color=None,
        icon=None,
        is_system=True,
    )


def transaction(
    *,
    user_id: UUID,
    statement_import_id: UUID,
    financial_account_id: UUID,
    category_id: UUID | None,
    transaction_date: date,
    amount: float,
    direction: str,
    description: str,
    merchant_key: str,
    merchant_name: str,
    financial_role: str,
    row_index: int = 0,
    is_transfer: bool = False,
    is_refund: bool = False,
    balance_after: float | None = None,
) -> Transaction:
    signed = amount if direction == "credit" else -amount
    timestamp = datetime(
        transaction_date.year,
        transaction_date.month,
        transaction_date.day,
        9,
        0,
        tzinfo=UTC,
    )
    return Transaction(
        id=uuid4(),
        user_id=user_id,
        statement_import_id=statement_import_id,
        financial_account_id=financial_account_id,
        category_id=category_id,
        transaction_date=transaction_date,
        description=description,
        normalized_description=description.lower(),
        direction=direction,
        amount=Decimal(str(amount)),
        signed_amount=Decimal(str(signed)),
        balance_after=(Decimal(str(balance_after)) if balance_after is not None else None),
        currency="INR",
        status="imported",
        included=True,
        is_duplicate=False,
        row_index=row_index,
        merchant_name=merchant_name,
        merchant_key=merchant_key,
        financial_role=financial_role,
        is_transfer=is_transfer,
        is_refund=is_refund,
        refund_of_transaction_id=None,
        metadata_json={},
        created_at=timestamp,
        updated_at=timestamp,
    )


def month_date(year: int, month: int, day: int) -> date:
    return date(year, month, day)


async def build_fixture(tmp_path):
    url = f"sqlite+aiosqlite:///{tmp_path / 'financial.db'}"
    setup_engine = create_async_engine(url)
    async with setup_engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(setup_engine, expire_on_commit=False)
    user_a = uuid4()
    user_b = uuid4()
    category_dining = uuid4()
    category_groceries = uuid4()
    account_id = uuid4()
    import_id = uuid4()
    user_b_category = uuid4()
    user_b_account = uuid4()
    user_b_import = uuid4()
    statement_time = datetime(2026, 1, 1, 0, 0, tzinfo=UTC)

    async with session_factory() as session:
        session.add_all(
            [
                FinancialAccount(
                    id=account_id,
                    user_id=user_a,
                    name="HDFC Bank •••• 1234",
                    institution_name="HDFC Bank",
                    account_type="bank",
                    account_number_masked="XXXX 1234",
                    currency="INR",
                    created_at=statement_time,
                    updated_at=statement_time,
                ),
                StatementImport(
                    id=import_id,
                    user_id=user_a,
                    status="imported",
                ),
                category(category_dining, user_a, "dining", "Dining & Food"),
                category(category_groceries, user_a, "groceries", "Groceries"),
                FinancialAccount(
                    id=user_b_account,
                    user_id=user_b,
                    name="Other Bank •••• 9999",
                    institution_name="Other Bank",
                    account_type="bank",
                    account_number_masked="XXXX 9999",
                    currency="INR",
                    created_at=statement_time,
                    updated_at=statement_time,
                ),
                StatementImport(
                    id=user_b_import,
                    user_id=user_b,
                    status="imported",
                ),
                category(user_b_category, user_b, "dining", "Dining & Food"),
            ]
        )
        await session.flush()

        current_day = min(REAL_TODAY.day, 28)
        previous_day = 10
        session.add_all(
            [
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=category_dining,
                    transaction_date=date(REAL_TODAY.year, REAL_TODAY.month, current_day),
                    amount=1000,
                    direction="debit",
                    description="Swiggy order",
                    merchant_key="swiggy",
                    merchant_name="Swiggy",
                    financial_role="expense",
                    row_index=1,
                    balance_after=15000,
                ),
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=category_groceries,
                    transaction_date=date(REAL_TODAY.year, REAL_TODAY.month, current_day),
                    amount=500,
                    direction="debit",
                    description="BigBasket groceries",
                    merchant_key="bigbasket",
                    merchant_name="BigBasket",
                    financial_role="expense",
                    row_index=2,
                    balance_after=14500,
                ),
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=None,
                    transaction_date=date(REAL_TODAY.year, REAL_TODAY.month, current_day),
                    amount=5000,
                    direction="credit",
                    description="Salary credit",
                    merchant_key="salary",
                    merchant_name="Employer",
                    financial_role="income",
                    row_index=3,
                    balance_after=19500,
                ),
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=category_dining,
                    transaction_date=date(
                        PREVIOUS_MONTH_END.year,
                        PREVIOUS_MONTH_END.month,
                        previous_day,
                    ),
                    amount=2000,
                    direction="debit",
                    description="Swiggy order",
                    merchant_key="swiggy",
                    merchant_name="Swiggy",
                    financial_role="expense",
                    row_index=1,
                ),
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=None,
                    transaction_date=date(
                        PREVIOUS_MONTH_END.year,
                        PREVIOUS_MONTH_END.month,
                        previous_day,
                    ),
                    amount=4000,
                    direction="debit",
                    description="Transfer to savings",
                    merchant_key="transfer",
                    merchant_name="Transfer",
                    financial_role="transfer",
                    row_index=2,
                    is_transfer=True,
                ),
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=None,
                    transaction_date=date(
                        PREVIOUS_MONTH_END.year,
                        PREVIOUS_MONTH_END.month,
                        previous_day,
                    ),
                    amount=1000,
                    direction="debit",
                    description="Mutual fund purchase",
                    merchant_key="fund",
                    merchant_name="Fund",
                    financial_role="investment",
                    row_index=3,
                ),
                transaction(
                    user_id=user_b,
                    statement_import_id=user_b_import,
                    financial_account_id=user_b_account,
                    category_id=user_b_category,
                    transaction_date=date(REAL_TODAY.year, REAL_TODAY.month, current_day),
                    amount=99999,
                    direction="debit",
                    description="Unrelated user spending",
                    merchant_key="other",
                    merchant_name="Other",
                    financial_role="expense",
                    row_index=1,
                ),
            ]
        )

        for months_ago in (1, 2, 3):
            month_index = REAL_TODAY.month - 1 - months_ago
            year = REAL_TODAY.year + month_index // 12
            month = month_index % 12 + 1
            session.add(
                transaction(
                    user_id=user_a,
                    statement_import_id=import_id,
                    financial_account_id=account_id,
                    category_id=category_dining,
                    transaction_date=month_date(year, month, 5),
                    amount=199,
                    direction="debit",
                    description="Netflix subscription",
                    merchant_key="netflix",
                    merchant_name="Netflix",
                    financial_role="expense",
                    row_index=0,
                )
            )

        budget_id = uuid4()
        session.add(
            Budget(
                id=budget_id,
                user_id=user_a,
                name="Monthly budget",
                month=CURRENT_MONTH_START,
                currency="INR",
                total_limit=Decimal("2000.00"),
                notes=None,
                status="active",
                created_at=statement_time,
                updated_at=statement_time,
            )
        )
        await session.flush()
        session.add_all(
            [
                BudgetCategory(
                    id=uuid4(),
                    budget_id=budget_id,
                    user_id=user_a,
                    category_id=category_dining,
                    category_slug="dining",
                    limit_amount=Decimal("1000.00"),
                    created_at=statement_time,
                    updated_at=statement_time,
                ),
                BudgetCategory(
                    id=uuid4(),
                    budget_id=budget_id,
                    user_id=user_a,
                    category_id=category_groceries,
                    category_slug="groceries",
                    limit_amount=Decimal("500.00"),
                    created_at=statement_time,
                    updated_at=statement_time,
                ),
                SavingsGoal(
                    id=uuid4(),
                    user_id=user_a,
                    name="Emergency fund",
                    target_amount=Decimal("100000.00"),
                    current_amount=Decimal("25000.00"),
                    currency="INR",
                    target_date=REAL_TODAY + timedelta(days=365),
                    monthly_contribution=Decimal("5000.00"),
                    status="active",
                    notes=None,
                    created_at=statement_time,
                    updated_at=statement_time,
                ),
            ]
        )
        await session.commit()

    await setup_engine.dispose()
    database = FinancialDatabase(url=url)
    service = FinancialReadService(database)
    return database, service, user_a, user_b


def test_period_windows_match_backend_contract() -> None:
    current = period_window("current_month", NOW)
    assert current.start == date(2026, 12, 1)
    assert current.end == date(2026, 12, 15)
    assert current.label == "December 2026"

    last = period_window("last_month", NOW)
    assert last.start == date(2026, 11, 1)
    assert last.end == date(2026, 11, 30)

    last_30 = period_window("last_30_days", NOW)
    assert last_30.start == date(2026, 11, 16)
    assert last_30.end == date(2026, 12, 15)

    previous_30 = previous_window("last_30_days", NOW)
    assert previous_30.start == date(2026, 10, 17)
    assert previous_30.end == date(2026, 11, 15)

    months = recent_complete_months(3, NOW)
    assert [month.start.isoformat() for month in months] == [
        "2026-09-01",
        "2026-10-01",
        "2026-11-01",
    ]


def test_rounding_and_indian_number_formatting_match_javascript() -> None:
    assert round2(1.005) == 1.01
    assert round2(-1.005) == -1.0
    assert percent_change(120, 100) == 20.0
    assert percent_change(80, 100) == -20.0
    assert percent_change(100, 0) == 0

    assert format_inr_number(100000) == "1,00,000"
    assert format_inr_number(1234567.5) == "12,34,567.5"
    assert format_inr_number(1234.5678) == "1,234.568"
    assert format_inr_number(-500) == "-500"


async def test_read_service_is_user_scoped_and_preserves_envelopes(tmp_path) -> None:
    database, service, user_a, user_b = await build_fixture(tmp_path)
    try:
        summary = await service.get_expense_summary(str(user_a), CURRENT_MONTH_KEY)

        assert summary["data_source"] == "imported_statements"
        assert summary["synthetic"] is False
        assert summary["total_spending"] == 1500
        assert summary["gross_spending"] == 1500
        assert summary["refund_total"] == 0
        assert summary["income"] == 5000
        assert summary["net_savings"] == 3500
        assert summary["transaction_count"] == 2
        assert summary["summary"]["income_transaction_count"] == 1
        assert {category["slug"] for category in summary["summary"]["categories"]} == {
            "dining",
            "groceries",
        }
        assert summary["summary"]["transaction_count"] == 3

        other = await service.get_expense_summary(str(user_b), CURRENT_MONTH_KEY)
        assert other["total_spending"] == 99999
        assert other["transaction_count"] == 1

        unknown = await service.get_financial_overview(str(uuid4()))
        assert unknown["data_source"] == "none"
        assert unknown["synthetic"] is False
        assert unknown["overview"] is None
        assert "Upload and confirm a statement" in unknown["message"]

        overview = await service.get_financial_overview(str(user_a))
        assert overview["imported_transaction_count"] == 9
        assert overview["import_count"] == 1
        assert overview["overview"]["monthly_income"] == 5000
        assert overview["overview"]["monthly_spending"] == 1500
        assert overview["accounts"][0]["name"] == "HDFC Bank •••• 1234"
    finally:
        await database.aclose()


async def test_search_transactions_returns_user_scoped_rows(tmp_path) -> None:
    database, service, user_a, user_b = await build_fixture(tmp_path)
    current_date = date(REAL_TODAY.year, REAL_TODAY.month, min(REAL_TODAY.day, 28))
    current_key = current_date.isoformat()
    previous_date = date(PREVIOUS_MONTH_END.year, PREVIOUS_MONTH_END.month, 10)
    previous_key = previous_date.isoformat()
    try:
        day = await service.search_transactions(
            str(user_a), start_date=current_key, end_date=current_key
        )
        assert day["data_source"] == "imported_statements"
        assert day["synthetic"] is False
        assert day["matched_count"] == 3
        assert day["returned_count"] == 3
        assert day["has_more"] is False
        assert day["credit_total"] == 5000
        assert day["debit_total"] == 1500
        assert day["net_total"] == 3500
        by_description = {row["description"]: row for row in day["transactions"]}
        salary = by_description["Salary credit"]
        assert salary["direction"] == "credit"
        assert salary["financial_role"] == "income"
        assert salary["balance_after"] == 19500
        assert salary["category"] == "Uncategorised"

        exact = await service.search_transactions(str(user_a), query="5000")
        assert exact["matched_count"] == 1
        assert exact["transactions"][0]["description"] == "Salary credit"

        swiggy = await service.search_transactions(str(user_a), query="swiggy")
        assert swiggy["matched_count"] == 2
        assert {row["transaction_date"] for row in swiggy["transactions"]} == {
            current_key,
            previous_key,
        }
        assert all(row["merchant"] == "Swiggy" for row in swiggy["transactions"])

        by_date_text = await service.search_transactions(
            str(user_a), query=current_date.strftime("%d/%m/%Y")
        )
        assert by_date_text["matched_count"] == 3

        transfers = await service.search_transactions(str(user_a), financial_role="transfer")
        assert transfers["matched_count"] == 1
        assert transfers["credit_total"] == 0
        assert transfers["debit_total"] == 4000
        transfer = transfers["transactions"][0]
        assert transfer["amount"] == 4000
        assert transfer["financial_role"] == "transfer"

        credits = await service.search_transactions(str(user_a), direction="credit")
        assert credits["matched_count"] == 1
        assert credits["credit_total"] == 5000

        largest = await service.search_transactions(
            str(user_a), direction="debit", sort="amount_desc", limit=1
        )
        assert largest["matched_count"] == 8
        assert largest["returned_count"] == 1
        assert largest["has_more"] is True
        assert largest["transactions"][0]["amount"] == 4000

        next_page = await service.search_transactions(
            str(user_a), direction="debit", sort="amount_desc", limit=1, offset=1
        )
        assert next_page["transactions"][0]["amount"] == 2000

        historical = await service.search_transactions(
            str(user_a), start_date=previous_key, end_date=previous_key
        )
        assert historical["matched_count"] == 3
        assert historical["debit_total"] == 7000

        other = await service.search_transactions(str(user_b), query="swiggy")
        assert other["matched_count"] == 0
        assert other["transactions"] == []
        assert other["message"] == "No transactions matched the supplied filters."
        other_all = await service.search_transactions(str(user_b))
        assert other_all["matched_count"] == 1
        assert other_all["transactions"][0]["description"] == "Unrelated user spending"

        unknown = await service.search_transactions(str(uuid4()))
        assert unknown["data_source"] == "none"
        assert unknown["transactions"] == []

        with pytest.raises(FinancialDataError):
            await service.search_transactions(str(user_a), start_date="2026-13-01")
        with pytest.raises(FinancialDataError):
            await service.search_transactions(
                str(user_a), start_date="2026-05-01", end_date="2026-04-01"
            )
        with pytest.raises(FinancialDataError):
            await service.search_transactions(str(user_a), financial_role="savings")
    finally:
        await database.aclose()


async def test_budget_and_savings_goal_payloads(tmp_path) -> None:
    database, service, user_a, _ = await build_fixture(tmp_path)
    try:
        status = await service.get_budget_status(str(user_a), CURRENT_MONTH_KEY, None)

        budget = status["budget"]
        assert budget is not None
        assert budget["name"] == "Monthly budget"
        assert budget["actual_spending"] == 1500
        assert budget["total_limit"] == 2000
        assert budget["utilization_percent"] == 75.0
        assert budget["status"] == "on_track"
        assert [alert["category"] for alert in budget["alerts"]] == [
            "Dining & Food",
            "Groceries",
        ]

        goals = await service.get_savings_goals(str(user_a))
        goal = goals["goals"][0]
        assert goal["name"] == "Emergency fund"
        assert goal["progress_percent"] == 25.0
        assert goal["remaining_amount"] == 75000
        assert goals["summary"]["total_goals"] == 1
    finally:
        await database.aclose()


async def test_recurring_detection_and_insights_use_confirmed_data(tmp_path) -> None:
    database, service, user_a, _ = await build_fixture(tmp_path)
    try:
        recurring = await service.get_recurring_payments(str(user_a), 6, True)
        assert recurring["data_source"] == "imported_statements"
        assert recurring["summary"]["detected_count"] >= 1
        assert any(item["merchant_key"] == "netflix" for item in recurring["recurring_payments"])

        insights = await service.get_financial_insights(str(user_a))
        assert insights["data_source"] == "imported_statements"
        assert insights["insights"]
        assert insights["calculation"]["references_are_transaction_ids"] is True
    finally:
        await database.aclose()
