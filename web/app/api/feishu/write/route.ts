import { NextResponse } from 'next/server';
import {
  addDimension,
  errorMessage,
  getSheets,
  getTenantAccessToken,
  resolveSpreadsheetToken,
  writeRange,
} from '@/lib/server/feishu';
import { buildGridPlan, gridSpan, parseCellRef } from '@/lib/feishu-write';
import type { GridCell } from '@/lib/config-to-table';

function isGrid(v: unknown): v is GridCell[][] {
  return (
    Array.isArray(v) &&
    v.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string' || typeof c === 'number'))
  );
}

export async function POST(req: Request) {
  try {
    const { appId, appSecret, url, sheetId, startCell, values, clearBelow } = await req.json();
    if (!appId || !appSecret || !url) {
      return NextResponse.json({ error: '缺少参数：appId / appSecret / url' }, { status: 400 });
    }
    if (!isGrid(values) || values.length === 0) {
      return NextResponse.json({ error: '没有可写入的内容' }, { status: 400 });
    }
    const start = parseCellRef(String(startCell ?? '') || 'A1');
    if (!start) {
      return NextResponse.json({ error: '起始单元格格式错误，应形如 A1 或 sheetId!B3' }, { status: 400 });
    }
    const width = Math.max(...values.map((r) => r.length));

    const spreadsheetToken = resolveSpreadsheetToken(url);
    const token = await getTenantAccessToken(appId, appSecret);

    // 工作表优先级：起始单元格自带前缀 > sheetId 参数 > 第一个工作表
    const sheets = await getSheets(token, spreadsheetToken);
    if (sheets.length === 0) {
      return NextResponse.json({ error: '电子表格中没有工作表' }, { status: 502 });
    }
    const sid: string = start.sheet || sheetId || sheets[0].sheetId;
    const sheet = sheets.find((s) => s.sheetId === sid);
    if (!sheet) {
      return NextResponse.json({ error: `找不到工作表 ${sid}` }, { status: 400 });
    }

    // 清空下方旧内容：用空串补到工作表末行（仅限写入的列范围）
    const rowCount = sheet.rowCount ?? 0;
    let grid: GridCell[][] = values;
    const lastDataRow = start.row + values.length - 1;
    if (clearBelow && rowCount > lastDataRow) {
      grid = [...values, ...Array.from({ length: rowCount - lastDataRow }, () => [] as GridCell[])];
    }

    let plan;
    try {
      plan = buildGridPlan(grid, start);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
    }

    // 写入范围超出工作表大小时先扩容
    const needRows = start.row + grid.length - 1 - rowCount;
    const needCols = start.col + width - 1 - (sheet.colCount ?? 0);
    if (rowCount > 0 && needRows > 0) await addDimension(token, spreadsheetToken, sid, 'ROWS', needRows);
    if ((sheet.colCount ?? 0) > 0 && needCols > 0) {
      await addDimension(token, spreadsheetToken, sid, 'COLUMNS', needCols);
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

    return NextResponse.json({
      sheetId: sid,
      sheetTitle: sheet.title,
      range: gridSpan(values.length, width, start),
      rows: values.length,
      cleared: grid.length - values.length,
    });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 502 });
  }
}
