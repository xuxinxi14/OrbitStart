import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownWideNarrow,
  ArrowLeftRight,
  ArrowUpNarrowWide,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileText,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  Grid2x2,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Link2,
  Monitor,
  Pencil,
  RefreshCw,
  Scissors,
  Send,
  SlidersHorizontal,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_MONITOR_SETTINGS,
  DEFAULT_TODO_SETTINGS,
  ICON_SIZE_ORDER,
  ICON_SIZE_SPECS,
  NATIVE_DESKTOP_ID,
  type DesktopItemView,
  type DesktopMeta,
  type DesktopMonitorSettings,
  type DesktopTodoSettings,
  type LabSettings,
} from "./types";

export type NewEntryKind = "folder" | "txt" | "md" | "rtf" | "html" | "ps1";
export type DesktopSortBy = "name" | "size" | "type" | "modified";

export interface ClipboardFilesInfo {
  paths: string[];
  isCut: boolean;
}

export interface DesktopContextMenuProps {
  x: number;
  y: number;
  canvasX: number;
  canvasY: number;
  item: DesktopItemView | null;
  selectedItems: DesktopItemView[];
  activeDesktop: DesktopMeta | undefined;
  desktops: DesktopMeta[];
  settings: LabSettings;
  isGridMode: boolean;
  directDragOut: boolean;
  sortBy: DesktopSortBy;
  sortAsc: boolean;
  clipboard: ClipboardFilesInfo;
  onClose: () => void;
  onOpenItem: (item: DesktopItemView) => void;
  onOpenWith: (item: DesktopItemView) => void;
  onOpenInTerminal: (path: string) => void;
  onRevealItem: (item: DesktopItemView) => void;
  onShowProperties: (item: DesktopItemView) => void;
  onCutItems: (items: DesktopItemView[]) => void;
  onCopyItems: (items: DesktopItemView[]) => void;
  onCopyItemPaths: (items: DesktopItemView[]) => void;
  onPaste: (canvasX: number, canvasY: number) => void;
  onRenameItem: (item: DesktopItemView) => void;
  onDeleteItems: (items: DesktopItemView[]) => void;
  onNativeDragOut: (items: DesktopItemView[]) => void;
  onMoveItemsToDesktop: (items: DesktopItemView[], targetDesktopId: string) => void;
  onCreateNewEntry: (kind: NewEntryKind, canvasX: number, canvasY: number) => void;
  onSortIcons: (sortBy: DesktopSortBy, ascending: boolean) => void;
  onRefresh: () => void;
  onChangeWallpaper: () => void;
  onOpenQuickMigrate: () => void;
  onMigrateDesktopFolder: () => void;
  onOpenDownloads: () => void;
  onOpenSettings: () => void;
  onCopyDesktopPath: () => void;
  onRevealDesktopFolder: () => void;
  onAlignGrid: () => void;
  onToggleDirectDragOut: () => void;
  onUpdateSetting: (
    patch: Partial<Pick<LabSettings, "layoutMode" | "iconSize" | "autoHideTaskbar" | "autoHideHud" | "orbMode">> & {
      todo?: Partial<DesktopTodoSettings> & { resetPosition?: boolean };
      monitor?: Partial<DesktopMonitorSettings> & { resetPosition?: boolean };
    }
  ) => void;
}

interface SubmenuItemProps {
  id: string;
  activeSub: string | null;
  onOpen: (id: string | null) => void;
  icon: ReactNode;
  label: string;
  children: ReactNode;
}

