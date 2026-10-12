import { NextResponse } from 'next/server';
import {
  errorMessage,
  getSheets,
  getSpreadsheetTitle,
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
    const [sheets, title] = await Promise.all([
      getSheets(token, spreadsheetToken),
      getSpreadsheetTitle(token, spreadsheetToken),
    ]);
    return NextResponse.json({
      spreadsheetToken,
      title,
      sheets: sheets.map(({ sheetId, title }) => ({ sheetId, title })),
    });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 502 });
  }
}
