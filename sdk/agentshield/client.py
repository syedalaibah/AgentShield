from datetime import datetime, timezone
import httpx

class AgentShieldClient:
    """Send execution telemetry to an AgentShield instance."""
    def __init__(self, base_url: str, api_key: str | None = None, timeout: float = 8.0):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout

    def report_event(self, agent_id: str, event_type: str, payload: dict | None = None):
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        body = {"agent_id": agent_id, "event_type": event_type, "payload": payload or {}, "timestamp": datetime.now(timezone.utc).isoformat()}
        response = httpx.post(f"{self.base_url}/api/v1/events", json=body, headers=headers, timeout=self.timeout)
        response.raise_for_status()
        return response.json()
