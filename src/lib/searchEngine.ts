/**
 * OrbitStart Enhanced Search Engine v2
 *
 * Scoring-based ranking with multi-factor weighted search.
 * Supports: exact/prefix/fuzzy matching, pinyin initial letters,
 * favorite/recent/launch-count boosting, tag/group/type weighting,
 * and keyboard-navigable result selection.
 */

import type { OrbitItem, OrbitCommand, ItemKind } from "../types";
import type { SearchResult } from "../types";

// ---------------------------------------------------------------------------
// 1. Pinyin Initial Letter Engine (full CJK coverage + polyphone variants)
// ---------------------------------------------------------------------------

const PINYIN_COLLATOR =
  typeof Intl !== "undefined" ? new Intl.Collator("zh-CN-u-co-pinyin") : null;

const PINYIN_BOUNDARIES: ReadonlyArray<readonly [string, string]> = [
  ["a", "吖"],
  ["b", "八"],
  ["c", "嚓"],
  ["d", "咑"],
  ["e", "妸"],
  ["f", "发"],
  ["g", "旮"],
  ["h", "哈"],
  ["j", "讥"],
  ["k", "咔"],
  ["l", "垃"],
  ["m", "妈"],
  ["n", "拿"],
  ["o", "喔"],
  ["p", "妑"],
  ["q", "七"],
  ["r", "呥"],
  ["s", "仨"],
  ["t", "他"],
  ["w", "屲"],
  ["x", "夕"],
  ["y", "丫"],
  ["z", "帀"]
];

const POLYPHONE_INITIALS: Readonly<Record<string, readonly string[]>> = {
  乐: ["y", "l"],
  重: ["c", "z"],
  长: ["c", "z"],
  调: ["t", "d"],
  行: ["h", "x"],
  藏: ["c", "z"],
  传: ["c", "z"],
  解: ["j", "x"],
  校: ["x", "j"],
  秘: ["m", "b"],
  会: ["h", "k"],
  弹: ["t", "d"],
  省: ["s", "x"],
  率: ["l", "s"],
  卡: ["k", "q"],
  单: ["d", "s"],
  给: ["g", "j"],
  降: ["j", "x"],
  盛: ["s", "c"],
  宿: ["s", "x"],
  提: ["t", "d"],
  系: ["x", "j"],
  查: ["c", "z"],
  折: ["z", "s"]
};

const pinyinInitialCache = new Map<string, readonly string[]>();

function getCharPinyinInitials(ch: string): readonly string[] {
  const cached = pinyinInitialCache.get(ch);
  if (cached) return cached;

  if (!/[\u4e00-\u9fff]/.test(ch)) {
    return [];
  }

  const polyphone = POLYPHONE_INITIALS[ch];
  if (polyphone) {
    pinyinInitialCache.set(ch, polyphone);
    return polyphone;
  }

  if (!PINYIN_COLLATOR) {
    return [];
  }

  let initial = "a";
  for (let i = PINYIN_BOUNDARIES.length - 1; i >= 0; i--) {
    if (PINYIN_COLLATOR.compare(ch, PINYIN_BOUNDARIES[i][1]) >= 0) {
      initial = PINYIN_BOUNDARIES[i][0];
      break;
    }
  }
  const result = [initial] as const;
  pinyinInitialCache.set(ch, result);
  return result;
}

function getPinyinInitialVariants(text: string, maxVariants = 16): string[] {
  let variants = [""];
  let hasHanzi = false;

  for (const ch of text) {
    const initials = getCharPinyinInitials(ch);
    if (initials.length === 0) continue;
    hasHanzi = true;
    if (initials.length === 1 || variants.length * initials.length > maxVariants) {
      const primary = initials[0];
      variants = variants.map((prefix) => prefix + primary);
    } else {
      const next: string[] = [];
      for (const prefix of variants) {
        for (const letter of initials) {
          next.push(prefix + letter);
        }
      }
      variants = next;
    }
  }

  return hasHanzi ? variants : [];
}

