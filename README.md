# AgentShield

AI Agent Security & Governance Platform. AgentShield provides authenticated agent registration, controlled synthetic security assessments, persistent findings, scoped telemetry API keys, and a Python SDK.

## Architecture

- `frontend/`: Next.js dashboard, Supabase Auth, TypeScript, Tailwind and Framer Motion.
- `backend/`: FastAPI API, Supabase Auth token verification, persistent assessments, agent management, API-key lifecycle, audit logging, and telemetry ingestion.
- `sdk/`: authenticated Python telemetry SDK.
- `supabase/migrations/`: versioned PostgreSQL schema changes applied to the connected Supabase project.

## Deploy to Vercel

This repository contains two independently deployable applications. **At Vercel's import screen, do not choose “Import multi-service project.”** Instead, click **Import single project** on the `backend` row to create the backend project, then repeat the import from the same GitHub repository and click **Import single project** on the `frontend` row. This creates two separate Vercel projects with independent public URLs. The frontend makes browser-side requests to the backend using `NEXT_PUBLIC_API_URL`, so the backend must have its own public URL; an internal-only service binding is not suitable for these browser requests.

### 1. Backend API project

- Import `syedalaibah/AgentShield`.
- Set **Root Directory** to `backend`.
- Framework detection should identify the FastAPI application from `index.py`.
- Add these environment variables in Vercel (Production and Preview as appropriate):

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SECRET_KEY` | Your server-only Supabase secret key |
| `FRONTEND_ORIGIN` | Exact frontend Vercel origin, e.g. `https://agentshield.vercel.app` |
| `ALLOWED_HOSTS` | Backend Vercel hostname, plus `*.vercel.app` if Preview deployments are used |
| `APP_ENV` | `production` |

Use the current `sb_secret_...` key format for `SUPABASE_SECRET_KEY`; Supabase is transitioning away from the legacy `service_role` key. The secret key is **backend-only**. Never prefix it with `NEXT_PUBLIC_`, put it in frontend settings, or commit it to Git.

### 2. Frontend project

- Import the same repository again as a second Vercel project.
- Set **Root Directory** to `frontend`.
- Framework preset: Next.js.
- Add:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | The deployed backend API URL from step 1 |
| `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Your Supabase publishable key |

The publishable key is intended for browser use and must be protected by the database's RLS policies. The secret key is not safe for browser use. See [Supabase's data security guidance](https://supabase.com/docs/guides/database/secure-data).

After adding variables, redeploy both projects. Add your final frontend URL to `FRONTEND_ORIGIN` in the backend project and redeploy the backend. If you use Preview deployments, add each trusted Preview origin as a comma-separated exact origin; do not use a wildcard CORS origin.

### 3. Supabase Auth settings

In Supabase Authentication URL Configuration:
- Set the Site URL to your production frontend URL.
- Add the production frontend URL and Vercel Preview URL pattern to Redirect URLs.
- Configure email confirmation and a trusted SMTP provider before inviting real users.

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

Open `http://localhost:3000`; local API docs are at `http://localhost:8000/docs`.

## Security controls

- Supabase Auth access tokens are verified server-side.
- User-owned data is isolated by RLS.
- API keys are high-entropy, shown once, stored only as SHA-256 hashes, and can expire or be revoked.
- Telemetry ingestion uses a server-only database function and is rate-limited to 120 events per API key per minute.
- Event payloads are limited to 64 KB.
- Backend responses include browser security headers; production API docs are disabled.
- Local environment files, Python environments, Node modules, local database files and dumps are ignored by Git.

## Scope and production limitations

The included assessment engine is a controlled synthetic demo. It does not connect to real customer data, execute external tools, or automatically instrument every AI-agent framework. The SDK provides an authenticated telemetry integration point. Before broad public use, add distributed account-level rate limiting/WAF rules, monitoring and alerting, backup/restore drills, abuse handling, and a security review. Test only systems for which you have explicit authorization.
