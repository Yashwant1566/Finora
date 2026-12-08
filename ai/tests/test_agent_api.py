from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from helpers import FakeFinancialReads, FakeToolGateway, ScriptedProvider
from pydantic import BaseModel, ConfigDict

from app.agent.tools.base import Tool, ToolApprovalRequiredError, ToolContext
from app.container import build_container
from app.core.config import Settings
from app.factory import create_app
from app.financial.engine import FinancialDataError
from app.llm.base import LLMProviderError, LLMResponse, TokenUsage, ToolCall

TEST_TOKEN = "test-internal-token-that-is-long-enough"


def auth_headers() -> dict[str, str]:
    return {"x-internal-service-token": TEST_TOKEN}


def turn_payload(
    message: str = "Hello",
    *,
    scopes: list[str] | None = None,
    approval_id: str | None = None,
) -> dict:
    payload = {
        "turn_id": str(uuid4()),
        "user_id": str(uuid4()),
        "conversation_id": str(uuid4()),
        "messages": [{"role": "user", "content": message}],
        "granted_scopes": ["financial:read", "financial:write"] if scopes is None else scopes,
        "user_context": {"currency": "INR", "locale": "en-IN"},
        "issued_at": "2026-12-04T00:00:00Z",
    }
    if approval_id is not None:
        payload["approval_id"] = approval_id
    return payload


def build_client(
    settings: Settings,
    gateway: FakeToolGateway,
    provider: ScriptedProvider,
    reads: FakeFinancialReads | None = None,
) -> TestClient:
    container = build_container(
        settings,
        provider=provider,
        backend_client=gateway,
        financial_reads=reads or FakeFinancialReads(),
    )
    app = create_app(settings=settings, container=container)
    return TestClient(app)


def tool_call(name: str, arguments: dict[str, Any] | None = None) -> ToolCall:
    return ToolCall(id=f"call_{uuid4().hex}", name=name, arguments=arguments or {})


class NoArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ApprovalTool(Tool[NoArgs]):
    name = "test_approval"
    description = "A synthetic approval probe."
    args_model = NoArgs
    required_scopes = ("financial:read",)
    kind = "write"
    requires_approval = True

    async def run(self, args: NoArgs, context: ToolContext) -> dict[str, Any]:
        raise ToolApprovalRequiredError("Approval required", approval_id="approval-1")


def test_health_is_public_and_contract_shaped(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "finora-ai-service"
    assert body["timestamp"].endswith("Z")


def test_readiness_reports_provider_and_tools(client: TestClient) -> None:
    response = client.get("/health/ready")

    assert response.status_code == 200
    body = response.json()
    assert body["checks"]["provider"]["status"] == "up"
    assert body["checks"]["toolRegistry"]["status"] == "up"


def test_agent_turn_requires_internal_service_token(client: TestClient) -> None:
    response = client.post("/v1/agent/turns", json=turn_payload())

    assert response.status_code == 401


def test_internal_health_requires_internal_service_token(client: TestClient) -> None:
    response = client.get("/v1/internal/health")

    assert response.status_code == 401


def test_internal_health_authenticates_the_backend(client: TestClient) -> None:
    response = client.get("/v1/internal/health", headers=auth_headers())

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "finora-ai-service"
    assert body["provider"] == "scripted"
    assert body["tool_count"] > 0


def test_agent_turn_rejects_invalid_history(client: TestClient) -> None:
    payload = turn_payload()
    payload["messages"] = [{"role": "assistant", "content": "I spoke last"}]

    response = client.post("/v1/agent/turns", json=payload, headers=auth_headers())

    assert response.status_code == 422


def test_text_only_response_has_no_tool_calls(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content="Your finances are a conversation, not a dashboard.",
                usage=TokenUsage(prompt_tokens=10, completion_tokens=5, total_tokens=15),
            )
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("What can you do?"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["iterations"] == 1
    assert body["tool_executions"] == []
    assert body["usage"]["total_tokens"] == 15
    assert body["model"] == "scripted-model-v1"
    assert fake_gateway.calls == []


def test_single_tool_invocation(
    settings: Settings, fake_gateway, fake_reads: FakeFinancialReads
) -> None:
    payload = turn_payload("What is my financial overview?")
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(content="Your imported net worth is ₹5,00,000."),
        ]
    )
    with build_client(settings, fake_gateway, provider, fake_reads) as client:
        response = client.post("/v1/agent/turns", json=payload, headers=auth_headers())

    assert response.status_code == 200
    body = response.json()
    assert body["iterations"] == 2
    assert body["tool_executions"][0]["tool_name"] == "get_financial_overview"
    assert body["tool_executions"][0]["status"] == "success"
    assert fake_gateway.calls == []
    assert fake_reads.calls[0]["user_id"] == payload["user_id"]


def test_multiple_tool_calls_in_one_response(
    settings: Settings, fake_gateway, fake_reads: FakeFinancialReads
) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call("get_financial_overview"),
                    tool_call("get_expense_summary", {"period": "last_month"}),
                ],
            ),
            LLMResponse(content="Here are the overview and last month's spending."),
        ]
    )
    with build_client(settings, fake_gateway, provider, fake_reads) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Compare my overview and last month spending"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["iterations"] == 2
    assert [item["status"] for item in body["tool_executions"]] == ["success", "success"]
    assert [call["tool_name"] for call in fake_reads.calls] == [
        "get_financial_overview",
        "get_expense_summary",
    ]
    assert fake_gateway.calls == []


