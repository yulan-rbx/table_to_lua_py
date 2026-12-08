// 配置 → 普通表格：把二维数组导出为 CSV / Excel 文件（纯前端）

import * as XLSX from 'xlsx';
import type { Grid } from './config-to-table';

function csvField(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 二维数组 → CSV 文本（短行按最宽行补空，换行用 CRLF） */
export function gridToCsv(grid: Grid): string {
  const width = Math.max(0, ...grid.map((r) => r.length));
  return grid
    .map((row) => Array.from({ length: width }, (_, i) => csvField(row[i] ?? '')).join(','))
    .join('\r\n');
}

/** 二维数组 → xlsx 文件字节 */
export function gridToXlsx(grid: Grid, sheetName = 'Sheet1'): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(grid);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || 'Sheet1');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

/** 下载文件名：去掉原扩展名与非法字符，空时用 data */
export function exportBaseName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '').replace(/[\\/:*?"<>|（）()]+/g, '_').trim();
  return base.replace(/^_+|_+$/g, '') || 'data';
}

function saveBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadGrid(grid: Grid, baseName: string, format: 'xlsx' | 'csv'): string {
  const filename = `${baseName}.${format}`;
  if (format === 'csv') {
    // 带 BOM，Excel 直接打开中文不乱码
    saveBlob(filename, new Blob(['﻿' + gridToCsv(grid)], { type: 'text/csv;charset=utf-8' }));
  } else {
    saveBlob(
      filename,
      new Blob([gridToXlsx(grid, baseName)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
  }
  return filename;
}
