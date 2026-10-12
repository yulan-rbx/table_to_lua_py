// Lua / TypeScript / JSON 三种输出共用的中间层：把 DataFrame 整理为记录列表，并统一值转换口径

import type { Cell, DataFrame } from './dataframe';
import {
  extractSingleFields,
  groupFlatColumns,
  isValidValue,
  mainFieldValue,
  parseNestedDataframe,
  ValueList,
  type ConvertOptions,
  type NestedRecord,
} from './converter';

const RE_NUMBER = /^[+-]?(?:\d+\.?\d*|\.?\d+)(?:[eE][+-]?\d+)?$/;

/** 与 Lua 输出同口径：空格 / 连字符转下划线 */
export function cleanKey(key: string): string {
  return key.replaceAll(' ', '_').replaceAll('-', '_');
}

export type JsPrimitive = number | string | boolean;

/** 与 convertValueToLua 同口径：数字字符串转为数字，其余保留字符串 */
export function cellToJsValue(value: Cell): JsPrimitive {
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  const s = String(value).trim();
  if (RE_NUMBER.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return String(value);
}

/** 记录形式（对象数组）还是纯二维数组 */
export function useRecordForm(df: DataFrame, options: ConvertOptions): boolean {
  return (
    options.useFirstRowAsKeys ||
    (options.nestedMode && parseNestedDataframe(df, options.nestedRules) !== null)
  );
}

/** 将 DataFrame 统一整理为记录列表（复用嵌套解析；平铺时每行一条记录，跳过空值） */
export function buildRecords(df: DataFrame, options: ConvertOptions): NestedRecord[] {
  if (options.nestedMode) {
    const nested = parseNestedDataframe(df, options.nestedRules);
    if (nested !== null) {
      // 单对象模式字段：把对象数组合并为单个对象（后覆盖前）
      const singles = extractSingleFields(options.nestedRules);
      if (singles.size > 0) {
        for (const record of nested) {
          for (const name of singles) {
            const v = record.get(name);
            if (Array.isArray(v)) {
              const merged = new Map<string, Cell>();
              for (const item of v) {
                for (const [k, val] of item) merged.set(k, val);
              }
              record.set(name, merged);
            }
          }
        }
      }
      return nested;
    }
  }
  const records: NestedRecord[] = [];
  for (const row of df.rows) {
    const record: NestedRecord = new Map();
    for (const field of groupFlatColumns(df.columns)) {
      const val = mainFieldValue(row, field);
      if (val instanceof ValueList || isValidValue(val)) record.set(field.name, val);
    }
    records.push(record);
  }
  return records;
}
