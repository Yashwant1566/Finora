import logging
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .api.routes.agent import router as agent_router
from .api.routes.health import internal_router as internal_health_router
from .api.routes.health import router as health_router
from .container import AppContainer, build_container
from .core.config import Settings, get_settings
from .core.logging import configure_logging

logger = logging.getLogger("finora.ai")


def create_app(
    settings: Settings | None = None,
    container: AppContainer | None = None,
) -> FastAPI:
    resolved_settings = settings or get_settings()
    configure_logging(resolved_settings.log_level)
    resolved_container = container or build_container(resolved_settings)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        logger.info(
            "AI service starting",
            extra={
                "environment": resolved_settings.environment,
                "provider": resolved_container.provider.name,
                "tools": resolved_container.tools.names(),
            },
        )
        yield
        await resolved_container.aclose()
        logger.info("AI service stopped")

    is_development = resolved_settings.environment != "production"
    app = FastAPI(
        title="FINORA Agent Service",
        description="Internal, read-only financial agent service. Not browser-facing.",
        version=resolved_settings.app_version,
        docs_url="/docs" if is_development else None,
        redoc_url=None,
        openapi_url="/openapi.json" if is_development else None,
        lifespan=lifespan,
    )

    app.state.settings = resolved_settings
    app.state.container = resolved_container

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        incoming = request.headers.get("x-request-id")
        request_id = incoming if incoming and len(incoming) <= 120 else str(uuid4())
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["x-request-id"] = request_id
        return response

    @app.exception_handler(Exception)
    async def unhandled_exception(request: Request, error: Exception) -> JSONResponse:
        request_id = getattr(request.state, "request_id", None)
        logger.exception(
            "Unhandled AI service error",
            extra={"request_id": request_id, "path": request.url.path},
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "An unexpected error occurred.",
                    "request_id": request_id,
                }
            },
            headers={"x-request-id": request_id} if request_id else None,
        )

    app.include_router(health_router)
    app.include_router(internal_health_router)
    app.include_router(agent_router)
    return app
