"""Async read-only database access for the agent's financial tools."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

logger = logging.getLogger("finora.ai.database")


class FinancialDatabase:
    """Owns the async engine used by the AI read tools.

    Defence in depth:

    - ``AI_DATABASE_URL`` must point at a role that only has SELECT on the
      financial tables.
    - The PostgreSQL connection sets ``default_transaction_read_only=on``.
    - Every session issues ``SET TRANSACTION READ ONLY`` before querying.

    Writes therefore fail even if a query is added accidentally or the role is
    misconfigured.
    """

    def __init__(
        self,
        *,
        url: str,
        pool_size: int = 5,
        max_overflow: int = 5,
        pool_timeout_seconds: float = 5.0,
    ) -> None:
        parsed = make_url(url)
        self._dialect = parsed.get_backend_name()
        connect_args: dict[str, object] = {}
        engine_options: dict[str, object] = {
            "pool_pre_ping": True,
            "echo": False,
        }

        if self._dialect == "postgresql":
            connect_args["server_settings"] = {
                "application_name": "finora-ai-readonly",
                "default_transaction_read_only": "on",
            }
            engine_options.update(
                pool_size=pool_size,
                max_overflow=max_overflow,
                pool_timeout=pool_timeout_seconds,
            )
        elif self._dialect == "sqlite":
            # Used only by the test suite. Keep each in-memory connection alive.
            connect_args["check_same_thread"] = False

        self._engine: AsyncEngine = create_async_engine(
            url, connect_args=connect_args, **engine_options
        )
        self._session_factory = async_sessionmaker(
            self._engine, expire_on_commit=False, autoflush=False
        )

    @property
    def dialect(self) -> str:
        return self._dialect

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        async with self._session_factory() as session:
            if self._dialect == "postgresql":
                await session.execute(text("SET TRANSACTION READ ONLY"))
            elif self._dialect == "sqlite":
                await session.execute(text("PRAGMA query_only = ON"))
            yield session

    async def ping(self) -> bool:
        try:
            async with self.session() as session:
                await session.execute(text("SELECT 1"))
            return True
        except Exception:
            logger.exception("Financial database readiness check failed")
            return False

    async def aclose(self) -> None:
        await self._engine.dispose()
