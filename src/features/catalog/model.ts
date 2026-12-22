import type { ItemKind, OrbitGroup, OrbitItem, OrbitItemInput } from "../../types";

export type ImportFilterCode = "builtin" | "uninstall" | "help" | "developer" | "system" | "auxiliary" | "script" | "duplicate";

export type ImportFilterReason = {
  code: ImportFilterCode;
  label: string;
};

const importFilterLabels: Record<ImportFilterCode, string> = {
  builtin: "系统内置组件",
  uninstall: "卸载/安装维护",
  help: "帮助/文档",
  developer: "开发/终端工具",
  system: "系统管理工具",
  auxiliary: "辅助组件",
  script: "脚本入口",
  duplicate: "重复入口"
};

const builtinSystemAumidMarkers = [
  "microsoft.gethelp",
  "microsoft.windowsfeedbackhub",
  "microsoft.windowsfeedback",
  "microsoft.getstarted",
  "webexperiencehost",
  "microsoftcorporationii.quickassist",
  "windowsbackup",
  "microsoft.sechealthui",
  "clicktodoapp",
  "microsoftcorporationii.microsoftfamily",
  "microsoft.yourphone",
  "microsoft.bingnews",
  "microsoft.bingweather",
  "microsoft.microsoftsolitairecollection",
  "microsoft.xboxgamingoverlay",
  "microsoft.xboxapp",
  "microsoft.xbox.tcui",
  "microsoft.gamingapp",
  "microsoft.xboxspeechtotextoverlay",
  "microsoft.powerautomatedesktop",
  "microsoft.windows.administrativetools",
  "microsoft.windows.controlpanel",
  "windows.immersivecontrolpanel",
  "microsoft.windows.shell.rundialog",
  "microsoft.windows.explorer",
  "microsoft.windows.remotedesktop",
  "microsoft.windows.mediaplayer32",
  "microsoft.549981c3f5f10",
  "microsoft.mixedreality",
  "microsoft.microsoft3dviewer",
  "microsoft.mspaint",
  "microsoft.people",
  "microsoft.windowsmaps",
  "microsoft.oneconnect",
  "microsoft.wallet",
  "microsoft.print3d",
  "microsoft.skypeapp",
  "microsoft.windowscommunicationsapps",
  "microsoft.windows.devhome",
  "microsoft.microsoftofficehub",
  "microsoft.zunevideo",
  "{1ac14e77-02e7-4e5d-b744-2eb1ae5198b7}",
  "{d65231b0-b2f1-4857-a4ce-a8e7c6ea7d27}",
  "{f38bf404-1d43-42f2-9305-67de0b28fc23}"
];

const builtinExactTitles = new Set([
  "入门",
  "设置",
  "运行",
  "服务",
  "天气",
  "资讯",
  "控制面板",
  "文件资源管理器",
  "任务管理器",
  "family",
  "tips",
  "settings",
  "run",
  "services",
  "weather",
  "news",
  "control panel",
  "file explorer",
  "task manager",
  "game bar",
  "xbox game bar",
  "windows media player legacy",
  "website",
  "license",
  "tutorials"
]);

