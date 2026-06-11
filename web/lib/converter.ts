// 核心转换逻辑，逐函数移植自 ../main.py 的 TableToLuaConverter
// 输出需与 Python 版逐字符一致（缩进、注释、转义规则）

import type { Cell, DataFrame } from './dataframe';

export interface ConvertOptions {
  tableName: string;
  useFirstRowAsKeys: boolean;
  indexBased: boolean;
  nestedMode: boolean;
}

// 对应 Python 的 isalnum/isalpha/isdigit/isidentifier（均允许 Unicode 字母）
const RE_ALNUM = /^[\p{L}\p{N}]+$/u;
const RE_ALPHA = /^\p{L}+$/u;
const RE_DIGIT = /^\p{Nd}/u;
const RE_IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;
// 数字字符串模式，与 Python re.fullmatch 一致
const RE_NUMBER = /^[+-]?(?:\d+\.?\d*|\.?\d+)(?:[eE][+-]?\d+)?$/;

// Lua 保留字作为键时强制走 ["key"] 形式（Python 版会生成非法 Lua，此处修正）
const LUA_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return',
  'then', 'true', 'until', 'while',
]);

export function isValidValue(val: Cell | undefined): val is string | number | boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === 'number' && Number.isNaN(val)) return false;
  return true;
}

export function looksLikeColumnName(value: string): boolean {
  if (!value) return false;

  const commonDataValues = new Set([
    'none', 'null', 'true', 'false', 'yes', 'no',
    'gold', 'silver', 'item', 'equip', 'material', 'eco',
    'special', 'normal', 'rare', 'epic', 'legendary',
    'kill', 'collect', 'talk', 'visit', 'buy', 'sell',
    'success', 'failed', 'pending', 'active', 'inactive',
  ]);

  if (commonDataValues.has(value.toLowerCase())) return false;

  if (value.includes('_')) {
    const cleaned = value.replaceAll('_', '');
    if (RE_ALNUM.test(cleaned)) return true;
  }

  const cleaned = value.replaceAll('_', '').replaceAll('-', '');
  if (RE_ALPHA.test(cleaned) && value.length <= 6) return false;

  if (RE_ALNUM.test(cleaned) && !RE_DIGIT.test(value)) {
    return value.includes('_');
  }

  return false;
}

export function isEmptyColumnName(colRaw: Cell | undefined): boolean {
  if (colRaw === null || colRaw === undefined) return true;
  const col = String(colRaw).trim();
  return (
    col === '' ||
    col === 'None' ||
    col.startsWith('Unnamed:') ||
    col.startsWith('None.')
  );
}

export function convertValueToLua(value: Cell): string {
  if (!isValidValue(value)) return 'nil';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    const s = String(value);
    if (s.includes('e') || s.includes('E')) return s;
    if (Number.isInteger(value)) return String(value);
    return s;
  }
  const s = value.trim();
  if (RE_NUMBER.test(s)) return s;
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r');
  return `"${escaped}"`;
}

function cleanKey(key: string): string {
  return key.replaceAll(' ', '_').replaceAll('-', '_');
}

function isPlainLuaKey(key: string): boolean {
  return RE_IDENTIFIER.test(key) && !RE_DIGIT.test(key) && !LUA_KEYWORDS.has(key);
}

function keyValueLine(indent: string, key: string, luaValue: string): string {
  const ck = cleanKey(key);
  return isPlainLuaKey(ck)
    ? `${indent}${ck} = ${luaValue},`
    : `${indent}["${ck}"] = ${luaValue},`;
}

export type NestedRecord = Map<string, Cell | Map<string, Cell>[]>;

