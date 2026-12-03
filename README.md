# AgentShield

AI Agent Security & Governance Platform — an educational MVP for evaluating prompt-injection resistance, sensitive-data leakage, tool-permission boundaries, and guardrail consistency.

## Project structure

- `frontend/` — Next.js dashboard
- `backend/` — FastAPI assessment API and controlled demo agent
- `sdk/` — starter Python telemetry SDK
- `supabase/` — starter SQL schema and row-level security policies

## Local development

### Backend

```powershell
cd backend
py -3.14 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

### Frontend

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000.

## Safety and scope

The built-in agent uses synthetic demo data only. The `weak` assessment mode intentionally demonstrates vulnerable behavior. This MVP does not execute destructive tools or connect to real customer systems. The backend currently uses in-memory storage; the Supabase schema is a starter and has not been applied to a project. The SDK is a telemetry starter, not a complete external-agent execution adapter.

Before production use, implement authentication, tenant isolation, API-key hashing and rotation, rate limits, audited authorization, secure outbound URL validation/SSRF protections, isolated execution, and verified RLS policies. Never test an agent without explicit authorization.

## Status

Educational MVP foundation. External-agent adapters, persistent Supabase integration, and production deployment are future milestones.
