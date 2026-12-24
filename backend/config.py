"""Centralized environment configuration for Krikbuzz Live."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Lightweight .env loader (no extra dependency required)."""
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_dotenv()


def _bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    port: int = int(os.getenv("PORT", "8000"))
    host: str = os.getenv("HOST", "0.0.0.0")
    environment: str = os.getenv("ENVIRONMENT", "development")
    allowed_origins: str = os.getenv("ALLOWED_ORIGINS", "*")

    database_url: str = os.getenv("DATABASE_URL", "").strip()
    sqlite_path: str = os.getenv("SQLITE_PATH", str(BASE_DIR / "data" / "krikbuzz.db"))
    redis_url: str = os.getenv("REDIS_URL", "").strip()

    jwt_secret: str = os.getenv("JWT_SECRET", "dev-only-change-me-krikbuzz-secret-2026")
    jwt_algorithm: str = "HS256"
    jwt_expire_hours: int = int(os.getenv("JWT_EXPIRE_HOURS", "24"))

    admin_email: str = os.getenv("ADMIN_EMAIL", "admin@krikbuzz.live").strip().lower()
    admin_password: str = os.getenv("ADMIN_PASSWORD", "Admin@Krikbuzz2026")
    admin_name: str = os.getenv("ADMIN_NAME", "Match Admin")

    demo_fan_email: str = os.getenv("DEMO_FAN_EMAIL", "fan@krikbuzz.live").strip().lower()
    demo_fan_password: str = os.getenv("DEMO_FAN_PASSWORD", "Fan@Krikbuzz2026")
    demo_fan_name: str = os.getenv("DEMO_FAN_NAME", "Rohit Fan")

    enable_simulator: bool = _bool("ENABLE_SIMULATOR", True)
    simulator_interval_sec: float = float(os.getenv("SIMULATOR_INTERVAL_SEC", "15.0"))
    simulator_interval_max_sec: float = float(os.getenv("SIMULATOR_INTERVAL_MAX_SEC", "20.0"))
    event_pause_min_sec: float = float(os.getenv("EVENT_PAUSE_MIN_SEC", "30.0"))
    event_pause_max_sec: float = float(os.getenv("EVENT_PAUSE_MAX_SEC", "40.0"))
    demo_overs_per_innings: int = int(os.getenv("DEMO_OVERS_PER_INNINGS", "6"))
    cycle_pause_sec: float = float(os.getenv("CYCLE_PAUSE_SEC", "35.0"))

    llm_provider: str = os.getenv("LLM_PROVIDER", "auto").strip().lower()
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    groq_model: str = os.getenv("GROQ_MODEL", "llama-3.1-8b-instant").strip()
    openrouter_api_key: str = os.getenv("OPENROUTER_API_KEY", "").strip()
    openrouter_model: str = os.getenv(
        "OPENROUTER_MODEL", "nvidia/nemotron-3.5-lightning:free"
    ).strip()
    llm_timeout_sec: float = float(os.getenv("LLM_TIMEOUT_SEC", "3.5"))

    vapid_public_key: str = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    vapid_private_key: str = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    vapid_subject: str = os.getenv("VAPID_SUBJECT", "mailto:admin@krikbuzz.live").strip()

    chat_rate_limit_max: int = 5
    chat_rate_limit_window_sec: float = 10.0

    @property
    def active_llm_provider(self) -> str:
        if self.llm_provider == "none":
            return "none"
        if self.llm_provider == "gemini" and self.gemini_api_key:
            return "gemini"
        if self.llm_provider == "groq" and self.groq_api_key:
            return "groq"
        if self.llm_provider == "openrouter" and self.openrouter_api_key:
            return "openrouter"
        if self.llm_provider == "auto":
            if self.gemini_api_key:
                return "gemini"
            if self.groq_api_key:
                return "groq"
            if self.openrouter_api_key:
                return "openrouter"
        return "none"

    @property
    def use_postgres(self) -> bool:
        return self.database_url.startswith(("postgres://", "postgresql://"))


settings = Settings()
