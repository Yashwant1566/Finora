import os

os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("INTERNAL_SERVICE_TOKEN", "test-internal-token-that-is-long-enough")
os.environ.setdefault("LOG_LEVEL", "CRITICAL")
os.environ.setdefault(
    "AI_DATABASE_URL",
    "postgresql+asyncpg://finora_ai_readonly:test@localhost:5432/finora_test",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from helpers import FakeFinancialReads, FakeToolGateway, ScriptedProvider  # noqa: E402
from pydantic import SecretStr  # noqa: E402

from app.container import build_container  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.factory import create_app  # noqa: E402
from app.llm.base import LLMResponse  # noqa: E402

TEST_TOKEN = "test-internal-token-that-is-long-enough"


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        log_level="CRITICAL",
        internal_service_token=SecretStr(TEST_TOKEN),
        backend_internal_url="http://localhost:9999",
        ai_database_url=("postgresql+asyncpg://finora_ai_readonly:test@localhost:5432/finora_test"),
        llm_provider="stub",
        agent_turn_timeout_seconds=5.0,
    )


@pytest.fixture
def fake_gateway() -> FakeToolGateway:
    return FakeToolGateway()


@pytest.fixture
def fake_reads() -> FakeFinancialReads:
    return FakeFinancialReads()


@pytest.fixture
def client(
    settings: Settings,
    fake_gateway: FakeToolGateway,
    fake_reads: FakeFinancialReads,
):
    container = build_container(
        settings,
        provider=ScriptedProvider([LLMResponse(content="Hello from the test agent.")]),
        backend_client=fake_gateway,
        financial_reads=fake_reads,
    )
    app = create_app(settings=settings, container=container)
    with TestClient(app) as test_client:
        yield test_client
