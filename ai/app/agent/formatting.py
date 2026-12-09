"""Normalize model answers to plain text for the chat UI.

Gemini occasionally emits LaTeX-style math even when asked for plain text. The
chat UI renders Markdown but not LaTeX, so `$$...$$`, `\\text{}`, `\\mathbf{}`,
and stray braces reach the user as noise. This module converts common LaTeX
constructs to their plain-text equivalents.

Only text that actually contains LaTeX markup is rewritten; ordinary Markdown
and prose are returned unchanged.
"""

from __future__ import annotations

import re

_DISPLAY_MATH = re.compile(r"\$\$(.+?)\$\$", re.DOTALL)
_BRACKET_MATH = re.compile(r"\\\[(.+?)\\\]", re.DOTALL)
_PAREN_MATH = re.compile(r"\\\((.+?)\\\)", re.DOTALL)
_INLINE_MATH = re.compile(r"(?<!\\)\$(?!\$)([^$\n]+?)(?<!\\)\$")

_LATEX_HINT = re.compile(
    r"\$\$|\\\[|\\\(|\\[a-zA-Z]+\s*\{|"
    r"\\(?:frac|dfrac|tfrac|text|mathbf|mathrm|operatorname|left|right)\b"
)

_BRACED_COMMANDS = (
    "text",
    "textrm",
    "textnormal",
    "mathrm",
    "mathbf",
    "mathit",
    "textbf",
    "textit",
    "operatorname",
    "mathsf",
    "mathtt",
)
_BRACED_PATTERN = re.compile(r"\\(" + "|".join(_BRACED_COMMANDS) + r")\s*\{")
_FRAC_PATTERN = re.compile(r"\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}")

_SIMPLE_REPLACEMENTS = {
    "times": "×",
    "div": "÷",
    "cdot": "·",
    "pm": "±",
    "approx": "≈",
    "neq": "≠",
    "leq": "≤",
    "geq": "≥",
    "to": "→",
    "rightarrow": "→",
    "infty": "∞",
    "%": "%",
    "₹": "₹",
}
_DROPPED_COMMANDS = (
    "left",
    "right",
    "displaystyle",
    "limits",
    "nolimits",
    "quad",
    "qquad",
)
_SPACING_TOKENS = ("\\,", "\\;", "\\:", "\\!", "\\ ")


def _matching_brace(text: str, opening: int) -> int | None:
    """Return the index of the `}` matching the `{` at *opening*."""
    depth = 0
    for index in range(opening, len(text)):
        character = text[index]
        if character == "{":
            depth += 1
        elif character == "}":
            depth -= 1
            if depth == 0:
                return index
    return None


def _unwrap_braced_commands(text: str) -> str:
    while True:
        match = _BRACED_PATTERN.search(text)
        if match is None:
            return text
        opening = match.end() - 1
        closing = _matching_brace(text, opening)
        if closing is None:
            return text
        text = text[: match.start()] + text[opening + 1 : closing] + text[closing + 1 :]


def _replace_fractions(text: str) -> str:
    while True:
        updated = _FRAC_PATTERN.sub(r"(\1) / (\2)", text)
        if updated == text:
            return text
        text = updated


def plain_text_answer(text: str) -> str:
    """Convert common LaTeX math markup to readable plain text.

    Non-LaTeX answers are returned unchanged. The conversion is intentionally
    conservative: it removes math delimiters and known formatting commands,
    keeps the words and numbers, and leaves ordinary Markdown intact.
    """
    if not text or _LATEX_HINT.search(text) is None:
        return text

    result = _DISPLAY_MATH.sub(r"\1", text)
    result = _BRACKET_MATH.sub(r"\1", result)
    result = _PAREN_MATH.sub(r"\1", result)
    result = _INLINE_MATH.sub(r"\1", result)
    result = _unwrap_braced_commands(result)
    result = _replace_fractions(result)

    for command, replacement in _SIMPLE_REPLACEMENTS.items():
        result = result.replace("\\" + command, replacement)
    for command in _DROPPED_COMMANDS:
        result = result.replace("\\" + command, "")
    for token in _SPACING_TOKENS:
        result = result.replace(token, " ")

    result = result.replace("$$", "")
    result = result.replace("\\[", "").replace("\\]", "")
    result = result.replace("\\(", "").replace("\\)", "")
    result = re.sub(r"\\[a-zA-Z]+", "", result)
    # LaTeX grouping braces are markup; after unwrapping the known commands
    # any braces that remain are not useful to the reader.
    result = result.replace("{", "").replace("}", "")
    return result.strip()