const importFilterRules: Array<{ code: Exclude<ImportFilterCode, "duplicate">; pattern: RegExp }> = [
  {
    code: "builtin",
    pattern: /\b(get help|feedback hub|quick assist|get started|click to do|steps recorder|magnifier|narrator|on-screen keyboard|live captions|voice access|character map|disk cleanup|iscsi initiator|system configuration|windows security|windows backup|phone link|windows defender firewall|windows administrative tools|windows media player legacy|remote desktop connection|solitaire|power automate)\b|获取帮助|反馈中心|快速助手|单击以执行|步骤记录器|放大镜|讲述人|屏幕键盘|实时字幕|语音访问|字符映射表|磁盘清理|碎片整理|恢复驱动器|系统配置|系统信息|组件服务|防火墙|内存诊断|手机连接|windows\s*备份|windows\s*安全中心|windows\s*工具|远程桌面连接|iscsi\s*发起程序/
  },
  {
    code: "uninstall",
    pattern: /\b(uninstall|uninstaller|unins\d*|remove|cleanup|repair|installer|installshield|setup wizard|modify installation)\b|卸载|安装维护|修复/
  },
  {
    code: "help",
    pattern: /\b(faq|help|documentation|manual|readme|guide|tutorial|examples?|sample|samples|docs?|user guide|getting started|revision history|release history|release notes|what'?s new|whatsnew|license|licence|changelog|on the web|support center)\b|帮助|文档|说明|示例|手册|教程|常见问题|更新历史|参考文档|官网/
  },
  {
    code: "developer",
    pattern: /\b(application verifier|appverif|developer|debug|debuggable|sdk|windows kits?|compiler|command prompt|powershell|terminal|console|shell|cmd|visual studio.*tools|visual studio installer|windows app cert kit|native tools|package manager|nuget|git bash|node\.js command prompt|x64 native|x86 native|cross tools|rtools|msys2?|mingw|ucrt64|bash|nvidia nsight|nsight|ncu-ui|nsys-ui|profiler|redistributable|tools for desktop apps|tools for uwp apps|commandline \d+)\b|开发者|调试|编译器|命令提示符|终端/
  },
  {
    code: "system",
    pattern: /\b(disk defragmenter|defragment|dfrgui|event viewer|registry editor|regedit|odbc|component services|computer management|device manager|task scheduler|windows tools|system information|performance monitor|resource monitor|print management|memory diagnostic|recovery drive|recoverydrive)\b|磁盘碎片整理|事件查看器|注册表|任务计划|设备管理|计算机管理|性能监视器|资源监视器|odbc\s*数据源/
  },
  {
    code: "auxiliary",
    pattern: /\b(7-zip file manager|7zfm|database compare|spreadsheet compare|compare|telemetry|diagnostics?|feedback|support|configuration|configurator|configure|updater?|update utility|check for updates?|activation|license manager|language selector|language preferences|language settings|office language|setlang|import and export settings|troubleshooter|safe mode|team render)\b|比较|诊断|反馈|支持|配置工具|更新程序|更新实用程序|检查更新|许可证|语言首选项|语言选项|安全模式|问题反馈|数位板属性|管理面板/
  }
];

function normalizeImportText(value: string): string {
  return value
    .toLowerCase()
    .replace(/["']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function importSearchText(item: OrbitItemInput): string {
  return normalizeImportText([item.title, item.subtitle, item.target, ...item.aliases].join(" "));
}

function importDuplicateKey(item: OrbitItemInput): string {
  return normalizeImportText(`${item.title}|${item.subtitle || item.target}`);
}

function shortcutWrapperLooksLowValue(text: string): ImportFilterCode | null {
  if (/(^|[\\/\s])(cmd|powershell|pwsh|wscript|cscript|bash|sh|msys2|mingw32|mingw64|ucrt64)\.exe\b/.test(text)) return "developer";
  if (/(^|[\\/\s])(appverif|ncu-ui|nsys-ui|nvvp|rtools|mingw32|mingw64|ucrt64)\.exe\b/.test(text)) return "developer";
  if (/(^|[\\/\s])(magnify|narrator|osk|livecaptions|voiceaccess|psr|charmap|cleanmgr|iscsicpl|msconfig|msinfo32|mdsched|taskmgr|mstsc|perfmon|resmon|explorer)\.exe\b/.test(text)) return "builtin";
  if (/(^|[\\/\s])(services|comexp|wf|compmgmt|taskschd|devmgmt|diskmgmt)\.msc\b/.test(text)) return "system";
  if (/(^|[\\/\s])(appvlp|dfrgui|mmc|control|rundll32|regedit|eventvwr|services|recoverydrive|odbcad32)\.exe\b/.test(text)) return "system";
  if (/(^|[\\/\s])(7zfm|setlang)\.exe\b/.test(text)) return "auxiliary";
  if (/\.(bat|cmd|ps1|vbs|ahk)(\s|$)/.test(text)) return "script";
  if (/\.(chm|hlp|pdf|txt|rtf|htm|html|url)(\s|$)/.test(text)) return "help";
  return null;
}

function shortcutImportFilterReason(item: OrbitItemInput): ImportFilterReason | null {
  const titleLower = normalizeImportText(item.title);
  if (builtinExactTitles.has(titleLower)) {
    return { code: "builtin", label: importFilterLabels.builtin };
  }

  const text = importSearchText(item);
  if (builtinSystemAumidMarkers.some((marker) => text.includes(marker))) {
    return { code: "builtin", label: importFilterLabels.builtin };
  }

  const wrapperCode = shortcutWrapperLooksLowValue(text);
  if (wrapperCode) return { code: wrapperCode, label: importFilterLabels[wrapperCode] };

  for (const rule of importFilterRules) {
    if (rule.pattern.test(text)) {
      return { code: rule.code, label: importFilterLabels[rule.code] };
    }
  }

  return null;
}

export function buildImportFilterReasons(kind: "shortcuts" | "bookmarks", items: OrbitItemInput[]): Map<number, ImportFilterReason> {
  const reasons = new Map<number, ImportFilterReason>();
  if (kind !== "shortcuts") return reasons;

  const seen = new Set<string>();
  items.forEach((item, index) => {
    const key = importDuplicateKey(item);
    const baseReason = shortcutImportFilterReason(item);
    const duplicateReason = key && seen.has(key) ? { code: "duplicate" as const, label: importFilterLabels.duplicate } : null;
    const reason = baseReason ?? duplicateReason;
    if (key) seen.add(key);
    if (reason) reasons.set(index, reason);
  });

  return reasons;
}

export function buildDefaultImportSelection(kind: "shortcuts" | "bookmarks", items: OrbitItemInput[]): Set<number> {
  const filteredReasons = buildImportFilterReasons(kind, items);
  const selected = new Set<number>();
  items.forEach((_, index) => {
    if (!filteredReasons.has(index)) selected.add(index);
  });
  return selected;
}

export function normalizeList(value: string): string[] {
  return value
    .split(/[,，、\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function listToText(value: string[]): string {
  return value.join(", ");
}

export function uniqueList(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

export function splitGroupIds(value: string): string[] {
  return uniqueList(value.split(","));
}

export function joinGroupIds(values: string[]): string {
  return uniqueList(values).join(",");
}

export function mergeGroupValues(...values: string[]): string {
  return joinGroupIds(values.flatMap(splitGroupIds));
}

export function normalizeGroupValue(value: string, fallback = ""): string {
  const normalized = joinGroupIds(splitGroupIds(value));
  return normalized || fallback;
}

export function normalizeDroppedResourceGroup(groupId?: string | null): string | undefined {
  const normalized = String(groupId ?? "").trim();
  return normalized && normalized !== "all" ? normalized : undefined;
}

export function itemHasGroup(item: Pick<OrbitItem, "group">, groupId: string): boolean {
  return splitGroupIds(item.group).includes(groupId);
}

export function groupLabelsForItem(item: Pick<OrbitItem, "group">, groups: OrbitGroup[]): Array<{ id: string; title: string }> {
  const titleById = new Map(groups.map((group) => [group.id, group.title]));
  return splitGroupIds(item.group).map((id) => ({ id, title: titleById.get(id) ?? id }));
}

export function cleanSubTagSegment(value: string): string {
  return value.trim().replace(/[\\/]+/g, " ").replace(/\s+/g, " ");
}

export function cleanSubTag(value?: string | null): string {
  return String(value ?? "")
    .split(/[\\/]/)
    .map(cleanSubTagSegment)
    .filter(Boolean)
    .join("/");
}

export function subTagParts(value?: string | null): string[] {
  const cleaned = cleanSubTag(value);
  return cleaned ? cleaned.split("/") : [];
}

export function subTagLeafName(value: string): string {
  const parts = subTagParts(value);
  return parts[parts.length - 1] ?? value;
}

export function subTagDisplayName(value?: string | null): string {
  return subTagParts(value).join(" / ");
}

export type SubTagNode = {
  path: string;
  name: string;
  items: OrbitItem[];
  children: SubTagNode[];
};

export function buildSubTagTree(sourceItems: OrbitItem[], subTagOrder: string[] = []): SubTagNode[] {
  const nodeMap = new Map<string, SubTagNode>();
  const ensureNode = (path: string) => {
    const cleanPath = cleanSubTag(path);
    let node = nodeMap.get(cleanPath);
    if (!node) {
      node = { path: cleanPath, name: subTagLeafName(cleanPath), items: [], children: [] };
      nodeMap.set(cleanPath, node);
    }
    return node;
  };

  for (const item of sourceItems) {
    const parts = subTagParts(item.subTag);
    if (parts.length === 0) continue;
    let currentPath = "";
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      ensureNode(currentPath);
    }
    ensureNode(parts.join("/")).items.push(item);
  }

  const roots: SubTagNode[] = [];
  for (const node of nodeMap.values()) {
    const parentPath = subTagParts(node.path).slice(0, -1).join("/");
    if (!parentPath) {
      roots.push(node);
    } else {
      ensureNode(parentPath).children.push(node);
    }
  }

  const sortNodes = (nodes: SubTagNode[]) => {
    nodes.sort((a, b) => {
      const idxA = subTagOrder.indexOf(a.path);
      const idxB = subTagOrder.indexOf(b.path);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.name.localeCompare(b.name, "zh-Hans-CN");
    });
    nodes.forEach((node) => sortNodes(node.children));
  };
  sortNodes(roots);
  return roots;
}

export function subTagNodeTotal(node: SubTagNode): number {
  return node.items.length + node.children.reduce((sum, child) => sum + subTagNodeTotal(child), 0);
}

export function visibleSubTagItems(nodes: SubTagNode[], collapsedPaths: readonly string[]): OrbitItem[] {
  const collapsed = new Set(collapsedPaths);
  const items: OrbitItem[] = [];

  const visit = (node: SubTagNode) => {
    if (collapsed.has(node.path)) return;
    items.push(...node.items);
    node.children.forEach(visit);
  };

  nodes.forEach(visit);
  return items;
}

export function inputFromItem(item: OrbitItem): OrbitItemInput {
  return {
    title: item.title,
    subtitle: item.subtitle,
    kind: item.kind,
    group: item.group,
    target: item.target,
    arguments: item.arguments ?? "",
    aliases: item.aliases,
    tags: item.tags,
    subTag: item.subTag ?? "",
    icon: item.icon,
    accent: item.accent,
    favorite: item.favorite ?? false,
    pathMode: item.pathMode ?? "absolute",
    basePath: item.basePath
  };
}
