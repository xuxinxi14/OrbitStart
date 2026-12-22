import { Eye, EyeOff, Search, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { buildImportFilterReasons } from "./model";
import type { OrbitItemInput } from "../../types";

export type ImportPreviewState = {
  kind: "shortcuts" | "bookmarks";
  items: OrbitItemInput[];
  selectedIndices: Set<number>;
  searchQuery: string;
  visibleCount: number;
  onClose?: () => void;
};

type ImportPreviewDialogProps = {
  preview: ImportPreviewState;
  busy: boolean;
  pageSize: number;
  onPreviewChange: (preview: ImportPreviewState) => void;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  renderItemIcon: (name: string, size: number) => ReactNode;
};

export function ImportPreviewDialog({
  preview,
  busy,
  pageSize,
  onPreviewChange,
  onClose,
  onConfirm,
  renderItemIcon
}: ImportPreviewDialogProps) {
  const { kind, items, selectedIndices, searchQuery, visibleCount } = preview;
  const [showFiltered, setShowFiltered] = useState(kind !== "shortcuts");

  useEffect(() => {
    setShowFiltered(kind !== "shortcuts");
  }, [kind, items]);

  const filterReasons = useMemo(() => buildImportFilterReasons(kind, items), [kind, items]);
  const filteredTotalCount = filterReasons.size;
  const recommendedTotalCount = items.length - filteredTotalCount;

  const { displayedItemsWithOriginalIndex, hiddenMatchingCount } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const displayed: Array<{ item: OrbitItemInput; index: number }> = [];
    let hiddenMatches = 0;

    items.forEach((item, index) => {
      const matchesQuery = (
        !query
        || item.title.toLowerCase().includes(query)
        || item.subtitle.toLowerCase().includes(query)
        || item.target.toLowerCase().includes(query)
        || item.aliases.some((alias) => alias.toLowerCase().includes(query))
      );
      if (!matchesQuery) return;
      if (!showFiltered && filterReasons.has(index)) {
        hiddenMatches += 1;
        return;
      }
      displayed.push({ item, index });
    });

    return {
      displayedItemsWithOriginalIndex: displayed,
      hiddenMatchingCount: hiddenMatches
    };
  }, [items, searchQuery, showFiltered, filterReasons]);

  const visibleItemsWithOriginalIndex = useMemo(
    () => displayedItemsWithOriginalIndex.slice(0, visibleCount),
    [displayedItemsWithOriginalIndex, visibleCount]
  );
  const label = kind === "shortcuts" ? "本地程序" : "浏览器书签";

  const updateSelection = (mutate: (selection: Set<number>) => void) => {
    const nextSelected = new Set(selectedIndices);
    mutate(nextSelected);
    onPreviewChange({ ...preview, selectedIndices: nextSelected });
  };

  return (
    <section
      className="palette-backdrop centered-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`批量导入过滤：${label}`}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <div className="modal-panel import-preview-panel">
        <div className="modal-head">
          <div>
            <p className="eyebrow">Batch Import</p>
            <h2>批量导入过滤：{label}</h2>
          </div>
          <button type="button" className="icon-action" onClick={onClose} disabled={busy} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="import-preview-body">
          <div className="import-search-bar">
            <Search size={16} />
            <input
              type="text"
              placeholder="搜索扫描出的项目名称或路径..."
              value={searchQuery}
              onChange={(event) => onPreviewChange({
                ...preview,
                searchQuery: event.target.value,
                visibleCount: pageSize
              })}
            />
            {searchQuery && (
              <button
                type="button"
                className="search-clear-button"
                aria-label="清空筛选"
                onClick={() => onPreviewChange({ ...preview, searchQuery: "", visibleCount: pageSize })}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="import-toolbar">
            <span>
              已选中 <strong>{selectedIndices.size}</strong> / {showFiltered ? items.length : recommendedTotalCount} 项
              {filteredTotalCount > 0 && !showFiltered ? `（已自动过滤 ${filteredTotalCount} 项内置/辅助组件）` : ""}
              {searchQuery.trim() ? ` · 匹配 ${displayedItemsWithOriginalIndex.length} 项` : ""}
            </span>
            <div className="toolbar-actions">
              {filteredTotalCount > 0 && (
                <button
                  type="button"
                  className={`toolbar-btn ${showFiltered ? "is-active" : ""}`}
                  onClick={() => {
                    setShowFiltered((prev) => !prev);
                    onPreviewChange({ ...preview, visibleCount: pageSize });
                  }}
                  disabled={busy}
                >
                  {showFiltered ? <EyeOff size={13} /> : <Eye size={13} />}
                  {showFiltered ? `隐藏已过滤 (${filteredTotalCount})` : `显示已过滤 (${filteredTotalCount})`}
                </button>
              )}
              <button type="button" className="toolbar-btn" onClick={() => updateSelection((selection) => {
                displayedItemsWithOriginalIndex.forEach(({ index }) => selection.add(index));
              })} disabled={busy}>
                全选当前
              </button>
              <button type="button" className="toolbar-btn" onClick={() => updateSelection((selection) => {
                displayedItemsWithOriginalIndex.forEach(({ index }) => {
                  if (selection.has(index)) {
                    selection.delete(index);
                  } else {
                    selection.add(index);
                  }
                });
              })} disabled={busy}>
                反选当前
              </button>
              <button type="button" className="toolbar-btn" onClick={() => onPreviewChange({ ...preview, selectedIndices: new Set() })} disabled={busy}>
                清空选择
              </button>
            </div>
          </div>

          <div className="import-preview-list">
            {displayedItemsWithOriginalIndex.length === 0 ? (
              <div className="empty-preview">
                {hiddenMatchingCount > 0 ? (
                  <button
                    type="button"
                    className="import-load-more"
                    onClick={() => {
                      setShowFiltered(true);
                      onPreviewChange({ ...preview, visibleCount: pageSize });
                    }}
                  >
                    未匹配常用应用，但有 {hiddenMatchingCount} 项已自动过滤的系统内置/辅助组件匹配，点击展开查看
                  </button>
                ) : (
                  "没有找到匹配的项目"
                )}
              </div>
            ) : (
              <>
                {visibleItemsWithOriginalIndex.map(({ item, index }) => {
                  const filterReason = filterReasons.get(index);
                  const isUninstall = filterReason?.code === "uninstall";
                  const isFiltered = Boolean(filterReason);
                  const isChecked = selectedIndices.has(index);
                  return (
                    <div
                      key={index}
                      className={`import-preview-item ${isFiltered ? "is-filtered" : ""} ${isUninstall ? "is-uninstall" : ""} ${isChecked ? "is-checked" : ""}`}
                      onClick={() => updateSelection((selection) => {
                        if (selection.has(index)) {
                          selection.delete(index);
                        } else {
                          selection.add(index);
                        }
                      })}
                    >
                      <input type="checkbox" checked={isChecked} onChange={() => undefined} />
                      <div className="item-icon-wrapper" style={{ color: item.accent }}>
                        {renderItemIcon(item.icon, 18)}
                      </div>
                      <div className="item-info">
                        <div className="item-title">
                          {item.title}
                          {filterReason && <span className="filter-tag">{filterReason.label}</span>}
                        </div>
                        <div className="item-subtitle" title={item.subtitle}>
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {visibleItemsWithOriginalIndex.length < displayedItemsWithOriginalIndex.length && (
                  <button
                    type="button"
                    className="import-load-more"
                    onClick={() => onPreviewChange({ ...preview, visibleCount: visibleCount + pageSize })}
                  >
                    继续显示（{visibleItemsWithOriginalIndex.length} / {displayedItemsWithOriginalIndex.length}）
                  </button>
                )}
                {!showFiltered && hiddenMatchingCount > 0 && searchQuery.trim() && (
                  <button
                    type="button"
                    className="import-load-more"
                    onClick={() => {
                      setShowFiltered(true);
                      onPreviewChange({ ...preview, visibleCount: pageSize });
                    }}
                  >
                    另有 {hiddenMatchingCount} 项已自动过滤的系统内置/辅助组件匹配当前搜索，点击展开查看
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="secondary-action" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="primary-action" onClick={() => void onConfirm()} disabled={busy || selectedIndices.size === 0}>
            {busy ? "导入中…" : `确认导入 (${selectedIndices.size})`}
          </button>
        </div>
      </div>
    </section>
  );
}
