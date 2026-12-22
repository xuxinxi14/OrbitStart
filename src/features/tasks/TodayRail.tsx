import {useState} from "react";
import {ArrowRight, Check, CornerDownLeft, Plus, ListChecks} from "lucide-react";
import type {LocalTask} from "../../types";
import {saveLocalTask} from "../../lib/native";

type Props = {
  tasks: LocalTask[] | null;
  workspace?: {id:string; name:string};
  workspaces: {id:string; name:string}[];
  open: (id?:string,query?:string,taskId?:string)=>void;
  reload: ()=>void;
  failure: string;
};

export default function TodayRail({tasks,workspace,workspaces,open,reload,failure}:Props) {
  const [text,setText] = useState("");
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [scope,setScope] = useState<string>();
  const current = scope === undefined ? workspace : workspaces.find(w=>w.id===scope);
  const relevant = tasks?.filter(t=>!current || t.workspaceId===current.id) ?? [];
  const pending = relevant.filter(t=>!t.completed);
  let pin = "";
  try { if (current) pin=localStorage.getItem("orbitstart.workspace.next.v1."+current.id) ?? ""; } catch { /* optional */ }
  pending.sort((a,b)=>Number(b.id===pin)-Number(a.id===pin) || (a.dueDate||"9999").localeCompare(b.dueDate||"9999"));
  async function commit(task:LocalTask,adding=false) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await saveLocalTask(task);
      if (adding) setText("");
      reload();
    } catch(e) {setError(String(e));}
    finally {setSaving(false);}
  }
  return <section className="today-rail" aria-label="工作台待办">
    <div className="rail-top">
      <button onClick={()=>open(current?.id)} title="查看任务和专注计时"><ListChecks size={18}/>待办 <b>{pending.length}</b><ArrowRight size={14}/></button>
      {!!workspaces.length && <select aria-label="待办范围与新任务归属" title="筛选待办，新任务也会添加到这里"
        disabled={saving || !!text.trim()} value={current?.id ?? ""} onChange={e=>setScope(e.target.value)}>
        <option value="">全部任务</option>
        {workspaces.map(ws=><option key={ws.id} value={ws.id}>{ws.name}</option>)}
      </select>}
    </div>

    {(error || failure) && <p role="alert">{error||failure}</p>}
    {!failure && tasks && !pending.length && <div className="rail-empty">{relevant.length ? "已全部完成" : "写下今天要完成的第一件事"}</div>}
    {pending.slice(0,3).map(t=><div className="rail-task" key={t.id}>
      <button aria-label={"完成 "+t.title} disabled={saving} onClick={()=>void commit({...t,completed:true})}><Check size={12}/></button>
      <button onClick={()=>open(workspaces.find(ws=>ws.id===t.workspaceId)?.id,t.title,t.id)} title={t.title}>{!current && t.workspaceId && <small>{workspaces.find(ws=>ws.id===t.workspaceId)?.name ?? "工作区"}</small>}{t.id===pin && <small>继续</small>}{t.title}</button>
    </div>)}
    <form onSubmit={e=>{e.preventDefault(); if(text.trim())void commit({id:crypto.randomUUID(),title:text.trim(),workspaceId:current?.id??null,completed:false,createdAt:Date.now(),revision:0,details:null,remindAt:null,dueDate:null},true)}}>
      <Plus size={15}/><input aria-label="快速添加待办" disabled={saving} maxLength={240} value={text} placeholder={current?"添加到「"+current.name+"」":workspaces.length?"添加不关联工作区的待办":"快速添加待办"} onChange={e=>setText(e.target.value)}/>
      <button disabled={!text.trim()||saving} aria-label="保存待办"><CornerDownLeft size={14}/></button>
    </form>
  </section>;
}
