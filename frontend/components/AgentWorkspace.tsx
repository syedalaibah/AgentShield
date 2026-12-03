"use client";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Plus, RefreshCw, Copy, Network, Terminal, XCircle } from "lucide-react";

type Agent = {id:string;name:string;framework:string;integration_type:string;status:string};
type ApiKey = {id:string;name:string;key_prefix:string;scopes:string[];last_used_at:string|null;revoked_at:string|null};
type ApiError = {detail?:string};
type CreatedApiKey = ApiKey & {api_key:string;detail?:string};

function errorMessage(error:unknown,fallback:string):string {
  return error instanceof Error ? error.message : fallback;
}

export default function AgentWorkspace({mode,apiUrl,accessToken}:{mode:"Agents"|"Integrations";apiUrl:string;accessToken:string}){
 const [agents,setAgents]=useState<Agent[]>([]);
 const [selected,setSelected]=useState("");
 const [keys,setKeys]=useState<ApiKey[]>([]);
 const [name,setName]=useState("");
 const [framework,setFramework]=useState("custom");
 const [keyName,setKeyName]=useState("Development key");
 const [newKey,setNewKey]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const headers={Authorization:`Bearer ${accessToken}`,"Content-Type":"application/json"};

 async function loadAgents(){
   const response=await fetch(`${apiUrl}/api/v1/agents`,{headers});
   if(!response.ok)throw new Error("Could not load agents.");
   const data=await response.json() as Agent[];
   setAgents(data);
   if(!selected&&data.length)setSelected(data[0].id);
 }
 async function loadKeys(agentId:string){
   if(!agentId)return;
   const response=await fetch(`${apiUrl}/api/v1/agents/${agentId}/keys`,{headers});
   if(!response.ok)throw new Error("Could not load API keys.");
   setKeys(await response.json() as ApiKey[]);
 }

 useEffect(()=>{
   let mounted=true;
   fetch(`${apiUrl}/api/v1/agents`,{headers})
     .then(response=>{
       if(!response.ok)throw new Error("Could not load agents.");
       return response.json() as Promise<Agent[]>;
     })
     .then(data=>{
       if(!mounted)return;
       setAgents(data);
       if(data.length)setSelected(data[0].id);
     })
     .catch(error=>{if(mounted)setMessage(errorMessage(error,"Could not load agents."));});
   return ()=>{mounted=false;};
 },[apiUrl,accessToken]);

 useEffect(()=>{
   if(!selected)return;
   let mounted=true;
   fetch(`${apiUrl}/api/v1/agents/${selected}/keys`,{headers})
     .then(response=>{
       if(!response.ok)throw new Error("Could not load API keys.");
       return response.json() as Promise<ApiKey[]>;
     })
     .then(data=>{if(mounted)setKeys(data);})
     .catch(error=>{if(mounted)setMessage(errorMessage(error,"Could not load API keys."));});
   return ()=>{mounted=false;};
 },[selected,apiUrl,accessToken]);

 async function createAgent(event:FormEvent){
   event.preventDefault();setBusy(true);setMessage("");
   try{
     const response=await fetch(`${apiUrl}/api/v1/agents`,{
       method:"POST",headers,
       body:JSON.stringify({name,framework,integration_type:"sdk"}),
     });
     const data=await response.json() as Agent & ApiError;
     if(!response.ok)throw new Error(data.detail||"Could not create agent.");
     setAgents(current=>[data,...current]);
     setSelected(data.id);setName("");setMessage("Agent registered.");
   }catch(error:unknown){
     setMessage(errorMessage(error,"Could not create agent."));
   }finally{setBusy(false);}
 }

 async function createKey(event:FormEvent){
   event.preventDefault();if(!selected)return;
   setBusy(true);setMessage("");setNewKey("");
   try{
     const response=await fetch(`${apiUrl}/api/v1/agents/${selected}/keys`,{
       method:"POST",headers,body:JSON.stringify({name:keyName}),
     });
     const data=await response.json() as CreatedApiKey;
     if(!response.ok)throw new Error(data.detail||"Could not create API key.");
     if(!data.api_key)throw new Error("The server did not return the new API key.");
     setNewKey(data.api_key);setKeys(current=>[data,...current]);
     setMessage("API key created. Copy it now; it is displayed only once.");
   }catch(error:unknown){
     setMessage(errorMessage(error,"Could not create API key."));
   }finally{setBusy(false);}
 }

 async function revokeKey(id:string){
   if(!confirm("Revoke this API key? Existing integrations using it will stop working."))return;
   try{
     const response=await fetch(`${apiUrl}/api/v1/keys/${id}`,{method:"DELETE",headers});
     if(!response.ok)throw new Error("Could not revoke API key.");
     await loadKeys(selected);
     setMessage("API key revoked.");
   }catch(error:unknown){
     setMessage(errorMessage(error,"Could not revoke API key."));
   }
 }

 const selectedAgent=agents.find(agent=>agent.id===selected);
 return <section className="mb-8 space-y-5">
  <div className="flex flex-wrap items-end justify-between gap-3">
   <div><div className="text-xs uppercase tracking-[.2em] text-violet-300">{mode==="Agents"?"Agent registry":"Developer integrations"}</div><h2 className="mt-2 text-2xl font-semibold">{mode==="Agents"?"Manage your agents":"Connect an agent with the SDK"}</h2><p className="mt-2 text-sm text-slate-400">{mode==="Agents"?"Register agents and inspect their integration status.":"Issue telemetry credentials and connect your runtime."}</p></div>
   <button onClick={()=>loadAgents().catch(error=>setMessage(errorMessage(error,"Could not refresh agents.")))} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300"><RefreshCw size={13}/>Refresh</button>
  </div>
  {message&&<div className="rounded-xl border border-violet-300/15 bg-violet-300/[.06] p-3 text-xs text-violet-100">{message}</div>}
  {mode==="Agents"&&<div className="grid gap-5 xl:grid-cols-2">
   <div className="glass rounded-2xl p-5"><div className="flex items-center gap-2 text-sm font-semibold"><Network size={16} className="text-violet-300"/>Registered agents</div>
    {agents.length===0?<p className="mt-5 text-xs text-slate-500">No agents registered yet.</p>:<div className="mt-4 space-y-2">{agents.map(agent=><button key={agent.id} onClick={()=>setSelected(agent.id)} className={`w-full rounded-xl border p-4 text-left ${selected===agent.id?"border-violet-300/30 bg-violet-400/[.08]":"border-white/[.07] bg-white/[.02]"}`}><div className="flex items-center justify-between"><span className="text-sm font-medium">{agent.name}</span><span className="text-[10px] uppercase text-emerald-300">{agent.status}</span></div><div className="mt-1 text-[10px] text-slate-500">{agent.framework} · {agent.integration_type}</div></button>)}</div>}
   </div>
   <form onSubmit={createAgent} className="glass rounded-2xl p-5"><div className="text-sm font-semibold">Register a new agent</div><label className="mt-5 block text-xs text-slate-400">Agent name</label><input required maxLength={120} value={name} onChange={event=>setName(event.target.value)} placeholder="e.g. Internal research assistant" className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm outline-none focus:border-violet-400/60"/><label className="mt-4 block text-xs text-slate-400">Framework</label><select value={framework} onChange={event=>setFramework(event.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-[#12101d] px-3 py-3 text-sm text-slate-200"><option value="custom">Custom / Other</option><option value="langchain">LangChain</option><option value="crewai">CrewAI</option><option value="autogen">AutoGen</option><option value="openai-agents">OpenAI Agents SDK</option><option value="llamaindex">LlamaIndex</option></select><button disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-xs font-semibold disabled:opacity-50"><Plus size={14}/>Register agent</button></form>
  </div>}
  {mode==="Integrations"&&<>
   <div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
    <div className="glass rounded-2xl p-5"><div className="text-sm font-semibold">Select an agent</div><select value={selected} onChange={event=>setSelected(event.target.value)} className="mt-4 w-full rounded-xl border border-white/10 bg-[#12101d] px-3 py-3 text-sm text-slate-200"><option value="">Choose an agent</option>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}</select>{selectedAgent&&<div className="mt-4 rounded-xl border border-violet-300/15 bg-violet-400/[.05] p-4"><div className="text-sm font-medium">{selectedAgent.name}</div><div className="mt-1 text-[10px] text-slate-500">{selectedAgent.framework} · {selectedAgent.status}</div></div>}<form onSubmit={createKey} className="mt-5 border-t border-white/[.07] pt-5"><div className="text-xs font-medium">Create telemetry API key</div><input value={keyName} onChange={event=>setKeyName(event.target.value)} required maxLength={80} className="mt-3 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-xs outline-none focus:border-violet-400/60"/><button disabled={busy||!selected} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-xs font-semibold disabled:opacity-40"><KeyRound size={14}/>Generate API key</button></form></div>
    <div className="glass rounded-2xl p-5"><div className="flex items-center gap-2 text-sm font-semibold"><Terminal size={16} className="text-violet-300"/>SDK quick start</div><p className="mt-2 text-xs leading-5 text-slate-400">Install the Python client, then report telemetry from your agent runtime.</p><pre className="mt-4 overflow-x-auto rounded-xl border border-white/[.06] bg-black/30 p-4 text-[11px] leading-6 text-violet-100">{`pip install httpx

from agentshield import AgentShieldClient

client = AgentShieldClient(
    base_url="YOUR_AGENTSHIELD_API_URL",
    api_key="YOUR_ONE_TIME_KEY",
)
client.report_event(
    agent_id="your-agent-id",
    event_type="tool_call",
    payload={"tool": "search_docs", "authorized": True},
)`}</pre>{newKey&&<div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/[.06] p-4"><div className="text-xs font-semibold text-amber-200">New API key — copy it now</div><code className="mt-2 block break-all text-xs text-slate-100">{newKey}</code><button onClick={()=>navigator.clipboard?.writeText(newKey)} className="mt-3 inline-flex items-center gap-2 text-xs text-violet-200"><Copy size={13}/>Copy key</button><p className="mt-2 text-[10px] text-slate-500">This full key will not be shown again. Only its hash is stored.</p></div>}</div>
   </div>
   <div className="glass rounded-2xl p-5"><div className="text-sm font-semibold">API keys for {selectedAgent?.name||"selected agent"}</div>{keys.length===0?<p className="mt-4 text-xs text-slate-500">No API keys yet. Generate one above.</p>:<div className="mt-4 divide-y divide-white/[.06]">{keys.map(key=><div key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="text-xs font-medium">{key.name}</div><div className="mt-1 text-[10px] text-slate-500">{key.key_prefix}… · {key.scopes.join(", ")} · {key.last_used_at?"Used":"Not used yet"}</div></div>{key.revoked_at?<span className="text-[10px] text-rose-300">REVOKED</span>:<button onClick={()=>revokeKey(key.id)} className="inline-flex items-center gap-1 text-[10px] text-rose-300"><XCircle size={13}/>Revoke</button>}</div>)}</div>}</div>
  </>}
  <div className="text-[10px] leading-5 text-slate-600">API keys are generated server-side, displayed once, stored as SHA-256 hashes, and restricted to event ingestion. Never put a secret key in browser code or source control.</div>
 </section>;
}
