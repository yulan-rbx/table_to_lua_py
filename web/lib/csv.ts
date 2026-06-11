// CSV / 粘贴文本解析：编码检测 + papaparse
// 对应 Python 版 read_table 的 CSV 分支（keep_default_na=False, na_values=['']）

import Papa from 'papaparse';
import { fromRows, type Cell, type DataFrame } from './dataframe';

/** 解码 CSV 字节：先 UTF-8（严格），失败回退 GBK（覆盖 GB2312）；BOM 自动剥离 */
export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('gbk').decode(buffer);
  }
}

/** CSV 文本 → DataFrame：首行为表头，空字符串映射为 null（对应 NaN） */
export function parseCsvText(text: string): DataFrame {
  const result = Papa.parse<string[]>(text, {
    header: false,
    skipEmptyLines: true,
    dynamicTyping: false,
  });
  const rows = result.data;
  if (rows.length === 0) {
    return { columns: [], rows: [] };
  }
  const header = rows[0];
  const dataRows: Cell[][] = rows.slice(1).map((row) =>
    row.map((v) => (v === '' ? null : v))
  );
  return fromRows(header, dataRows);
}

export async function parseCsvFile(file: File): Promise<DataFrame> {
  const buffer = await file.arrayBuffer();
  return parseCsvText(decodeCsvBuffer(buffer));
}
