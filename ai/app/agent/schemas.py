from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

MessageRole = Literal["user", "assistant"]
ToolExecutionStatus = Literal["success", "denied", "error", "approval_required"]


class HistoryMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: MessageRole
    content: str = Field(min_length=1, max_length=12000)


class UserContext(BaseModel):
    """Non-sensitive context derived by the authenticated backend."""

    model_config = ConfigDict(extra="forbid")

    currency: str = Field(default="INR", min_length=3, max_length=3)
    locale: str = Field(default="en-IN", min_length=2, max_length=35)


class AgentTurnRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    turn_id: UUID
    user_id: UUID
    conversation_id: UUID
    messages: list[HistoryMessage] = Field(min_length=1, max_length=60)
    granted_scopes: list[str] = Field(default_factory=list, max_length=20)
    user_context: UserContext = Field(default_factory=UserContext)
    approval_id: UUID | None = None
    request_id: str | None = Field(default=None, min_length=1, max_length=120)
    issued_at: datetime

    @model_validator(mode="after")
    def require_latest_user_message(self) -> "AgentTurnRequest":
        if self.messages[-1].role != "user":
            raise ValueError("The final history message must be the current user message")
        return self


class TokenUsage(BaseModel):
    prompt_tokens: int = Field(default=0, ge=0)
    completion_tokens: int = Field(default=0, ge=0)
    total_tokens: int = Field(default=0, ge=0)


class ToolExecutionRecord(BaseModel):
    call_id: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    status: ToolExecutionStatus
    duration_ms: int = Field(ge=0)
    error: str | None = None
    approval_id: str | None = None


class AgentTurnResponse(BaseModel):
    message: str = Field(min_length=1)
    provider: str = Field(min_length=1)
    model: str | None = None
    iterations: int = Field(ge=0)
    tool_executions: list[ToolExecutionRecord] = Field(default_factory=list)
    usage: TokenUsage = Field(default_factory=TokenUsage)
    duration_ms: int = Field(default=0, ge=0)
