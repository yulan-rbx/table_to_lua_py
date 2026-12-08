// 配置类型、localStorage 持久化、导入/导出
// 飞书配置结构与 Python 版 feishu_configs.json 完全同构（配置名 → {name, app_id, app_secret, description}）

import { normalizeHistory, type FeishuHistoryEntry } from './feishu-history';

export interface FeishuConfigEntry {
  name: string;
  app_id: string;
  app_secret: string;
  description: string;
}

export type FeishuConfigs = Record<string, FeishuConfigEntry>;

export type OutputFormat = 'keys' | 'array' | 'indexed';

export interface AppOptions {
  table_name: string;
  format: OutputFormat;
  nested_mode: boolean;
  /** 嵌套规则原文：列名 / 列名:子头1,子头2 / !列名，分号或换行分隔 */
  nested_rules: string;
  indent_width: 2 | 4;
  header_comment: boolean;
  /** 飞书读取范围，留空 = 整张工作表 */
  feishu_range: string;
  active_config: string;
  /** 上次使用的飞书表格 token（对应历史记录条目），刷新页面后自动恢复 */
  feishu_last_token: string;
  /** 读取飞书 / Excel 工作表时自动用工作表名作为 Lua 表名 */
  sheet_name_as_table: boolean;
  /** 写回飞书：source = 当前读取的表格，custom = 指定 URL */
  feishu_write_target: 'source' | 'custom';
  feishu_write_url: string;
  /** 写回飞书：目标工作表 id，空 = 第一个工作表 */
  feishu_write_sheet_id: string;
  /** 写回飞书：起始单元格，如 A1 */
  feishu_write_start: string;
  /** 写回飞书：同时清空写入列下方的旧内容 */
  feishu_write_clear_below: boolean;
  /** 配置 → 表格：输出到 file = 普通表格（下载），feishu = 写入飞书表格 */
  config_output: 'file' | 'feishu';
  /** 配置 → 表格：普通表格的下载格式 */
  config_download_format: 'xlsx' | 'csv';
}

export const DEFAULT_OPTIONS: AppOptions = {
  table_name: 'data',
  format: 'keys',
  nested_mode: false,
  nested_rules: '',
  indent_width: 4,
  header_comment: true,
  feishu_range: '',
  active_config: 'default',
  feishu_last_token: '',
  sheet_name_as_table: false,
  feishu_write_target: 'source',
  feishu_write_url: '',
  feishu_write_sheet_id: '',
  feishu_write_start: 'A1',
  feishu_write_clear_below: false,
  config_output: 'file',
  config_download_format: 'xlsx',
};

/**
 * 工作表名 → 合法的 Lua / TS 标识符：只保留字母数字下划线，数字开头加前缀。
 * 清洗后为空（如纯中文）返回空串，调用方应保留原表名。
 */
export function tableNameFromSheetTitle(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

export const DEFAULT_FEISHU_CONFIGS: FeishuConfigs = {
  default: {
    name: '默认配置',
    app_id: '',
    app_secret: '',
    description: '默认的飞书应用配置',
  },
};

const KEY_CONFIGS = 'ttl.feishuConfigs';
const KEY_OPTIONS = 'ttl.options';

export function loadFeishuConfigs(): FeishuConfigs {
  if (typeof window === 'undefined') return { ...DEFAULT_FEISHU_CONFIGS };
  try {
    const raw = localStorage.getItem(KEY_CONFIGS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as FeishuConfigs;
    }
  } catch {
    // 损坏的存储数据按默认值处理
  }
  return { ...DEFAULT_FEISHU_CONFIGS };
}

export function saveFeishuConfigs(configs: FeishuConfigs): void {
  localStorage.setItem(KEY_CONFIGS, JSON.stringify(configs));
}

export function loadOptions(): AppOptions {
  if (typeof window === 'undefined') return { ...DEFAULT_OPTIONS };
  try {
    const raw = localStorage.getItem(KEY_OPTIONS);
    if (raw) {
      return { ...DEFAULT_OPTIONS, ...(JSON.parse(raw) as Partial<AppOptions>) };
    }
  } catch {
    // 损坏的存储数据按默认值处理
  }
  return { ...DEFAULT_OPTIONS };
}

export function saveOptions(options: AppOptions): void {
  localStorage.setItem(KEY_OPTIONS, JSON.stringify(options));
}

// ---------- 导出 / 导入 ----------

export interface ExportBundle {
  version: 1;
  type: 'table-to-lua-config';
  feishu_configs: FeishuConfigs;
  options: AppOptions;
  /** 飞书表格历史（可选，旧版导出文件没有此字段） */
  feishu_history?: FeishuHistoryEntry[];
}

export function buildExportBundle(
  configs: FeishuConfigs,
  options: AppOptions,
  history?: FeishuHistoryEntry[]
): ExportBundle {
  const bundle: ExportBundle = {
    version: 1,
    type: 'table-to-lua-config',
    feishu_configs: configs,
    options,
  };
  if (history && history.length > 0) bundle.feishu_history = history;
  return bundle;
}

export interface ImportResult {
  feishu_configs: FeishuConfigs | null;
  options: AppOptions | null;
  feishu_history: FeishuHistoryEntry[] | null;
}

/** 解析导入 JSON：支持完整导出格式，也兼容裸 feishu_configs.json（CLI 格式） */
export function parseImportJson(text: string): ImportResult {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object') {
    throw new Error('配置文件格式错误');
  }

  if ('feishu_configs' in data) {
    const bundle = data as Partial<ExportBundle>;
    return {
      feishu_configs: normalizeConfigs(bundle.feishu_configs ?? {}),
      options: bundle.options ? { ...DEFAULT_OPTIONS, ...bundle.options } : null,
      feishu_history: 'feishu_history' in bundle ? normalizeHistory(bundle.feishu_history) : null,
    };
  }

  // 裸 feishu_configs.json：顶层每个 value 都含 app_id 字段
  const entries = Object.entries(data as Record<string, unknown>);
  if (
    entries.length > 0 &&
    entries.every(([, v]) => v && typeof v === 'object' && 'app_id' in (v as object))
  ) {
    return { feishu_configs: normalizeConfigs(data as FeishuConfigs), options: null, feishu_history: null };
  }

  throw new Error('无法识别的配置文件格式');
}

function normalizeConfigs(raw: FeishuConfigs): FeishuConfigs {
  const result: FeishuConfigs = {};
  for (const [key, v] of Object.entries(raw)) {
    result[key] = {
      name: String(v?.name ?? key),
      app_id: String(v?.app_id ?? ''),
      app_secret: String(v?.app_secret ?? ''),
      description: String(v?.description ?? ''),
    };
  }
  return result;
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
