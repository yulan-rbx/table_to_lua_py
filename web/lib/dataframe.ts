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
 * 行数 > 1 且首行所有非空值均为非空字符串时，首行作为列名。
 * 飞书 valueRenderOption=ToString 时空单元格返回 ''，先统一规整为 null（与 Excel / CSV 一致） */
export function valuesToDataFrame(rawValues: Cell[][]): DataFrame {
  if (!rawValues || rawValues.length === 0) {
    return { columns: [], rows: [] };
  }
  const values = rawValues.map((row) =>
    (row ?? []).map((v) => (v === undefined || (typeof v === 'string' && v.trim() === '') ? null : v))
  );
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
