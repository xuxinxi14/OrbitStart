import { useEffect, useState } from "react";
import { AlertCircle, Check, Pencil, X } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { MotionDialog } from "../../motion";
import type { OrbitItem } from "../../types";
import type { Workspace, WorkspaceStep } from "./types";
import { inspectWorkspace, type StepReport } from "./preflight";

interface Props {
  workspace: Workspace;
  steps: WorkspaceStep[];
  items: OrbitItem[];
  onClose: () => void;
  onEdit: (id?: string) => void;
  onLaunch: () => void;
}

export function WorkspaceCheck({ workspace, steps, items, onClose, onEdit, onLaunch }: Props) {
  const [reports, setReports] = useState<StepReport[]>();
  const [error, setError] = useState("");
  const [network, setNetwork] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setReports(undefined);
    setError("");
    void inspectWorkspace(workspace, steps, items, network)
      .then(result => { if (!cancelled) setReports(result); })
      .catch(e => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [workspace, steps, items, network, revision]);

  const problems = reports?.filter(r => r.issues.length).length ?? 0;
  return <MotionDialog open backdropClassName="resource-selector-overlay" className="modal-panel dialog-panel workspace-check"
    ariaLabel="工作区预检" onBackdropClick={onClose}>
    <div className="modal-head">
      <div>
        <p className="eyebrow">工作区预检</p>
        <h2>{workspace.name}</h2>
      </div>
      <button type="button" aria-label="关闭预检" className="icon-action" onClick={onClose}><X size={18}/></button>
    </div>
    <div className="dialog-body">
      <p>按启动顺序检查已启用的步骤。预检不会打开应用、执行脚本或访问网址。</p>
      {isTauri() && <label><input type="checkbox" checked={network} onChange={e => setNetwork(e.target.checked)}/>同时检查共享路径（可能需要连接文件服务器）</label>}
      <p role="status">{error || (!reports ? "正在检查…" : reports.length ?
        `${reports.length} 个步骤 · ${problems ? problems + " 个步骤需调整" : "已检查的项目未发现错误"}` : "此工作区没有启用的步骤")}</p>
      {reports?.map(({ step, issues, notes }, i) =>
        <div className="workspace-check-row" key={i}>
          {issues.length ? <AlertCircle size={16} className="text-danger"/> : <Check size={16}/>}
          <div>
            <strong>{i + 1}. {step.title || "未命名步骤"}</strong>
            {issues.map((issue, index) => <p className="text-danger" key={index}>{issue}</p>)}
            {!!notes.length && <small>{notes.join(" · ")}</small>}
          </div>
          <button type="button" className="secondary-action compact-action" onClick={() => onEdit(step.id)}>
            <Pencil size={13}/> 编辑步骤
          </button>
        </div>)}
    </div>
    <div className="modal-actions">
      <button type="button" className="secondary-action" onClick={() => setRevision(n => n + 1)}>重新检查</button>
      <button type="button" className="secondary-action" onClick={() => onEdit()}>编辑工作区</button>
      <button type="button" className="primary-action" disabled={!workspace.enabled || !reports?.length} onClick={onLaunch}>
        {problems ? "仍然启动" : "启动工作区"}
      </button>
    </div>
  </MotionDialog>;
}