/** Extract primary pinyin initial letters from a Chinese string (e.g., "记事本" -> "jsb"). */
export function getPinyinInitials(text: string): string {
  const variants = getPinyinInitialVariants(text, 1);
  return variants[0] ?? "";
}

function matchPinyinInitials(text: string, query: string): "exact" | "prefix" | "partial" | "none" {
  if (!query || !/^[a-z]+$/.test(query)) return "none";
  const variants = getPinyinInitialVariants(text);
  let best: "exact" | "prefix" | "partial" | "none" = "none";
  for (const py of variants) {
    if (py.length < query.length) continue;
    if (py === query) return "exact";
    if (py.startsWith(query)) best = "prefix";
    else if (best === "none" && py.includes(query)) best = "partial";
  }
  return best;
}

// ---------------------------------------------------------------------------
// 2. Fuzzy Matching (Levenshtein distance with early exit)
// ---------------------------------------------------------------------------

/** Compute Levenshtein edit distance between two strings. */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  // Early exit for large differences
  if (Math.abs(m - n) > Math.max(m, n) * 0.6) return Math.max(m, n);

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = ai === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,     // insert
        prev[j] + 1,         // delete
        prev[j - 1] + cost   // replace
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/**
 * Check if query fuzzy-matches target.
 * Returns similarity ratio [0..1] where 1 = perfect match.
 */
export function fuzzyMatch(query: string, target: string): number {
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  if (!q || !t) return 0;

  // Exact / prefix / substring matches (ordered strictly by match quality)
  if (t === q) return 1;
  if (t.startsWith(q)) return 0.95;
  if (t.includes(q)) return 0.88;
  if (q.startsWith(t)) return 0.82;
  if (q.includes(t) && q.length <= t.length * 2) return 0.78;

  // Subsequence match (query chars appear in order within target)
  let ti = 0;
  let matched = 0;
  for (let qi = 0; qi < q.length && ti < t.length; qi++) {
    while (ti < t.length && t[ti] !== q[qi]) ti++;
    if (ti < t.length) { matched++; ti++; }
  }
  if (matched === q.length) {
    // All query chars found in order — score based on compactness
    return 0.6 + (matched / t.length) * 0.22;
  }

  // Levenshtein fallback — only for short queries
  if (q.length <= 8) {
    const dist = levenshtein(q, t);
    const maxLen = Math.max(q.length, t.length);
    const ratio = 1 - dist / maxLen;
    return ratio > 0.45 ? ratio * 0.75 : 0;
  }

  return 0;
}

// ---------------------------------------------------------------------------
// 3. Scoring Constants (weights tuned for launcher UX)
// ---------------------------------------------------------------------------

const W = {
  /** Base score for any match */
  MATCH_BASE: 10,

  // Match quality bonuses
  EXACT_TITLE: 100,          // query == title (case-insensitive)
  PREFIX_TITLE: 70,          // title starts with query
  ALIAS_EXACT: 65,           // query matches an alias exactly
  ALIAS_PREFIX: 50,          // alias starts with query
  FUZZY_TITLE: 30,           // fuzzy match on title
  TAG_MATCH: 20,             // query found in tags
  GROUP_MATCH: 15,           // query found in group name
  SUBTITLE_MATCH: 12,        // query found in subtitle
  TARGET_MATCH: 8,           // query found in target path/url
  PY_INITIAL_MATCH: 35,      // pinyin initials of title match query
  PY_INITIAL_PARTIAL: 18,    // partial pinyin initial match

  // Popularity / usage boosts
  // FAVORITE_BOOST is intentionally small — it acts as a tiebreaker so that
  // when two items have similar relevance, the favorited one floats up.
  // It must NOT be large enough to override a relevance-tier difference
  // (e.g. prefix match favorited should NOT beat exact match non-favorited).
  // Range: kept below TAG_MATCH so a fuzzy+favorite can't beat a prefix match.
  FAVORITE_BOOST: 15,        // favorited items nudge up only on near-equal relevance
  LAUNCH_COUNT_BOOST: 1.5,   // per launch count (capped at 24)
  RECENT_USE_DECAY: 35,      // tiebreaker bonus that decays over time without beating exact/prefix matches

  // Type preference (slight bias toward apps/websites)
  TYPE_WEIGHT: { app: 5, website: 5, folder: 3, file: 2, script: 2, action_chain: 4 } as Record<string, number>
} as const;

