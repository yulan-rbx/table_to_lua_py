// TypeScript 配置导出：与 Lua 输出同源（复用嵌套解析），生成 interface + 数据常量
// 仅为 web 端新增能力，无需与 Python 基准对齐

import type { Cell, DataFrame } from './dataframe';
import {
  extractSingleFields,
  isValidValue,
  parseNestedDataframe,
  type ConvertOptions,
  type NestedRecord,
} from './converter';

const RE_NUMBER = /^[+-]?(?:\d+\.?\d*|\.?\d+)(?:[eE][+-]?\d+)?$/;
const RE_IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

const TS_KEYWORDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
  'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null',
  'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with',
]);

type TsPrimitive = 'number' | 'string' | 'boolean';

function cleanKey(key: string): string {
  return key.replaceAll(' ', '_').replaceAll('-', '_');
}

function isPlainTsKey(key: string): boolean {
  return RE_IDENTIFIER.test(key) && !TS_KEYWORDS.has(key);
}

function tsKey(key: string): string {
  const ck = cleanKey(key);
  return isPlainTsKey(ck) ? ck : JSON.stringify(ck);
}

/** 与 convertValueToLua 同口径：数字字符串输出为数字字面量 */
function convertValue(value: Cell): { literal: string; type: TsPrimitive } {
  if (typeof value === 'boolean') {
    return { literal: value ? 'true' : 'false', type: 'boolean' };
  }
  if (typeof value === 'number') {
    return { literal: String(value), type: 'number' };
  }
  const s = String(value).trim();
  if (RE_NUMBER.test(s)) return { literal: s, type: 'number' };
  return { literal: JSON.stringify(String(value)), type: 'string' };
}

function unionOf(types: Set<TsPrimitive>): string {
  if (types.size === 0) return 'unknown';
  return ['number', 'string', 'boolean'].filter((t) => types.has(t as TsPrimitive)).join(' | ');
}

interface FieldInfo {
  types: Set<TsPrimitive>;
  /** 出现该字段且值有效的记录数（用于推断可选性） */
  presentCount: number;
  isArray: boolean;
  /** 单对象嵌套字段（非数组，但含子字段） */
  isObject: boolean;
  subFields: Map<string, { types: Set<TsPrimitive>; presentCount: number }>;
  subItemCount: number;
}

function typeNameFromTable(tableName: string): string {
  const ck = cleanKey(tableName);
  if (!RE_IDENTIFIER.test(ck)) return 'ConfigItem';
  return ck.charAt(0).toUpperCase() + ck.slice(1) + 'Item';
}

function safeVarName(tableName: string): string {
  const ck = cleanKey(tableName);
  return isPlainTsKey(ck) ? ck : 'data';
}

/** 将 DataFrame 统一整理为记录列表（复用嵌套解析；平铺时每行一条记录，跳过空值） */
function buildRecords(df: DataFrame, options: ConvertOptions): NestedRecord[] {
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
    df.columns.forEach((col, i) => {
      const val = row[i];
      if (isValidValue(val)) record.set(String(col), val);
    });
    records.push(record);
  }
  return records;
}

function collectFields(records: NestedRecord[]): Map<string, FieldInfo> {
  const fields = new Map<string, FieldInfo>();
  for (const record of records) {
    for (const [key, value] of record) {
      let info = fields.get(key);
      if (!info) {
        info = {
          types: new Set(),
          presentCount: 0,
          isArray: false,
          isObject: false,
          subFields: new Map(),
          subItemCount: 0,
        };
        fields.set(key, info);
      }
      if (Array.isArray(value)) {
        info.isArray = true;
        info.presentCount += 1;
        for (const item of value) {
          info.subItemCount += 1;
          for (const [subKey, subVal] of item) {
            let sub = info.subFields.get(subKey);
            if (!sub) {
              sub = { types: new Set(), presentCount: 0 };
              info.subFields.set(subKey, sub);
            }
            sub.types.add(convertValue(subVal).type);
            sub.presentCount += 1;
          }
        }
      } else if (value instanceof Map) {
        // 单对象嵌套字段：含子字段但非数组
        info.isObject = true;
        info.presentCount += 1;
        info.subItemCount += 1;
        for (const [subKey, subVal] of value) {
          let sub = info.subFields.get(subKey);
          if (!sub) {
            sub = { types: new Set(), presentCount: 0 };
            info.subFields.set(subKey, sub);
          }
          sub.types.add(convertValue(subVal).type);
          sub.presentCount += 1;
        }
      } else {
        info.types.add(convertValue(value).type);
        info.presentCount += 1;
      }
    }
  }
  return fields;
}

/**
 * 生成 TypeScript 结构配置：interface + 数据常量 + 默认导出。
 * 纯数组格式（array / index）输出 Row 类型别名与二维数组。
 */
