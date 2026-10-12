// 核心转换逻辑，逐函数移植自 ../main.py 的 TableToLuaConverter
// 输出需与 Python 版逐字符一致（缩进、注释、转义规则）

import type { Cell, DataFrame } from './dataframe';

export interface ConvertOptions {
  tableName: string;
  useFirstRowAsKeys: boolean;
  indexBased: boolean;
  nestedMode: boolean;
  /** 缩进宽度（空格数），默认 4 —— 默认值下输出与 Python 基准逐字符一致 */
  indentWidth?: number;
  /** 是否输出头部注释行，默认 true */
  headerComment?: boolean;
  /** 嵌套规则（parseNestedRules 的结果），可强制某列按嵌套/平铺解析 */
  nestedRules?: NestedRules;
}

export interface NestedRule {
  flat: boolean;
  subHeaders: string[] | null;
  /** 单对象模式：该嵌套字段输出为单个对象（合并多行，后覆盖前）而非对象数组 */
  single: boolean;
  /** 数组列模式：该列与其后的空表头列合并为值数组（即使首行像子表头） */
  array?: boolean;
}

export type NestedRules = Map<string, NestedRule>;

/**
 * 解析嵌套规则字符串（与 Python 版 parse_nested_rules 行为一致）。
 * 每条规则:
 *   列名              强制该列按嵌套解析（子表头取首行）
 *   列名:子头1,子头2   强制嵌套并手动指定子表头（首行直接当数据）
 *   !列名             强制平铺，禁止自动嵌套识别
 *   ~列名             强制嵌套但输出为单个对象（而非对象数组），子表头取首行
 *   ~列名:子头1,子头2  同上，手动指定子表头
 *   []列名            强制按数组列解析：该列与其后的空表头列合并为值数组
 * 多条规则用分号或换行分隔；中文标点（：，；！）等同于英文。
 */
export function parseNestedRules(text: string): NestedRules {
  const rules: NestedRules = new Map();
  if (!text) return rules;
  const normalized = text
    .replaceAll('：', ':')
    .replaceAll('，', ',')
    .replaceAll('；', ';')
    .replaceAll('～', '~')
    .replaceAll('【】', '[]');
  for (const rawPart of normalized.split(/[;\n]/)) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part.startsWith('!') || part.startsWith('！')) {
      const name = part.slice(1).trim();
      if (name) rules.set(name, { flat: true, subHeaders: null, single: false });
      continue;
    }
    if (part.startsWith('[]')) {
      const name = part.slice(2).trim();
      if (name) rules.set(name, { flat: false, subHeaders: null, single: false, array: true });
      continue;
    }
    let single = false;
    let body = part;
    if (body.startsWith('~')) {
      single = true;
      body = body.slice(1).trim();
    }
    if (body.includes(':')) {
      const idx = body.indexOf(':');
      const name = body.slice(0, idx).trim();
      const subHeaders = body
        .slice(idx + 1)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (name && subHeaders.length > 0) rules.set(name, { flat: false, subHeaders, single });
      continue;
    }
    if (body) rules.set(body, { flat: false, subHeaders: null, single });
  }
  return rules;
}

/** 从规则表中提取"单对象"字段名集合 */
export function extractSingleFields(rules?: NestedRules): Set<string> {
  const set = new Set<string>();
  rules?.forEach((rule, name) => {
    if (rule.single) set.add(name);
  });
  return set;
}

export interface FormatOptions {
  indentWidth?: number;
  headerComment?: boolean;
}

// 对应 Python 的 isdigit/isidentifier（均允许 Unicode 字母）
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

/** 检查字符串是否可作为子表头名（标识符：字母/下划线开头，字母数字下划线组成） */
export function isSubHeaderToken(value: string): boolean {
  if (!value) return false;
  return RE_IDENTIFIER.test(value);
}

/**
 * 判断该行的嵌套区是否为重复的子表头行。
 * 子表头在首行一次性确定；后续行只有当第一格精确等于首个子表头名、
 * 且其余非空格逐位匹配时才视为重复表头行，否则一律当数据。
 */
