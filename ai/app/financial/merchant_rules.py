"""Deterministic merchant helpers used by the read-only intelligence engine.

Transaction rows imported by the backend already carry merchant keys, names,
categories and financial roles. These helpers reproduce the backend fallbacks
used when a row is incomplete and the known-merchant checks used by recurring
payment detection.
"""

from __future__ import annotations

import re

NOISE_TOKENS = frozenset(
    {
        "upi",
        "imps",
        "neft",
        "rtgs",
        "ach",
        "ecs",
        "pos",
        "txn",
        "trf",
        "transfer",
        "ref",
        "rrn",
        "utr",
        "dr",
        "cr",
        "debit",
        "credit",
        "payment",
        "paid",
        "paytm",
        "phonepe",
        "gpay",
        "googlepay",
        "bharatpe",
        "bank",
        "transaction",
        "online",
        "merchant",
        "purchase",
        "order",
        "successful",
        "success",
        "failed",
    }
)

KNOWN_SUBSCRIPTION_MERCHANTS = frozenset(
    {
        "netflix",
        "primevideo",
        "spotify",
        "hotstar",
        "zee5",
        "sonyliv",
        "youtubepremium",
        "googleone",
        "icloud",
        "adobe",
        "microsoft365",
    }
)

KNOWN_RECURRING_MERCHANTS = KNOWN_SUBSCRIPTION_MERCHANTS | frozenset(
    {"rent", "bajajfinance", "tatacapital", "hdb", "emi"}
)

_DATE_PATTERN = re.compile(r"\b\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{2,4}\b")
_SEPARATOR_PATTERN = re.compile(r"[|/\\*#~]+")
_INVALID_PATTERN = re.compile(r"[^a-z0-9@.&+\- ]+")
_MASK_PATTERN = re.compile(r"\b(?:xx+|x{2,}\d+)\b")
_LONG_NUMBER_PATTERN = re.compile(r"\b\d{4,}\b")
_ALPHANUM_PATTERN = re.compile(r"\b[a-z]{1,4}\d{5,}[a-z0-9]*\b")
_EMAIL_PATTERN = re.compile(r"\b[a-z0-9._%+-]+@[a-z0-9.-]+\b")
_EDGE_PATTERN = re.compile(r"^[.&+\-]+|[.&+\-]+$")
_CONNECTOR_PATTERN = re.compile(r"^(?:from|to|by|via|on|for|of|the|and)$")


def _collapse(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def normalize_merchant_description(description: object) -> str:
    text = str(description or "").lower()
    text = _DATE_PATTERN.sub(" ", text)
    text = _SEPARATOR_PATTERN.sub(" ", text)
    text = _INVALID_PATTERN.sub(" ", text)
    text = _MASK_PATTERN.sub(" ", text)
    text = _LONG_NUMBER_PATTERN.sub(" ", text)
    text = _ALPHANUM_PATTERN.sub(" ", text)
    text = _EMAIL_PATTERN.sub(" ", text)

    tokens = []
    for token in text.split():
        token = _EDGE_PATTERN.sub("", token)
        if not token:
            continue
        if token in NOISE_TOKENS:
            continue
        if len(token) >= 6 and any(character.isdigit() for character in token):
            continue
        if _CONNECTOR_PATTERN.fullmatch(token):
            continue
        tokens.append(token)

    normalized = _collapse(" ".join(tokens))
    return normalized or _collapse(str(description or "").lower())


def merchant_key_for(description: object, stored_key: str | None) -> str:
    if stored_key:
        return stored_key
    normalized = normalize_merchant_description(description)
    key = re.sub(r"[^a-z0-9]+", "-", normalized).strip("-")[:100]
    return key or "unknown"


def merchant_name_for(description: object, stored_name: str | None) -> str:
    if stored_name:
        return stored_name
    normalized = normalize_merchant_description(description)
    words = normalized.split()[:4]
    if not words:
        return "Unknown merchant"
    return " ".join(word[:1].upper() + word[1:] for word in words)[:120] or "Unknown merchant"


def is_known_subscription_merchant(merchant_key: str | None) -> bool:
    return bool(merchant_key) and merchant_key in KNOWN_SUBSCRIPTION_MERCHANTS


def is_known_recurring_merchant(merchant_key: str | None) -> bool:
    return bool(merchant_key) and merchant_key in KNOWN_RECURRING_MERCHANTS
