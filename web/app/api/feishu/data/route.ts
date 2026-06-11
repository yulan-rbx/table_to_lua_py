import { NextResponse } from 'next/server';
import {
  FeishuAPIError,
  getSheets,
  getTenantAccessToken,
  readRange,
  resolveSpreadsheetToken,
} from '@/lib/server/feishu';

export async function POST(req: Request) {
  try {
    const { appId, appSecret, url, sheetId, range } = await req.json();
    if (!appId || !appSecret || !url) {
      return NextResponse.json({ error: '缺少参数：appId / appSecret / url' }, { status: 400 });
    }
    const spreadsheetToken = resolveSpreadsheetToken(url);
    const token = await getTenantAccessToken(appId, appSecret);

    // range 拼接规则与 Python 版一致：无 sheetId 取第一个工作表；不含 "!" 时拼 sheetId 前缀
    let sid: string = sheetId || '';
    if (!sid) {
      const sheets = await getSheets(token, spreadsheetToken);
      if (sheets.length === 0) {
        return NextResponse.json({ error: '电子表格中没有工作表' }, { status: 502 });
      }
      sid = sheets[0].sheetId;
    }
    let rangeSpec: string = range || 'A:Z';
    if (!rangeSpec.includes('!')) {
      rangeSpec = `${sid}!${rangeSpec}`;
    }

    const values = await readRange(token, spreadsheetToken, rangeSpec);
    return NextResponse.json({ values });
  } catch (e) {
    const msg = e instanceof FeishuAPIError ? e.message : '网络请求失败';
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
