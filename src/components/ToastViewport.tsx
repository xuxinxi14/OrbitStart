import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMotionPolicy, useMotionTransition } from "../motion";

export type ToastSeverity = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: number;
  message: string;
  severity: ToastSeverity;
  durationMs: number;
}

const ERROR_PATTERN = /失败|错误|出错|无法|无效|不能为空|未找到|异常|拒绝|超时|报错|崩溃|error|failed/i;
const WARNING_PATTERN = /警告|注意|冲突|跳过|未选中|暂不可用|已取消|重复|缺少|权限不足|不存在|已被禁用|已禁用/i;
const INFO_PATTERN = /正在|请稍候|加载中|扫描中|提示|欢迎|浏览器开发环境|路径状态/i;

export function inferToastSeverity(message: string): ToastSeverity {
  const text = message.trim();
  if (!text) return "info";
  if (ERROR_PATTERN.test(text)) return "error";
  if (WARNING_PATTERN.test(text)) return "warning";
  if (INFO_PATTERN.test(text)) return "info";
  return "success";
}

export function defaultToastDuration(severity: ToastSeverity): number {
  switch (severity) {
    case "error":
      return 5600;
    case "warning":
      return 4400;
    case "info":
      return 3400;
    default:
      return 3200;
  }
}

export function renderToastIcon(severity: ToastSeverity, size = 16) {
  switch (severity) {
    case "error":
      return <AlertCircle size={size} aria-hidden="true" />;
    case "warning":
      return <AlertTriangle size={size} aria-hidden="true" />;
    case "info":
      return <Info size={size} aria-hidden="true" />;
    default:
      return <CheckCircle2 size={size} aria-hidden="true" />;
  }
}

function ToastCard({
  item,
  onDismiss
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const { animationsEnabled, transformsEnabled } = useMotionPolicy();
  const enterTransition = useMotionTransition("fast");
  const exitTransition = useMotionTransition("exit");
  const timerRef = useRef<number | null>(null);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(Date.now());

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startTimer = (delay: number) => {
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onDismiss(item.id);
    }, Math.max(200, delay));
  };

  useEffect(() => {
    remainingRef.current = item.durationMs;
    startTimer(item.durationMs);
    return clearTimer;
  }, [item.id, item.durationMs]);

  const handleMouseEnter = () => {
    if (timerRef.current === null) return;
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(800, remainingRef.current - elapsed);
    clearTimer();
  };

  const handleMouseLeave = () => {
    startTimer(remainingRef.current);
  };

  const initial = !animationsEnabled
    ? { opacity: 1 }
    : transformsEnabled
      ? { opacity: 0, y: -10, scale: 0.97 }
      : { opacity: 0 };
  const animate = !animationsEnabled
    ? { opacity: 1 }
    : transformsEnabled
      ? { opacity: 1, y: 0, scale: 1 }
      : { opacity: 1 };
  const exit = !animationsEnabled
    ? { opacity: 1, transition: exitTransition }
    : transformsEnabled
      ? { opacity: 0, y: -6, scale: 0.98, transition: exitTransition }
      : { opacity: 0, transition: exitTransition };

  return (
    <m.div
      role={item.severity === "error" ? "alert" : "status"}
      className={`orbit-toast-card orbit-toast-${item.severity}`}
      initial={initial}
      animate={animate}
      exit={exit}
      transition={enterTransition}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <span className="orbit-toast-icon">{renderToastIcon(item.severity, 16)}</span>
      <span className="orbit-toast-message">{item.message}</span>
      <button
        type="button"
        className="orbit-toast-close"
        aria-label="关闭通知"
        onClick={() => onDismiss(item.id)}
      >
        <X size={14} />
      </button>
    </m.div>
  );
}

export function ToastViewport({
  toasts,
  onDismiss
}: {
  toasts: readonly ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="orbit-toast-viewport" aria-live="polite" aria-relevant="additions text">
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={onDismiss} />
        ))}
      </AnimatePresence>
    </div>,
    document.body
  );
}
