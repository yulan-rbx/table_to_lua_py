// 配置类型、localStorage 持久化、导入/导出
// 飞书配置结构与 Python 版 feishu_configs.json 完全同构（配置名 → {name, app_id, app_secret, description}）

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
  feishu_range: string;
  active_config: string;
}

export const DEFAULT_OPTIONS: AppOptions = {
  table_name: 'data',
  format: 'keys',
  nested_mode: false,
  nested_rules: '',
  indent_width: 4,
  header_comment: true,
  feishu_range: 'A:Z',
  active_config: 'default',
};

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
}

export function buildExportBundle(configs: FeishuConfigs, options: AppOptions): ExportBundle {
  return { version: 1, type: 'table-to-lua-config', feishu_configs: configs, options };
}

export interface ImportResult {
  feishu_configs: FeishuConfigs | null;
  options: AppOptions | null;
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
    };
  }

  // 裸 feishu_configs.json：顶层每个 value 都含 app_id 字段
  const entries = Object.entries(data as Record<string, unknown>);
  if (
    entries.length > 0 &&
    entries.every(([, v]) => v && typeof v === 'object' && 'app_id' in (v as object))
  ) {
    return { feishu_configs: normalizeConfigs(data as FeishuConfigs), options: null };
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
