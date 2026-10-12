// 写回飞书：起始单元格解析与写入计划（纯函数，前后端共用）

/** 飞书单元格最多 50000 字符 */
export const FEISHU_CELL_MAX_CHARS = 50000;
/** 飞书单次写入最多 5000 行 */
export const FEISHU_WRITE_MAX_ROWS = 5000;

/** lines = 每行文本写入一个单元格（同一列向下）；cell = 整段写入起始单元格 */
export type WriteMode = 'lines' | 'cell';

export interface CellRef {
  /** 起始单元格自带的工作表前缀（"sheetId!A1" 中的 sheetId），没有则为空 */
  sheet: string;
  /** 列字母，大写 */
  col: string;
  /** 行号，从 1 开始 */
  row: number;
}

export interface WriteChunk {
  /** 不含工作表前缀的范围，如 "B3:B5002" */
  range: string;
  values: string[][];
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
  return { sheet, col: m[1].toUpperCase(), row: Number(m[2]) };
}

/** 文本 → 写入计划；按 5000 行分块，单元格超长时抛错 */
export function buildWritePlan(text: string, mode: WriteMode, start: CellRef): WriteChunk[] {
  // 去掉末尾换行，避免多写一个空行
  const body = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const cells = mode === 'cell' ? [body] : body.split('\n');

  const tooLong = cells.findIndex((c) => c.length > FEISHU_CELL_MAX_CHARS);
  if (tooLong >= 0) {
    throw new Error(
      mode === 'cell'
        ? `内容 ${cells[0].length} 字符，超过飞书单元格上限 ${FEISHU_CELL_MAX_CHARS}，请改用「逐行写入」`
        : `第 ${tooLong + 1} 行超过飞书单元格上限 ${FEISHU_CELL_MAX_CHARS} 字符`
    );
  }

  const chunks: WriteChunk[] = [];
  for (let i = 0; i < cells.length; i += FEISHU_WRITE_MAX_ROWS) {
    const part = cells.slice(i, i + FEISHU_WRITE_MAX_ROWS);
    const first = start.row + i;
    const last = first + part.length - 1;
    chunks.push({
      range: `${start.col}${first}:${start.col}${last}`,
      values: part.map((c) => [c]),
    });
  }
  return chunks;
}

/** 写入计划覆盖的整体范围（用于确认提示 / 结果展示） */
export function planSpan(chunks: WriteChunk[]): string {
  if (chunks.length === 0) return '';
  const first = chunks[0].range.split(':')[0];
  const last = chunks[chunks.length - 1].range.split(':')[1];
  return first === last ? first : `${first}:${last}`;
}
