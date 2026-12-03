# AgentShield Python SDK

Install the HTTP client:

```bash
pip install httpx
```

Create an API key in AgentShield for the target agent, then:

```python
from agentshield import AgentShieldClient

client = AgentShieldClient(
    base_url="https://YOUR-AGENTSHIELD-API",
    api_key="ags_YOUR_ONE_TIME_KEY",
)
client.report_event(
    agent_id="your-framework-agent-id",
    event_type="tool_call",
    payload={"tool": "search_docs", "authorized": True},
)
```

The API key is shown only once at creation. AgentShield stores only its SHA-256 hash. Revoke compromised keys in the dashboard/API. Never ship a key in browser code or source control.