const MAX_LAUNCH_BONUS = 24;
const RECENT_HALF_LIFE_HOURS = 168; // 7 days half-life

function parseLaunchedTimestampSeconds(lastLaunchedAt?: string): number | null {
  if (!lastLaunchedAt) return null;
  const trimmed = lastLaunchedAt.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric)) {
    return numeric > 1e12 ? numeric / 1000 : numeric;
  }
  const parsedMs = Date.parse(trimmed);
  return Number.isFinite(parsedMs) ? parsedMs / 1000 : null;
}

/** Compute recency bonus from lastLaunchedAt timestamp (Unix seconds or ISO date). */
export function recencyBonus(lastLaunchedAt?: string): number {
  const seconds = parseLaunchedTimestampSeconds(lastLaunchedAt);
  if (seconds === null) return 0;
  const deltaHours = Math.max(0, Date.now() / 1000 - seconds) / 3600;
  const decay = Math.pow(0.5, deltaHours / RECENT_HALF_LIFE_HOURS);
  return W.RECENT_USE_DECAY * decay;
}

// ---------------------------------------------------------------------------
// 4. Core Search Functions
// ---------------------------------------------------------------------------

/** A search result with an internal score for sorting. */
export interface ScoredSearchResult extends SearchResult {
  _score: number;
}

/**
 * Score an OrbitItem against a search query.
 * Returns a numeric score (higher = better match).
 *
 * Empty-query scoring intentionally returns a uniform base — actual ordering
 * on empty query is handled by buildSortedResults using a richer comparator
 * (recency → launch count → favorite → title), so the favorite flag does
 * NOT dominate the empty-query list here.
 */
