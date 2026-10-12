// 样例 CSV（tests/fixtures/）→ Lua，与 Python 版生成的基准（tests/baselines/）逐字符对照
// Python 客户端已归档删除（见 git 历史），基准文件作为冻结快照继续回归
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvText, decodeCsvBuffer } from '../lib/csv';
import {
  analyzeColumnStructure,
  convertValueToLua,
  dataframeToLuaTable,
  isRepeatedHeaderRow,
  isSubHeaderToken,
  parseNestedRules,
} from '../lib/converter';
import { dataframeToJsonValue } from '../lib/json';
import { dataframeToTsConfig } from '../lib/typescript';

const ROOT = join(__dirname, 'fixtures');
const BASELINES = join(__dirname, 'baselines');

function convertCsv(
  csvName: string,
  nestedMode: boolean,
  tableName = 'data',
  fmt: { indentWidth?: number; headerComment?: boolean; nestedRules?: ReturnType<typeof parseNestedRules> } = {}
): string {
  const buf = readFileSync(join(ROOT, csvName));
  const text = decodeCsvBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const df = parseCsvText(text);
  return dataframeToLuaTable(df, {
    tableName,
    useFirstRowAsKeys: true,
    indexBased: false,
    nestedMode,
    ...fmt,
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

  it('example_nested_single.csv（单元素嵌套保持数组）', () => {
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

describe('嵌套规则（自定义强制嵌套/平铺，与 Python 基准逐字符一致）', () => {
  it('example_rule_force.csv（单子列组强制嵌套，子表头取首行）', () => {
    expect(
      convertCsv('example_rule_force.csv', true, 'data', { nestedRules: parseNestedRules('buff') })
    ).toBe(readBaseline('example_rule_force.lua'));
  });

  it('example_rule_inline.csv（手动指定子表头，首行直接当数据）', () => {
    expect(
      convertCsv('example_rule_inline.csv', true, 'data', {
        nestedRules: parseNestedRules('rewards:itemid,num,weight'),
      })
    ).toBe(readBaseline('example_rule_inline.lua'));
  });

  it('无规则时行为不变（example_nested.csv 基准回归）', () => {
    expect(
      convertCsv('example_nested.csv', true, 'data', { nestedRules: parseNestedRules('') })
    ).toBe(readBaseline('example_nested.lua'));
  });

  it('!列名 强制平铺：嵌套组不再被识别', () => {
    const df = {
      columns: ['id', 'items', '', ''],
      rows: [
        [1001, 'type', 'num', 'tag'],
        [null, 'Equip', 1, 'a'],
      ],
    };
    const structure = analyzeColumnStructure(df, parseNestedRules('!items'));
    expect(structure).toBeNull();
  });

  it('规则解析：中文标点、换行分隔、! 前缀', () => {
    const rules = parseNestedRules('buff\nrewards：itemid，num；!extra');
    expect(rules.get('buff')).toEqual({ flat: false, subHeaders: null, single: false });
    expect(rules.get('rewards')).toEqual({ flat: false, subHeaders: ['itemid', 'num'], single: false });
    expect(rules.get('extra')).toEqual({ flat: true, subHeaders: null, single: false });
  });

  it('规则解析：~ 前缀单对象模式（含手动子表头）', () => {
    const rules = parseNestedRules('~freereward\n~premiumreward:type,id,num');
    expect(rules.get('freereward')).toEqual({ flat: false, subHeaders: null, single: true });
    expect(rules.get('premiumreward')).toEqual({
      flat: false,
      subHeaders: ['type', 'id', 'num'],
      single: true,
    });
  });
});

describe('单对象嵌套模式（~ 前缀，输出为单个对象而非对象数组）', () => {
  it('指定字段合并为单个对象，其余字段保持数组', () => {
    const df = {
      columns: ['id', 'level', 'exp', 'freereward', '', '', 'premiumreward', '', ''],
      rows: [
        [1, 1, 1000, 'reward_type', 'reward_id', 'reward_value', 'reward_type', 'reward_id', 'reward_value'],
        [null, null, null, 'Potion', 2, 2, 'Potion', 3, 2],
      ],
    };
    const rules = parseNestedRules('~freereward');
    const out = dataframeToLuaTable(df, {
      tableName: 'data',
      useFirstRowAsKeys: true,
      indexBased: false,
      nestedMode: true,
      nestedRules: rules,
    });
    // freereward 输出为单个对象（无额外 { } 包装层）
    expect(out).toContain('freereward = {\n            reward_type = "Potion",\n            reward_id = 2,\n            reward_value = 2,\n        },');
    // premiumreward 仍输出为对象数组（带额外 { } 包装层）
    expect(out).toContain('premiumreward = {\n            {\n                reward_type = "Potion",\n                reward_id = 3,\n                reward_value = 2,\n            },\n        },');
    // 不应出现 freereward 后紧跟两层 {
    expect(out).not.toMatch(/freereward = \{\n            \{/);
  });

  it('多行贡献同一记录时单对象字段按后覆盖前合并', () => {
    const df = {
      columns: ['id', 'bonus', '', ''],
      rows: [
        [1, 'type', 'val', 'tag'],
        [null, 'A', 10, 'x'],
        [null, 'A', 20, 'y'],
      ],
    };
    const rules = parseNestedRules('~bonus');
    const out = dataframeToLuaTable(df, {
      tableName: 'data',
      useFirstRowAsKeys: true,
      indexBased: false,
      nestedMode: true,
      nestedRules: rules,
    });
    // 后覆盖前：val=20, tag=y
    expect(out).toContain('val = 20,');
    expect(out).toContain('tag = "y",');
    // 单对象：不出现数组双层 {
    expect(out).not.toMatch(/bonus = \{\n            \{/);
  });
});

describe('格式化选项（默认值与基准一致，非默认改变输出）', () => {
  it('indentWidth: 2 输出 2 空格缩进', () => {
    const out = convertCsv('example_data.csv', false, 'data', { indentWidth: 2 });
    expect(out).toContain('\n  {');
    expect(out).not.toContain('\n    {');
  });

  it('headerComment: false 不输出头部注释', () => {
    const out = convertCsv('example_data.csv', false, 'data', { headerComment: false });
    expect(out.startsWith('local data = {')).toBe(true);
  });

  it('嵌套模式同样响应格式化选项', () => {
    const out = convertCsv('example_nested.csv', true, 'data', { indentWidth: 2, headerComment: false });
    expect(out.startsWith('local data = {')).toBe(true);
    expect(out).toContain('\n  {');
  });
});

describe('子表头判定（确定性规则）', () => {
  it('短纯字母（type/id）可作为子表头', () => {
    expect(isSubHeaderToken('type')).toBe(true);
    expect(isSubHeaderToken('id')).toBe(true);
    expect(isSubHeaderToken('reward_type')).toBe(true);
  });

  it('纯数字或含特殊符号的值不是子表头', () => {
    expect(isSubHeaderToken('123')).toBe(false);
    expect(isSubHeaderToken('a b')).toBe(false);
    expect(isSubHeaderToken('')).toBe(false);
  });

  it('数据值含下划线（reward_id）不被误判为重复表头行', () => {
    const info = { name: 'reward', cols: [1, 2, 3], subHeaders: ['reward_type', 'reward_id', 'reward_value'] };
    // 数据行：第一格 reward_id 含下划线，但不等于首个子表头 reward_type
    expect(isRepeatedHeaderRow([null, 'reward_id', 'Gold', 50], info)).toBe(false);
    // 真正的重复表头行：逐位精确匹配
    expect(isRepeatedHeaderRow([null, 'reward_type', 'reward_id', 'reward_value'], info)).toBe(true);
    // 表头行尾部留空也算重复表头行（空格容忍）
    expect(isRepeatedHeaderRow([null, 'reward_type', null, null], info)).toBe(true);
    // 非空但不匹配则是数据行
    expect(isRepeatedHeaderRow([null, 'reward_type', 'Gold', 50], info)).toBe(false);
  });

  it('短子表头（type/id）的嵌套列结构能被识别', () => {
    const df = {
      columns: ['id', 'items', '', ''],
      rows: [
        [1001, 'type', 'num', 'tag'],
        [null, 'Equip', 1, 'a'],
      ],
    };
    const structure = analyzeColumnStructure(df);
    expect(structure).not.toBeNull();
    expect(structure!.mainFields).toEqual([{ name: 'id', col: 0 }]);
    expect(structure!.nestedFields).toEqual([
      { name: 'items', cols: [1, 2, 3], subHeaders: ['type', 'num', 'tag'] },
    ]);
  });
});

describe('Roblox 数据类型字面量（仅 Lua 导出）', () => {
  it('Vector3 / Color3 等转为构造调用', () => {
    expect(convertValueToLua('Vector3(2,2,2)')).toBe('Vector3.new(2,2,2)');
    expect(convertValueToLua('Color3(102,101,100)')).toBe('Color3.fromRGB(102,101,100)');
    expect(convertValueToLua(' Vector3( 1.5, -2 , 0 ) ')).toBe('Vector3.new(1.5,-2,0)');
    expect(convertValueToLua('Vector2(1,2)')).toBe('Vector2.new(1,2)');
    expect(convertValueToLua('UDim2(0,100,0.5,0)')).toBe('UDim2.new(0,100,0.5,0)');
    expect(convertValueToLua('CFrame(0,5,0)')).toBe('CFrame.new(0,5,0)');
    expect(convertValueToLua('Color3（255，0，0）')).toBe('Color3.fromRGB(255,0,0)');
  });

  it('参数个数不对、非数字参数或未知类型仍按字符串输出', () => {
    expect(convertValueToLua('Vector3(1,2)')).toBe('"Vector3(1,2)"');
    expect(convertValueToLua('Vector3(a,b,c)')).toBe('"Vector3(a,b,c)"');
    expect(convertValueToLua('Color3()')).toBe('"Color3()"');
    expect(convertValueToLua('Foo(1,2,3)')).toBe('"Foo(1,2,3)"');
    expect(convertValueToLua('vector3(1,2,3)')).toBe('"vector3(1,2,3)"');
  });

  it('键值对格式中生效', () => {
    const df = { columns: ['id', 'pos', 'color'], rows: [[1, 'Vector3(2,2,2)', 'Color3(102,101,100)']] };
    const lua = dataframeToLuaTable(df, {
      tableName: 'data', useFirstRowAsKeys: true, indexBased: false, nestedMode: false,
    });
    expect(lua).toContain('pos = Vector3.new(2,2,2),');
    expect(lua).toContain('color = Color3.fromRGB(102,101,100),');
  });
});

describe('数组列（有名列 + 空表头列合并为值数组）', () => {
  const df = {
    columns: ['id', 'cost', '', '', 'desc'],
    rows: [
      [1, 40, 100, 200, 'hello'],
      [2, 41, null, 201, 'hello2'],
    ],
  };
  const base = { tableName: 'data', useFirstRowAsKeys: true, indexBased: false, nestedMode: false };

  it('键值对格式：合并为 Lua 数组，空单元格跳过', () => {
    const out = dataframeToLuaTable(df, base);
    expect(out).toContain('        cost = {40, 100, 200},\n        desc = "hello",');
    expect(out).toContain('cost = {41, 201},');
    expect(out).not.toContain('[""]');
  });

  it('嵌套模式：首行为数字时按数组列，与嵌套字段共存', () => {
    const nestedDf = {
      columns: ['id', 'cost', '', '', 'items', ''],
      rows: [
        [1, 40, 100, 200, 'type', 'num'],
        [null, null, null, null, 'Gold', 5],
      ],
    };
    const out = dataframeToLuaTable(nestedDf, { ...base, nestedMode: true });
    expect(out).toContain('cost = {40, 100, 200},');
    expect(out).toContain('type = "Gold",');
  });

  it('[]列名 规则：首行像子表头时强制数组列', () => {
    const strDf = {
      columns: ['id', 'tags', '', 'items', ''],
      rows: [
        [1, 'fire', 'ice', 'type', 'num'],
        [null, null, null, 'Gold', 5],
      ],
    };
    const rules = parseNestedRules('【】tags');
    expect(rules.get('tags')?.array).toBe(true);
    const out = dataframeToLuaTable(strDf, { ...base, nestedMode: true, nestedRules: rules });
    expect(out).toContain('tags = {"fire", "ice"},');
  });

  it('TypeScript / JSON 输出为数组', () => {
    expect(dataframeToJsonValue(df, base)).toEqual([
      { id: 1, cost: [40, 100, 200], desc: 'hello' },
      { id: 2, cost: [41, 201], desc: 'hello2' },
    ]);
    const ts = dataframeToTsConfig(df, base);
    expect(ts).toContain('cost: number[];');
    expect(ts).toContain('cost: [40, 100, 200],');
  });
});