/** 移植 parse_nested_dataframe：返回 null 表示无嵌套结构（走普通解析） */
export function parseNestedDataframe(df: DataFrame): NestedRecord[] | null {
  if (df.rows.length === 0) return [];

  const result: NestedRecord[] = [];
  const columns = df.columns;
  const firstRow: Cell[] | null = df.rows.length > 0 ? df.rows[0] : null;

  const mainFields: [string, number][] = [];
  const nestedFields = new Map<string, { cols: number[]; subHeaders: string[] }>();

  let i = 0;
  let currentNestedName: string | null = null;

  while (i < columns.length) {
    const colRaw = columns[i];
    const col = colRaw !== null && colRaw !== undefined ? String(colRaw).trim() : '';
    const firstVal = firstRow && i < firstRow.length ? firstRow[i] : null;

    if (isEmptyColumnName(colRaw)) {
      if (currentNestedName && isValidValue(firstVal)) {
        const firstValStr = String(firstVal).trim();
        if (firstValStr) {
          const nf = nestedFields.get(currentNestedName)!;
          nf.cols.push(i);
          nf.subHeaders.push(firstValStr);
        }
      } else {
        currentNestedName = null;
      }
      i += 1;
      continue;
    }

    const nextColIsEmpty = i + 1 < columns.length && isEmptyColumnName(columns[i + 1]);

    if (nextColIsEmpty && isValidValue(firstVal) && typeof firstVal === 'string' && firstVal.trim()) {
      const firstValStr = firstVal.trim();
      if (looksLikeColumnName(firstValStr)) {
        currentNestedName = col;
        nestedFields.set(col, { cols: [i], subHeaders: [firstValStr] });
        i += 1;
        continue;
      }
    }

    currentNestedName = null;
    mainFields.push([col, i]);
    i += 1;
  }

  if (nestedFields.size === 0) return null;

  let currentRecord: NestedRecord | null = null;
  const currentSubHeaders = new Map<string, string[]>();

  for (const row of df.rows) {
    let isNewRecord = false;
    const mainValues = new Map<string, Cell>();
    for (const [fieldName, colIdx] of mainFields) {
      const val = row[colIdx];
      if (isValidValue(val) && String(val).trim()) {
        isNewRecord = true;
        mainValues.set(fieldName, val);
      }
    }

    const collectNestedItem = (record: NestedRecord, nestedName: string, info: { cols: number[]; subHeaders: string[] }) => {
      const nestedItem = new Map<string, Cell>();
      let hasData = false;
      const subHeaders = currentSubHeaders.get(nestedName) ?? info.subHeaders;
      info.cols.forEach((colIdx, idx) => {
        const subHeader = idx < subHeaders.length ? subHeaders[idx] : `field_${idx}`;
        const val = row[colIdx];
        if (isValidValue(val)) {
          nestedItem.set(subHeader, val);
          hasData = true;
        }
      });
      if (hasData) {
        (record.get(nestedName) as Map<string, Cell>[]).push(nestedItem);
      }
    };

    if (isNewRecord) {
      if (currentRecord !== null) result.push(currentRecord);

      currentRecord = new Map(mainValues);
      for (const nestedName of nestedFields.keys()) {
        currentRecord.set(nestedName, []);
      }

      for (const [nestedName, info] of nestedFields) {
        const firstNestedVal = row[info.cols[0]];
        if (isValidValue(firstNestedVal) && typeof firstNestedVal === 'string') {
          if (looksLikeColumnName(firstNestedVal.trim())) {
            // 子表头行，更新子表头
            const newSubHeaders: string[] = [];
            for (const colIdx of info.cols) {
              const val = row[colIdx];
              if (isValidValue(val)) {
                newSubHeaders.push(String(val).trim());
              } else {
                newSubHeaders.push(
                  newSubHeaders.length < info.subHeaders.length
                    ? info.subHeaders[newSubHeaders.length]
                    : ''
                );
              }
            }
            currentSubHeaders.set(nestedName, newSubHeaders);
          } else {
            currentSubHeaders.set(nestedName, info.subHeaders);
            collectNestedItem(currentRecord, nestedName, info);
          }
        } else {
          currentSubHeaders.set(nestedName, info.subHeaders);
        }
      }
    } else if (currentRecord !== null) {
      for (const [nestedName, info] of nestedFields) {
        collectNestedItem(currentRecord, nestedName, info);
      }
    }
  }

  if (currentRecord !== null) result.push(currentRecord);

  return result;
}

/** 移植 nested_data_to_lua_table */
export function nestedDataToLuaTable(data: NestedRecord[], tableName = 'data'): string {
  const lines: string[] = [];
  lines.push(`-- 自动生成的Lua表，共 ${data.length} 行数据`);
  lines.push(`local ${tableName} = {`);

  for (const item of data) {
    lines.push('    {');
    for (const [key, value] of item) {
      const ck = cleanKey(String(key));
      if (Array.isArray(value)) {
        if (value.length === 0) {
          lines.push(`        ${ck} = {},`);
        } else if (value.length === 1) {
          // 单个元素，直接作为对象
          lines.push(`        ${ck} = {`);
          for (const [subKey, subVal] of value[0]) {
            const sck = cleanKey(String(subKey));
            lines.push(`            ${sck} = ${convertValueToLua(subVal)},`);
          }
          lines.push('        },');
        } else {
          lines.push(`        ${ck} = {`);
          for (const subItem of value) {
            lines.push('            {');
            for (const [subKey, subVal] of subItem) {
              const sck = cleanKey(String(subKey));
              lines.push(`                ${sck} = ${convertValueToLua(subVal)},`);
            }
            lines.push('            },');
          }
          lines.push('        },');
        }
      } else {
        lines.push(keyValueLine('        ', String(key), convertValueToLua(value)));
      }
    }
    lines.push('    },');
  }

  lines.push('}');
  lines.push('');
  lines.push(`return ${tableName}`);
  return lines.join('\n');
}

/** 移植 dataframe_to_lua_table：三种输出格式 + 嵌套模式 */
export function dataframeToLuaTable(df: DataFrame, options: ConvertOptions): string {
  const { tableName, useFirstRowAsKeys, indexBased, nestedMode } = options;

  if (nestedMode) {
    const nestedData = parseNestedDataframe(df);
    if (nestedData !== null) {
      return nestedDataToLuaTable(nestedData, tableName);
    }
  }

  const lines: string[] = [];
  lines.push(`-- 自动生成的Lua表，共 ${df.rows.length} 行数据`);
  lines.push(`local ${tableName} = {`);

  if (indexBased) {
    for (const row of df.rows) {
      const rowValues = df.columns.map((_, i) => convertValueToLua(row[i] ?? null));
      lines.push(`    {${rowValues.join(', ')}},`);
    }
  } else if (useFirstRowAsKeys) {
    for (const row of df.rows) {
      lines.push('    {');
      df.columns.forEach((col, i) => {
        lines.push(keyValueLine('        ', String(col), convertValueToLua(row[i] ?? null)));
      });
      lines.push('    },');
    }
  } else {
    for (const row of df.rows) {
      lines.push('    {');
      df.columns.forEach((_, i) => {
        lines.push(`        [${i + 1}] = ${convertValueToLua(row[i] ?? null)},`);
      });
      lines.push('    },');
    }
  }

  lines.push('}');
  lines.push('');
  lines.push(`return ${tableName}`);
  return lines.join('\n');
}
