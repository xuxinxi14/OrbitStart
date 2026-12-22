import { invoke, isTauri } from "@tauri-apps/api/core";
import type { OrbitItem } from "../../types";
import type { Workspace, WorkspaceStep } from "./types";

export interface StepReport {
  step: WorkspaceStep;
  issues: string[];
  notes: string[];
}
interface Check {
  kind: "folder" | "file" | "any";
  path: string;
  itemId?: string;
}
interface Finding { path: string; problem: string | null; skipped: boolean }

function validUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch { return false; }
}

function checkCondition(report: StepReport) {
  const { step, issues, notes } = report;
  const condition = step.waitCondition;
  if (!condition) {
    if (step.type === "wait" && !step.delayMs) issues.push("没有配置等待条件");
    return;
  }
  const value = String(condition.value ?? "").trim();
  if (condition.timeoutMs != null && (!Number.isFinite(condition.timeoutMs) || condition.timeoutMs <= 0)) {
    issues.push("等待超时应大于零");
  }
  if (!value) { issues.push("等待条件缺少参数"); return; }
  switch (condition.type) {
    case "time":
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) issues.push("等待时长应为非负整数毫秒");
      else notes.push(`等待 ${Number(value) / 1000} 秒`);
      break;
    case "url":
      if (!validUrl(value)) issues.push("等待网址需要 HTTP 或 HTTPS 地址");
      else notes.push("启动时检查网址是否可访问");
      break;
    case "port": {
      const match = /^(?:(?:\[[\da-f:]+\]|[^:\s/]+):)?(\d+)$/i.exec(value);
      if (!match || +match[1] < 1 || +match[1] > 65535) issues.push("端口应为 1 至 65535，可填写主机和端口");
      else notes.push("启动时检查端口");
      break;
    }
    case "path": notes.push("启动时等待路径出现"); break;
    case "process":
    case "process_start":
    case "process_stop":
      notes.push(condition.type === "process_stop" ? "启动时等待进程退出" : "启动时等待进程运行");
      break;
    default: issues.push("未知的等待条件");
  }
}

export async function inspectWorkspace(workspace: Workspace, steps: WorkspaceStep[], items: OrbitItem[], network: boolean) {
  const active = steps.filter(s => s.workspaceId === workspace.id && s.enabled).sort((a, b) => a.order - b.order);
  const catalog = new Map(items.map(item => [item.id, item]));
  const reports: StepReport[] = active.map(step => ({ step, issues: [], notes: [] }));
  const probes: Check[] = [];
  const refs: { report: StepReport; name: string; index: number }[] = [];
  const probeIndex = new Map<string, number>();
  const done = new Set<string>();
  for (const report of reports) {
    const { step, issues, notes } = report;
    const check = (name: string, kind: Check["kind"], path: string, itemId?: string) => {
      const key = JSON.stringify([kind, path, itemId]);
      if (!probeIndex.has(key)) {
        probeIndex.set(key, probes.length);
        probes.push({ kind, path, itemId });
      }
      refs.push({ report, name, index: probeIndex.get(key)! });
    };
    if (!step.id || done.has(step.id)) issues.push("步骤标识缺失或重复");
    for (const id of step.dependsOn ?? []) {
      if (done.has(id)) continue;
      const dependency = active.find(s => s.id === id);
      issues.push(dependency ? `依赖的「${dependency.title || "未命名步骤"}」需排在本步骤之前` : "依赖步骤已删除或未启用");
    }
    done.add(step.id);
    if (step.delayMs != null && (!Number.isFinite(step.delayMs) || step.delayMs < 0)) issues.push("启动延迟应为非负数");
    checkCondition(report);
    if (step.type === "script") {
      const script = step.scriptConfig;
      if (script?.useFile) {
        if (script.filePath?.trim()) check("脚本文件", "file", script.filePath);
        else issues.push("未选择脚本文件");
      } else if (!script?.content?.trim()) issues.push("脚本内容为空");
      else notes.push("包含内联脚本，未执行");
      continue;
    }
    if (step.workingDirectory?.trim()) check("工作目录", "folder", step.workingDirectory);
    const item = step.itemId ? catalog.get(step.itemId) : undefined;
    const override = !!(step.arguments || step.workingDirectory);
    if (step.itemId && !item) {
      if (!override) { issues.push("关联资源已不存在，请重新选择"); continue; }
      notes.push("关联资源已不存在，启动时使用步骤中的目标");
    }
    const linked = override ? undefined : item;
    const path = (linked?.target ?? step.target ?? "").trim();
    const kind = linked?.kind ?? step.type;
    if (step.type === "wait" && !path && !step.itemId) continue;
    if (!path) { issues.push("未配置启动目标"); continue; }
    if (kind === "action_chain") notes.push("组合动作仅检查资源引用，未展开执行");
    else if (kind === "website" || /^https?:/i.test(path)) {
      if (!validUrl(path)) issues.push("网址格式无效");
      else notes.push("网址格式有效，未访问网站");
    } else {
      const expected = kind === "folder" ? "folder" : kind === "app" || kind === "file" || kind === "script" ? "file" : "any";
      check("启动目标", expected, linked ? "" : path, linked?.id);
    }
  }
  if (!probes.length) return reports;
  if (!isTauri()) {
    for (const { report, name } of refs) report.notes.push(name + "需在 Windows 客户端检查");
    return reports;
  }
  const results = await invoke<Finding[]>("workspace_check_paths", { probes, network });
  for (const { report, name, index } of refs) {
    const { problem, skipped, path } = results[index];
    if (problem) (skipped ? report.notes : report.issues).push(name + " · " + problem + (path ? " · " + path : ""));
    else report.notes.push(name + "可用");
  }
  return reports;
}
