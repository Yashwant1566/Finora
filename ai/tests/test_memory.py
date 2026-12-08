from app.agent.memory import ConversationMemory
from app.agent.schemas import HistoryMessage


def message(role: str, content: str) -> HistoryMessage:
    return HistoryMessage(role=role, content=content)


def test_memory_keeps_most_recent_messages() -> None:
    memory = ConversationMemory(max_messages=2, max_chars=1000)
    selected = memory.select(
        [
            message("user", "one"),
            message("assistant", "two"),
            message("user", "three"),
        ]
    )

    assert [item.content for item in selected] == ["two", "three"]


def test_memory_always_keeps_latest_user_turn() -> None:
    memory = ConversationMemory(max_messages=10, max_chars=10)
    selected = memory.select(
        [
            message("user", "older " * 10),
            message("user", "latest question"),
        ]
    )

    assert selected[-1].content == "latest question"
    assert len(selected) == 1


def test_memory_budget_uses_characters() -> None:
    memory = ConversationMemory(max_messages=10, max_chars=12)
    selected = memory.select(
        [
            message("user", "12345"),
            message("assistant", "12345"),
            message("user", "12345"),
        ]
    )

    assert [item.content for item in selected] == ["12345", "12345"]