export function scoreItem(item: OrbitItem, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return W.MATCH_BASE;

  let score = 0;
  let hasTextMatch = false;
  const titleLower = item.title.toLowerCase();
  const subtitleLower = (item.subtitle ?? "").toLowerCase();
  const targetLower = (item.target ?? "").toLowerCase();
  const aliasesLower = (item.aliases ?? []).map((a) => a.toLowerCase());
  const tagsLower = (item.tags ?? []).map((t) => t.toLowerCase());
  const groupsLower = (item.group ?? "").toLowerCase().split(",").map((g) => g.trim());

  // --- Title matching ---
  if (titleLower === q) {
    score += W.EXACT_TITLE;
    hasTextMatch = true;
  } else if (titleLower.startsWith(q)) {
    score += W.PREFIX_TITLE;
    hasTextMatch = true;
  } else {
    const fuzzy = fuzzyMatch(q, item.title);
    if (fuzzy > 0) {
      score += fuzzy * W.FUZZY_TITLE;
      hasTextMatch = true;
    }
  }

  // --- Alias matching ---
  for (const alias of aliasesLower) {
    if (alias === q) {
      score += W.ALIAS_EXACT;
      hasTextMatch = true;
      break;
    } else if (alias.startsWith(q)) {
      score = Math.max(score, W.ALIAS_PREFIX);
      hasTextMatch = true;
      break;
    } else if (alias.includes(q)) {
      score = Math.max(score, W.ALIAS_PREFIX * 0.7);
      hasTextMatch = true;
    }
  }

  // --- Pinyin initial matching on title ---
  const titlePyMatch = matchPinyinInitials(item.title, q);
  if (titlePyMatch === "exact" || titlePyMatch === "prefix") {
    score += W.PY_INITIAL_MATCH;
    hasTextMatch = true;
  } else if (titlePyMatch === "partial") {
    score += W.PY_INITIAL_PARTIAL;
    hasTextMatch = true;
  }
  // Also check pinyin on aliases
  for (const alias of item.aliases ?? []) {
    const aliasPyMatch = matchPinyinInitials(alias, q);
    if (aliasPyMatch !== "none") {
      score += W.PY_INITIAL_PARTIAL;
      hasTextMatch = true;
      break;
    }
  }

  // --- Tag / Group / Subtitle / Target (lower tier) ---
  for (const tag of tagsLower) {
    if (tag.includes(q) || q.includes(tag)) {
      score += W.TAG_MATCH;
      hasTextMatch = true;
      break;
    }
  }
  for (const grp of groupsLower) {
    if (grp.includes(q) || q.includes(grp)) {
      score += W.GROUP_MATCH;
      hasTextMatch = true;
      break;
    }
  }
  if (subtitleLower.includes(q)) {
    score += W.SUBTITLE_MATCH;
    hasTextMatch = true;
  }
  if (targetLower.includes(q) && !titleLower.includes(q)) {
    score += W.TARGET_MATCH;
    hasTextMatch = true;
  }

  if (!hasTextMatch) {
    return 0; // No text match -> fails search threshold
  }

  // --- Usage boosts ---
  if (item.favorite) score += W.FAVORITE_BOOST;
  score += Math.min(item.launchCount ?? 0, MAX_LAUNCH_BONUS / W.LAUNCH_COUNT_BOOST) * W.LAUNCH_COUNT_BOOST;
  score += recencyBonus(item.lastLaunchedAt);

  // --- Type weight ---
  score += W.TYPE_WEIGHT[item.kind] ?? 0;

  return Math.max(score, W.MATCH_BASE);
}

/**
 * Score an OrbitCommand against a search query.
 */
export function scoreCommand(command: OrbitCommand, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return W.MATCH_BASE;

  let score = W.MATCH_BASE;
  const titleLower = command.title.toLowerCase();
  const kwLower = (command.keywords ?? []).map((k) => k.toLowerCase());
  const subLower = (command.subtitle ?? "").toLowerCase();

  if (titleLower === q) score += W.EXACT_TITLE;
  else if (titleLower.startsWith(q)) score += W.PREFIX_TITLE;
  else score += fuzzyMatch(q, command.title) * W.FUZZY_TITLE;

  for (const kw of kwLower) {
    if (kw === q) { score += W.ALIAS_EXACT; break; }
    else if (kw.startsWith(q)) { score += W.ALIAS_PREFIX; break; }
  }

  // Pinyin on command titles
  if (matchPinyinInitials(command.title, q) !== "none") score += W.PY_INITIAL_PARTIAL;

  if (subLower.includes(q)) score += W.SUBTITLE_MATCH;

  return score;
}

/**
 * Minimum score threshold to be included in results.
 * Items below this are considered non-matches.
 */
export const SCORE_THRESHOLD = W.MATCH_BASE + 1;

// ---------------------------------------------------------------------------
// 5. Unified Search API (drop-in replacement for matchesItem/matchesCommand)
// ---------------------------------------------------------------------------

/**
 * Check if an item matches the query (for filtering purposes).
 * Uses fuzzy + pinyin matching — much more permissive than simple includes().
 *
 * Empty query matches ALL items — the threshold is only applied when there
 * is an actual query to filter against. On empty query, scoreItem returns
 * MATCH_BASE (10) which is below SCORE_THRESHOLD (11); without this guard,
 * all items would be filtered out.
 */
export function matchesItemEnhanced(item: OrbitItem, query: string): boolean {
  if (!query.trim()) return true;
  return scoreItem(item, query) >= SCORE_THRESHOLD;
}

/**
 * Check if a command matches the query.
 * Same empty-query rule as matchesItemEnhanced.
 */
