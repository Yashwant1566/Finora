from helpers import FakeFinancialReads
from pydantic import BaseModel, ConfigDict

from app.agent.tools.base import Tool, ToolContext
from app.agent.tools.demo import build_demo_tools
from app.agent.tools.registry import ToolRegistry

READ_TOOL_NAMES = [
    "compare_spending_periods",
    "get_budget_status",
    "get_category_breakdown",
    "get_expense_summary",
    "get_financial_insights",
    "get_financial_overview",
    "get_recurring_payments",
    "get_savings_goals",
    "search_transactions",
]

WRITE_TOOL_NAMES = [
    "create_budget",
    "create_savings_goal",
    "update_budget",
    "update_savings_goal",
]


class NoArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DisabledTool(Tool[NoArgs]):
    name = "test_disabled"
    description = "Disabled."
    args_model = NoArgs
    enabled = False

    async def run(self, args: NoArgs, context: ToolContext) -> dict:
        return {}


def test_registry_exposes_only_scoped_enabled_tools() -> None:
    registry = ToolRegistry()
    for tool in build_demo_tools(gateway=None, reads=FakeFinancialReads()):
        registry.register(tool)
    registry.register(DisabledTool())

    assert registry.available_names(["financial:read"]) == READ_TOOL_NAMES
    assert registry.available_names(["financial:write"]) == WRITE_TOOL_NAMES
    assert registry.available_names(["financial:read", "financial:write"]) == sorted(
        READ_TOOL_NAMES + WRITE_TOOL_NAMES
    )
    assert registry.available_names([]) == []
    assert len(registry.specs(["financial:read"])) == 9
    assert len(registry.specs(["financial:write"])) == 4
    assert len(registry.specs(["financial:read", "financial:write"])) == 13


def test_registry_metadata_includes_execution_mapping_and_approval() -> None:
    registry = ToolRegistry()
    for tool in build_demo_tools(gateway=None, reads=FakeFinancialReads()):
        registry.register(tool)

    metadata = {item["name"]: item for item in registry.metadata()}
    overview = metadata["get_financial_overview"]
    assert overview["kind"] == "read"
    assert overview["requires_approval"] is False
    assert overview["version"] == "2.0.0"
    assert overview["execution"] == "database"
    assert overview["backend_tool"] is None
    assert overview["required_scopes"] == ["financial:read"]

    create_budget = metadata["create_budget"]
    assert create_budget["kind"] == "write"
    assert create_budget["requires_approval"] is True
    assert create_budget["version"] == "1.0.0"
    assert create_budget["execution"] == "backend"
    assert create_budget["backend_tool"] == "create_budget"
    assert create_budget["required_scopes"] == ["financial:write"]


def test_registry_rejects_duplicate_names() -> None:
    registry = ToolRegistry()
    tool = build_demo_tools(gateway=None, reads=FakeFinancialReads())[0]
    registry.register(tool)

    try:
        registry.register(tool)
    except ValueError as error:
        assert "already registered" in str(error)
    else:
        raise AssertionError("Duplicate registration should fail")
