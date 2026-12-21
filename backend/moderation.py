"""Chat moderation: fast deterministic rule filter + optional LLM classifier (HTTP 422)."""

from __future__ import annotations

import re
from typing import Any

# Normalized abuse/harassment/threat/slur/spam patterns
ABUSE_PATTERNS: list[tuple[str, str]] = [
    (r"\b(fuck|fucking|fucker|shit|bullshit|bitch|bastard|asshole|dickhead|motherfucker|mf|cunt|whore|slut)\b", "profanity"),
    (r"\b(idiot|moron|loser|stupid|dumbass|scumbag|trash\s+human|worthless)\b", "harassment"),
    (r"\b(kill\s+(your\s*self|yourself|him|her|you|them)|kys|die\s+bitch|murder\s+you|i\s+will\s+kill|bomb\s+threat|shoot\s+you)\b", "threat"),
    (r"\b(chutiya|madarchod|behenchod|bhosdike|randi|harami|kutta|kamina|gandu|mc|bc)\b", "abusive_slang"),
    (r"\b(nigger|nigga|faggot|retard|retarded|paki|terrorist\s+scum)\b", "hate_speech"),
    (r"(https?://\S+\s*){3,}", "spam_links"),
    (r"(.)\1{14,}", "spam_repetition"),
]

_COMPILED = [(re.compile(pat, re.IGNORECASE), reason) for pat, reason in ABUSE_PATTERNS]

# Simple obfuscation normalization (e.g., f*ck, sh!t, @sshole)
_LEET_MAP = str.maketrans({"@": "a", "0": "o", "1": "i", "3": "e", "$": "s", "!": "i", "4": "a", "5": "s", "7": "t"})


def _normalize(text: str) -> str:
    lowered = text.lower()
    # Collapse simple symbol masking like f*ck -> fck (handled separately too)
    leet = lowered.translate(_LEET_MAP)
    return f"{lowered} {leet}"


def rule_based_moderate(text: str) -> tuple[bool, str | None]:
    """Return (allowed, block_reason)."""
    cleaned = text.strip()
    if not cleaned:
        return False, "empty_message"
    if len(cleaned) > 300:
        return False, "message_too_long"

    normalized = _normalize(cleaned)
    # Catch masked profanity like f**k, f*ck, sh*t, b**ch, a**hole
    if re.search(r"\bf[\*\.\-_]{1,3}c?k|\bs[\*\.\-_]{1,3}t|\bb[\*\.\-_]{1,3}t?ch|\ba[\*\.\-_]{1,3}hole", cleaned, re.IGNORECASE):
        return False, "masked_profanity"

    for regex, reason in _COMPILED:
        if regex.search(normalized):
            return False, reason
    return True, None


async def moderate_chat_message(text: str, ai_service: Any = None) -> tuple[bool, str | None]:
    """Check chat message with fast rules first, then optional LLM moderation."""
    allowed, reason = rule_based_moderate(text)
    if not allowed:
        return False, reason

    if ai_service is not None and ai_service.llm_enabled:
        llm_verdict = await ai_service.classify_moderation(text)
        if llm_verdict is not None and not llm_verdict[0]:
            return False, llm_verdict[1] or "ai_flagged_abuse"

    return True, None