export function matchesCommandEnhanced(command: OrbitCommand, query: string): boolean {
  if (!query.trim()) return true;
  return scoreCommand(command, query) >= SCORE_THRESHOLD;
}

// ---------------------------------------------------------------------------
// 6. Sorted Result Builders (with scoring)
// ---------------------------------------------------------------------------

/**
 * Build scored & sorted search results from items + commands + plugin results.
 * Results are sorted by score descending (best match first).
 */
export function buildSortedResults(params: {
  items: OrbitItem[];
  commands: OrbitCommand[];
  paletteQuery: string;
  itemFilter?: (item: OrbitItem) => boolean;
  toItemResult: (item: OrbitItem) => SearchResult;
  toCommandResult: (command: OrbitCommand) => SearchResult;
  extraPluginResults?: SearchResult[];
}): ScoredSearchResult[] {
  const { items, commands, paletteQuery, itemFilter, toItemResult, toCommandResult, extraPluginResults } = params;
  const q = paletteQuery.trim().toLowerCase();

  if (!q) {
    const wsResults = (extraPluginResults ?? [])
      .filter((r) => r.source === "workspaces" && !r.id.includes("reload"))
      .map((r) => ({ ...r, _score: 150 }));

    // Empty query: surface what the user actually uses, not just favorites.
    // Priority order (each tier only breaks ties within the previous tier):
    //   1. recency bonus  — most recently launched first
    //   2. launch count   — frequently used next
    //   3. favorite flag  — tiebreaker only (NOT primary sort)
    //   4. title          — stable alphabetical fallback
    // This avoids the old behavior where every favorited item was force-sorted
    // to the top regardless of whether the user ever launches it.
    const itemResults = (itemFilter ? items.filter(itemFilter) : items)
      .slice()
      .sort((a, b) => {
        const aRecent = recencyBonus(a.lastLaunchedAt);
        const bRecent = recencyBonus(b.lastLaunchedAt);
        if (Math.abs(aRecent - bRecent) > 0.5) return bRecent - aRecent;
        const aLaunch = a.launchCount ?? 0;
        const bLaunch = b.launchCount ?? 0;
        if (aLaunch !== bLaunch) return bLaunch - aLaunch;
        const aFav = a.favorite ? 1 : 0;
        const bFav = b.favorite ? 1 : 0;
        if (aFav !== bFav) return bFav - aFav;
        return a.title.localeCompare(b.title, "zh-Hans-CN");
      })
      .map((item) => ({ ...toItemResult(item), _score: scoreItem(item, "") }));

    const cmdResults = commands.map((cmd) => ({
      ...toCommandResult(cmd),
      _score: scoreCommand(cmd, "")
    }));

    return [...wsResults, ...itemResults.slice(0, 10), ...cmdResults].slice(0, 16);
  }

  // Scored search
  const itemResults: ScoredSearchResult[] = []
  const candidateItems = itemFilter ? items.filter(itemFilter) : items;

  for (const item of candidateItems) {
    const s = scoreItem(item, paletteQuery);
    if (s >= SCORE_THRESHOLD) {
      itemResults.push({ ...toItemResult(item), _score: s });
    }
  }

  const cmdResults: ScoredSearchResult[] = [];
  for (const cmd of commands) {
    const s = scoreCommand(cmd, paletteQuery);
    if (s >= SCORE_THRESHOLD) {
      cmdResults.push({ ...toCommandResult(cmd), _score: s });
    }
  }

  // Merge and sort by score descending
  const merged = [
    ...itemResults,
    ...cmdResults,
    ...(extraPluginResults ?? []).map((r) => {
      const isWs = r.source === "workspaces";
      return { ...r, _score: isWs ? 150 : W.MATCH_BASE };
    })
  ];

  merged.sort((a, b) => b._score - a._score);
  return merged.slice(0, 16); // Cap at 16 results for performance
}
