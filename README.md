# AgentShield

AI Agent Security & Governance Platform — an educational MVP for evaluating prompt-injection resistance, synthetic sensitive-data leakage, tool-permission boundaries, and guardrail consistency.

## Architecture

- `frontend/`: Next.js dashboard (React, TypeScript, Tailwind, Framer Motion)
- `backend/`: FastAPI service with Supabase Auth verification, persistent assessments, agent management, API-key lifecycle, audit logging, and telemetry ingestion
- `sdk/`: authenticated Python telemetry SDK
- `supabase/`: versioned PostgreSQL schema and RLS policies

## Supabase setup

The connected Supabase project already has the schema applied. For a separate deployment, configure backend environment variables from your own Supabase project:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (backend only; never expose to frontend)
- `FRONTEND_ORIGIN`

The frontend uses Supabase Auth. Configure its public URL and publishable key as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The publishable key is designed for browser use with RLS; the service-role key is not.

## Local development

### Backend

```powershell
cd backend
py -3.14 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```

### Frontend

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`; API docs are at `http://localhost:8000/docs`.

## Security model and limitations

- User-facing backend routes verify Supabase Auth access tokens.
- API keys are generated with high entropy, shown once, and stored only as SHA-256 hashes.
- Telemetry ingestion validates keys and scopes in a database function; keys can expire or be revoked.
- RLS isolates user-owned rows. The backend service-role key is strictly server-side.
- The built-in assessment runtime is a controlled synthetic demo; it does not connect to real customer data or execute external tools.
- SDK telemetry is an integration primitive, not automatic instrumentation for every agent framework.
- Production launch still requires deployment configuration, SMTP/email confirmation settings, rate limiting at the API gateway, monitoring, backup policy, and security review. Test only systems for which you have explicit authorization.
