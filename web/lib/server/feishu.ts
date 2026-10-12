// 服务端飞书 API 封装，移植自 ../feishu_api.py
// 凭据随请求传入，不落盘、不打日志；token 做 best-effort 热实例缓存

import { createHash } from 'node:crypto';
import { tryResolveSpreadsheetToken } from '../feishu-url';

const BASE_URL = 'https://open.feishu.cn';

export class FeishuAPIError extends Error {}

interface CachedToken {
  token: string;
  expiresAt: number; // ms 时间戳
}

const tokenCache = new Map<string, CachedToken>();

/** 缓存键同时绑定 appId 与 secret，换 secret 后不会复用旧 token；secret 只以哈希形式驻留内存 */
function cacheKey(appId: string, appSecret: string): string {
  return `${appId}:${createHash('sha256').update(appSecret).digest('hex')}`;
}

export async function getTenantAccessToken(appId: string, appSecret: string): Promise<string> {
  const key = cacheKey(appId, appSecret);
  const cached = tokenCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.token;
  }

  const resp = await fetch(`${BASE_URL}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const data = await resp.json();
  if (data.code !== 0) {
    throw new FeishuAPIError(`获取访问令牌失败: ${data.msg ?? '未知错误'}`);
  }
  const token = data.tenant_access_token as string;
  // 提前5分钟过期
  tokenCache.set(key, { token, expiresAt: Date.now() + (data.expire - 300) * 1000 });
  return token;
}

async function feishuRequest(
  token: string,
  endpoint: string,
  init: { method?: string; body?: unknown } = {}
): Promise<Record<string, unknown>> {
  const resp = await fetch(`${BASE_URL}${endpoint}`, {
    method: init.method ?? 'GET',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
  const data = await resp.json();
  if (data.code !== 0) {
    throw new FeishuAPIError(`API请求失败: ${data.msg ?? '未知错误'}`);
  }
  return data;
}

export interface SheetInfo {
  sheetId: string;
  title: string;
  /** 工作表当前行数 / 列数（写入前用于扩容和清空） */
  rowCount?: number;
  colCount?: number;
}

export async function getSheets(token: string, spreadsheetToken: string): Promise<SheetInfo[]> {
  const data = await feishuRequest(
    token,
    `/open-apis/sheets/v3/spreadsheets/${spreadsheetToken}/sheets/query`
  );
  const sheets =
    ((data.data as Record<string, unknown>)?.sheets as Record<string, unknown>[]) ?? [];
  return sheets.map((s) => {
    const grid = s.grid_properties as Record<string, unknown> | undefined;
    return {
      sheetId: String(s.sheet_id ?? ''),
      title: String(s.title ?? ''),
      rowCount: Number(grid?.row_count) || 0,
      colCount: Number(grid?.column_count) || 0,
    };
  });
}

/** 表格文件名；获取失败返回空串，不阻断主流程 */
export async function getSpreadsheetTitle(token: string, spreadsheetToken: string): Promise<string> {
  try {
    const data = await feishuRequest(token, `/open-apis/sheets/v3/spreadsheets/${spreadsheetToken}`);
    const spreadsheet = (data.data as Record<string, unknown>)?.spreadsheet as
      | Record<string, unknown>
      | undefined;
    return String(spreadsheet?.title ?? '');
  } catch {
    return '';
  }
}

export async function readRange(
  token: string,
  spreadsheetToken: string,
  rangeSpec: string
): Promise<unknown[][]> {
  const params = new URLSearchParams({
    valueRenderOption: 'ToString',
    dateTimeRenderOption: 'FormattedString',
  });
  const data = await feishuRequest(
    token,
    `/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/values/${encodeURIComponent(rangeSpec)}?${params}`
  );
  const d = data.data as Record<string, unknown> | undefined;
  const valueRange = d?.valueRange as Record<string, unknown> | undefined;
  return (valueRange?.values as unknown[][]) ?? [];
}

/** 向单个范围写入二维数组（覆盖原值）；需要应用对表格有编辑权限 */
export async function writeRange(
  token: string,
  spreadsheetToken: string,
  rangeSpec: string,
  values: unknown[][]
): Promise<void> {
  await feishuRequest(token, `/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/values`, {
    method: 'PUT',
    body: { valueRange: { range: rangeSpec, values } },
  });
}

/** 在工作表末尾追加行 / 列（飞书单次最多 5000） */
export async function addDimension(
  token: string,
  spreadsheetToken: string,
  sheetId: string,
  majorDimension: 'ROWS' | 'COLUMNS',
  length: number
): Promise<void> {
  for (let left = length; left > 0; left -= 5000) {
    await feishuRequest(token, `/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/dimension_range`, {
      method: 'POST',
      body: { dimension: { sheetId, majorDimension, length: Math.min(5000, left) } },
    });
  }
}

/** URL 或裸 token → spreadsheet_token */
export function resolveSpreadsheetToken(urlOrToken: string): string {
  const token = tryResolveSpreadsheetToken(urlOrToken);
  if (!token) throw new FeishuAPIError('无法从URL中提取表格token');
  return token;
}

/** 路由统一错误文案：飞书业务错误原样返回，其余附上异常信息便于排查（不含凭据） */
export function errorMessage(e: unknown): string {
  if (e instanceof FeishuAPIError) return e.message;
  const detail = e instanceof Error ? e.message : String(e);
  return detail ? `网络请求失败: ${detail}` : '网络请求失败';
}
