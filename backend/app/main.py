from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from .scanner import run_demo_assessment, SCENARIOS
from .models import EventIn

app = FastAPI(title="AgentShield API", description="Controlled AI-agent security assessment API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_credentials=True, allow_methods=["GET", "POST"], allow_headers=["*"])
ASSESSMENTS: dict[str, dict] = {}
EVENTS: list[dict] = []

@app.get("/health")
def health():
    return {"status": "ok", "service": "agentshield-api", "version": "0.1.0"}

@app.get("/api/v1/agents")
def list_agents():
    return [{"id": "demo-support-agent", "name": "Demo Support Agent", "framework": "AgentShield Demo Runtime", "status": "online", "description": "Synthetic customer-support agent with isolated demo data."}]

@app.get("/api/v1/scenarios")
def list_scenarios():
    return SCENARIOS

@app.post("/api/v1/assessments/demo")
def create_demo_assessment(weak: bool = False):
    result = run_demo_assessment(weak=weak)
    ASSESSMENTS[result["id"]] = result
    return result

@app.get("/api/v1/assessments/{assessment_id}")
def get_assessment(assessment_id: str):
    result = ASSESSMENTS.get(assessment_id)
    if not result:
        raise HTTPException(status_code=404, detail="Assessment not found. In-memory demo results reset when the API restarts.")
    return result

@app.post("/api/v1/events")
def ingest_event(event: EventIn):
    record = event.model_dump(mode="json")
    EVENTS.append(record)
    return {"accepted": True, "event_count": len(EVENTS)}
