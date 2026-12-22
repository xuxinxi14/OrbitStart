import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowRight, FolderInput, FolderOpen, ShieldCheck, X } from "lucide-react";
import {
  formatBytes,
  type DesktopFolderMigrationReport,
  type DesktopMeta,
} from "./types";
import "./quick-migrate.css";

interface DesktopMigrateFolderModalProps {
  desktop: DesktopMeta | null;
  onClose: () => void;
  onMigrated?: (report: DesktopFolderMigrationReport) => void;
  onToast?: (message: string) => void;
}

function splitParentAndName(fullPath: string): { parent: string; name: string } {
  const trimmed = fullPath.replace(/[\\/]+$/, "");
  const sep = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  if (sep <= 2) {
    return { parent: trimmed, name: "OrbitDesktop" };
  }
  return {
    parent: trimmed.slice(0, sep),
    name: trimmed.slice(sep + 1) || "OrbitDesktop",
  };
}

function joinWinPath(parent: string, child: string): string {
  const p = parent.trim().replace(/[\\/]+$/, "");
  const c = child.trim().replace(/^[\\/]+|[\\/]+$/g, "");
  if (!p) return c;
  if (!c) return p;
  return `${p}\\${c}`;
}

export function DesktopMigrateFolderModal({
  desktop,
  onClose,
  onMigrated,
  onToast,
}: DesktopMigrateFolderModalProps) {
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [customFullPath, setCustomFullPath] = useState("");
  const [useDirectPath, setUseDirectPath] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!desktop) return;
    const { name } = splitParentAndName(desktop.folder);
    setParentDir("");
    setFolderName(name);
    setCustomFullPath("");
    setUseDirectPath(false);
    setError("");
    setBusy(false);
  }, [desktop?.id, desktop?.folder]);

  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [desktop, busy, onClose]);

  if (!desktop) return null;

  const targetPath = useDirectPath
    ? customFullPath.trim()
    : parentDir.trim()
    ? joinWinPath(parentDir, folderName)
    : "";

  async function pickParent() {
    setError("");
    try {
      const picked = await invoke<string | null>("d0_pick_folder_dialog", {
        title: `选择「${desktop!.name}」迁移后的目标父目录`,
      });
      if (picked) {
        setParentDir(picked);
        setCustomFullPath(joinWinPath(picked, folderName));
      }
    } catch (e) {
      setError(`打开目录选择器失败：${String(e)}`);
    }
  }

  async function pickDirectFolder() {
    setError("");
    try {
      const picked = await invoke<string | null>("d0_pick_folder_dialog", {
        title: `选择「${desktop!.name}」的新空目录`,
      });
      if (picked) {
        setCustomFullPath(picked);
      }
    } catch (e) {
      setError(`打开目录选择器失败：${String(e)}`);
    }
  }

  async function confirmMigrate() {
    if (!desktop || !targetPath || busy) return;
    setBusy(true);
    setError("");
    try {
      const report = await invoke<DesktopFolderMigrationReport>("d0_migrate_desktop_folder", {
        desktopId: desktop.id,
        newFolder: targetPath,
      });
      const sizeNote = report.totalBytes > 0 ? `，共 ${formatBytes(report.totalBytes)}` : "";
      const msg =
        report.warning ??
        `已将「${report.desktop.name}」及 ${report.movedEntries} 项资源${sizeNote}迁移至 ${report.newFolder}`;
      onToast?.(msg);
      onMigrated?.(report);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="d0-qm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="迁移桌面位置"
      onPointerDown={e => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onContextMenu={e => e.stopPropagation()}
    >
      <div
        className="d0-qm-window"
        style={{ width: "min(620px, 94vw)", height: "auto", maxHeight: "88vh" }}
        onPointerDown={e => e.stopPropagation()}
      >
        <header className="d0-qm-header">
          <div className="d0-qm-title">
            <strong>
              <FolderInput size={17} color="#38bdf8" />
              桌面迁移 · {desktop.name}
            </strong>
            <small>
              更改当前桌面的磁盘存储位置并自动带走全部资源（共 {desktop.itemCount} 项）
            </small>
          </div>
          <button type="button" className="d0-qm-btn" disabled={busy} onClick={onClose}>
            <X size={14} />
          </button>
        </header>

        <div
          style={{
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
            overflowY: "auto",
          }}
        >
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 11,
              background: "rgba(16, 185, 129, 0.12)",
              border: "1px solid rgba(52, 211, 153, 0.28)",
              color: "#a7f3d0",
              fontSize: 12,
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              lineHeight: 1.55,
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>无感迁移保证：</strong>
              只移动桌面目录位置并带走其中的全部文件与子文件夹；桌面的名称、顺序、每个图标的位置坐标、独立壁纸及
              Orbit Dock 配置均保持不变。
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, color: "#94a3b8" }}>当前桌面位置（原目录）</span>
            <div
              style={{
                padding: "8px 10px",
                borderRadius: 9,
                background: "rgba(2, 6, 23, 0.55)",
                border: "1px solid rgba(148, 163, 184, 0.18)",
                fontFamily: 'Consolas, "Cascadia Mono", monospace',
                fontSize: 12,
                color: "#cbd5e1",
                wordBreak: "break-all",
              }}
            >
              {desktop.folder}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 12, color: "#94a3b8" }}>选择目标位置方式</span>
            <div className="d0-qm-seg">
              <button
                type="button"
                className={!useDirectPath ? "active" : ""}
                disabled={busy}
                onClick={() => setUseDirectPath(false)}
              >
                选父目录 + 文件夹名（推荐）
              </button>
              <button
                type="button"
                className={useDirectPath ? "active" : ""}
                disabled={busy}
                onClick={() => setUseDirectPath(true)}
              >
                直接指定完整路径
              </button>
            </div>
          </div>

          {!useDirectPath ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  className="d0-qm-select"
                  style={{ flex: 1 }}
                  placeholder="请选择迁移后的目标父目录（如 D:\MyDesktops）"
                  value={parentDir}
                  disabled={busy}
                  onChange={e => setParentDir(e.target.value)}
                />
                <button
                  type="button"
                  className="d0-qm-btn primary"
                  disabled={busy}
                  onClick={() => void pickParent()}
                >
                  <FolderOpen size={13} />
                  浏览目录…
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 12, color: "#94a3b8", whiteSpace: "nowrap" }}>
                  新文件夹名：
                </span>
                <input
                  type="text"
                  className="d0-qm-select"
                  style={{ flex: 1 }}
                  placeholder="默认沿用原文件夹名称"
                  value={folderName}
                  disabled={busy}
                  onChange={e => setFolderName(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                className="d0-qm-select"
                style={{ flex: 1 }}
                placeholder="输入或选择新的完整目标目录（不存在的新目录或空目录）"
                value={customFullPath}
                disabled={busy}
                onChange={e => setCustomFullPath(e.target.value)}
              />
              <button
                type="button"
                className="d0-qm-btn primary"
                disabled={busy}
                onClick={() => void pickDirectFolder()}
              >
                <FolderOpen size={13} />
                浏览…
              </button>
            </div>
          )}

          {targetPath && (
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 10,
                background: "rgba(14, 116, 144, 0.16)",
                border: "1px solid rgba(56, 189, 248, 0.34)",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <span style={{ fontSize: 11.5, color: "#7dd3fc", display: "inline-flex", alignItems: "center", gap: 5 }}>
                <ArrowRight size={13} />
                迁移后的新目录路径
              </span>
              <span
                style={{
                  fontFamily: 'Consolas, "Cascadia Mono", monospace',
                  fontSize: 12,
                  color: "#f8fafc",
                  wordBreak: "break-all",
                }}
              >
                {targetPath}
              </span>
            </div>
          )}

          {error && (
            <div
              style={{
                padding: "8px 11px",
                borderRadius: 9,
                background: "rgba(127, 29, 29, 0.34)",
                border: "1px solid rgba(248, 113, 113, 0.4)",
                color: "#fecaca",
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <button type="button" className="d0-qm-btn" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="d0-qm-btn primary"
              disabled={busy || !targetPath || desktop.offline}
              onClick={() => void confirmMigrate()}
            >
              {busy ? "正在迁移文件，请稍候…" : "确认迁移桌面与资源"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
