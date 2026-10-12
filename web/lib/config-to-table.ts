// 配置 → 表格：Lua / JSON 导出格式的逆过程，生成可写回飞书的二维数组
// 布局与 converter 的嵌套格式一致：表头行 + 每条记录一个主行（嵌套列放子表头）+ 子项行，
// 再按 converter 读取时的规则（嵌套 / ~单对象 / []数组列）生成建议规则，保证读回后结构一致

import { isCfgObject, type CfgObject, type CfgValue } from './lua-parse';

export type GridCell = string | number;
export type Grid = GridCell[][];

type FieldKind = 'scalar' | 'array' | 'nested' | 'single';

export interface FieldLayout {
  name: string;
  kind: FieldKind;
  /** 占用列数 */
  width: number;
  /** nested / single 的子表头 */
  subKeys: string[];
}

export interface TableResult {
  grid: Grid;
  /** 识别出的数据形态 */
  shape: 'records' | 'rows' | 'dict';
  recordCount: number;
  fields: FieldLayout[];
  /** 读回时需要的嵌套规则（填入「嵌套规则」即可原样转回），无嵌套 / 数组列时为空 */
  nestedRules: string;
  warnings: string[];
}

/** 字典形态（{ key = {...} }）展开为记录时，键放在这一列 */
export const DICT_KEY_COLUMN = 'key';

function isScalar(v: CfgValue): v is string | number | boolean | null {
  return v === null || typeof v !== 'object';
}

/** 单元格值：数字原样，布尔 / 字符串转文本，复杂值转 JSON 文本 */
function toCell(v: CfgValue, warn: (msg: string) => void, where: string): GridCell {
  if (v === null) return '';
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v;
  warn(`${where} 嵌套层级过深，已按 JSON 文本写入单元格`);
  return JSON.stringify(cfgToPlain(v));
}

export function cfgToPlain(v: CfgValue): unknown {
  if (Array.isArray(v)) return v.map(cfgToPlain);
  if (isCfgObject(v)) return Object.fromEntries(v.entries.map(([k, x]) => [k, cfgToPlain(x)]));
  return v;
}

function get(obj: CfgObject, key: string): CfgValue | undefined {
  const e = obj.entries.find(([k]) => k === key);
  return e ? e[1] : undefined;
}

/** 从根值中找出记录列表 */
function extractRecords(root: CfgValue): { shape: TableResult['shape']; items: CfgValue[] } {
  if (Array.isArray(root)) {
    // 每项都是纯值数组（数组 / 数字索引导出）→ 按行写入
    const isRows =
      root.length > 0 && root.every((x) => Array.isArray(x) && x.every(isScalar));
    return { shape: isRows ? 'rows' : 'records', items: root };
  }
  if (isCfgObject(root)) {
    // { data = [...] } 这种只包一层的
    if (root.entries.length === 1 && Array.isArray(root.entries[0][1])) {
      return extractRecords(root.entries[0][1]);
    }
    // 字典形态：每个值都是对象 → 键展开为一列
    if (root.entries.length > 0 && root.entries.every(([, v]) => isCfgObject(v))) {
      return {
        shape: 'dict',
        items: root.entries.map(([k, v]) => ({
          kind: 'object',
          entries: [[DICT_KEY_COLUMN, k] as [string, CfgValue], ...(v as CfgObject).entries],
        })),
      };
    }
    return { shape: 'records', items: [root] };
  }
  throw new Error('配置内容不是表 / 数组，无法转为表格');
}

function analyzeFields(records: CfgObject[]): FieldLayout[] {
  const order: string[] = [];
  const values = new Map<string, CfgValue[]>();
  for (const r of records) {
    for (const [k, v] of r.entries) {
      if (!values.has(k)) {
        values.set(k, []);
        order.push(k);
      }
      values.get(k)!.push(v);
    }
  }

  return order.map((name) => {
    const vs = values.get(name)!.filter((v) => v !== null);
    const hasObjArray = vs.some((v) => Array.isArray(v) && v.some(isCfgObject));
    const hasObj = vs.some(isCfgObject);
    const hasArray = vs.some(Array.isArray);

    if (hasObjArray || (hasObj && hasArray)) {
      const items = vs.flatMap((v) => (Array.isArray(v) ? v : [v])).filter(isCfgObject);
      const subKeys = unionKeys(items);
      return { name, kind: 'nested', width: Math.max(1, subKeys.length), subKeys };
    }
    if (hasObj) {
      const subKeys = unionKeys(vs.filter(isCfgObject));
      return { name, kind: 'single', width: Math.max(1, subKeys.length), subKeys };
    }
    if (hasArray) {
      const width = Math.max(1, ...vs.map((v) => (Array.isArray(v) ? v.length : 1)));
      return { name, kind: 'array', width, subKeys: [] };
    }
    return { name, kind: 'scalar', width: 1, subKeys: [] };
  });
}

