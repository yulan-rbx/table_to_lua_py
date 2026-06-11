// Excel (.xlsx/.xls) 纯前端解析（SheetJS）

import * as XLSX from 'xlsx';
import { fromRows, type Cell, type DataFrame } from './dataframe';

export interface ExcelWorkbook {
  sheetNames: string[];
  workbook: XLSX.WorkBook;
}

export async function readExcelFile(file: File): Promise<ExcelWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  return { sheetNames: workbook.SheetNames, workbook };
}

/** 取指定 sheet（默认第一个），首行作为表头 */
export function sheetToDataFrame(wb: ExcelWorkbook, sheetName?: string): DataFrame {
  const name = sheetName && wb.sheetNames.includes(sheetName) ? sheetName : wb.sheetNames[0];
  if (!name) return { columns: [], rows: [] };
  const ws = wb.workbook.Sheets[name];
  const rows = XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, defval: null });
  if (rows.length === 0) return { columns: [], rows: [] };
  const dataRows = rows.slice(1).map((row) =>
    row.map((v) => (typeof v === 'string' && v === '' ? null : v))
  );
  return fromRows(rows[0], dataRows);
}
