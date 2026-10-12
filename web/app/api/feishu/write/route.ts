import { NextResponse } from 'next/server';
import {
  errorMessage,
  getSheets,
  getTenantAccessToken,
  resolveSpreadsheetToken,
  writeRange,
} from '@/lib/server/feishu';
import { buildWritePlan, parseCellRef, planSpan, type WriteMode } from '@/lib/feishu-write';

export async function POST(req: Request) {
  try {
    const { appId, appSecret, url, sheetId, startCell, text, mode } = await req.json();
    if (!appId || !appSecret || !url) {
      return NextResponse.json({ error: '缺少参数：appId / appSecret / url' }, { status: 400 });
    }
    if (typeof text !== 'string' || !text) {
      return NextResponse.json({ error: '没有可写入的内容' }, { status: 400 });
    }
    const start = parseCellRef(String(startCell ?? '') || 'A1');
    if (!start) {
      return NextResponse.json({ error: '起始单元格格式错误，应形如 A1 或 sheetId!B3' }, { status: 400 });
    }
    const writeMode: WriteMode = mode === 'cell' ? 'cell' : 'lines';
    let plan;
    try {
      plan = buildWritePlan(text, writeMode, start);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
    }

    const spreadsheetToken = resolveSpreadsheetToken(url);
    const token = await getTenantAccessToken(appId, appSecret);

    // 工作表优先级：起始单元格自带前缀 > sheetId 参数 > 第一个工作表
    let sid: string = start.sheet || sheetId || '';
    if (!sid) {
      const sheets = await getSheets(token, spreadsheetToken);
      if (sheets.length === 0) {
        return NextResponse.json({ error: '电子表格中没有工作表' }, { status: 502 });
      }
      sid = sheets[0].sheetId;
    }

    // 分块顺序写入；中途失败时前面的块已写入，错误信息里带上进度
    for (let i = 0; i < plan.length; i++) {
      try {
        await writeRange(token, spreadsheetToken, `${sid}!${plan[i].range}`, plan[i].values);
      } catch (e) {
        const progress = plan.length > 1 ? `（第 ${i + 1}/${plan.length} 块失败，之前的块已写入）` : '';
        return NextResponse.json({ error: `${errorMessage(e)}${progress}` }, { status: 502 });
      }
    }

    const rows = plan.reduce((n, c) => n + c.values.length, 0);
    return NextResponse.json({ sheetId: sid, range: planSpan(plan), rows });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 502 });
  }
}
