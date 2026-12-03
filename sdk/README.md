# AgentShield Python SDK (starter)

Install dependencies with `pip install httpx`, then add this folder to your Python project or package it for internal use.

```python
from agentshield import AgentShieldClient
client = AgentShieldClient(base_url="http://localhost:8000", api_key="YOUR_KEY_FROM_AGENTSHIELD")
client.report_event(agent_id="my-agent", event_type="tool_call", payload={"tool": "search_docs", "authorized": True})
```

The current backend demo endpoint accepts events without authentication for local development. Before public deployment, implement API-key issuance, hashed key storage, tenant scoping, rate limits, and event schema validation.
