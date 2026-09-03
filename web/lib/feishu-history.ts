// 飞书表格历史记录：最近使用过的表格及其工作表列表缓存
// 固定 FEISHU_HISTORY_LIMIT 个槽位，超出时淘汰最久未使用（lastUsedAt 最小）的条目

import type { FeishuSheetInfo } from './feishu-client';

export interface FeishuHistoryEntry {
  /** 唯一键：从 URL 解析出的 spreadsheet_token */
  spreadsheetToken: string;
  /** 用户最后一次输入的原始 URL */
  url: string;
  /** 表格文件名（飞书 API 取不到时为空） */
  title: string;
  /** 缓存的工作表列表 */
  sheets: FeishuSheetInfo[];
  /** 上次选中的工作表 id，空 = 第一个工作表 */
  lastSheetId: string;
  /** 使用的飞书配置 key */
  configKey: string;
  /** 最近使用时间（ms），LRU 依据 */
  lastUsedAt: number;
  /** 工作表列表获取时间（ms） */
  sheetsFetchedAt: number;
}

export const FEISHU_HISTORY_LIMIT = 10;

const KEY_HISTORY = 'ttl.feishuHistory';

function sortByRecent(list: FeishuHistoryEntry[]): FeishuHistoryEntry[] {
  return [...list].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export function normalizeHistory(raw: unknown): FeishuHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: FeishuHistoryEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Partial<FeishuHistoryEntry>;
    const token = String(v.spreadsheetToken ?? '').trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    result.push({
      spreadsheetToken: token,
      url: String(v.url ?? ''),
      title: String(v.title ?? ''),
      sheets: Array.isArray(v.sheets)
        ? v.sheets
            .filter((s) => s && typeof s === 'object')
            .map((s) => ({ sheetId: String(s.sheetId ?? ''), title: String(s.title ?? '') }))
        : [],
      lastSheetId: String(v.lastSheetId ?? ''),
      configKey: String(v.configKey ?? ''),
      lastUsedAt: Number(v.lastUsedAt) || 0,
      sheetsFetchedAt: Number(v.sheetsFetchedAt) || 0,
    });
  }
  return sortByRecent(result).slice(0, FEISHU_HISTORY_LIMIT);
}

export function loadFeishuHistory(): FeishuHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY_HISTORY);
    if (raw) return normalizeHistory(JSON.parse(raw));
  } catch {
    // 损坏的存储数据按空历史处理
  }
  return [];
}

export function saveFeishuHistory(list: FeishuHistoryEntry[]): void {
  localStorage.setItem(KEY_HISTORY, JSON.stringify(list));
}

export function findHistory(
  list: FeishuHistoryEntry[],
  spreadsheetToken: string
): FeishuHistoryEntry | undefined {
  return list.find((e) => e.spreadsheetToken === spreadsheetToken);
}

/**
 * 新增或覆盖条目并置顶。
 * 同 token 已存在：覆盖，不触发淘汰；新 token 且已满：淘汰 lastUsedAt 最小的那条。
 */
export function upsertHistory(
  list: FeishuHistoryEntry[],
  entry: FeishuHistoryEntry
): FeishuHistoryEntry[] {
  const rest = list.filter((e) => e.spreadsheetToken !== entry.spreadsheetToken);
  const isNew = rest.length === list.length;
  let kept = rest;
  if (isNew && rest.length >= FEISHU_HISTORY_LIMIT) {
    const sorted = sortByRecent(rest);
    kept = sorted.slice(0, FEISHU_HISTORY_LIMIT - 1);
  }
  return sortByRecent([...kept, entry]);
}

/** 更新最近使用时间及部分字段；token 不存在时原样返回 */
export function touchHistory(
  list: FeishuHistoryEntry[],
  spreadsheetToken: string,
  patch: Partial<Omit<FeishuHistoryEntry, 'spreadsheetToken'>> = {},
  now: number = Date.now()
): FeishuHistoryEntry[] {
  if (!findHistory(list, spreadsheetToken)) return list;
  return sortByRecent(
    list.map((e) =>
      e.spreadsheetToken === spreadsheetToken ? { ...e, ...patch, lastUsedAt: now } : e
    )
  );
}

export function removeHistory(
  list: FeishuHistoryEntry[],
  spreadsheetToken: string
): FeishuHistoryEntry[] {
  return list.filter((e) => e.spreadsheetToken !== spreadsheetToken);
}

/** 合并导入的历史：导入项覆盖同 token 的本地项，整体仍受上限约束 */
export function mergeHistory(
  local: FeishuHistoryEntry[],
  imported: FeishuHistoryEntry[]
): FeishuHistoryEntry[] {
  let result = local;
  for (const e of imported) result = upsertHistory(result, e);
  return result;
}

/** 历史条目显示名 */
export function historyLabel(entry: FeishuHistoryEntry): string {
  return entry.title || entry.spreadsheetToken.slice(0, 8);
}

/** 「x 分钟前」样式的相对时间 */
export function formatRelativeTime(ts: number, now: number = Date.now()): string {
  if (!ts) return '';
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.floor(hour / 24)} 天前`;
}

// ---------- 面板会话状态（当前正在操作的表格） ----------

export interface FeishuSession {
  url: string;
  spreadsheetToken: string;
  title: string;
  sheets: FeishuSheetInfo[];
  sheetId: string;
  sheetsFetchedAt: number;
}

export const EMPTY_FEISHU_SESSION: FeishuSession = {
  url: '',
  spreadsheetToken: '',
  title: '',
  sheets: [],
  sheetId: '',
  sheetsFetchedAt: 0,
};

export function sessionFromHistory(entry: FeishuHistoryEntry): FeishuSession {
  const sheetId = entry.sheets.some((s) => s.sheetId === entry.lastSheetId) ? entry.lastSheetId : '';
  return {
    url: entry.url,
    spreadsheetToken: entry.spreadsheetToken,
    title: entry.title,
    sheets: entry.sheets,
    sheetId,
    sheetsFetchedAt: entry.sheetsFetchedAt,
  };
}