function unionKeys(objs: CfgObject[]): string[] {
  const keys: string[] = [];
  for (const o of objs) for (const [k] of o.entries) if (!keys.includes(k)) keys.push(k);
  return keys;
}

/** 生成读回所需的嵌套规则 */
function buildRules(fields: FieldLayout[]): string {
  const rules: string[] = [];
  for (const f of fields) {
    if (f.kind === 'nested') rules.push(f.name);
    else if (f.kind === 'single') rules.push(`~${f.name}`);
    else if (f.kind === 'array') rules.push(`[]${f.name}`);
  }
  return rules.join('; ');
}

export function configToTable(root: CfgValue): TableResult {
  const warnings: string[] = [];
  const warned = new Set<string>();
  const warn = (msg: string) => {
    if (!warned.has(msg)) {
      warned.add(msg);
      warnings.push(msg);
    }
  };

  const { shape, items } = extractRecords(root);

  // 数组 / 数字索引形态：每条记录就是一行值，没有表头
  if (shape === 'rows') {
    const grid = items.map((row, r) =>
      (Array.isArray(row) ? row : [row]).map((v, c) => toCell(v, warn, `第 ${r + 1} 行第 ${c + 1} 列`))
    );
    return { grid, shape, recordCount: items.length, fields: [], nestedRules: '', warnings };
  }

  const records: CfgObject[] = [];
  items.forEach((it, idx) => {
    if (isCfgObject(it)) records.push(it);
    else warn(`第 ${idx + 1} 条记录不是对象，已跳过`);
  });
  const fields = analyzeFields(records);
  const hasNested = fields.some((f) => f.kind === 'nested' || f.kind === 'single');

  const header: GridCell[] = [];
  for (const f of fields) {
    header.push(f.name);
    for (let i = 1; i < f.width; i++) header.push('');
  }
  const grid: Grid = [header];
  const width = header.length;

  records.forEach((rec, ri) => {
    const main: GridCell[] = new Array(width).fill('');
    let itemRows = 0;
    let hasMainValue = false;
    let col = 0;
    for (const f of fields) {
      const v = get(rec, f.name);
      if (f.kind === 'scalar') {
        const cell = v === undefined ? '' : toCell(v, warn, `字段 ${f.name}`);
        main[col] = cell;
        if (cell !== '') hasMainValue = true;
      } else if (f.kind === 'array') {
        const arr = v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
        arr.forEach((x, i) => {
          main[col + i] = toCell(x, warn, `字段 ${f.name}`);
        });
        if (arr.length > 0) hasMainValue = true;
      } else {
        // 嵌套列在主行放子表头，子项从下一行开始
        f.subKeys.forEach((k, i) => (main[col + i] = k));
        const list = v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
        itemRows = Math.max(itemRows, f.kind === 'single' ? Math.min(1, list.length) : list.length);
      }
      col += f.width;
    }
    if (hasNested && !hasMainValue) {
      warn(`第 ${ri + 1} 条记录没有任何普通字段值，读回时会并入上一条记录`);
    }
    grid.push(main);

    for (let r = 0; r < itemRows; r++) {
      const row: GridCell[] = new Array(width).fill('');
      let c = 0;
      for (const f of fields) {
        if (f.kind === 'nested' || f.kind === 'single') {
          const v = get(rec, f.name);
          const list = v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
          const item = list[r];
          if (item !== undefined && (f.kind === 'nested' || r === 0)) {
            if (isCfgObject(item)) {
              f.subKeys.forEach((k, i) => {
                const x = get(item, k);
                if (x !== undefined) row[c + i] = toCell(x, warn, `字段 ${f.name}.${k}`);
              });
            } else {
              row[c] = toCell(item, warn, `字段 ${f.name}`);
            }
          }
        }
        c += f.width;
      }
      grid.push(row);
    }
  });

  // 没有嵌套字段时主行就是数据行，不需要子表头；有嵌套时数组列和其它字段一起放在主行
  return { grid, shape, recordCount: records.length, fields, nestedRules: buildRules(fields), warnings };
}
