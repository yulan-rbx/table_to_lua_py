// 前端调用飞书代理 API 路由的封装

import { valuesToDataFrame, type Cell, type DataFrame } from './dataframe';

export interface FeishuCredentials {
  appId: string;
  appSecret: string;
}

export interface FeishuSheetInfo {
  sheetId: string;
  title: string;
}

export interface FeishuSheetsResult {
  spreadsheetToken: string;
  title: string;
  sheets: FeishuSheetInfo[];
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error ?? `请求失败 (${resp.status})`);
  }
  return data as T;
}

export async function validateFeishuConfig(cred: FeishuCredentials): Promise<void> {
  await post<{ ok: boolean }>('/api/feishu/validate', cred);
}

export async function fetchFeishuSheets(
  cred: FeishuCredentials,
  url: string
): Promise<FeishuSheetsResult> {
  const data = await post<Partial<FeishuSheetsResult>>('/api/feishu/sheets', { ...cred, url });
  return {
    spreadsheetToken: data.spreadsheetToken ?? '',
    title: data.title ?? '',
    sheets: data.sheets ?? [],
  };
}

export async function fetchFeishuData(
  cred: FeishuCredentials,
  url: string,
  sheetId?: string,
  range?: string
): Promise<DataFrame> {
  const data = await post<{ values: Cell[][] }>('/api/feishu/data', {
    ...cred,
    url,
    sheetId,
    range,
  });
  return valuesToDataFrame(data.values ?? []);
}

export interface FeishuWriteResult {
  sheetId: string;
  sheetTitle: string;
  range: string;
  rows: number;
  /** 清空的旧行数 */
  cleared: number;
}

export async function writeFeishuGrid(
  cred: FeishuCredentials,
  url: string,
  params: { sheetId?: string; startCell: string; values: (string | number)[][]; clearBelow: boolean }
): Promise<FeishuWriteResult> {
  return post<FeishuWriteResult>('/api/feishu/write', { ...cred, url, ...params });
}
