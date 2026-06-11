// 样例 CSV（仓库根目录）→ Lua，与 Python 版生成的基准（tests/baselines/，由
// `uv run python -c ...TableToLuaConverter...` 生成）逐字符对照
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvText, decodeCsvBuffer } from '../lib/csv';
import { dataframeToLuaTable } from '../lib/converter';

const ROOT = join(__dirname, '..', '..');
const BASELINES = join(__dirname, 'baselines');

function convertCsv(csvName: string, nestedMode: boolean, tableName = 'data'): string {
  const buf = readFileSync(join(ROOT, csvName));
  const text = decodeCsvBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const df = parseCsvText(text);
  return dataframeToLuaTable(df, {
    tableName,
    useFirstRowAsKeys: true,
    indexBased: false,
    nestedMode,
  });
}

function readBaseline(name: string): string {
  return readFileSync(join(BASELINES, name), 'utf-8');
}

describe('与 Python 版输出逐字符一致', () => {
  it('example_data.csv（普通键值对格式）', () => {
    expect(convertCsv('example_data.csv', false)).toBe(readBaseline('example_data.lua'));
  });

  it('example_nested.csv（嵌套结构）', () => {
    expect(convertCsv('example_nested.csv', true)).toBe(readBaseline('example_nested.lua'));
  });

  it('example_nested_single.csv（单元素嵌套平铺为对象）', () => {
    expect(convertCsv('example_nested_single.csv', true)).toBe(
      readBaseline('example_nested_single.lua')
    );
  });

  it('test_reward.csv（嵌套 + None 字符串保留）', () => {
    expect(convertCsv('test_reward.csv', true)).toBe(readBaseline('test_reward.lua'));
  });

  it('test_weapon.csv（管道分隔字符串 + 空值）', () => {
    expect(convertCsv('test_weapon.csv', true)).toBe(readBaseline('test_weapon.lua'));
  });
});
