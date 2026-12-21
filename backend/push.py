"""Web Push notification service for wicket alerts (Bonus feature)."""

from __future__ import annotations

import logging
from typing import Any

from backend.config import settings

logger = logging.getLogger("krikbuzz.push")


class PushService:
    """Dispatches wicket alerts via WS event and optional VAPID Web Push."""

    def __init__(self, db: Any, ws_hub: Any) -> None:
        self.db = db
        self.ws_hub = ws_hub

    @property
    def vapid_configured(self) -> bool:
        return bool(settings.vapid_public_key and settings.vapid_private_key)

    async def notify_wicket(self, match_id: str, title: str, body: str) -> None:
        # Always emit a realtime wicket_alert event so browsers can fire Notification API immediately
        await self.ws_hub.publish(
            match_id,
            {
                "type": "wicket_alert",
                "match_id": match_id,
                "title": title,
                "body": body,
            },
        )
        if not self.vapid_configured:
            return
        try:
            import json
            from pywebpush import webpush

            subs = self.db.list_push_subscriptions()
            payload = json.dumps({"title": title, "body": body, "match_id": match_id})
            for sub in subs:
                try:
                    webpush(
                        subscription_info={
                            "endpoint": sub["endpoint"],
                            "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                        },
                        data=payload,
                        vapid_private_key=settings.vapid_private_key,
                        vapid_claims={"sub": settings.vapid_subject},
                    )
                except Exception as exc:
                    logger.debug("Web Push delivery failed: %s", exc)
        except ImportError:
            logger.debug("pywebpush not installed; using WS Notification API fallback")
