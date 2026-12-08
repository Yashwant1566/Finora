from abc import abstractmethod
from typing import Any

from ...financial.engine import FinancialDataError, FinancialReads
from .base import ArgsT, Tool, ToolContext, ToolExecutionError


class DatabaseReadTool(Tool[ArgsT]):
    """A deterministic financial read executed inside the AI service.

    The query runs against the dedicated read-only PostgreSQL role described by
    ``AI_DATABASE_URL``. The backend-issued user id scopes every financial query;
    no user id from model arguments is ever accepted.
    """

    execution = "database"

    def __init__(self, reads: FinancialReads) -> None:
        self._reads = reads

    @property
    def reads(self) -> FinancialReads:
        return self._reads

    @abstractmethod
    async def fetch(self, args: ArgsT, context: ToolContext) -> dict[str, Any]:
        """Return the tool result for the authenticated user in ``context``."""

    async def run(self, args: ArgsT, context: ToolContext) -> dict[str, Any]:
        try:
            return await self.fetch(args, context)
        except FinancialDataError as error:
            raise ToolExecutionError("The financial read query failed") from error