export function isRepeatedHeaderRow(row: Cell[], info: NestedFieldInfo): boolean {
  const first = row[info.cols[0]];
  if (!isValidValue(first) || typeof first !== 'string') return false;
  if (first.trim() !== info.subHeaders[0]) return false;
  for (let idx = 1; idx < info.cols.length; idx++) {
    const val = row[info.cols[idx]];
    if (!isValidValue(val)) continue; // 空格容忍：表头行尾部可留空
    const expected = idx < info.subHeaders.length ? info.subHeaders[idx] : '';
    if (String(val).trim() !== expected) return false;
  }
  return true;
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

/**
 * Roblox 数据类型字面量（仅 Lua/Luau 导出生效，TS/JSON 仍按普通字符串输出）。
 * 单元格文本形如 `类型(数字, 数字, ...)` 且参数个数合法时，输出为构造调用而非字符串：
 *   Vector3(2,2,2)       → Vector3.new(2,2,2)
 *   Color3(102,101,100)  → Color3.fromRGB(102,101,100)
 */
const ROBLOX_CONSTRUCTORS: Record<string, { ctor: string; arity: number[] }> = {
  Vector3: { ctor: 'Vector3.new', arity: [3] },
  Vector2: { ctor: 'Vector2.new', arity: [2] },
  Color3: { ctor: 'Color3.fromRGB', arity: [3] },
  UDim: { ctor: 'UDim.new', arity: [2] },
  UDim2: { ctor: 'UDim2.new', arity: [4] },
  CFrame: { ctor: 'CFrame.new', arity: [3, 12] },
};
const RE_ROBLOX_LITERAL = /^([A-Za-z][A-Za-z0-9]*)\s*\((.*)\)$/s;

/** 识别 Roblox 数据类型字面量，不匹配返回 null（中文括号/逗号等同于英文） */
export function convertRobloxLiteral(text: string): string | null {
  const normalized = text.trim().replaceAll('（', '(').replaceAll('）', ')').replaceAll('，', ',');
  const m = RE_ROBLOX_LITERAL.exec(normalized);
  if (!m) return null;
  const spec = ROBLOX_CONSTRUCTORS[m[1]];
  if (!spec) return null;
  const args = m[2].split(',').map((s) => s.trim());
  if (!spec.arity.includes(args.length)) return null;
  if (!args.every((a) => RE_NUMBER.test(a))) return null;
  return `${spec.ctor}(${args.join(',')})`;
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
  const robloxLiteral = convertRobloxLiteral(s);
  if (robloxLiteral !== null) return robloxLiteral;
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

/** 数组列的值：主字段与其后空表头列合并而成的一维值数组（区别于嵌套字段的对象数组） */
export class ValueList {
  constructor(public readonly values: Cell[]) {}
}

/** 数组列输出为 Lua 数组字面量：{40, 100, 200} */
export function valueListToLua(list: ValueList): string {
  return `{${list.values.map(convertValueToLua).join(', ')}}`;
}

export type NestedRecord = Map<string, Cell | Map<string, Cell>[] | Map<string, Cell> | ValueList>;

export interface MainField {
  name: string;
  col: number;
  /** 数组列：其后被合并的空表头列（不含 col 本身）；为空/缺省表示普通字段 */
  arrayCols?: number[];
}

/** 取主字段的值：普通字段返回单元格；数组列返回 ValueList（空值跳过） */
export function mainFieldValue(row: Cell[], field: MainField): Cell | ValueList {
  if (!field.arrayCols) return row[field.col] ?? null;
  const values = [field.col, ...field.arrayCols]
    .map((c) => row[c])
    .filter((v): v is string | number | boolean => isValidValue(v) && String(v).trim() !== '');
  return new ValueList(values);
}

/**
 * 平铺键值对格式下的列分组：有名列后紧跟的空表头列并入该列，组成数组列。
 * 表头开头的空列（前面没有有名列）保持原样。
 */
export function groupFlatColumns(columns: string[]): MainField[] {
  const fields: MainField[] = [];
  let current: MainField | null = null;
  columns.forEach((colRaw, i) => {
    if (isEmptyColumnName(colRaw) && current) {
      (current.arrayCols ??= []).push(i);
      return;
    }
    current = { name: String(colRaw), col: i };
    fields.push(current);
    if (isEmptyColumnName(colRaw)) current = null;
  });
  return fields;
}

export interface NestedFieldInfo {
  name: string;
  cols: number[];
  subHeaders: string[];
  /** 子表头由规则手动指定（首行直接当数据） */
  explicit?: boolean;
}

export interface ColumnStructure {
  mainFields: MainField[];
  nestedFields: NestedFieldInfo[];
}

/** 分析列结构：识别主字段与嵌套字段（子表头在首行一次性确定）。返回 null 表示无嵌套结构 */
export function analyzeColumnStructure(df: DataFrame, nestedRules?: NestedRules): ColumnStructure | null {
  const columns = df.columns;
  const firstRow: Cell[] | null = df.rows.length > 0 ? df.rows[0] : null;
  const rules = nestedRules ?? new Map<string, NestedRule>();

  const mainFields: MainField[] = [];
  const nestedFields: NestedFieldInfo[] = [];

  let i = 0;
  let currentNested: NestedFieldInfo | null = null;
  // 当前数组列：有名主字段后紧跟的空表头列并入其中
  let currentArray: MainField | null = null;

  while (i < columns.length) {
    const colRaw = columns[i];
    const col = colRaw !== null && colRaw !== undefined ? String(colRaw).trim() : '';
    const firstVal = firstRow && i < firstRow.length ? firstRow[i] : null;

    if (isEmptyColumnName(colRaw)) {
      if (currentArray) {
        (currentArray.arrayCols ??= []).push(i);
        i += 1;
        continue;
      }
      if (currentNested && currentNested.explicit) {
        // 手动指定子表头的组：按子表头数量吸收空列，首行是数据不是表头
        if (currentNested.cols.length < currentNested.subHeaders.length) {
          currentNested.cols.push(i);
        } else {
          currentNested = null;
        }
      } else if (currentNested && isValidValue(firstVal)) {
        const firstValStr = String(firstVal).trim();
        if (firstValStr) {
          currentNested.cols.push(i);
          currentNested.subHeaders.push(firstValStr);
        }
      } else {
        currentNested = null;
      }
      i += 1;
      continue;
    }

    currentArray = null;
    const nextColIsEmpty = i + 1 < columns.length && isEmptyColumnName(columns[i + 1]);

    // 自定义规则优先于自动识别
    const rule = rules.get(col);
    if (rule) {
      if (rule.array) {
        currentNested = null;
        currentArray = { name: col, col: i };
        mainFields.push(currentArray);
        i += 1;
        continue;
      }
      if (rule.flat) {
        currentNested = null;
        mainFields.push({ name: col, col: i });
        i += 1;
        continue;
      }
      if (rule.subHeaders) {
        // 强制嵌套且手动指定子表头：首行直接当数据
        currentNested = { name: col, cols: [i], subHeaders: [...rule.subHeaders], explicit: true };
        nestedFields.push(currentNested);
        i += 1;
        continue;
      }
      // 强制嵌套，子表头取首行（不要求后面紧跟空列、不要求标识符格式）
      if (isValidValue(firstVal) && typeof firstVal === 'string' && firstVal.trim()) {
        currentNested = { name: col, cols: [i], subHeaders: [firstVal.trim()] };
        nestedFields.push(currentNested);
        i += 1;
        continue;
      }
      // 首行没有可用的子表头，退回按主字段处理
    }

    if (nextColIsEmpty && isValidValue(firstVal) && typeof firstVal === 'string' && firstVal.trim()) {
      const firstValStr = firstVal.trim();
      if (isSubHeaderToken(firstValStr)) {
        currentNested = { name: col, cols: [i], subHeaders: [firstValStr] };
        nestedFields.push(currentNested);
        i += 1;
        continue;
      }
    }

    currentNested = null;
    if (nextColIsEmpty) {
      // 后跟空表头列但首行不是子表头（如数字）：按数组列合并
      currentArray = { name: col, col: i };
      mainFields.push(currentArray);
    } else {
      mainFields.push({ name: col, col: i });
    }
    i += 1;
  }

  if (nestedFields.length === 0) return null;
  return { mainFields, nestedFields };
}

/** 移植 parse_nested_dataframe：返回 null 表示无嵌套结构（走普通解析） */
export function parseNestedDataframe(df: DataFrame, nestedRules?: NestedRules): NestedRecord[] | null {
  if (df.rows.length === 0) return [];

  const structure = analyzeColumnStructure(df, nestedRules);
  if (structure === null) return null;
  const { mainFields, nestedFields } = structure;

  const result: NestedRecord[] = [];
  let currentRecord: NestedRecord | null = null;

  const collectNestedItem = (record: NestedRecord, row: Cell[], info: NestedFieldInfo) => {
    const nestedItem = new Map<string, Cell>();
    let hasData = false;
    info.cols.forEach((colIdx, idx) => {
      const subHeader = idx < info.subHeaders.length ? info.subHeaders[idx] : `field_${idx}`;
      const val = row[colIdx];
      if (isValidValue(val)) {
        nestedItem.set(subHeader, val);
        hasData = true;
      }
    });
    if (hasData) {
      (record.get(info.name) as Map<string, Cell>[]).push(nestedItem);
    }
  };

  for (const row of df.rows) {
    let isNewRecord = false;
    const mainValues = new Map<string, Cell | ValueList>();
    for (const field of mainFields) {
      const val = mainFieldValue(row, field);
      if (val instanceof ValueList ? val.values.length > 0 : isValidValue(val) && String(val).trim()) {
        isNewRecord = true;
        mainValues.set(field.name, val);
      }
    }

    if (isNewRecord) {
      if (currentRecord !== null) result.push(currentRecord);

      currentRecord = new Map(mainValues);
      for (const info of nestedFields) {
        currentRecord.set(info.name, []);
      }
    }

    if (currentRecord !== null) {
      for (const info of nestedFields) {
        if (isRepeatedHeaderRow(row, info)) continue;
        collectNestedItem(currentRecord, row, info);
      }
    }
  }

  if (currentRecord !== null) result.push(currentRecord);

  return result;
}

/** 移植 nested_data_to_lua_table */
export function nestedDataToLuaTable(
  data: NestedRecord[],
  tableName = 'data',
  fmt: FormatOptions = {},
  singleFields: Set<string> = new Set()
): string {
  const { indentWidth = 4, headerComment = true } = fmt;
  const pad = (level: number) => ' '.repeat(indentWidth * level);

  const lines: string[] = [];
  if (headerComment) lines.push(`-- 自动生成的Lua表，共 ${data.length} 行数据`);
  lines.push(`local ${tableName} = {`);

  for (const item of data) {
    lines.push(`${pad(1)}{`);
    for (const [key, value] of item) {
      const ck = cleanKey(String(key));
      if (value instanceof ValueList) {
        lines.push(keyValueLine(pad(2), String(key), valueListToLua(value)));
      } else if (Array.isArray(value)) {
        if (singleFields.has(String(key))) {
          // 单对象模式：合并所有子项（后覆盖前），输出为单个对象而非数组
          const merged = new Map<string, Cell>();
          for (const subItem of value) {
            for (const [subKey, subVal] of subItem) merged.set(subKey, subVal);
          }
          lines.push(`${pad(2)}${ck} = {`);
          for (const [subKey, subVal] of merged) {
            const sck = cleanKey(String(subKey));
            lines.push(`${pad(3)}${sck} = ${convertValueToLua(subVal)},`);
          }
          lines.push(`${pad(2)}},`);
        } else if (value.length === 0) {
          lines.push(`${pad(2)}${ck} = {},`);
        } else {
          // 统一作为数组输出（单元素也包一层，保证同字段类型一致）
          lines.push(`${pad(2)}${ck} = {`);
          for (const subItem of value) {
            lines.push(`${pad(3)}{`);
            for (const [subKey, subVal] of subItem) {
              const sck = cleanKey(String(subKey));
              lines.push(`${pad(4)}${sck} = ${convertValueToLua(subVal)},`);
            }
            lines.push(`${pad(3)}},`);
          }
          lines.push(`${pad(2)}},`);
        }
      } else if (value instanceof Map) {
        // 单对象嵌套字段（已合并为 Map）：输出为单个对象
        lines.push(`${pad(2)}${ck} = {`);
        for (const [subKey, subVal] of value) {
          const sck = cleanKey(String(subKey));
          lines.push(`${pad(3)}${sck} = ${convertValueToLua(subVal)},`);
        }
        lines.push(`${pad(2)}},`);
      } else {
        lines.push(keyValueLine(pad(2), String(key), convertValueToLua(value)));
      }
    }
    lines.push(`${pad(1)}},`);
  }

  lines.push('}');
  lines.push('');
  lines.push(`return ${tableName}`);
  return lines.join('\n');
}

/** 移植 dataframe_to_lua_table：三种输出格式 + 嵌套模式 */
export function dataframeToLuaTable(df: DataFrame, options: ConvertOptions): string {
  const { tableName, useFirstRowAsKeys, indexBased, nestedMode, indentWidth = 4, headerComment = true, nestedRules } = options;
  const pad = (level: number) => ' '.repeat(indentWidth * level);

  if (nestedMode) {
    const nestedData = parseNestedDataframe(df, nestedRules);
    if (nestedData !== null) {
      return nestedDataToLuaTable(
        nestedData,
        tableName,
        { indentWidth, headerComment },
        extractSingleFields(nestedRules)
      );
    }
  }

  const lines: string[] = [];
  if (headerComment) lines.push(`-- 自动生成的Lua表，共 ${df.rows.length} 行数据`);
  lines.push(`local ${tableName} = {`);

  if (indexBased) {
    for (const row of df.rows) {
      const rowValues = df.columns.map((_, i) => convertValueToLua(row[i] ?? null));
      lines.push(`${pad(1)}{${rowValues.join(', ')}},`);
    }
  } else if (useFirstRowAsKeys) {
    for (const row of df.rows) {
      lines.push(`${pad(1)}{`);
      for (const field of groupFlatColumns(df.columns)) {
        const val = mainFieldValue(row, field);
        const lua = val instanceof ValueList ? valueListToLua(val) : convertValueToLua(val);
        lines.push(keyValueLine(pad(2), field.name, lua));
      }
      lines.push(`${pad(1)}},`);
    }
  } else {
    for (const row of df.rows) {
      lines.push(`${pad(1)}{`);
      df.columns.forEach((_, i) => {
        lines.push(`${pad(2)}[${i + 1}] = ${convertValueToLua(row[i] ?? null)},`);
      });
      lines.push(`${pad(1)}},`);
    }
  }

  lines.push('}');
  lines.push('');
  lines.push(`return ${tableName}`);
  return lines.join('\n');
}
