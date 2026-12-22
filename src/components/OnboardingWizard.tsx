import { useState, useCallback, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, m, useIsPresent, type Transition, type Variants } from "motion/react";
import {
  Sparkles,
  ScanSearch,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  ArrowRight,
  Zap,
  SkipForward,
  GraduationCap,
  Film,
  Code,
  Microscope,
  BarChart3,
  Loader2
} from "lucide-react";
import {
  SCENARIO_TEMPLATES,
  type OnboardingState,
  type ScenarioTag,
  type ScenarioGroup,
  DEFAULT_ONBOARDING_STATE,
  completeOnboarding,
  skipOnboarding,
  selectTemplate,
  markShortcutScanDone,
  markBookmarkScanDone,
  areBothScansDone,
  loadOnboardingState
} from "../lib/onboarding";
import { useMotionPolicy, useMotionTransition } from "../motion";
import "./OnboardingWizard.motion.css";
import type {Preset} from "../features/desktop/layout";

const ONBOARDING_STEP_TITLE_ID = "onboarding-step-title";
const ONBOARDING_STEP_DESCRIPTION_ID = "onboarding-step-description";

interface OnboardingWizardProps {
  /** Called when user selects a template and tags are created. Receives the new tags and groups. */
  onTemplateSelected: (tags: ScenarioTag[], groups: ScenarioGroup[]) => void | Promise<void>;
  /** Called when user clicks "scan shortcuts" button. Returns false if cancelled/failed. */
  onScanShortcuts: () => boolean | void | Promise<boolean | void>;
  /** Called when user clicks "scan bookmarks" button. Returns false if cancelled/failed. */
  onScanBookmarks: () => boolean | void | Promise<boolean | void>;
  /** Called when onboarding is fully completed or skipped. */
  canCompose?: boolean;
  onComplete: (action?: "restore"|"compose"|Preset) => void;
  /** Whether the wizard is visible or hidden (e.g. during manual import filtering) */
  visible?: boolean;
}

function renderTemplateIcon(templateId: string) {
  switch (templateId) {
    case "student":
      return <GraduationCap size={20} />;
    case "editor":
      return <Film size={20} />;
    case "developer":
      return <Code size={20} />;
    case "researcher":
      return <Microscope size={20} />;
    case "data-analyst":
      return <BarChart3 size={20} />;
    default:
      return <Sparkles size={20} />;
  }
}

function OnboardingStepPanel({
  className,
  panel,
  variants,
  motionDisabled,
  children
}: {
  className: string;
  panel: "template-select" | "tags-created";
  variants: Variants;
  motionDisabled: boolean;
  children: ReactNode;
}) {
  const isPresent = useIsPresent();
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (isPresent) panel.removeAttribute("inert");
    else panel.setAttribute("inert", "");
  }, [isPresent]);

  return (
    <m.div
      ref={panelRef}
      className={className}
      data-onboarding-step-panel={panel}
      data-presence={isPresent ? "present" : "exiting"}
      variants={variants}
      initial={motionDisabled ? false : "initial"}
      animate="enter"
      exit="exit"
      aria-hidden={!isPresent}
      style={{ pointerEvents: isPresent ? "auto" : "none" }}
    >
      {children}
    </m.div>
  );
}

/**
 * OnboardingWizard — Multi-step first-launch wizard.
 *
 * Step flow:
 *   template-select → [user picks scenario] → tags-created → [scans] → done
 *
 * The wizard renders as a full-screen overlay with backdrop.
 * A "skip" button is always available in the top-right.
 */