export function dataframeToTsConfig(df: DataFrame, options: ConvertOptions): string {
  const { tableName, indentWidth = 4, headerComment = true } = options;
  const pad = (level: number) => ' '.repeat(indentWidth * level);
  const varName = safeVarName(tableName || 'data');

  const useRecordForm =
    options.useFirstRowAsKeys || (options.nestedMode && parseNestedDataframe(df, options.nestedRules) !== null);

  const lines: string[] = [];

  if (!useRecordForm) {
    // array / index 格式：二维数组
    const cellTypes = new Set<TsPrimitive>();
    let hasNull = false;
    for (const row of df.rows) {
      df.columns.forEach((_, i) => {
        const val = row[i];
        if (isValidValue(val)) cellTypes.add(convertValue(val).type);
        else hasNull = true;
      });
    }
    const rowType = unionOf(cellTypes) + (hasNull ? ' | null' : '');
    const rowTypeName = typeNameFromTable(tableName || 'data').replace(/Item$/, 'Row');
    if (headerComment) lines.push(`// 自动生成的 TypeScript 配置，共 ${df.rows.length} 行数据`);
    lines.push(`export type ${rowTypeName} = (${rowType})[];`);
    lines.push('');
    lines.push(`const ${varName}: ${rowTypeName}[] = [`);
    for (const row of df.rows) {
      const cells = df.columns.map((_, i) => {
        const val = row[i];
        return isValidValue(val) ? convertValue(val).literal : 'null';
      });
      lines.push(`${pad(1)}[${cells.join(', ')}],`);
    }
    lines.push('];');
    lines.push('');
    lines.push(`export default ${varName};`);
    return lines.join('\n');
  }

  const records = buildRecords(df, options);
  const fields = collectFields(records);
  const itemType = typeNameFromTable(tableName || 'data');

  if (headerComment) lines.push(`// 自动生成的 TypeScript 配置，共 ${records.length} 行数据`);
  lines.push(`export interface ${itemType} {`);
  for (const [key, info] of fields) {
    const optional = info.presentCount < records.length ? '?' : '';
    if (info.isArray) {
      if (info.subFields.size === 0) {
        lines.push(`${pad(1)}${tsKey(key)}${optional}: unknown[];`);
      } else {
        const subParts: string[] = [];
        for (const [subKey, sub] of info.subFields) {
          const subOptional = sub.presentCount < info.subItemCount ? '?' : '';
          subParts.push(`${tsKey(subKey)}${subOptional}: ${unionOf(sub.types)}`);
        }
        lines.push(`${pad(1)}${tsKey(key)}${optional}: { ${subParts.join('; ')} }[];`);
      }
    } else if (info.isObject) {
      // 单对象嵌套字段：输出为对象类型（非数组）
      const subParts: string[] = [];
      for (const [subKey, sub] of info.subFields) {
        const subOptional = sub.presentCount < info.subItemCount ? '?' : '';
        subParts.push(`${tsKey(subKey)}${subOptional}: ${unionOf(sub.types)}`);
      }
      const body = subParts.length > 0 ? ` { ${subParts.join('; ')} }` : ' Record<string, unknown>';
      lines.push(`${pad(1)}${tsKey(key)}${optional}:${body};`);
    } else {
      lines.push(`${pad(1)}${tsKey(key)}${optional}: ${unionOf(info.types)};`);
    }
  }
  lines.push('}');
  lines.push('');
  lines.push(`const ${varName}: ${itemType}[] = [`);

for (const record of records) {
    lines.push(`${pad(1)}{`);
    for (const [key, value] of record) {
      if (Array.isArray(value)) {
        if (value.length === 0) {
          lines.push(`${pad(2)}${tsKey(key)}: [],`);
        } else {
          lines.push(`${pad(2)}${tsKey(key)}: [`);
          for (const item of value) {
            const parts: string[] = [];
            for (const [subKey, subVal] of item) {
              parts.push(`${tsKey(subKey)}: ${convertValue(subVal).literal}`);
            }
            lines.push(`${pad(3)}{ ${parts.join(', ')} },`);
          }
          lines.push(`${pad(2)}],`);
        }
      } else if (value instanceof Map) {
        // 单对象嵌套字段：输出为对象字面量
        const parts: string[] = [];
        for (const [subKey, subVal] of value) {
          parts.push(`${tsKey(subKey)}: ${convertValue(subVal).literal}`);
        }
        lines.push(`${pad(2)}${tsKey(key)}: { ${parts.join(', ')} },`);
      } else {
        lines.push(`${pad(2)}${tsKey(key)}: ${convertValue(value).literal},`);
      }
    }
    lines.push(`${pad(1)}},`);
  }

  lines.push('];');
  lines.push('');
  lines.push(`export default ${varName};`);
  return lines.join('\n');
}
