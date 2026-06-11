// 简化版 DataFrame：columns 为表头（空列名保留为 ''），rows 为数据行
// Cell 为 null 表示空值（对应 pandas NaN / Lua nil）

export type Cell = string | number | boolean | null;

export interface DataFrame {
  columns: string[];
  rows: Cell[][];
}

/** 将二维数组规整为 DataFrame：首行为表头，短行按列数补 null */
export function fromRows(header: Cell[], dataRows: Cell[][]): DataFrame {
  const columns = header.map((c) => (c === null || c === undefined ? '' : String(c)));
  const rows = dataRows.map((row) => {
    const r: Cell[] = [];
    for (let i = 0; i < columns.length; i++) {
      const v = row[i];
      r.push(v === undefined ? null : v);
    }
    return r;
  });
  return { columns, rows };
}

/** 飞书/Excel 二维数组 → DataFrame，复刻 get_sheet_data_as_dataframe 的表头提升逻辑：
 * 行数 > 1 且首行所有非空值均为非空字符串时，首行作为列名 */
export function valuesToDataFrame(values: Cell[][]): DataFrame {
  if (!values || values.length === 0) {
    return { columns: [], rows: [] };
  }
  const width = Math.max(...values.map((r) => r.length));
  const indexColumns = Array.from({ length: width }, (_, i) => String(i));
  if (values.length > 1) {
    const firstRow = values[0];
    const allHeaderLike = firstRow.every(
      (val) => val === null || val === undefined || (typeof val === 'string' && val.trim() !== '')
    );
    if (allHeaderLike) {
      return fromRows(
        Array.from({ length: width }, (_, i) => firstRow[i] ?? null),
        values.slice(1)
      );
    }
  }
  return fromRows(indexColumns, values);
}
