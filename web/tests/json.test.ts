import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvText, decodeCsvBuffer } from '../lib/csv';
import { parseNestedRules } from '../lib/converter';
import { dataframeToJson, dataframeToJsonValue } from '../lib/json';
import { valuesToDataFrame } from '../lib/dataframe';

const ROOT = join(__dirname, 'fixtures');

function loadCsv(name: string) {
  const buf = readFileSync(join(ROOT, name));
  return parseCsvText(decodeCsvBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
}

const base = { tableName: 'data', useFirstRowAsKeys: true, indexBased: false, nestedMode: false };

describe('JSON 导出', () => {
  it('键值对格式：对象数组，数字字符串转数字', () => {
    const value = dataframeToJsonValue(loadCsv('example_data.csv'), base);
    expect(Array.isArray(value)).toBe(true);
    expect(value[0]).toEqual({ id: 1, name: '火焰法师', level: 25, health: 1200, damage: 85, type: '魔法师' });
    expect(value).toHaveLength(5);
  });

  it('嵌套模式：子表输出为对象数组，与 Lua 结构一致', () => {
    const value = dataframeToJsonValue(loadCsv('example_nested.csv'), { ...base, nestedMode: true });
    expect(value[0]).toEqual({
      id: 1001,
      group_items: [
        { item_type: 'Equip', id: 1, weight: 100, num: 1 },
        { item_type: 'Equip', id: 2, weight: 100, num: 1 },
      ],
    });
  });

  it('单对象模式（~ 前缀）输出为对象而非数组', () => {
    const df = loadCsv('example_nested.csv');
    const value = dataframeToJsonValue(df, {
      ...base,
      nestedMode: true,
      nestedRules: parseNestedRules('~group_items'),
    });
    const first = value[0] as Record<string, unknown>;
    expect(Array.isArray(first.group_items)).toBe(false);
    expect(first.group_items).toEqual({ item_type: 'Equip', id: 2, weight: 100, num: 1 });
  });

  it('数组 / 数字索引格式：二维数组，空值为 null', () => {
    const df = valuesToDataFrame([
      ['id', 'name'],
      [1, 'a'],
      [2, null],
    ]);
    const value = dataframeToJsonValue(df, { ...base, useFirstRowAsKeys: false, indexBased: true });
    expect(value).toEqual([
      [1, 'a'],
      [2, null],
    ]);
  });

  it('键名清洗与缩进、可被 JSON.parse 还原', () => {
    const df = valuesToDataFrame([
      ['item id', 'max-hp'],
      ['7', 'x'],
    ]);
    const text = dataframeToJson(df, { ...base, indentWidth: 2 });
    expect(text).toBe('[\n  {\n    "item_id": 7,\n    "max_hp": "x"\n  }\n]');
    expect(JSON.parse(text)).toEqual([{ item_id: 7, max_hp: 'x' }]);
  });
});

describe('valuesToDataFrame', () => {
  it('飞书空单元格为空字符串时仍提升首行为表头（数组列）', () => {
    const df = valuesToDataFrame([
      ['id', 'costs', '', ''],
      [1, 500, 1000, 1500],
      [2, 200, '', ''],
    ]);
    expect(df.columns).toEqual(['id', 'costs', '', '']);
    expect(df.rows).toEqual([
      [1, 500, 1000, 1500],
      [2, 200, null, null],
    ]);
  });
});
