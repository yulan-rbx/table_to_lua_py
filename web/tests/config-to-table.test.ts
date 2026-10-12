// Lua / JSON 配置 → 表格：解析器单测 + 「导出 → 解析回表格 → 再导出」往返一致
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseConfigText, parseLuaConfig } from '../lib/lua-parse';
import { configToTable, type Grid } from '../lib/config-to-table';
import { fromRows, type Cell, type DataFrame } from '../lib/dataframe';
import { dataframeToLuaTable, parseNestedRules } from '../lib/converter';
import { dataframeToJson } from '../lib/json';

const BASELINES = join(__dirname, 'baselines');

/** 模拟写入飞书再读回：值全部变成文本，空串为空值 */
function gridToDf(grid: Grid): DataFrame {
  const toCell = (v: string | number): Cell => (v === '' ? null : String(v));
  return fromRows(grid[0].map(toCell), grid.slice(1).map((r) => r.map(toCell)));
}

function reconvertLua(src: string, tableName = 'data'): string {
  const table = configToTable(parseLuaConfig(src));
  return dataframeToLuaTable(gridToDf(table.grid), {
    tableName,
    useFirstRowAsKeys: true,
    indexBased: false,
    nestedMode: true,
    nestedRules: parseNestedRules(table.nestedRules),
  });
}

describe('Luau 解析', () => {
  it('注释 / 类型注解 / 各种键写法 / 字符串转义', () => {
    const v = parseLuaConfig(`
      --[[ 头部
      长注释 ]]
      export type Item = { id: number, name: string }
      local data: { Item } = {
        { id = 1, ["name"] = "a\\"b\\n", [ "x-y" ] = 'q', neg = -2.5, ok = true, none = nil }, -- 行注释
        { id = 0x10; name = [[long
text]] },
      }
      return data
    `);
    expect(v).toEqual([
      {
        kind: 'object',
        entries: [
          ['id', 1],
          ['name', 'a"b\n'],
          ['x-y', 'q'],
          ['neg', -2.5],
          ['ok', true],
          ['none', null],
        ],
      },
      { kind: 'object', entries: [['id', 16], ['name', 'long\ntext']] },
    ]);
  });

  it('Roblox 构造调用还原为单元格写法，其它调用保留源码', () => {
    const v = parseLuaConfig('return { a = Vector3.new(1, 2, 3), b = Color3.fromRGB(1,2,3), c = Enum.Material.Plastic, d = Color3.new(1,0,0) }');
    expect(v).toEqual({
      kind: 'object',
      entries: [
        ['a', 'Vector3(1,2,3)'],
        ['b', 'Color3(1,2,3)'],
        ['c', 'Enum.Material.Plastic'],
        ['d', 'Color3.new(1,0,0)'],
      ],
    });
  });

  it('[1]..[n] 键视为数组；没有数据表时报错', () => {
    expect(parseLuaConfig('return { [2] = "b", [1] = "a" }')).toEqual(['a', 'b']);
    expect(() => parseLuaConfig('print("hi")')).toThrow(/没有找到数据表/);
  });

  it('自动识别 JSON 与 Luau', () => {
    expect(parseConfigText('[{"a": 1}]').format).toBe('json');
    expect(parseConfigText('{ a = 1 }').format).toBe('lua');
  });
});

describe('导出 → 解析回表格 → 再导出，与原输出一致', () => {
  const files = readdirSync(BASELINES).filter((f) => f.endsWith('.lua'));
  for (const file of files) {
    it(file, () => {
      const src = readFileSync(join(BASELINES, file), 'utf-8');
      expect(reconvertLua(src)).toBe(src);
    });
  }

  it('数组列 + 单对象嵌套 + Roblox 类型', () => {
    const src = `local cfg = {
    {
        id = 1,
        pos = Vector3.new(1,2,3),
        drops = {40, 100, 200},
        reward = {
            gold = 10,
            exp = 5,
        },
        items = {
            {
                kind = "a",
                n = 1,
            },
            {
                kind = "b",
                n = 2,
            },
        },
    },
}

return cfg`;
    const table = configToTable(parseLuaConfig(src));
    expect(table.nestedRules).toBe('[]drops; ~reward; items');
    expect(table.grid).toEqual([
      ['id', 'pos', 'drops', '', '', 'reward', '', 'items', ''],
      [1, 'Vector3(1,2,3)', 40, 100, 200, 'gold', 'exp', 'kind', 'n'],
      ['', '', '', '', '', 10, 5, 'a', 1],
      ['', '', '', '', '', '', '', 'b', 2],
    ]);
    const df = gridToDf(table.grid);
    const out = dataframeToLuaTable(df, {
      tableName: 'cfg',
      useFirstRowAsKeys: true,
      indexBased: false,
      nestedMode: true,
      headerComment: false,
      nestedRules: parseNestedRules(table.nestedRules),
    });
    expect(out).toBe(src);
  });

  it('JSON 导出往返', () => {
    const src = readFileSync(join(BASELINES, 'example_nested.lua'), 'utf-8');
    const table = configToTable(parseLuaConfig(src));
    const opts = {
      tableName: 'data',
      useFirstRowAsKeys: true,
      indexBased: false,
      nestedMode: true,
      nestedRules: parseNestedRules(table.nestedRules),
    };
    const json = dataframeToJson(gridToDf(table.grid), opts);
    const back = configToTable(parseConfigText(json).value);
    expect(back.grid).toEqual(table.grid);
  });

  it('数组形态（无表头）与字典形态', () => {
    expect(configToTable(parseLuaConfig('return { {1, "a"}, {2, "b"} }')).grid).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    const dict = configToTable(parseConfigText('{"sword": {"atk": 5}, "bow": {"atk": 3}}').value);
    expect(dict.shape).toBe('dict');
    expect(dict.grid).toEqual([
      ['key', 'atk'],
      ['sword', 5],
      ['bow', 3],
    ]);
  });
});