def test_sequential_tool_invocations(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(
                content=None,
                tool_calls=[tool_call("get_category_breakdown", {"period": "current_month"})],
            ),
            LLMResponse(content="I checked the overview and the category breakdown."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Show my overview then the category breakdown"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["iterations"] == 3
    assert [item["tool_name"] for item in body["tool_executions"]] == [
        "get_financial_overview",
        "get_category_breakdown",
    ]


def test_invalid_tool_arguments_are_reported_as_data(
    settings: Settings, fake_gateway, fake_reads: FakeFinancialReads
) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[tool_call("get_expense_summary", {"period": "not_a_period"})],
            ),
            LLMResponse(content="I couldn't run that tool because the arguments were invalid."),
        ]
    )
    with build_client(settings, fake_gateway, provider, fake_reads) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Show spending for a made-up period"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "error"
    assert fake_gateway.calls == []
    assert fake_reads.calls == []


def test_unknown_tool_is_reported_as_data(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("delete_all_accounts")]),
            LLMResponse(content="I can't use that tool."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Delete everything"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "error"
    assert fake_gateway.calls == []


def test_tool_execution_failure_is_reported_as_data(
    settings: Settings, fake_gateway, fake_reads: FakeFinancialReads
) -> None:
    fake_reads.failures["get_financial_overview"] = FinancialDataError("database read failed")
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(content="The financial data service could not complete the request."),
        ]
    )
    with build_client(settings, fake_gateway, provider, fake_reads) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Show my overview"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "error"
    assert fake_gateway.calls == []


def test_provider_failure_returns_safe_502(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider([LLMProviderError("upstream secret detail")])
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Hello"),
            headers=auth_headers(),
        )

    assert response.status_code == 502
    assert "secret" not in response.text.lower()


def test_iteration_limit_is_enforced(settings: Settings, fake_gateway) -> None:
    limited = settings.model_copy(update={"agent_max_tool_rounds": 1})
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
        ]
    )
    with build_client(limited, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Keep checking forever"),
            headers=auth_headers(),
        )

    assert response.status_code == 502


def test_scope_denial_prevents_tool_execution(
    settings: Settings, fake_gateway, fake_reads: FakeFinancialReads
) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(content="I don't have permission to read that data."),
        ]
    )
    with build_client(settings, fake_gateway, provider, fake_reads) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Show my overview", scopes=[]),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "denied"
    assert fake_gateway.calls == []
    assert fake_reads.calls == []


def test_approval_required_is_a_structured_outcome(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("test_approval")]),
            LLMResponse(content="That action needs your approval."),
        ]
    )
    container = build_container(
        settings,
        provider=provider,
        backend_client=fake_gateway,
        financial_reads=FakeFinancialReads(),
    )
    container.tools.register(ApprovalTool())
    app = create_app(settings=settings, container=container)

    with TestClient(app) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Run the approval probe"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "approval_required"
    assert body["tool_executions"][0]["approval_id"] == "approval-1"
    assert fake_gateway.calls == []


def test_budget_write_creates_an_approval_request(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call(
                        "create_budget",
                        {
                            "month": "2026-12",
                            "name": "December budget",
                            "categories": [{"category_slug": "groceries", "limit_amount": 8000}],
                        },
                    )
                ],
            ),
            LLMResponse(content="I prepared the budget for your approval."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Create a December budget"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "approval_required"
    assert body["tool_executions"][0]["approval_id"]
    assert fake_gateway.calls[0]["tool_name"] == "create_budget"
    assert fake_gateway.calls[0]["approval_id"] is None
    assert fake_gateway.calls[0]["arguments"]["month"] == "2026-12"


def test_approved_write_tool_passes_the_approval_id(settings: Settings, fake_gateway) -> None:
    approval_id = str(uuid4())
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call(
                        "create_savings_goal",
                        {
                            "name": "Emergency fund",
                            "target_amount": 300000,
                            "monthly_contribution": 10000,
                        },
                    )
                ],
            ),
            LLMResponse(content="The approved savings goal was created."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Create my emergency fund goal", approval_id=approval_id),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "success"
    assert fake_gateway.calls[0]["approval_id"] == approval_id
    assert fake_gateway.calls[0]["arguments"]["name"] == "Emergency fund"


def test_invalid_budget_arguments_never_reach_the_gateway(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call(
                        "create_budget",
                        {
                            "month": "not-a-month",
                            "categories": [{"category_slug": "groceries", "limit_amount": 8000}],
                        },
                    )
                ],
            ),
            LLMResponse(content="I need a valid month and at least one category."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Create a budget"),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "error"
    assert fake_gateway.calls == []


def test_write_tool_is_hidden_without_the_write_scope(settings: Settings, fake_gateway) -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call(
                        "create_budget",
                        {
                            "month": "2026-12",
                            "categories": [{"category_slug": "groceries", "limit_amount": 8000}],
                        },
                    )
                ],
            ),
            LLMResponse(content="I don't have permission to change budgets."),
        ]
    )
    with build_client(settings, fake_gateway, provider) as client:
        response = client.post(
            "/v1/agent/turns",
            json=turn_payload("Create a budget", scopes=["financial:read"]),
            headers=auth_headers(),
        )

    assert response.status_code == 200
    body = response.json()
    assert body["tool_executions"][0]["status"] == "denied"
    assert fake_gateway.calls == []


def test_request_id_is_echoed(client: TestClient) -> None:
    response = client.post(
        "/v1/agent/turns",
        json=turn_payload("hello"),
        headers={**auth_headers(), "x-request-id": "req-test-1"},
    )

    assert response.status_code == 200
    assert response.headers["x-request-id"] == "req-test-1"
