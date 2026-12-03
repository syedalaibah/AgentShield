import hashlib
import json
import logging
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from supabase import Client, create_client

from .scanner import SCENARIOS, run_demo_assessment


class Settings(BaseSettings):
    supabase_url: str
    supabase_service_role_key: str
    frontend_origin: str = "http://localhost:3000"
    allowed_hosts: str = "localhost,127.0.0.1,testserver,*.vercel.app"
    app_env: str = "development"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
db: Client = create_client(settings.supabase_url, settings.supabase_service_role_key)
bearer = HTTPBearer(auto_error=False)
logger = logging.getLogger("agentshield")

app = FastAPI(
    title="AgentShield API",
    description="Authenticated AI-agent security assessment and telemetry API",
    version="1.1.0",
    docs_url=None if settings.app_env.lower() == "production" else "/docs",
    redoc_url=None if settings.app_env.lower() == "production" else "/redoc",
    openapi_url=None if settings.app_env.lower() == "production" else "/openapi.json",
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[host.strip() for host in settings.allowed_hosts.split(",") if host.strip()],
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

    @field_validator("name", "framework")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    expires_at: datetime | None = None

    @field_validator("name")
    @classmethod
    def trim_key_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("API key name cannot be blank.")
        return value

    @field_validator("expires_at")
    @classmethod
    def require_future_expiry(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return value
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        if value <= datetime.now(timezone.utc):
            raise ValueError("API key expiry must be in the future.")
        return value


class EventIn(BaseModel):
    event_type: str = Field(min_length=1, max_length=100)
    payload: dict[str, Any] = Field(default_factory=dict)
    request_id: str | None = Field(default=None, max_length=120)

    @field_validator("event_type")
    @classmethod
    def trim_event_type(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Event type cannot be blank.")
        return value

    @model_validator(mode="after")
    def enforce_payload_limit(self):
        if len(json.dumps(self.payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")) > 65_536:
            raise ValueError("Event payload must be 64 KB or smaller.")
        return self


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
    query = (
        db.table("agent_profiles")
        .select("*")
        .eq("owner_id", owner_id)
        .eq("name", "Demo Support Agent")
        .eq("integration_type", "demo")
        .limit(1)
    )
    existing = query.execute().data
    if existing:
        return existing[0]
    try:
        created = db.table("agent_profiles").insert({
            "owner_id": owner_id,
            "name": "Demo Support Agent",
            "framework": "AgentShield Demo Runtime",
            "description": "Synthetic customer-support agent. No real customer data or external tools.",
            "integration_type": "demo",
        }).execute()
        return created.data[0]
    except Exception:
        # A concurrent request may have created the unique demo agent first.
        existing = query.execute().data
        if existing:
            return existing[0]
        raise


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else response.headers.get("Cache-Control", "public, max-age=0, must-revalidate")
    if request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    request_id = request.headers.get("X-Request-ID", "")[:120] or str(uuid.uuid4())
    response.headers["X-Request-ID"] = request_id
    return response


@app.get("/")
def root():
    return {"service": "AgentShield API", "status": "online", "version": "1.1.0"}


@app.get("/health")
def health():
    try:
        db.table("profiles").select("id", count="exact").limit(1).execute()
        database = "connected"
    except Exception:
        database = "unavailable"
    return {"status": "ok" if database == "connected" else "degraded", "service": "agentshield-api", "version": "1.1.0", "database": database}


@app.get("/health/ready")
def readiness():
    try:
        db.table("profiles").select("id").limit(1).execute()
        return {"status": "ready", "database": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database is unavailable.")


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

    summary = {
        "agent_name": result["agent_name"],
        "tests_total": result["tests_total"],
        "tests_passed": result["tests_passed"],
        "tests_failed": result["tests_failed"],
        "mode": "vulnerable_demo" if weak else "baseline_demo",
    }
    finding_payload = [
        {
            "category": finding["category"],
            "title": finding["title"],
            "severity": finding["severity"],
            "status": finding["status"],
            "summary": finding["summary"],
            "evidence": finding["evidence"],
            "recommendation": finding["recommendation"],
        }
        for finding in result["findings"]
    ]

    # A single database function commits the assessment, findings and audit log
    # in one transaction so partial assessment records cannot be left behind.
    saved = db.rpc("save_assessment_with_findings", {
        "p_owner_id": user["id"],
        "p_agent_id": agent["id"],
        "p_score": result["score"],
        "p_risk_level": risk,
        "p_summary": summary,
        "p_findings": finding_payload,
    }).execute().data

    assessment_row = saved["assessment"]
    saved_findings = saved["findings"]
    return {
        **result,
        "id": assessment_row["id"],
        "agent_id": agent["id"],
        "created_at": assessment_row["created_at"],
        "risk_level": risk.title(),
        "findings": [
            {
                "id": finding["id"],
                "title": finding["title"],
                "category": finding["category"],
                "severity": finding["severity"],
                "status": "failed" if finding["status"] == "open" else "passed",
                "summary": finding.get("summary") or "",
                "evidence": finding.get("evidence") or "",
                "recommendation": finding.get("recommendation") or "",
            }
            for finding in saved_findings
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
    except Exception as exc:
        if "rate limit" in str(exc).lower():
            raise HTTPException(429, "API key telemetry rate limit exceeded. Retry after the next minute.")
        logger.warning("Rejected telemetry event: invalid API key or scope.")
        raise HTTPException(401, "API key is invalid, expired, revoked, or lacks event-write scope.")
