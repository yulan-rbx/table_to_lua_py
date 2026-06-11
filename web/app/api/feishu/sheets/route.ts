import { NextResponse } from 'next/server';
import {
  FeishuAPIError,
  getSheets,
  getTenantAccessToken,
  resolveSpreadsheetToken,
} from '@/lib/server/feishu';

export async function POST(req: Request) {
  try {
    const { appId, appSecret, url } = await req.json();
    if (!appId || !appSecret || !url) {
      return NextResponse.json({ error: '缺少参数：appId / appSecret / url' }, { status: 400 });
    }
    const spreadsheetToken = resolveSpreadsheetToken(url);
    const token = await getTenantAccessToken(appId, appSecret);
    const sheets = await getSheets(token, spreadsheetToken);
    return NextResponse.json({ spreadsheetToken, sheets });
  } catch (e) {
    const msg = e instanceof FeishuAPIError ? e.message : '网络请求失败';
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
