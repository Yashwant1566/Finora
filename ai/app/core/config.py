from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-backed configuration for the internal agent service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    service_name: str = "finora-ai-service"
    app_version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    host: str = "localhost"
    port: int = 8000
    log_level: str = "INFO"

    internal_service_token: SecretStr

    backend_internal_url: str = "http://localhost:4000"
    backend_timeout_seconds: float = Field(default=5.0, ge=0.5, le=30.0)

    # Dedicated SELECT-only PostgreSQL role. Financial reads never leave the AI
    # service; writes, approvals, and audit records still use the backend.
    ai_database_url: str
    ai_database_pool_size: int = Field(default=5, ge=1, le=20)
    ai_database_max_overflow: int = Field(default=5, ge=0, le=20)
    ai_database_pool_timeout_seconds: float = Field(default=5.0, ge=0.5, le=30.0)

    tool_timeout_seconds: float = Field(default=8.0, ge=0.5, le=60.0)
    agent_max_tool_rounds: int = Field(default=3, ge=1, le=10)
    agent_max_tool_calls_per_round: int = Field(default=4, ge=1, le=10)
    agent_max_total_tool_calls: int = Field(default=8, ge=1, le=30)
    agent_turn_timeout_seconds: float = Field(default=45.0, ge=1.0, le=120.0)
    agent_parallel_tool_calls: bool = True
    agent_history_max_messages: int = Field(default=40, ge=1, le=200)
    agent_history_max_chars: int = Field(default=48000, ge=1000, le=200000)

    llm_provider: str = "stub"
    llm_model: str = "gpt-4.1-mini"
    llm_api_key: SecretStr | None = None
    llm_base_url: str = "https://api.openai.com/v1"
    llm_timeout_seconds: float = Field(default=20.0, ge=1.0, le=120.0)
    llm_max_retries: int = Field(default=2, ge=0, le=5)
    llm_retry_base_delay_seconds: float = Field(default=0.5, ge=0.0, le=10.0)
    llm_temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    llm_max_output_tokens: int = Field(default=4096, ge=64, le=8192)

    @field_validator("internal_service_token")
    @classmethod
    def validate_internal_token(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < 24:
            raise ValueError("INTERNAL_SERVICE_TOKEN must be at least 24 characters")
        return value

    @field_validator("backend_internal_url")
    @classmethod
    def normalize_backend_url(cls, value: str) -> str:
        value = value.strip().rstrip("/")
        if not value.startswith(("http://", "https://")):
            raise ValueError("BACKEND_INTERNAL_URL must be an http(s) URL")
        return value

    @field_validator("llm_base_url")
    @classmethod
    def normalize_llm_url(cls, value: str) -> str:
        value = value.strip().rstrip("/")
        if not value.startswith(("http://", "https://")):
            raise ValueError("LLM_BASE_URL must be an http(s) URL")
        return value

    @field_validator("ai_database_url")
    @classmethod
    def validate_database_url(cls, value: str) -> str:
        value = value.strip()
        if not value.startswith(("postgresql+asyncpg://", "sqlite+aiosqlite://")):
            raise ValueError(
                "AI_DATABASE_URL must use the postgresql+asyncpg:// scheme "
                "(sqlite+aiosqlite:// is accepted only for tests)"
            )
        return value

    @field_validator("llm_model", "llm_provider")
    @classmethod
    def require_non_empty(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Value cannot be empty")
        return value

    @property
    def internal_token(self) -> str:
        return self.internal_service_token.get_secret_value()

    @property
    def llm_api_key_value(self) -> str | None:
        return self.llm_api_key.get_secret_value() if self.llm_api_key else None


@lru_cache
def get_settings() -> Settings:
    return Settings()
