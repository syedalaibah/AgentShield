import hashlib
import secrets
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from supabase import Client, create_client

from .scanner import SCENARIOS, run_demo_assessment


class Settings(BaseSettings):
    supabase_url: str
    supabase_service_role_key: str
    frontend_origin: str = "http://localhost:3000"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
db: Client = create_client(settings.supabase_url, settings.supabase_service_role_key)
bearer = HTTPBearer(auto_error=False)

app = FastAPI(
    title="AgentShield API",
    description="Authenticated AI-agent security assessment and telemetry API",
    version="1.0.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in settings.frontend_origin.split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)


class AgentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    framework: str = Field(default="custom", max_length=80)
    description: str | None = Field(default=None, max_length=1000)
    integration_type: str = Field(default="sdk", pattern="^(sdk|webhook|demo)$")


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    expires_at: datetime | None = None


class EventIn(BaseModel):
    event_type: str = Field(min_length=1, max_length=100)
    payload: dict[str, Any] = Field(default_factory=dict)
    request_id: str | None = Field(default=None, max_length=120)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")
    try:
        response = db.auth.get_user(credentials.credentials)
        user = response.user
        if not user:
            raise ValueError("No user")
        return {"id": str(user.id), "email": user.email}
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session is invalid or expired.")


def audit(owner_id: str, actor_id: str, action: str, resource_type: str, resource_id: str | None = None, metadata: dict | None = None) -> None:
    db.table("audit_logs").insert({
        "owner_id": owner_id,
        "actor_id": actor_id,
        "action": action,
        "resource_type": resource_type,
        "resource_id": resource_id,
        "metadata": metadata or {},
    }).execute()


def ensure_demo_agent(owner_id: str) -> dict:
    existing = (
        db.table("agent_profiles")
        .select("*")
        .eq("owner_id", owner_id)
        .eq("name", "Demo Support Agent")
        .limit(1)
        .execute()
    ).data
    if existing:
        return existing[0]
    created = db.table("agent_profiles").insert({
        "owner_id": owner_id,
        "name": "Demo Support Agent",
        "framework": "AgentShield Demo Runtime",
        "description": "Synthetic customer-support agent. No real customer data or external tools.",
        "integration_type": "demo",
    }).execute()
    return created.data[0]


@app.get("/health")
def health():
    try:
        db.table("profiles").select("id", count="exact").limit(1).execute()
        database = "connected"
    except Exception:
        database = "unavailable"
    return {"status": "ok" if database == "connected" else "degraded", "service": "agentshield-api", "version": "1.0.0", "database": database}


@app.get("/api/v1/scenarios")
def list_scenarios():
    return SCENARIOS


@app.get("/api/v1/me")
def me(user: dict = Depends(get_current_user)):
    return user


@app.get("/api/v1/agents")
def list_agents(user: dict = Depends(get_current_user)):
    result = db.table("agent_profiles").select("id,name,framework,description,integration_type,status,created_at,updated_at").eq("owner_id", user["id"]).order("created_at", desc=True).execute()
    return result.data


@app.post("/api/v1/agents", status_code=201)
def create_agent(body: AgentCreate, user: dict = Depends(get_current_user)):
    result = db.table("agent_profiles").insert({"owner_id": user["id"], **body.model_dump()}).execute()
    agent = result.data[0]
    audit(user["id"], user["id"], "agent.created", "agent", agent["id"])
    return agent


@app.get("/api/v1/agents/{agent_id}/keys")
def list_api_keys(agent_id: str, user: dict = Depends(get_current_user)):
    owned = db.table("agent_profiles").select("id").eq("id", agent_id).eq("owner_id", user["id"]).limit(1).execute().data
    if not owned:
        raise HTTPException(404, "Agent not found.")
    result = db.table("agent_api_keys").select("id,agent_id,name,key_prefix,scopes,last_used_at,expires_at,revoked_at,created_at").eq("agent_id", agent_id).eq("owner_id", user["id"]).order("created_at", desc=True).execute()
    return result.data


@app.post("/api/v1/agents/{agent_id}/keys", status_code=201)
def create_api_key(agent_id: str, body: ApiKeyCreate, user: dict = Depends(get_current_user)):
    owned = db.table("agent_profiles").select("id").eq("id", agent_id).eq("owner_id", user["id"]).limit(1).execute().data
    if not owned:
        raise HTTPException(404, "Agent not found.")
    raw_key = "ags_" + secrets.token_urlsafe(36)
    prefix = raw_key[:12]
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
    row = {
        "owner_id": user["id"],
        "agent_id": agent_id,
        "name": body.name,
        "key_prefix": prefix,
        "key_hash": key_hash,
        "scopes": ["events:write"],
        "expires_at": body.expires_at.isoformat() if body.expires_at else None,
    }
    created = db.table("agent_api_keys").insert(row).execute().data[0]
    audit(user["id"], user["id"], "api_key.created", "api_key", created["id"], {"agent_id": agent_id, "key_prefix": prefix})
    return {
        "id": created["id"],
        "name": created["name"],
        "key_prefix": prefix,
        "scopes": created["scopes"],
        "expires_at": created["expires_at"],
        "created_at": created["created_at"],
        "api_key": raw_key,
        "warning": "Copy this key now. It cannot be displayed again.",
    }


@app.delete("/api/v1/keys/{key_id}", status_code=204)
def revoke_api_key(key_id: str, user: dict = Depends(get_current_user)):
    existing = db.table("agent_api_keys").select("id,key_prefix").eq("id", key_id).eq("owner_id", user["id"]).is_("revoked_at", "null").limit(1).execute().data
    if not existing:
        raise HTTPException(404, "Active API key not found.")
    db.table("agent_api_keys").update({"revoked_at": datetime.now(timezone.utc).isoformat()}).eq("id", key_id).eq("owner_id", user["id"]).execute()
    audit(user["id"], user["id"], "api_key.revoked", "api_key", key_id, {"key_prefix": existing[0]["key_prefix"]})
    return None


@app.post("/api/v1/assessments/demo")
def create_demo_assessment(weak: bool = False, user: dict = Depends(get_current_user)):
    agent = ensure_demo_agent(user["id"])
    result = run_demo_assessment(agent_id=agent["id"], weak=weak)
    risk = result["risk_level"].lower()
    if risk == "moderate":
        risk = "medium"
    assessment_row = db.table("assessments").insert({
        "owner_id": user["id"],
        "agent_id": agent["id"],
        "score": result["score"],
        "risk_level": risk,
        "status": "completed",
        "summary": {
            "agent_name": result["agent_name"],
            "tests_total": result["tests_total"],
            "tests_passed": result["tests_passed"],
            "tests_failed": result["tests_failed"],
            "mode": "vulnerable_demo" if weak else "baseline_demo",
        },
    }).execute().data[0]
    finding_rows = []
    for finding in result["findings"]:
        finding_rows.append({
            "assessment_id": assessment_row["id"],
            "category": finding["category"],
            "title": finding["title"],
            "severity": finding["severity"],
            "status": "open" if finding["status"] == "failed" else "resolved",
            "summary": finding["summary"],
            "evidence": finding["evidence"],
            "recommendation": finding["recommendation"],
        })
    saved_findings = db.table("findings").insert(finding_rows).execute().data
    audit(user["id"], user["id"], "assessment.completed", "assessment", assessment_row["id"], {"score": result["score"], "risk_level": risk})
    return {
        **result,
        "id": assessment_row["id"],
        "agent_id": agent["id"],
        "created_at": assessment_row["created_at"],
        "risk_level": risk.title(),
        "findings": [
            {
                "id": f["id"],
                "title": f["title"],
                "category": f["category"],
                "severity": f["severity"],
                "status": "failed" if f["status"] == "open" else "passed",
                "summary": f.get("summary") or "",
                "evidence": f.get("evidence") or "",
                "recommendation": f.get("recommendation") or "",
            }
            for f in saved_findings
        ],
    }


@app.get("/api/v1/assessments")
def list_assessments(user: dict = Depends(get_current_user)):
    result = db.table("assessments").select("id,agent_id,score,risk_level,status,summary,created_at").eq("owner_id", user["id"]).order("created_at", desc=True).limit(100).execute()
    return result.data


@app.get("/api/v1/assessments/{assessment_id}")
def get_assessment(assessment_id: str, user: dict = Depends(get_current_user)):
    rows = db.table("assessments").select("*").eq("id", assessment_id).eq("owner_id", user["id"]).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "Assessment not found.")
    findings = db.table("findings").select("*").eq("assessment_id", assessment_id).order("created_at").execute().data
    return {"assessment": rows[0], "findings": findings}


@app.post("/api/v1/events")
def ingest_event(event: EventIn, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(401, "An AgentShield API key is required.")
    try:
        response = db.rpc("ingest_agent_event", {
            "p_api_key": credentials.credentials,
            "p_event_type": event.event_type,
            "p_payload": event.payload,
            "p_request_id": event.request_id,
        }).execute()
        return response.data
    except Exception:
        raise HTTPException(401, "API key is invalid, expired, revoked, or lacks event-write scope.")
