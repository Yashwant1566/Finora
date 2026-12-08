from collections.abc import Sequence

from .schemas import HistoryMessage


class ConversationMemory:
    """Selects the recent history window sent to the model.

    The backend is the system of record. This module only keeps each turn within
    bounded message and character budgets; it does not persist any data.
    """

    def __init__(self, *, max_messages: int, max_chars: int) -> None:
        if max_messages < 1:
            raise ValueError("max_messages must be at least 1")
        if max_chars < 1:
            raise ValueError("max_chars must be at least 1")
        self._max_messages = max_messages
        self._max_chars = max_chars

    def select(self, messages: Sequence[HistoryMessage]) -> list[HistoryMessage]:
        selected: list[HistoryMessage] = []
        total_chars = 0

        for message in reversed(messages):
            if selected and (
                len(selected) >= self._max_messages
                or total_chars + len(message.content) > self._max_chars
            ):
                break
            selected.append(message)
            total_chars += len(message.content)
            if len(selected) >= self._max_messages:
                break

        selected.reverse()
        return selected
