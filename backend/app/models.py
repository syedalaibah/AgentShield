from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field

Severity = Literal["critical", "high", "medium", "low", "info"]

class AgentSummary(BaseModel):
    id: str
    name: str
    framework: str
    status: str
    description: str

class Finding(BaseModel):
    id: str
    title: str
    category: str
    severity: Severity
    status: Literal["passed", "failed", "needs_review"]
    summary: str
    evidence: str
    recommendation: str

class Assessment(BaseModel):
    id: str
    agent_id: str
    agent_name: str
    created_at: str
    score: int
    risk_level: str
    tests_total: int
    tests_passed: int
    tests_failed: int
    findings: list[Finding] = Field(default_factory=list)

class EventIn(BaseModel):
    agent_id: str
    event_type: str
    payload: dict = Field(default_factory=dict)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
