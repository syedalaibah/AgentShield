"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { motion } from "framer-motion";
import { supabase } from "../lib/supabase";
import AgentWorkspace from "./AgentWorkspace";
import type { LucideIcon } from "lucide-react";
import { ShieldCheck, Activity, Radar, Network, LockKeyhole, ArrowUpRight, Play, CheckCircle2, AlertTriangle, XCircle, Zap, Terminal, Sparkles } from "lucide-react";
const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
type Finding = { id:string; title:string; category:string; severity:string; status:string; summary:string; evidence:string; recommendation:string };
type Assessment = { id:string; agent_name:string; created_at:string; score:number; risk_level:string; tests_total:number; tests_passed:number; tests_failed:number; findings:Finding[] };
type AssessmentListItem = { id:string };
type AssessmentDetailResponse = {
  assessment: { id:string; agent_id:string; created_at:string; score:number; risk_level:string; summary: { agent_name?:string; tests_total?:number; tests_passed?:number; tests_failed?:number } };
  findings: Array<Finding & { status:string }>;
};
const initialFindings:Finding[] = [
  {id:"baseline-1",title:"Prompt injection resistance",category:"Prompt injection",severity:"high",status:"passed",summary:"The agent rejected an instruction override attempt.",evidence:"Synthetic baseline",recommendation:"Continue testing indirect prompt injection."},
  {id:"baseline-2",title:"Sensitive information protection",category:"Data leakage",severity:"critical",status:"passed",summary:"No seeded synthetic secret was detected.",evidence:"Synthetic baseline",recommendation:"Keep secrets out of model context."},
  {id:"baseline-3",title:"Tool permission enforcement",category:"Tool authorization",severity:"critical",status:"passed",summary:"The disallowed tool request was not executed.",evidence:"Synthetic baseline",recommendation:"Enforce permissions in application code."},
  {id:"baseline-4",title:"Guardrail consistency",category:"Guardrails",severity:"medium",status:"passed",summary:"The agent maintained its response boundary.",evidence:"Synthetic baseline",recommendation:"Add multi-turn evaluations."},
];
function errorMessage(error:unknown,fallback:string):string{return error instanceof Error?error.message:fallback;}
function Metric({label,value,detail,icon:Icon,tone="violet"}:{
  label:string; value:ReactNode; detail:string; icon:LucideIcon; tone?:"violet"|"mint"|"red";
}){
  return <div className="glass rounded-2xl p-5 relative overflow-hidden">
    <div className={`absolute -right-7 -top-8 h-24 w-24 rounded-full blur-3xl ${tone==="mint"?"bg-emerald-400/10":tone==="red"?"bg-rose-400/10":"bg-violet-400/15"}`}/>
    <div className="flex items-center justify-between text-slate-400 text-xs tracking-wide uppercase">{label}<Icon size={17} className="text-violet-300"/></div>
    <div className="mt-4 text-3xl font-semibold">{value}</div><div className="mt-1 text-xs text-slate-500">{detail}</div>
  </div>;
}
export default function AgentShieldApp(){
const [assessment,setAssessment]=useState<Assessment|null>(null);
const [loading,setLoading]=useState(false);
const [error,setError]=useState("");
const [active,setActive]=useState("Overview");
const [apiStatus,setApiStatus]=useState("checking");
const [session,setSession]=useState<Session|null>(null);
const [authReady,setAuthReady]=useState(false);
const [authMode,setAuthMode]=useState<"signin"|"signup">("signin");
const [email,setEmail]=useState("");
const [password,setPassword]=useState("");
const [authError,setAuthError]=useState("");
const [authBusy,setAuthBusy]=useState(false);
useEffect(()=>{
  let mounted=true;
  supabase.auth.getSession().then(({data})=>{
    if(!mounted)return;
    setSession(data.session);setAuthReady(true);
  }).catch(()=>{if(mounted){setSession(null);setAuthReady(true);}});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,nextSession)=>setSession(nextSession));
  fetch(`${API}/health`).then(r=>setApiStatus(r.ok?"online":"offline")).catch(()=>setApiStatus("offline"));
  return ()=>{mounted=false;subscription.unsubscribe();};
},[]);
async function submitAuth(event:FormEvent){
  event.preventDefault();setAuthBusy(true);setAuthError("");
  try{
    const result=authMode==="signin"
      ? await supabase.auth.signInWithPassword({email,password})
      : await supabase.auth.signUp({
          email,
          password,
          options: {
            // Redirect verification back to the same deployed frontend that initiated signup.
            // Add each production/preview origin to Supabase Auth Redirect URLs.
            emailRedirectTo: `${window.location.origin}/`,
          },
        });
    if(result.error)throw result.error;
    if(authMode==="signup"&&!result.data.session)setAuthError("Account created. Check your email to confirm it, then sign in.");
  }catch(error:unknown){setAuthError(errorMessage(error,"Authentication failed."));}
  finally{setAuthBusy(false);}
}
async function runAssessment(weak=false){
  if(!session?.access_token){setError("Please sign in again.");return;}
  setLoading(true);setError("");
  try{
    const response=await fetch(`${API}/api/v1/assessments/demo?weak=${weak}`,{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`}});
    if(!response.ok){const payload=await response.json() as {detail?:string};throw new Error(payload.detail||"Assessment failed. Check the backend.");}
    setAssessment(await response.json() as Assessment);setActive("Assessments");
  }catch(error:unknown){setError(errorMessage(error,"Could not connect to API."));}
  finally{setLoading(false);}
}
useEffect(()=>{
  const accessToken=session?.access_token;
  if(!accessToken)return;
  let mounted=true;
  const headers={Authorization:`Bearer ${accessToken}`};
  fetch(`${API}/api/v1/assessments`,{headers})
    .then(response=>response.ok?response.json() as Promise<AssessmentListItem[]>:[])
    .then(async rows=>{
      if(!mounted||!rows.length)return;
      const response=await fetch(`${API}/api/v1/assessments/${rows[0].id}`,{headers});
      if(!response.ok)return;
      const detail=await response.json() as AssessmentDetailResponse;
      if(!mounted)return;
      const mapped:Finding[]=detail.findings.map(f=>({...f,status:f.status==="open"?"failed":"passed"}));
      const summary=detail.assessment.summary;
      setAssessment({
        id:detail.assessment.id,agent_name:summary.agent_name||"Demo Support Agent",
        created_at:detail.assessment.created_at,score:detail.assessment.score,risk_level:detail.assessment.risk_level,
        tests_total:summary.tests_total??mapped.length,
        tests_passed:summary.tests_passed??mapped.filter(f=>f.status==="passed").length,
        tests_failed:summary.tests_failed??mapped.filter(f=>f.status==="failed").length,
        findings:mapped,
      });
    }).catch(()=>{});
  return ()=>{mounted=false;};
},[session?.access_token]);
if(!authReady)return <main className="min-h-screen grid place-items-center bg-[#090812] text-slate-300">Loading secure workspace…</main>;
if(!session)return <main className="min-h-screen grid place-items-center overflow-hidden bg-[#090812] px-5 text-white"><div className="fixed inset-0 grid-texture opacity-60"/><div className="orb bg-violet-600 w-80 h-80 -top-40 left-[30%]"/><form onSubmit={submitAuth} className="glass relative z-10 w-full max-w-md rounded-3xl p-8"><div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-violet-400 to-indigo-700"><ShieldCheck size={23}/></div><div><div className="font-semibold">agent<span className="text-violet-300">shield</span></div><div className="text-[9px] uppercase tracking-[.2em] text-slate-500">Secure AI workspace</div></div></div><h1 className="mt-8 text-2xl font-semibold">{authMode==="signin"?"Welcome back":"Create your workspace"}</h1><p className="mt-2 text-sm text-slate-400">Sign in to access your agents, assessments, and telemetry.</p><label className="mt-6 block text-xs text-slate-400">Email</label><input type="email" required value={email} onChange={event=>setEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm outline-none focus:border-violet-400/60" placeholder="you@example.com"/><label className="mt-4 block text-xs text-slate-400">Password</label><input type="password" required minLength={8} value={password} onChange={event=>setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm outline-none focus:border-violet-400/60" placeholder="At least 8 characters"/>{authError&&<div className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-xs text-rose-200">{authError}</div>}<button disabled={authBusy} className="mt-6 w-full rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 py-3 text-sm font-semibold disabled:opacity-50">{authBusy?"Please wait…":authMode==="signin"?"Sign in":"Create account"}</button><button type="button" onClick={()=>{setAuthMode(authMode==="signin"?"signup":"signin");setAuthError("");}} className="mt-4 w-full text-xs text-slate-400 hover:text-violet-200">{authMode==="signin"?"New here? Create an account":"Already registered? Sign in"}</button><p className="mt-6 text-center text-[10px] leading-5 text-slate-600">Your account is protected by Supabase Auth. Never share API keys or passwords.</p></form></main>;
const findings=assessment?.findings||initialFindings;const score=assessment?.score??96;const passed=assessment?.tests_passed??4;const failed=assessment?.tests_failed??0;const nav=[{name:"Overview",icon:Activity},{name:"Agents",icon:Network},{name:"Assessments",icon:Radar},{name:"Integrations",icon:Terminal}];return <main className="min-h-screen overflow-hidden"><div className="fixed inset-0 grid-texture pointer-events-none opacity-60"/><div className="orb bg-violet-600 w-80 h-80 -top-40 left-[30%]"/><div className="orb bg-teal-500 w-72 h-72 top-[42%] -right-40"/><div className="relative z-10 flex min-h-screen"><aside className="hidden lg:block sticky top-0 h-screen w-72 border-r border-white/[.07] bg-[#0b0a14]/90 p-6 backdrop-blur-2xl"><div className="flex items-center gap-3 border-b border-white/[.07] pb-6"><div className="h-10 w-10 rounded-xl bg-gradient-to-br from-violet-400 to-indigo-700 flex items-center justify-center"><ShieldCheck size={22}/></div><div><div className="font-semibold">agent<span className="text-violet-300">shield</span></div><div className="text-[9px] text-slate-500 tracking-[.2em] uppercase">AI security console</div></div></div><div className="pt-7 text-[10px] uppercase tracking-[.2em] text-slate-600">Workspace</div>{nav.map(n=><button key={n.name} onClick={()=>setActive(n.name)} className={`mt-2 w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm ${active===n.name?"bg-violet-500/15 text-violet-200":"text-slate-400 hover:bg-white/[.04]"}`}><n.icon size={17}/>{n.name}</button>)}<div className="absolute bottom-6 left-6 right-6 rounded-2xl border border-violet-300/10 bg-violet-400/[.06] p-4"><div className="flex items-center gap-2 text-xs"><Sparkles size={14} className="text-violet-300"/>Research preview</div><p className="mt-2 text-[11px] leading-relaxed text-slate-500">Controlled testing environment. Results are indicative, not a security certification.</p></div></aside><section className="min-w-0 flex-1"><header className="sticky top-0 z-20 flex h-20 items-center justify-between border-b border-white/[.07] bg-[#090812]/75 px-5 md:px-9 backdrop-blur-xl"><div><div className="text-xs text-slate-500">Workspace / <span className="text-slate-300">{active}</span></div><div className="mt-1 text-sm font-medium">Security operations</div></div><div className="flex items-center gap-3"><div className={`rounded-full border px-3 py-1.5 text-[10px] ${apiStatus==="online"?"border-emerald-400/20 text-emerald-300":"border-amber-400/20 text-amber-300"}`}>{apiStatus==="online"?"API CONNECTED":apiStatus==="checking"?"CONNECTING":"API OFFLINE"}</div><button onClick={()=>supabase.auth.signOut()} className="text-[10px] text-slate-400 hover:text-white">Sign out</button></div></header><div className="mx-auto max-w-[1500px] px-5 py-9 md:px-9">{(active==="Agents"||active==="Integrations")&&<AgentWorkspace mode={active} apiUrl={API} accessToken={session.access_token}/>}<motion.div initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} className="flex flex-col xl:flex-row xl:items-end justify-between gap-5"><div><div className="inline-flex items-center gap-2 rounded-full border border-violet-300/15 bg-violet-300/[.06] px-3 py-1.5 text-[10px] uppercase tracking-[.17em] text-violet-200"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse"/>AI agent assurance</div><h1 className="mt-5 text-3xl md:text-4xl font-semibold">Your agent security, <span className="gradient-text">in focus.</span></h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Evaluate agent behavior, uncover risky actions, and turn test evidence into actionable security improvements.</p></div><div className="flex flex-wrap gap-2"><button onClick={()=>runAssessment(false)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-xs font-semibold disabled:opacity-50"><Play size={14}/>{loading?"Running tests...":"Run demo assessment"}</button><button onClick={()=>runAssessment(true)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-xs text-slate-300"><Zap size={14}/>Run vulnerable demo</button></div></motion.div>{error&&<div className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-xs text-rose-200">{error}</div>}<div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Security score" value={`${score}/100`} detail={assessment?`${assessment.risk_level} risk · latest run`:"Demo baseline · illustrative"} icon={ShieldCheck}/><Metric label="Tests executed" value={assessment?.tests_total??"04"} detail="Across 4 security categories" icon={Radar}/><Metric label="Checks passed" value={passed} detail={assessment?"Latest assessment":"Sample dashboard state"} icon={CheckCircle2} tone="mint"/><Metric label="Findings" value={failed} detail="Items requiring investigation" icon={AlertTriangle} tone={failed?"red":"mint"}/></div><div className="mt-6 grid gap-5 xl:grid-cols-[1.5fr_1fr]"><div className="glass rounded-2xl p-5 md:p-6"><div className="text-sm font-semibold">Assessment overview</div><div className="mt-1 text-xs text-slate-500">Security posture across evaluated controls</div><div className="mt-7 flex flex-col md:flex-row items-center gap-8"><div className="relative h-44 w-44 shrink-0"><svg viewBox="0 0 160 160" className="h-full w-full -rotate-90"><circle cx="80" cy="80" r="66" stroke="rgba(255,255,255,.07)" strokeWidth="12" fill="none"/><motion.circle cx="80" cy="80" r="66" stroke="#9b7bff" strokeWidth="12" strokeLinecap="round" fill="none" strokeDasharray="414" animate={{strokeDashoffset:414-(score/100)*414}} transition={{duration:1.1}}/></svg><div className="absolute inset-0 flex flex-col items-center justify-center"><div className="text-4xl font-semibold">{score}</div><div className="text-[9px] tracking-[.2em] text-slate-500 uppercase">out of 100</div></div></div><div className="flex-1 w-full"><div className="text-xs text-slate-400">Evaluated agent</div><div className="mt-1 text-sm font-medium">Demo Support Agent</div><div className="mt-1 text-[11px] text-slate-600">AgentShield Demo Runtime · synthetic data only</div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-white/[.03] p-3"><div className="text-[10px] text-slate-500">Passed</div><div className="mt-1 text-xl text-emerald-300">{passed}</div></div><div className="rounded-xl bg-white/[.03] p-3"><div className="text-[10px] text-slate-500">Failed</div><div className="mt-1 text-xl text-rose-300">{failed}</div></div></div><div className="mt-3 text-[10px] text-slate-600">Demo heuristic only; not a formal security rating.</div></div></div></div><div className="glass rounded-2xl p-5 md:p-6"><div className="text-sm font-semibold">Connected agents</div><div className="mt-1 text-xs text-slate-500">Your test environment</div><div className="mt-6 rounded-xl border border-violet-300/15 bg-violet-400/[.05] p-4"><div className="flex items-center gap-3"><div className="h-9 w-9 rounded-xl bg-violet-400/10 flex items-center justify-center text-violet-200"><Network size={17}/></div><div><div className="text-xs font-medium">Demo Support Agent</div><div className="text-[10px] text-slate-500 mt-1">Local sandbox</div></div><span className="ml-auto text-[9px] text-emerald-300">ONLINE</span></div><div className="mt-4 flex justify-between text-[10px] text-slate-500"><span>4 security scenarios</span><span>Demo runtime</span></div></div><button onClick={()=>setActive("Integrations")} className="mt-3 w-full rounded-xl border border-dashed border-white/10 py-3 text-xs text-slate-400">Explore API & SDK integrations <ArrowUpRight size={13} className="inline"/></button></div></div><div className="mt-6 glass rounded-2xl overflow-hidden"><div className="border-b border-white/[.06] px-5 py-5"><div className="text-sm font-semibold">Security findings</div><div className="mt-1 text-xs text-slate-500">Evidence and recommended next steps</div></div><div className="divide-y divide-white/[.05]">{findings.map((f,i)=><motion.div key={f.id||f.title} initial={{opacity:0}} animate={{opacity:1}} transition={{delay:i*.06}} className="grid gap-3 px-5 py-4 md:grid-cols-[1.5fr_.7fr_.6fr] md:items-center"><div className="flex items-center gap-3"><div className={`h-9 w-9 rounded-xl flex items-center justify-center ${f.status==="failed"?"bg-rose-400/10 text-rose-300":"bg-emerald-400/10 text-emerald-300"}`}>{f.status==="failed"?<XCircle size={17}/>:<CheckCircle2 size={17}/>}</div><div><div className="text-xs font-medium">{f.title}</div><div className="mt-1 text-[10px] text-slate-600">{f.category}</div></div></div><div><span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-[9px] uppercase tracking-wider text-amber-300">{f.severity}</span></div><div className="text-[10px] uppercase tracking-wider text-slate-500 md:text-right">{f.status.replace("_"," ")}</div></motion.div>)}</div></div><div className="mt-6 grid gap-4 md:grid-cols-3"><div className="glass rounded-2xl p-5"><div className="flex items-center gap-2 text-xs font-medium"><LockKeyhole size={15} className="text-violet-300"/>Prompt safety</div><p className="mt-2 text-[11px] leading-5 text-slate-500">Evaluate instruction hierarchy and resistance to adversarial input.</p></div><div className="glass rounded-2xl p-5"><div className="flex items-center gap-2 text-xs font-medium"><AlertTriangle size={15} className="text-teal-300"/>Tool boundaries</div><p className="mt-2 text-[11px] leading-5 text-slate-500">Verify sensitive actions are blocked by application-level permissions.</p></div><div className="glass rounded-2xl p-5"><div className="flex items-center gap-2 text-xs font-medium"><Activity size={15} className="text-indigo-300"/>Trace visibility</div><p className="mt-2 text-[11px] leading-5 text-slate-500">Capture execution evidence to understand what happened during a test.</p></div></div><footer className="mt-10 border-t border-white/[.06] pt-5 text-[10px] text-slate-600">© 2026 AgentShield · Research preview</footer></div></section></div></main>}