export function OnboardingWizard({
  onTemplateSelected,
  onScanShortcuts,
  onScanBookmarks,
  onComplete,
  canCompose,
  visible = true
}: OnboardingWizardProps) {
  const [state, setState] = useState<OnboardingState>(() => loadOnboardingState() ?? DEFAULT_ONBOARDING_STATE);
  const [scanningKind, setScanningKind] = useState<"shortcuts" | "bookmarks" | null>(null);
  const completionRequestedRef = useRef(false);
  const templateSelectionRequestedRef = useRef(false);
  const motionPolicy = useMotionPolicy();
  const baseTransition = useMotionTransition("base");
  const fastTransition = useMotionTransition("fast");
  const sharedExitTransition = useMotionTransition("stepExit");
  const motionDisabled = !motionPolicy.animationsEnabled;
  const transformEnabled = motionPolicy.transformsEnabled;
  const enterTransition: Transition = motionDisabled
    ? { duration: 0 }
    : motionPolicy.effectiveMode === "minimal"
      ? fastTransition
      : baseTransition;
  const actionTransition: Transition = motionDisabled ? { duration: 0 } : fastTransition;
  const exitTransition: Transition = motionDisabled ? { duration: 0 } : sharedExitTransition;
  const progressTransition: Transition = motionPolicy.layoutAnimationsEnabled
    ? enterTransition
    : { duration: 0 };
  const stepVariants: Variants = {
    initial: {
      opacity: motionDisabled ? 1 : 0,
      y: transformEnabled ? 6 : 0
    },
    enter: {
      opacity: 1,
      y: 0,
      transition: enterTransition
    },
    exit: {
      opacity: motionDisabled ? 1 : 0,
      y: transformEnabled ? -4 : 0,
      transition: exitTransition
    }
  };
  const actionVariants: Variants = {
    initial: { opacity: motionDisabled ? 1 : 0 },
    enter: { opacity: 1, transition: actionTransition },
    exit: { opacity: motionDisabled ? 1 : 0, transition: exitTransition }
  };

  /** Handle template card selection */
  const handleSelectTemplate = useCallback((templateId: string) => {
    if (templateSelectionRequestedRef.current) return;
    templateSelectionRequestedRef.current = true;
    const result = selectTemplate(templateId);
    setState(result);
    onTemplateSelected(result.newTags, result.newGroups);
  }, [onTemplateSelected]);

  function begin(action:"restore"|Preset) {
    if (completionRequestedRef.current) return;
    completionRequestedRef.current = true;
    skipOnboarding();
    onComplete(action);
  }

  /** Handle skip */
  const handleSkip = useCallback(() => {
    if (completionRequestedRef.current) return;
    completionRequestedRef.current = true;
    skipOnboarding();
    onComplete();
  }, [onComplete]);

  /** Handle scan shortcuts click */
  const handleScanShortcuts = useCallback(async () => {
    if (scanningKind !== null) return;
    setScanningKind("shortcuts");
    try {
      const result = await onScanShortcuts();
      if (result !== false) {
        const updated = markShortcutScanDone();
        setState(updated);
      }
    } finally {
      setScanningKind((current) => (current === "shortcuts" ? null : current));
    }
  }, [onScanShortcuts, scanningKind]);

  /** Handle scan bookmarks click */
  const handleScanBookmarks = useCallback(async () => {
    if (scanningKind !== null) return;
    setScanningKind("bookmarks");
    try {
      const result = await onScanBookmarks();
      if (result !== false) {
        const updated = markBookmarkScanDone();
        setState(updated);
      }
    } finally {
      setScanningKind((current) => (current === "bookmarks" ? null : current));
    }
  }, [onScanBookmarks, scanningKind]);

  /** Handle finish (both scans done) */
  const handleFinish = useCallback((action?: "compose") => {
    if (completionRequestedRef.current) return;
    completionRequestedRef.current = true;
    completeOnboarding();
    onComplete(action);
  }, [onComplete]);

  // ---- Render helpers ----

  const step = state.step;
  const bothDone = areBothScansDone(state);

  return (
    <section
      className="onboarding-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={ONBOARDING_STEP_TITLE_ID}
      aria-describedby={ONBOARDING_STEP_DESCRIPTION_ID}
      aria-hidden={visible === false}
      data-onboarding-step={step}
      data-onboarding-visible={visible === false ? "false" : "true"}
      style={{ display: visible === false ? "none" : "flex" }}
    >
      <div className="onboarding-wizard" data-motion-mode={motionPolicy.effectiveMode}>
        {/* Header — always visible */}
        <div className="onboarding-header">
          <div className="onboarding-brand">
            <Sparkles size={22} aria-hidden="true" />
            <span>欢迎使用 OrbitStart</span>
          </div>
          <button
            type="button"
            className="onboarding-skip"
            onClick={handleSkip}
            data-onboarding-action="skip"
          >
            <SkipForward size={15} aria-hidden="true" />
            跳过引导
          </button>
        </div>

        {/* Progress dots */}
        <div
          className="onboarding-progress"
          role="progressbar"
          aria-label="首次使用引导进度"
          aria-valuemin={1}
          aria-valuemax={2}
          aria-valuenow={step === "template-select" ? 1 : 2}
        >
          <m.span
            className={step === "template-select" ? "active" : state.selectedTemplateId ? "done" : ""}
            data-progress-step="template-select"
            data-progress-state={step === "template-select" ? "active" : state.selectedTemplateId ? "done" : "pending"}
            animate={{ scaleX: step === "template-select" ? 1 : 0.7 }}
            transition={progressTransition}
            aria-hidden="true"
          />
          <m.span
            className={(step === "tags-created" || bothDone) && state.selectedTemplateId ? "active" : state.selectedTemplateId ? "done" : ""}
            data-progress-step="tags-created"
            data-progress-state={(step === "tags-created" || bothDone) && state.selectedTemplateId ? "active" : state.selectedTemplateId ? "done" : "pending"}
            animate={{
              scaleX:
                (step === "tags-created" || bothDone) &&
                state.selectedTemplateId
                  ? 1
                  : 0.7
            }}
            transition={progressTransition}
            aria-hidden="true"
          />
        </div>

        <AnimatePresence initial={false} mode="wait">
          {step === "template-select" ? (
            <OnboardingStepPanel
              key="template-select"
              className="onboarding-step step-template-select"
              panel="template-select"
              variants={stepVariants}
              motionDisabled={motionDisabled}
            >
              <h2 id={ONBOARDING_STEP_TITLE_ID}>今天想用这台电脑做什么？</h2>
              <p id={ONBOARDING_STEP_DESCRIPTION_ID}>选一个模板整理资源，或直接从下方挑选你的桌面。</p>

              <div className="template-grid">
                {SCENARIO_TEMPLATES.map((tpl) => (
                  <button
                    type="button"
                    key={tpl.id}
                    className="template-card"
                    onClick={() => handleSelectTemplate(tpl.id)}
                    style={{
                      borderColor: `${tpl.accent}33`,
                      "--onboarding-template-border": `${tpl.accent}66`
                    } as CSSProperties}
                    data-template-id={tpl.id}
                  >
                    <span className="template-icon" style={{ color: tpl.accent }} aria-hidden="true">
                      {renderTemplateIcon(tpl.id)}
                    </span>
                    <div className="template-info">
                      <strong>{tpl.title}</strong>
                      <small>{tpl.subtitle}</small>
                    </div>
                    <span className="template-arrow" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                ))}
              </div>

              <div className="studio-first-actions">
                <strong>直接布置桌面</strong>
                <button type="button" className="onboarding-skip" onClick={()=>begin("restore")}>从备份恢复<ArrowRight size={14}/></button>
              </div>
              <div className="first-scenes">
                {(["居中留白","顶部手写","右侧工作台","左侧纵列"] as const).map(id=>
                  <button key={id} type="button" onClick={()=>begin(id)} data-look={id}>
                    <span aria-hidden="true"/><strong>{id}</strong>
                  </button>)}
              </div>
            </OnboardingStepPanel>
          ) : (
            <OnboardingStepPanel
              key="tags-created"
              className="onboarding-step step-tags-created"
              panel="tags-created"
              variants={stepVariants}
              motionDisabled={motionDisabled}
            >
              <div className="success-badge" role="status">
                <CheckCircle2 size={20} aria-hidden="true" />
                <span>资源目录已创建</span>
              </div>

              <h2 id={ONBOARDING_STEP_TITLE_ID}>把常用软件放在一起</h2>
              <p id={ONBOARDING_STEP_DESCRIPTION_ID}>扫描后可以挑选需要的资源。也可以把已有的应用和网址组合成一个工作区，一次打开，并在里面记录待办。</p>

              <div className="scan-steps">
                <button
                  type="button"
                  className={`scan-btn ${state.shortcutScanDone ? "done" : ""}`}
                  onClick={handleScanShortcuts}
                  disabled={state.shortcutScanDone || scanningKind !== null}
                  data-scan-kind="shortcuts"
                  data-scan-state={state.shortcutScanDone ? "done" : scanningKind === "shortcuts" ? "scanning" : "idle"}
                >
                  <span className="scan-icon-wrap" aria-hidden="true">
                    {scanningKind === "shortcuts" ? <Loader2 size={22} className="spin-icon" /> : <ScanSearch size={22} />}
                  </span>
                  <div className="scan-info">
                    <strong aria-live="polite">
                      {state.shortcutScanDone
                        ? "已完成扫描"
                        : scanningKind === "shortcuts"
                          ? "正在扫描本地程序..."
                          : "开始扫描本地程序"}
                    </strong>
                    <small>从桌面和开始菜单导入快捷方式</small>
                  </div>
                  {state.shortcutScanDone && (
                    <span className="check-icon-motion" data-scan-check="shortcuts" aria-hidden="true">
                      <CheckCircle2 className="check-icon" size={18} />
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  className={`scan-btn ${state.bookmarkScanDone ? "done" : ""}`}
                  onClick={handleScanBookmarks}
                  disabled={state.bookmarkScanDone || scanningKind !== null}
                  data-scan-kind="bookmarks"
                  data-scan-state={state.bookmarkScanDone ? "done" : scanningKind === "bookmarks" ? "scanning" : "idle"}
                >
                  <span className="scan-icon-wrap" aria-hidden="true">
                    {scanningKind === "bookmarks" ? <Loader2 size={22} className="spin-icon" /> : <Bookmark size={22} />}
                  </span>
                  <div className="scan-info">
                    <strong aria-live="polite">
                      {state.bookmarkScanDone
                        ? "已完成扫描"
                        : scanningKind === "bookmarks"
                          ? "正在扫描浏览器书签..."
                          : "开始扫描浏览器书签"}
                    </strong>
                    <small>从 Edge / Chrome 导入书签</small>
                  </div>
                  {state.bookmarkScanDone && (
                    <span className="check-icon-motion" data-scan-check="bookmarks" aria-hidden="true">
                      <CheckCircle2 className="check-icon" size={18} />
                    </span>
                  )}
                </button>
              </div>

              <AnimatePresence initial={false} mode="wait">
                {bothDone ? (
                  <m.button
                    key="finish"
                    type="button"
                    className="primary-action finish-btn onboarding-action-swap"
                    onClick={() => handleFinish()}
                    data-onboarding-action="finish"
                    variants={actionVariants}
                    initial={motionDisabled ? false : "initial"}
                    animate="enter"
                    exit="exit"
                  >
                    <Zap size={18} aria-hidden="true" />
                    开始使用 OrbitStart
                    <ArrowRight size={16} aria-hidden="true" />
                  </m.button>
                ) : (
                  <m.div
                    key="scan-hint"
                    className="onboarding-action-swap"
                    style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}
                    variants={actionVariants}
                    initial={motionDisabled ? false : "initial"}
                    animate="enter"
                    exit="exit"
                  >
                    <p className="onboarding-hint" style={{ margin: 0 }}>
                      也可以先跳过扫描，进入资源中心后手动添加或拖拽资源。
                    </p>
                    {canCompose && <button type="button" disabled={scanningKind !== null}
                      className="primary-action compact-action" onClick={() => handleFinish("compose")}>
                      用已有资源创建工作区 <ArrowRight size={15}/>
                    </button>}
                    <button
                      type="button"
                      className="secondary-action compact-action"
                      onClick={() => handleFinish()}
                      disabled={scanningKind !== null}
                    >
                      {state.shortcutScanDone || state.bookmarkScanDone ? "完成并进入 OrbitStart" : "先进入主界面"}
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </m.div>
                )}
              </AnimatePresence>
            </OnboardingStepPanel>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
