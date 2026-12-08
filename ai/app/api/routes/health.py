from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from ...core.security import require_internal_service


def _timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


router = APIRouter(tags=["health"])

# Authenticated health surface for the backend. The public liveness endpoints
# above remain token-free so container orchestrators can probe the process.
internal_router = APIRouter(
    prefix="/v1/internal",
    tags=["internal"],
    dependencies=[Depends(require_internal_service)],
)


@router.get("/health")
async def health(request: Request) -> dict[str, str]:
    settings = request.app.state.settings
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": settings.app_version,
        "timestamp": _timestamp(),
    }


@router.get("/health/ready")
async def readiness(request: Request):
    settings = request.app.state.settings
    container = request.app.state.container
    tools_ready = len(container.tools) > 0
    provider_ready = bool(container.provider.name)
    database = container.financial_database
    database_ready = await database.ping() if database is not None else True

    healthy = tools_ready and provider_ready and database_ready
    payload = {
        "status": "ok" if healthy else "degraded",
        "service": settings.service_name,
        "version": settings.app_version,
        "timestamp": _timestamp(),
        "checks": {
            "provider": {
                "status": "up" if provider_ready else "down",
                "detail": container.provider.name,
            },
            "toolRegistry": {
                "status": "up" if tools_ready else "down",
                "detail": f"{len(container.tools)} registered",
            },
            "financialDatabase": {
                "status": "up" if database_ready else "down",
                "detail": (
                    "read-only role" if database is not None else "not configured (in-memory reads)"
                ),
            },
        },
    }

    return JSONResponse(status_code=200 if healthy else 503, content=payload)


@internal_router.get("/health")
async def internal_health(request: Request) -> dict[str, str | int]:
    settings = request.app.state.settings
    container = request.app.state.container
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": settings.app_version,
        "timestamp": _timestamp(),
        "provider": container.provider.name,
        "tool_count": len(container.tools),
    }
