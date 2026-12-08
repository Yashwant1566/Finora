import json
import logging
from collections.abc import Sequence
from typing import Any
from uuid import uuid4

import httpx

from .base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    LLMTransientError,
    TokenUsage,
    ToolCall,
    ToolSpec,
)

logger = logging.getLogger("finora.ai.llm.openai_compatible")


class OpenAICompatibleProvider(LLMProvider):
    """Adapter for OpenAI-style chat-completions APIs.

    The adapter is provider-independent at the orchestrator boundary. Any server
    that implements the chat-completions tool-calling shape can be used by
    changing LLM_BASE_URL and LLM_MODEL. Credentials stay in this service's
    environment and are never returned to the backend or browser.
    """

    name = "openai_compatible"

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str | None,
        model: str,
        timeout_seconds: float,
        temperature: float,
        max_output_tokens: int,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.model = model
        self._temperature = temperature
        self._max_output_tokens = max_output_tokens
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=httpx.Timeout(timeout_seconds),
            transport=transport,
            headers={"accept": "application/json"},
        )
        self._headers = {"content-type": "application/json"}
        if api_key:
            self._headers["authorization"] = f"Bearer {api_key}"

    async def aclose(self) -> None:
        await self._client.aclose()

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        tools: Sequence[ToolSpec],
    ) -> LLMResponse:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [self._to_openai_message(message) for message in messages],
            "temperature": self._temperature,
            "max_tokens": self._max_output_tokens,
        }
        if tools:
            payload["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": tool.name,
                        "description": tool.description,
                        "parameters": tool.parameters,
                    },
                }
                for tool in tools
            ]
            payload["tool_choice"] = "auto"

        try:
            response = await self._client.post(
                "/chat/completions",
                json=payload,
                headers=self._headers,
            )
        except httpx.TimeoutException as error:
            raise LLMTransientError("The language model request timed out") from error
        except httpx.HTTPError as error:
            raise LLMTransientError("The language model request failed") from error

        if response.status_code == 429 or response.status_code >= 500:
            logger.warning(
                "Language model returned a retryable status",
                extra={"status_code": response.status_code, "model": self.model},
            )
            raise LLMTransientError("The language model is temporarily unavailable")

        if response.status_code >= 400:
            logger.error(
                "Language model rejected the request",
                extra={
                    "status_code": response.status_code,
                    "model": self.model,
                    "response_excerpt": response.text[:2000],
                },
            )
            raise LLMProviderError("The language model rejected the request")

        try:
            data = response.json()
        except ValueError as error:
            raise LLMProviderError("The language model returned invalid JSON") from error

        if not isinstance(data, dict):
            raise LLMProviderError("The language model returned an unexpected payload")

        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LLMProviderError("The language model returned no choices")

        choice = choices[0]
        if not isinstance(choice, dict):
            raise LLMProviderError("The language model returned an invalid choice")

        message = choice.get("message")
        if not isinstance(message, dict):
            raise LLMProviderError("The language model returned no message")

        content = message.get("content")
        if content is not None and not isinstance(content, str):
            content = str(content)

        tool_calls = self._parse_tool_calls(message.get("tool_calls"))
        usage = self._parse_usage(data.get("usage"))
        model = data.get("model")
        finish_reason = choice.get("finish_reason")

        return LLMResponse(
            content=content,
            tool_calls=tool_calls,
            usage=usage,
            model=model if isinstance(model, str) and model else self.model,
            finish_reason=finish_reason if isinstance(finish_reason, str) else None,
        )

    @staticmethod
    def _to_openai_message(message: LLMMessage) -> dict[str, Any]:
        if message.role == "tool":
            return {
                "role": "tool",
                "tool_call_id": message.tool_call_id or "",
                "content": message.content,
            }

        payload: dict[str, Any] = {
            "role": message.role,
            "content": message.content,
        }
        if message.tool_calls:
            payload["tool_calls"] = [
                OpenAICompatibleProvider._to_openai_tool_call(call) for call in message.tool_calls
            ]
        return payload

    @staticmethod
    def _to_openai_tool_call(call: ToolCall) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": call.id,
            "type": "function",
            "function": {
                "name": call.name,
                "arguments": json.dumps(call.arguments, ensure_ascii=False),
            },
        }
        # Gemini returns thought signatures here and rejects follow-up turns
        # that omit them. Echo the extras exactly as received.
        if call.extra_content:
            payload["extra_content"] = call.extra_content
        return payload

    @staticmethod
    def _parse_tool_calls(raw_calls: Any) -> list[ToolCall]:
        if not isinstance(raw_calls, list):
            return []

        calls: list[ToolCall] = []
        for item in raw_calls:
            if not isinstance(item, dict):
                continue
            function = item.get("function")
            if not isinstance(function, dict):
                continue
            name = function.get("name")
            if not isinstance(name, str) or not name:
                continue

            raw_arguments = function.get("arguments")
            arguments = OpenAICompatibleProvider._parse_arguments(raw_arguments)
            call_id = item.get("id")
            raw_extra_content = item.get("extra_content")
            extra_content = (
                raw_extra_content
                if isinstance(raw_extra_content, dict) and raw_extra_content
                else None
            )
            calls.append(
                ToolCall(
                    id=call_id if isinstance(call_id, str) and call_id else f"call_{uuid4().hex}",
                    name=name,
                    arguments=arguments,
                    extra_content=extra_content,
                )
            )
        return calls

    @staticmethod
    def _parse_arguments(raw_arguments: Any) -> dict[str, Any]:
        if isinstance(raw_arguments, dict):
            return raw_arguments
        if not isinstance(raw_arguments, str) or not raw_arguments.strip():
            return {}
        try:
            parsed = json.loads(raw_arguments)
        except json.JSONDecodeError:
            # Preserve malformed arguments so the executor rejects them as data
            # instead of failing the entire turn at the provider boundary.
            return {"__raw_arguments__": raw_arguments[:4000]}
        if isinstance(parsed, dict):
            return parsed
        return {"__raw_arguments__": str(parsed)[:4000]}

    @staticmethod
    def _parse_usage(raw_usage: Any) -> TokenUsage | None:
        if not isinstance(raw_usage, dict):
            return None
        prompt = raw_usage.get("prompt_tokens")
        completion = raw_usage.get("completion_tokens")
        total = raw_usage.get("total_tokens")
        if not all(isinstance(value, int) and value >= 0 for value in (prompt, completion, total)):
            return None
        return TokenUsage(
            prompt_tokens=prompt,
            completion_tokens=completion,
            total_tokens=total,
        )
