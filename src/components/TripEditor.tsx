import { Eye, EyeOff, Loader2, Pin, Save, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { renderMarkdown } from "../lib/markdown";
import { tripCategoryLabels, tripTemplates } from "../lib/tripTemplates";
import { MotionDialog, MotionTooltip } from "../motion";
import type { OrbitItem, Trip, TripCategory, TripStatus, TripUpdateInput } from "../types";

interface TripEditorProps {
  open: boolean;
  item: OrbitItem;
  trip?: Trip | null;
  onSave: (input: TripUpdateInput) => void | Promise<void>;
  onCancel: () => void;
}

const statusLabels: Record<TripStatus, string> = {
  todo: "待处理",
  "in-progress": "进行中",
  done: "已完成",
  "needs-update": "需更新"
};

export function TripEditor({ open, item, trip, onSave, onCancel }: TripEditorProps) {
  const [title, setTitle] = useState(trip?.title ?? "");
  const [content, setContent] = useState(trip?.content ?? "");
  const [category, setCategory] = useState<TripCategory>(trip?.category ?? "note");
  const [status, setStatus] = useState<TripStatus>((trip?.status as TripStatus | null) ?? "todo");
  const [tags, setTags] = useState((trip?.tags ?? []).join(", "));
  const [pinned, setPinned] = useState(Boolean(trip?.pinned));
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const lastTemplateRef = useRef<{ label: string; content: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(trip?.title ?? "");
    setContent(trip?.content ?? "");
    setCategory(trip?.category ?? "note");
    setStatus((trip?.status as TripStatus | null) ?? "todo");
    setTags((trip?.tags ?? []).join(", "));
    setPinned(Boolean(trip?.pinned));
    setPreview(false);
    setSaving(false);
    setActiveTemplateId(null);
    setConfirmDiscard(false);
    setSaveError(null);
    lastTemplateRef.current = null;
  }, [open, trip?.id]);

  const isDirty =
    title !== (trip?.title ?? "") ||
    content !== (trip?.content ?? "") ||
    category !== (trip?.category ?? "note") ||
    tags !== (trip?.tags ?? []).join(", ") ||
    pinned !== Boolean(trip?.pinned);

  const requestClose = (fromBackdrop = false) => {
    if (saving) return;
    if (fromBackdrop && isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    onCancel();
  };

  const applyTemplate = (templateId: string) => {
    const template = tripTemplates.find((candidate) => candidate.id === templateId);
    if (!template) return;
    const prevTemplate = lastTemplateRef.current;
    setCategory(template.category);
    setActiveTemplateId(template.id);
    if (!content.trim() || (prevTemplate && content === prevTemplate.content)) {
      setContent(template.content);
    }
    if (!title.trim() || (prevTemplate && title === prevTemplate.label)) {
      setTitle(template.label);
    }
    lastTemplateRef.current = { label: template.label, content: template.content };
    setConfirmDiscard(false);
  };

  const submit = async () => {
    if (saving) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        title: cleanTitle,
        content,
        category,
        status: category === "status" ? status : null,
        tags: tags.split(/[,，、\n]/).map((tag) => tag.trim()).filter(Boolean),
        pinned
      });
    } catch (error) {
      setSaveError(`保存失败：${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleEditorKeyDown = (event: React.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <MotionDialog
      open={open}
      backdropClassName="palette-backdrop centered-backdrop"
      className="trip-editor"
      onBackdropClick={() => requestClose(true)}
      onEscape={() => requestClose(false)}
      ariaLabel={trip ? "编辑 Tip" : "新建 Tip"}
    >
      <div onKeyDown={handleEditorKeyDown} style={{ display: "contents" }}>
        <header className="trip-editor-head">
          <div>
            <p className="eyebrow">{trip ? "Edit Tip" : "New Tip"}</p>
            <h3>{item.title}</h3>
          </div>
          <MotionTooltip label="关闭" placement="top">
            <button type="button" className="icon-action" aria-label="关闭" onClick={() => requestClose(false)} disabled={saving}>
              <X size={18} />
            </button>
          </MotionTooltip>
        </header>

        {confirmDiscard && (
          <div className="editor-inline-error" role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", margin: 0 }}>
            <span>当前内容尚未保存，确定放弃修改吗？</span>
            <span style={{ display: "inline-flex", gap: "6px" }}>
              <button type="button" className="secondary-action compact-action" onClick={() => setConfirmDiscard(false)}>继续编辑</button>
              <button type="button" className="danger-action compact-action" onClick={onCancel}>放弃修改</button>
            </span>
          </div>
        )}

        {saveError && (
          <div className="editor-inline-error" role="alert" style={{ margin: 0 }}>
            {saveError}
          </div>
        )}

        {!trip && (
          <div className="trip-template-row">
            {tripTemplates.map((template) => (
              <button
                type="button"
                key={template.id}
                className={activeTemplateId === template.id ? "is-active" : ""}
                onClick={() => applyTemplate(template.id)}
              >
                {template.label}
              </button>
            ))}
          </div>
        )}

        <label className="trip-field">
          <span>标题</span>
          <input value={title} maxLength={50} autoFocus onChange={(event) => { setTitle(event.target.value); setConfirmDiscard(false); }} placeholder="如：导出设置" />
        </label>

        <div className="trip-form-grid">
          <label className="trip-field">
            <span>分类</span>
            <select value={category} onChange={(event) => setCategory(event.target.value as TripCategory)}>
              {Object.entries(tripCategoryLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          {category === "status" && (
            <label className="trip-field">
              <span>状态</span>
              <select value={status} onChange={(event) => setStatus(event.target.value as TripStatus)}>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="trip-pin-toggle">
            <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
            <Pin size={15} />
            <span>置顶</span>
          </label>
        </div>

        <div className="trip-editor-toolbar">
          <button type="button" onClick={() => setPreview((current) => !current)}>
            {preview ? <EyeOff size={15} /> : <Eye size={15} />}
            <span>{preview ? "编辑" : "预览"}</span>
          </button>
          <span>{content.length}/4000</span>
        </div>

        {preview ? (
          <div className="trip-markdown" style={{ minHeight: "220px" }} dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
        ) : (
          <textarea value={content} maxLength={4000} rows={12} onChange={(event) => { setContent(event.target.value); setConfirmDiscard(false); }} placeholder="支持 Markdown 子集：标题、列表、表格、代码块。（Ctrl+Enter 快速保存）" />
        )}

        <label className="trip-field">
          <span>标签</span>
          <input value={tags} onChange={(event) => { setTags(event.target.value); setConfirmDiscard(false); }} placeholder="用逗号分隔，如：导出, 参数, 快捷键" />
        </label>

        <footer className="trip-editor-actions">
          <button type="button" className="secondary-action" onClick={() => requestClose(false)} disabled={saving}>取消</button>
          <button type="button" className="primary-action" onClick={() => void submit()} disabled={saving || !title.trim()}>
            {saving ? <Loader2 size={16} className="spin-icon" /> : <Save size={16} />}
            {saving ? "保存中..." : "保存"}
          </button>
        </footer>
      </div>
    </MotionDialog>
  );
}
