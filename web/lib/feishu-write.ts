// 写回飞书：起始单元格解析与写入计划（纯函数，前后端共用）

import type { GridCell } from './config-to-table';

/** 飞书单元格最多 50000 字符 */
export const FEISHU_CELL_MAX_CHARS = 50000;
/** 飞书单次写入最多 5000 行、100 列 */
export const FEISHU_WRITE_MAX_ROWS = 5000;
export const FEISHU_WRITE_MAX_COLS = 100;

export interface CellRef {
  /** 起始单元格自带的工作表前缀（"sheetId!A1" 中的 sheetId），没有则为空 */
  sheet: string;
  /** 列号，从 1 开始 */
  col: number;
  /** 行号，从 1 开始 */
  row: number;
}

export interface WriteChunk {
  /** 不含工作表前缀的范围，如 "B3:D5002" */
  range: string;
  values: GridCell[][];
}

/** 列字母 → 列号（A = 1） */
export function colToNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** 列号 → 列字母（1 = A） */
export function numberToCol(n: number): string {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 解析 "A1" / "b12" / "sheetId!C3"；格式不对返回 null */
export function parseCellRef(text: string): CellRef | null {
  const s = text.trim();
  const bang = s.lastIndexOf('!');
  const sheet = bang >= 0 ? s.slice(0, bang).trim() : '';
  const cell = bang >= 0 ? s.slice(bang + 1).trim() : s;
  const m = cell.match(/^([A-Za-z]{1,3})([1-9][0-9]*)$/);
  if (!m) return null;
  if (bang >= 0 && !sheet) return null;
  return { sheet, col: colToNumber(m[1]), row: Number(m[2]) };
}

export function cellName(col: number, row: number): string {
  return `${numberToCol(col)}${row}`;
}

/** 二维数组 → 写入计划：补齐为矩形，按 5000 行 × 100 列分块；单元格超长时抛错 */
export function buildGridPlan(grid: GridCell[][], start: CellRef): WriteChunk[] {
  const width = Math.max(0, ...grid.map((r) => r.length));
  if (grid.length === 0 || width === 0) return [];
  const rect = grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));

  rect.forEach((r, ri) =>
    r.forEach((v, ci) => {
      if (typeof v === 'string' && v.length > FEISHU_CELL_MAX_CHARS) {
        throw new Error(
          `${cellName(start.col + ci, start.row + ri)} 内容 ${v.length} 字符，超过飞书单元格上限 ${FEISHU_CELL_MAX_CHARS}`
        );
      }
    })
  );

  const chunks: WriteChunk[] = [];
  for (let r = 0; r < rect.length; r += FEISHU_WRITE_MAX_ROWS) {
    const rows = rect.slice(r, r + FEISHU_WRITE_MAX_ROWS);
    for (let c = 0; c < width; c += FEISHU_WRITE_MAX_COLS) {
      const values = rows.map((row) => row.slice(c, c + FEISHU_WRITE_MAX_COLS));
      const first = cellName(start.col + c, start.row + r);
      const last = cellName(start.col + c + values[0].length - 1, start.row + r + values.length - 1);
      chunks.push({ range: `${first}:${last}`, values });
    }
  }
  return chunks;
}

/** 写入区域的整体范围（用于确认提示 / 结果展示） */
export function gridSpan(rows: number, cols: number, start: CellRef): string {
  if (rows === 0 || cols === 0) return '';
  const first = cellName(start.col, start.row);
  const last = cellName(start.col + cols - 1, start.row + rows - 1);
  return first === last ? first : `${first}:${last}`;
}
