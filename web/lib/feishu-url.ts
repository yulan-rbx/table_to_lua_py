// 飞书表格 URL / token 解析，纯函数，前后端共用

/** 从飞书表格 URL 中提取 spreadsheet_token（正则与 Python 版一致） */
export function parseSpreadsheetUrl(url: string): string | null {
  const patterns = [/\/sheets\/([a-zA-Z0-9]+)/, /spreadsheetToken=([a-zA-Z0-9]+)/, /\/([a-zA-Z0-9]{20,})/];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

/** URL 或裸 token → spreadsheet_token；解析失败返回 null */
export function tryResolveSpreadsheetToken(urlOrToken: string): string | null {
  const s = urlOrToken.trim();
  if (!s) return null;
  if (s.startsWith('http')) return parseSpreadsheetUrl(s);
  return s;
}
