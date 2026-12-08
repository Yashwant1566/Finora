import logging
from time import perf_counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status

from ...agent.errors import AgentExecutionError
from ...agent.schemas import AgentTurnRequest, AgentTurnResponse
from ...container import AppContainer
from ...core.security import require_internal_service
from ..deps import get_container

logger = logging.getLogger("finora.ai.agent_api")

router = APIRouter(
    prefix="/v1/agent",
    tags=["agent"],
    dependencies=[Depends(require_internal_service)],
)


@router.post(
    "/turns",
    response_model=AgentTurnResponse,
    response_model_exclude_none=True,
)
async def run_agent_turn(
    payload: AgentTurnRequest,
    request: Request,
    container: Annotated[AppContainer, Depends(get_container)],
) -> AgentTurnResponse:
    request_id = getattr(request.state, "request_id", None) or payload.request_id
    started = perf_counter()

    logger.info(
        "Agent turn started",
        extra={
            "turn_id": str(payload.turn_id),
            "conversation_id": str(payload.conversation_id),
            "provider": container.provider.name,
            "model": container.provider.model,
            "message_count": len(payload.messages),
            "available_tools": container.tools.available_names(payload.granted_scopes),
            "request_id": request_id,
        },
    )

    try:
        result = await container.orchestrator.run(payload, request_id=request_id)
    except AgentExecutionError as error:
        logger.error(
            "Agent turn failed",
            extra={
                "turn_id": str(payload.turn_id),
                "conversation_id": str(payload.conversation_id),
                "request_id": request_id,
                "provider": container.provider.name,
                "model": container.provider.model,
                "duration_ms": int((perf_counter() - started) * 1000),
                "error": str(error),
            },
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The agent could not complete this turn.",
        ) from error

    logger.info(
        "Agent turn delivered",
        extra={
            "turn_id": str(payload.turn_id),
            "conversation_id": str(payload.conversation_id),
            "request_id": request_id,
            "provider": result.provider,
            "model": result.model,
            "iterations": result.iterations,
            "tool_names": [record.tool_name for record in result.tool_executions],
            "tool_statuses": [record.status for record in result.tool_executions],
            "tool_executions": len(result.tool_executions),
            "duration_ms": result.duration_ms,
            "total_tokens": result.usage.total_tokens,
        },
    )
    return result
