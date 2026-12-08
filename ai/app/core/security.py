import secrets
from typing import Annotated

from fastapi import Header, HTTPException, Request, status

INTERNAL_TOKEN_HEADER = "x-internal-service-token"
INTERNAL_USER_HEADER = "x-finora-user-id"
INTERNAL_SCOPES_HEADER = "x-finora-scopes"


async def require_internal_service(
    request: Request,
    x_internal_service_token: Annotated[str | None, Header(alias=INTERNAL_TOKEN_HEADER)] = None,
) -> None:
    """Authenticate the trusted backend caller using a constant-time comparison."""

    settings = request.app.state.settings
    provided = x_internal_service_token or ""

    if not provided or not secrets.compare_digest(
        provided.encode("utf-8"), settings.internal_token.encode("utf-8")
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Internal service authentication failed.",
        )