function SubmenuRow({ id, activeSub, onOpen, icon, label, children }: SubmenuItemProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const open = activeSub === id;
  const [flipLeft, setFlipLeft] = useState(false);
  const [shiftY, setShiftY] = useState(0);

  useLayoutEffect(() => {
    if (!open || !rowRef.current || !subRef.current) return;
    const rowRect = rowRef.current.getBoundingClientRect();
    const subRect = subRef.current.getBoundingClientRect();
    const needLeft = rowRect.right + subRect.width + 10 > window.innerWidth;
    setFlipLeft(needLeft);
    const overflowBottom = rowRect.top + subRect.height + 10 - window.innerHeight;
    setShiftY(overflowBottom > 0 ? -Math.min(overflowBottom, rowRect.top - 8) : 0);
  }, [open]);

  return (
    <div
      ref={rowRef}
      className={"d0-cm-sub-wrap" + (open ? " open" : "")}
      onMouseEnter={() => onOpen(id)}
    >
      <button
        type="button"
        className="d0-cm-row"
        onClick={e => {
          e.stopPropagation();
          onOpen(open ? null : id);
        }}
      >
        <span className="d0-cm-icon">{icon}</span>
        <span className="d0-cm-label">{label}</span>
        <ChevronRight size={13} className="d0-cm-arrow" />
      </button>
      {open && (
        <div
          ref={subRef}
          className={"d0-context-menu d0-context-submenu" + (flipLeft ? " flip-left" : "")}
          style={{ top: shiftY }}
          onPointerDown={e => e.stopPropagation()}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function DesktopContextMenu(props: DesktopContextMenuProps) {
  const {
    x,
    y,
    canvasX,
    canvasY,
    item,
    selectedItems,
    activeDesktop,
    desktops,
    settings,
    isGridMode,
    directDragOut,
    sortBy,
    sortAsc,
    clipboard,
    onClose,
    onOpenItem,
    onOpenWith,
    onOpenInTerminal,
    onRevealItem,
    onShowProperties,
    onCutItems,
    onCopyItems,
    onCopyItemPaths,
    onPaste,
    onRenameItem,
    onDeleteItems,
    onNativeDragOut,
    onMoveItemsToDesktop,
    onCreateNewEntry,
    onSortIcons,
    onRefresh,
    onChangeWallpaper,
    onOpenQuickMigrate,
    onMigrateDesktopFolder,
    onOpenDownloads,
    onOpenSettings,
    onCopyDesktopPath,
    onRevealDesktopFolder,
    onAlignGrid,
    onToggleDirectDragOut,
    onUpdateSetting,
  } = props;

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeSub, setActiveSub] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [x, y, item?.id]);

  useEffect(() => {
    setActiveSub(null);
  }, [x, y, item?.id]);

  const effectiveSelected = item
    ? selectedItems.some(it => it.id === item.id)
      ? selectedItems
      : [item]
    : [];
  const multiCount = effectiveSelected.length;
  const hasRealFiles = effectiveSelected.some(it => !it.isRef);
  const otherDesktops = desktops.filter(d => d.id !== activeDesktop?.id && d.status === "active");
  const canPaste = clipboard.paths.length > 0;
  const todoEnabled = settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled;
  const monitorEnabled = settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled;
  const orbAutoHide = settings.orbMode === "autoHide" || settings.autoHideHud;

  const closeSub = () => setActiveSub(null);

  return (
    <div
      ref={menuRef}
      className="d0-context-menu"
      style={{ left: pos.left, top: pos.top }}
      onPointerDown={e => e.stopPropagation()}
      onContextMenu={e => e.preventDefault()}
    >
      {item ? (
        <>
          <button
            type="button"
            className="d0-cm-row primary"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onOpenItem(item);
            }}
          >
            <span className="d0-cm-icon">
              <ExternalLink size={14} />
            </span>
            <span className="d0-cm-label">打开</span>
            <span className="d0-cm-shortcut">Enter</span>
          </button>

          {!item.isDir && !item.isRef && multiCount === 1 && (
            <button
              type="button"
              className="d0-cm-row"
              onMouseEnter={closeSub}
              onClick={() => {
                onClose();
                onOpenWith(item);
              }}
            >
              <span className="d0-cm-icon">
                <SlidersHorizontal size={14} />
              </span>
              <span className="d0-cm-label">打开方式…</span>
            </button>
          )}

          {item.isDir && multiCount === 1 && (
            <button
              type="button"
              className="d0-cm-row"
              onMouseEnter={closeSub}
              onClick={() => {
                onClose();
                onOpenInTerminal(item.path);
              }}
            >
              <span className="d0-cm-icon">
                <Terminal size={14} />
              </span>
              <span className="d0-cm-label">在终端中打开</span>
            </button>
          )}

          <div className="d0-context-sep" />

          {hasRealFiles && (
            <>
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onCutItems(effectiveSelected);
                }}
              >
                <span className="d0-cm-icon">
                  <Scissors size={14} />
                </span>
                <span className="d0-cm-label">
                  剪切{multiCount > 1 ? ` (${multiCount} 项)` : ""}
                </span>
                <span className="d0-cm-shortcut">Ctrl+X</span>
              </button>
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onCopyItems(effectiveSelected);
                }}
              >
                <span className="d0-cm-icon">
                  <Copy size={14} />
                </span>
                <span className="d0-cm-label">
                  复制{multiCount > 1 ? ` (${multiCount} 项)` : ""}
                </span>
                <span className="d0-cm-shortcut">Ctrl+C</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="d0-cm-row"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onCopyItemPaths(effectiveSelected);
            }}
          >
            <span className="d0-cm-icon">
              <Link2 size={14} />
            </span>
            <span className="d0-cm-label">复制文件地址</span>
            <span className="d0-cm-shortcut">Ctrl+Shift+C</span>
          </button>

          {multiCount === 1 && (
            <button
              type="button"
              className="d0-cm-row"
              onMouseEnter={closeSub}
              onClick={() => {
                onClose();
                onRenameItem(item);
              }}
            >
              <span className="d0-cm-icon">
                <Pencil size={14} />
              </span>
              <span className="d0-cm-label">重命名</span>
              <span className="d0-cm-shortcut">F2</span>
            </button>
          )}

          <SubmenuRow
            id="move-to"
            activeSub={activeSub}
            onOpen={setActiveSub}
            icon={<Send size={14} />}
            label={`移动到其他桌面${multiCount > 1 ? ` (${multiCount})` : ""}`}
          >
            {otherDesktops.map(desk => (
              <button
                key={desk.id}
                type="button"
                className="d0-cm-row"
                onClick={() => {
                  onClose();
                  onMoveItemsToDesktop(effectiveSelected, desk.id);
                }}
              >
                <span className="d0-cm-icon">
                  <Monitor size={14} />
                </span>
                <span className="d0-cm-label">{desk.name}</span>
              </button>
            ))}
            {otherDesktops.length > 0 && <div className="d0-context-sep" />}
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onMoveItemsToDesktop(effectiveSelected, NATIVE_DESKTOP_ID);
              }}
            >
              <span className="d0-cm-icon">
                <FolderInput size={14} />
              </span>
              <span className="d0-cm-label">Windows 原桌面</span>
            </button>
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onOpenQuickMigrate();
              }}
            >
              <span className="d0-cm-icon">
                <ArrowLeftRight size={14} />
              </span>
              <span className="d0-cm-label">打开快速迁移窗口…</span>
            </button>
          </SubmenuRow>

          <button
            type="button"
            className="d0-cm-row danger"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onDeleteItems(effectiveSelected);
            }}
          >
            <span className="d0-cm-icon">
              <Trash2 size={14} />
            </span>
            <span className="d0-cm-label">
              {item.isRef && multiCount === 1
                ? "移除快捷入口"
                : `删除${multiCount > 1 ? ` (${multiCount} 项)` : ""}`}
            </span>
            <span className="d0-cm-shortcut">Delete</span>
          </button>

          <div className="d0-context-sep" />

          <button
            type="button"
            className="d0-cm-row"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onRevealItem(item);
            }}
          >
            <span className="d0-cm-icon">
              <FolderOpen size={14} />
            </span>
            <span className="d0-cm-label">在资源管理器中显示</span>
          </button>

          <button
            type="button"
            className="d0-cm-row"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onNativeDragOut(effectiveSelected);
            }}
          >
            <span className="d0-cm-icon">
              <ArrowLeftRight size={14} />
            </span>
            <span className="d0-cm-label">发起原生拖出（选中项）</span>
          </button>

          {!item.isRef && multiCount === 1 && (
            <>
              <div className="d0-context-sep" />
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onShowProperties(item);
                }}
              >
                <span className="d0-cm-icon">
                  <Info size={14} />
                </span>
                <span className="d0-cm-label">属性</span>
                <span className="d0-cm-shortcut">Alt+Enter</span>
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <SubmenuRow
            id="view"
            activeSub={activeSub}
            onOpen={setActiveSub}
            icon={<LayoutGrid size={14} />}
            label="查看"
          >
            {ICON_SIZE_ORDER.map(size => (
              <button
                key={size}
                type="button"
                className="d0-cm-row"
                onClick={() => {
                  onClose();
                  onUpdateSetting({ iconSize: size });
                }}
              >
                <span className="d0-cm-icon">
                  {settings.iconSize === size ? <Check size={14} className="d0-cm-check" /> : null}
                </span>
                <span className="d0-cm-label">{ICON_SIZE_SPECS[size].label}图标</span>
              </button>
            ))}
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onUpdateSetting({ layoutMode: isGridMode ? "free" : "grid" });
              }}
            >
              <span className="d0-cm-icon">
                {isGridMode ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">将图标与网格对齐</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onAlignGrid();
              }}
            >
              <span className="d0-cm-icon">
                <Grid2x2 size={14} />
              </span>
              <span className="d0-cm-label">按网格自动整理图标</span>
            </button>
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onUpdateSetting({ todo: { enabled: !todoEnabled } });
              }}
            >
              <span className="d0-cm-icon">
                {todoEnabled ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">显示桌面待办清单</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onUpdateSetting({ monitor: { enabled: !monitorEnabled } });
              }}
            >
              <span className="d0-cm-icon">
                {monitorEnabled ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">显示 CPU / 内存 / GPU 监测</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onUpdateSetting({ orbMode: orbAutoHide ? "autoDim" : "autoHide" });
              }}
            >
              <span className="d0-cm-icon">
                {orbAutoHide ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">悬浮球贴边自动隐藏</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onUpdateSetting({ autoHideTaskbar: !settings.autoHideTaskbar });
              }}
            >
              <span className="d0-cm-icon">
                {settings.autoHideTaskbar ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">自动隐藏系统任务栏</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onToggleDirectDragOut();
              }}
            >
              <span className="d0-cm-icon">
                {directDragOut ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">拖动直接拖出到外部软件</span>
            </button>
          </SubmenuRow>

          <SubmenuRow
            id="sort"
            activeSub={activeSub}
            onOpen={setActiveSub}
            icon={sortAsc ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />}
            label="排序方式"
          >
            {(
              [
                ["name", "名称"],
                ["size", "大小"],
                ["type", "项目类型"],
                ["modified", "修改日期"],
              ] as [DesktopSortBy, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="d0-cm-row"
                onClick={() => {
                  onClose();
                  const nextAsc = sortBy === key ? !sortAsc : key === "modified" ? false : true;
                  onSortIcons(key, nextAsc);
                }}
              >
                <span className="d0-cm-icon">
                  {sortBy === key ? <Check size={14} className="d0-cm-check" /> : null}
                </span>
                <span className="d0-cm-label">{label}</span>
              </button>
            ))}
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onSortIcons(sortBy, true);
              }}
            >
              <span className="d0-cm-icon">
                {sortAsc ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">升序</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onSortIcons(sortBy, false);
              }}
            >
              <span className="d0-cm-icon">
                {!sortAsc ? <Check size={14} className="d0-cm-check" /> : null}
              </span>
              <span className="d0-cm-label">降序</span>
            </button>
          </SubmenuRow>

          <button
            type="button"
            className="d0-cm-row"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onRefresh();
            }}
          >
            <span className="d0-cm-icon">
              <RefreshCw size={14} />
            </span>
            <span className="d0-cm-label">刷新</span>
            <span className="d0-cm-shortcut">F5</span>
          </button>

          <div className="d0-context-sep" />

          <button
            type="button"
            className="d0-cm-row"
            disabled={!canPaste}
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onPaste(canvasX, canvasY);
            }}
          >
            <span className="d0-cm-icon">
              <ClipboardPaste size={14} />
            </span>
            <span className="d0-cm-label">
              {canPaste
                ? `粘贴${clipboard.isCut ? "（移动）" : ""} (${clipboard.paths.length} 项)`
                : "粘贴"}
            </span>
            <span className="d0-cm-shortcut">Ctrl+V</span>
          </button>

          <SubmenuRow
            id="new"
            activeSub={activeSub}
            onOpen={setActiveSub}
            icon={<FilePlus2 size={14} />}
            label="新建"
          >
            <button
              type="button"
              className="d0-cm-row primary"
              onClick={() => {
                onClose();
                onCreateNewEntry("folder", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <FolderPlus size={14} />
              </span>
              <span className="d0-cm-label">文件夹</span>
            </button>
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onCreateNewEntry("txt", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <FileText size={14} />
              </span>
              <span className="d0-cm-label">文本文档 (.txt)</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onCreateNewEntry("md", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <FileText size={14} />
              </span>
              <span className="d0-cm-label">Markdown 文档 (.md)</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onCreateNewEntry("rtf", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <FileText size={14} />
              </span>
              <span className="d0-cm-label">RTF 富文本文档 (.rtf)</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onCreateNewEntry("html", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <Globe size={14} />
              </span>
              <span className="d0-cm-label">HTML 网页 (.html)</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onCreateNewEntry("ps1", canvasX, canvasY);
              }}
            >
              <span className="d0-cm-icon">
                <FileCode2 size={14} />
              </span>
              <span className="d0-cm-label">PowerShell 脚本 (.ps1)</span>
            </button>
          </SubmenuRow>

          <div className="d0-context-sep" />

          {activeDesktop && (
            <>
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onOpenInTerminal(activeDesktop.folder);
                }}
              >
                <span className="d0-cm-icon">
                  <Terminal size={14} />
                </span>
                <span className="d0-cm-label">在终端中打开</span>
              </button>
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onRevealDesktopFolder();
                }}
              >
                <span className="d0-cm-icon">
                  <FolderOpen size={14} />
                </span>
                <span className="d0-cm-label">在资源管理器中打开目录</span>
              </button>
              <button
                type="button"
                className="d0-cm-row"
                onMouseEnter={closeSub}
                onClick={() => {
                  onClose();
                  onCopyDesktopPath();
                }}
              >
                <span className="d0-cm-icon">
                  <Copy size={14} />
                </span>
                <span className="d0-cm-label">复制当前桌面路径</span>
              </button>
              <div className="d0-context-sep" />
            </>
          )}

          <button
            type="button"
            className="d0-cm-row"
            onMouseEnter={closeSub}
            onClick={() => {
              onClose();
              onChangeWallpaper();
            }}
          >
            <span className="d0-cm-icon">
              <ImageIcon size={14} />
            </span>
            <span className="d0-cm-label">
              更换「{activeDesktop?.name ?? "当前桌面"}」壁纸…
            </span>
          </button>

          <SubmenuRow
            id="orbit-tools"
            activeSub={activeSub}
            onOpen={setActiveSub}
            icon={<SlidersHorizontal size={14} />}
            label="桌面管理与迁移"
          >
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onOpenQuickMigrate();
              }}
            >
              <span className="d0-cm-icon">
                <ArrowLeftRight size={14} />
              </span>
              <span className="d0-cm-label">快速迁移资源（跨原桌面 / 各桌面）…</span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onMigrateDesktopFolder();
              }}
            >
              <span className="d0-cm-icon">
                <FolderInput size={14} />
              </span>
              <span className="d0-cm-label">
                迁移「{activeDesktop?.name ?? "当前桌面"}」存储位置…
              </span>
            </button>
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onOpenDownloads();
              }}
            >
              <span className="d0-cm-icon">
                <Download size={14} />
              </span>
              <span className="d0-cm-label">从下载目录挑选文件…</span>
            </button>
            <div className="d0-context-sep" />
            <button
              type="button"
              className="d0-cm-row"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              <span className="d0-cm-icon">
                <SlidersHorizontal size={14} />
              </span>
              <span className="d0-cm-label">打开 Orbit Desktop 设置…</span>
            </button>
          </SubmenuRow>
        </>
      )}
    </div>
  );
}
