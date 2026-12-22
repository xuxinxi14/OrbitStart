import { useMemo, useState, type MouseEvent } from "react";
import { PageNav, pageStart } from "../../features/catalog/PageNav";
import { Briefcase, Edit3, FileText, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { MotionTooltip } from "../../motion";
import type { Workspace } from "./types";
import type { WorkspaceCounts } from "./repository";
import { getWorkspaceIcon } from "./workspaceIcons";

interface WorkspaceListViewProps {
  onOpenTasks: (workspaceId: string) => void;
  onCheck: (workspace: Workspace) => void;
  workspaces: Workspace[];
  counts: ReadonlyMap<string, WorkspaceCounts>;
  loading: boolean;
  launchingId: string | null;
  onCreateWorkspace: () => void;
  onOpenLogs: () => void;
  onLaunch: (workspace: Workspace) => void;
  onEdit: (workspace: Workspace) => void;
  onDelete: (workspaceId: string) => void;
  onContextMenu: (event: MouseEvent<HTMLDivElement>, workspace: Workspace) => void;
}

export function WorkspaceListView({
  onOpenTasks,
  onCheck,
  workspaces,
  counts,
  loading,
  launchingId,
  onCreateWorkspace,
  onOpenLogs,
  onLaunch,
  onEdit,
  onDelete,
  onContextMenu
}: WorkspaceListViewProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("original");
  const [offset, setOffset] = useState(0);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = workspaces.filter(w => {
      if (filter === "enabled" && !w.enabled) return false;
      if (filter === "disabled" && w.enabled) return false;
      if (filter === "issues" && !counts.get(w.id)?.issues) return false;
      if (filter === "empty" && counts.get(w.id)?.enabled) return false;
      return !q || [w.name, w.description, w.hotkey].some(value => value?.toLowerCase().includes(q));
    });
    if (sort === "recent") list.sort((a,b) => (Date.parse(b.lastLaunchedAt ?? "") || 0) - (Date.parse(a.lastLaunchedAt ?? "") || 0));
    if (sort === "frequent") list.sort((a,b) => (b.launchCount ?? 0) - (a.launchCount ?? 0));
    if (sort === "name") list.sort((a,b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
    return list;
  }, [query, filter, sort, workspaces, counts]);
  const size = 36;
  const start = pageStart(offset, size, matches.length);
  return (
    <div className="workspaces-list-view">
      <div className="view-actions workspace-list-tools">
        {workspaces.length > 0 && <>
          <input type="search" aria-label="搜索工作区" placeholder="名称、描述或快捷键" value={query}
            onChange={e => { setQuery(e.target.value); setOffset(0); }}/>
          <select aria-label="工作区状态" value={filter} onChange={e => { setFilter(e.target.value); setOffset(0); }}>
            <option value="all">全部状态</option>
            <option value="enabled">已启用</option>
            <option value="disabled">已停用</option>
            <option value="issues">引用或依赖待核对</option>
            <option value="empty">无启用步骤</option>
          </select>
          <select aria-label="工作区排序" value={sort} onChange={e => { setSort(e.target.value); setOffset(0); }}>
            <option value="original">默认顺序</option>
            <option value="recent">最近启动</option>
            <option value="frequent">启动次数</option>
            <option value="name">名称排序</option>
          </select>
          <span aria-live="polite">{matches.length} / {workspaces.length}</span>
        </>}
        <button className="primary-action" onClick={onCreateWorkspace} disabled={loading}>
          <Plus size={18} /> 新建工作区
        </button>
        <button className="secondary-action" onClick={onOpenLogs}>
          <FileText size={16} /> 历史日志
        </button>
      </div>
      <PageNav label="工作区" start={start} size={size} total={matches.length} change={setOffset}/>

      {loading ? <p role="status">正在读取工作区…</p> : workspaces.length === 0 ? (
        <div className="empty-workspaces glass-panel">
          <Briefcase size={48} className="text-muted" />
          <h3>暂无工作区</h3>
          <p>工作区可以将多个应用、网址、文件夹等组合在一起，并在您需要的时候一键按顺序批量启动。</p>
          <button className="primary-action compact-action" onClick={onCreateWorkspace}>
            立即创建
          </button>
        </div>
      ) : matches.length === 0 ? (
        <div className="empty-workspaces">
          <p>没有匹配的工作区</p>
          <button className="secondary-action compact-action" onClick={() => {
            setQuery(""); setFilter("all"); setOffset(0);
          }}>清除筛选</button>
        </div>
      ) : (
        <div className="workspaces-grid">
          {matches.slice(start, start + size).map((workspace) => {
            const stats = counts.get(workspace.id);
            const isLaunching = launchingId === workspace.id;

            return (
              <div
                key={workspace.id}
                className="workspace-card glass-panel"
                style={{ borderTop: `4px solid ${workspace.color || "#E0533C"}` }}
                onContextMenu={(event) => onContextMenu(event, workspace)}
              >
                <div className="card-top">
                  <div
                    className="ws-icon-circle"
                    style={{ backgroundColor: `color-mix(in srgb, ${workspace.color || "#5cc8ff"} 16%, transparent)` }}
                  >
                    {getWorkspaceIcon(workspace.icon || "Briefcase", workspace.color, 24)}
                  </div>
                  <div className="ws-meta">
                    <h4>{workspace.name}</h4>
                    <p>{workspace.description || "无描述"}</p>
                  </div>
                </div>

                <div className="card-middle">
                  <div className="stat-badge">
                    <span className="stat-label">步骤数量:</span>
                    <span className="stat-val">{stats?.enabled ?? 0} / {stats?.total ?? 0}</span>
                  </div>
                  <div className="stat-badge">
                    <span className="stat-label">启动次数:</span>
                    <span className="stat-val">{workspace.launchCount || 0}</span>
                  </div>
                  {workspace.hotkey && (
                    <div className="stat-badge">
                      <span className="stat-label">快捷键:</span>
                      <span className="stat-val">{workspace.hotkey}</span>
                    </div>
                  )}
                  {workspace.lastLaunchedAt && (
                    <div className="stat-badge full-width">
                      <span className="stat-label">上次启动:</span>
                      <span className="stat-val">{new Date(workspace.lastLaunchedAt).toLocaleString("zh-CN", { hour12: false })}</span>
                    </div>
                  )}
                </div>

                <div className="card-bottom">
                  <button
                    className={`primary-action launch-btn ${isLaunching ? "launching" : ""}`}
                    disabled={isLaunching || !workspace.enabled}
                    onClick={() => onLaunch(workspace)}
                  >
                    {!workspace.enabled ? "已停用" : isLaunching ? (
                      <>
                        <RefreshCw size={16} className="spin-animation" /> 启动中
                      </>
                    ) : (
                      <>
                        <Play size={16} /> 启动
                      </>
                    )}
                  </button>

                  <div className="action-buttons">
                    <button type="button" className="secondary-action compact-action" onClick={() => onCheck(workspace)}
                      title={stats?.issues ? "存在失效的资源引用或步骤依赖，点击查看详情" : "检查启动步骤"}>
                      {stats?.issues ? "预检 · " + stats.issues + " 项待核对" : "预检"}
                    </button>
                    {workspace.enabled && (
                      <button type="button" className="secondary-action compact-action" onClick={() => onOpenTasks(workspace.id)}>
                        任务清单
                      </button>
                    )}
                    <MotionTooltip label="编辑" placement="top">
                      <button className="icon-button" aria-label="编辑" onClick={() => onEdit(workspace)}>
                        <Edit3 size={16} />
                      </button>
                    </MotionTooltip>
                    <MotionTooltip label="删除" placement="top">
                      <button className="icon-button text-danger" aria-label="删除" onClick={() => onDelete(workspace.id)}>
                        <Trash2 size={16} />
                      </button>
                    </MotionTooltip>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
