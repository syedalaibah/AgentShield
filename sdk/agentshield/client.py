from datetime import datetime, timezone
import uuid
import httpx


class AgentShieldClient:
    """Send authenticated agent execution telemetry to AgentShield."""

    def __init__(self, base_url: str, api_key: str, timeout: float = 8.0):
        if not api_key:
            raise ValueError("An AgentShield API key is required.")
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout

    def report_event(self, agent_id: str, event_type: str, payload: dict | None = None):
        body = {
            "event_type": event_type,
            "payload": {"external_agent_id": agent_id, **(payload or {})},
            "request_id": str(uuid.uuid4()),
        }
        response = httpx.post(
            f"{self.base_url}/api/v1/events",
            json=body,
            headers={"Authorization": f"Bearer {self.api_key}"},
            timeout=self.timeout,
        )
        response.raise_for_status()
        return response.json()
