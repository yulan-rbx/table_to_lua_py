// 服务端飞书 API 封装，移植自 ../feishu_api.py
// 凭据随请求传入，不落盘、不打日志；token 做 best-effort 热实例缓存

const BASE_URL = 'https://open.feishu.cn';

export class FeishuAPIError extends Error {}

interface CachedToken {
  token: string;
  expiresAt: number; // ms 时间戳
}

const tokenCache = new Map<string, CachedToken>();

export async function getTenantAccessToken(appId: string, appSecret: string): Promise<string> {
  const cached = tokenCache.get(appId);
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
  tokenCache.set(appId, { token, expiresAt: Date.now() + (data.expire - 300) * 1000 });
  return token;
}

async function feishuRequest(token: string, endpoint: string): Promise<Record<string, unknown>> {
  const resp = await fetch(`${BASE_URL}${endpoint}`, {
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
}

export async function getSheets(token: string, spreadsheetToken: string): Promise<SheetInfo[]> {
  const data = await feishuRequest(
    token,
    `/open-apis/sheets/v3/spreadsheets/${spreadsheetToken}/sheets/query`
  );
  const sheets =
    ((data.data as Record<string, unknown>)?.sheets as Record<string, unknown>[]) ?? [];
  return sheets.map((s) => ({
    sheetId: String(s.sheet_id ?? ''),
    title: String(s.title ?? ''),
  }));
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

/** 从飞书表格 URL 中提取 spreadsheet_token（正则与 Python 版一致） */
export function parseSpreadsheetUrl(url: string): string | null {
  const patterns = [/\/sheets\/([a-zA-Z0-9]+)/, /spreadsheetToken=([a-zA-Z0-9]+)/, /\/([a-zA-Z0-9]{20,})/];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

/** URL 或裸 token → spreadsheet_token */
export function resolveSpreadsheetToken(urlOrToken: string): string {
  if (urlOrToken.startsWith('http')) {
    const token = parseSpreadsheetUrl(urlOrToken);
    if (!token) throw new FeishuAPIError('无法从URL中提取表格token');
    return token;
  }
  return urlOrToken.trim();
}
