'use client';

import { useMemo, useState } from 'react';
import type { Cell, DataFrame } from '@/lib/dataframe';
import { isRepeatedHeaderRow, type ColumnStructure } from '@/lib/converter';

interface Props {
  df: DataFrame;
  structure: ColumnStructure | null;
  nestedMode: boolean;
  maxRows?: number;
}

function cellText(val: Cell | undefined): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && Number.isNaN(val)) return '';
  return String(val);
}

export default function DataPreview({ df, structure, nestedMode, maxRows = 50 }: Props) {
  const [collapsed, setCollapsed] = useState(false);

  // 每列归属：main / 嵌套字段名 / 未识别
  const colRole = useMemo(() => {
    const roles = new Array<{ kind: 'plain' | 'main' | 'nested'; nestedName?: string }>(
      df.columns.length
    ).fill({ kind: 'plain' });
    if (!nestedMode || !structure) return roles;
    const result = roles.slice();
    for (const { col, arrayCols } of structure.mainFields) {
      for (const c of [col, ...(arrayCols ?? [])]) result[c] = { kind: 'main' };
    }
    for (const info of structure.nestedFields) {
      for (const c of info.cols) result[c] = { kind: 'nested', nestedName: info.name };
    }
    return result;
  }, [df.columns.length, structure, nestedMode]);

  // 嵌套子表头行（第二表头行）
  const subHeaderRow = useMemo(() => {
    if (!nestedMode || !structure) return null;
    const cells = new Array<string>(df.columns.length).fill('');
    for (const info of structure.nestedFields) {
      info.cols.forEach((c, idx) => {
        cells[c] = info.subHeaders[idx] ?? '';
      });
    }
    return cells;
  }, [df.columns.length, structure, nestedMode]);

  const isHeaderEchoRow = (row: Cell[]): boolean => {
    if (!nestedMode || !structure) return false;
    return structure.nestedFields.some((info) => isRepeatedHeaderRow(row, info));
  };

  const rows = df.rows.slice(0, maxRows);

  const headCellClass = (i: number) => {
    const role = colRole[i];
    if (role.kind === 'main') return 'border-emerald-700 bg-emerald-950/60 text-emerald-300';
    if (role.kind === 'nested') return 'border-sky-700 bg-sky-950/60 text-sky-300';
    return 'border-zinc-700 bg-zinc-800 text-zinc-300';
  };

  const bodyCellClass = (i: number) => {
    const role = colRole[i];
    if (role.kind === 'main') return 'border-zinc-800 bg-emerald-950/20';
    if (role.kind === 'nested') return 'border-zinc-800 bg-sky-950/20';
    return 'border-zinc-800';
  };

  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-300">数据预览</h2>
        <div className="flex items-center gap-3">
          {nestedMode && (
            <span className="text-[10px] text-zinc-500">
              <span className="mr-2 rounded bg-emerald-950/60 px-1.5 py-0.5 text-emerald-300">主字段</span>
              <span className="rounded bg-sky-950/60 px-1.5 py-0.5 text-sky-300">嵌套字段</span>
              {nestedMode && !structure && (
                <span className="ml-2 text-amber-400">未检测到嵌套结构</span>
              )}
            </span>
          )}
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="text-xs text-zinc-400 hover:text-zinc-200"
          >
            {collapsed ? '展开 ▾' : '收起 ▴'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-3 max-h-80 overflow-auto rounded-md border border-zinc-700">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0">
              <tr>
                {df.columns.map((col, i) => {
                  const role = colRole[i];
                  return (
                    <th
                      key={i}
                      className={`border px-2 py-1 text-left font-medium whitespace-nowrap ${headCellClass(i)}`}
                    >
                      {role.kind === 'nested' ? (
                        <span title={`嵌套字段 ${role.nestedName}`}>
                          {cellText(col) || role.nestedName}
                        </span>
                      ) : (
                        cellText(col) || <span className="text-zinc-600">(空)</span>
                      )}
                    </th>
                  );
                })}
              </tr>
              {subHeaderRow && (
                <tr>
                  {subHeaderRow.map((s, i) => (
                    <th
                      key={i}
                      className={`border px-2 py-1 text-left font-normal italic whitespace-nowrap ${
                        s ? 'border-sky-800 bg-sky-950/40 text-sky-400' : 'border-zinc-700 bg-zinc-800/80 text-zinc-600'
                      }`}
                    >
                      {s}
                    </th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {rows.map((row, ri) => {
                const echo = isHeaderEchoRow(row);
                return (
                  <tr key={ri} className={echo ? 'opacity-40' : ''} title={echo ? '重复表头行（转换时跳过）' : undefined}>
                    {df.columns.map((_, ci) => (
                      <td
                        key={ci}
                        className={`border px-2 py-1 whitespace-nowrap text-zinc-300 ${bodyCellClass(ci)}`}
                      >
                        {cellText(row[ci])}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!collapsed && df.rows.length > maxRows && (
        <p className="mt-2 text-[11px] text-zinc-500">
          仅显示前 {maxRows} 行，共 {df.rows.length} 行
        </p>
      )}
    </section>
  );
}
