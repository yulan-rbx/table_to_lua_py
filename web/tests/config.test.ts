import { describe, expect, it } from 'vitest';
import { buildExportBundle, parseImportJson, tableNameFromSheetTitle, DEFAULT_OPTIONS } from '../lib/config';

const configs = {
  default: { name: '默认配置', app_id: 'cli_a', app_secret: 's1', description: '' },
  prod: { name: '生产环境', app_id: 'cli_b', app_secret: 's2', description: '正式' },
};

describe('配置导入导出', () => {
  it('导出 bundle 后可完整导入', () => {
    const bundle = buildExportBundle(configs, { ...DEFAULT_OPTIONS, table_name: 'cfg' });
    const result = parseImportJson(JSON.stringify(bundle));
    expect(result.feishu_configs).toEqual(configs);
    expect(result.options?.table_name).toBe('cfg');
  });

  it('兼容裸 feishu_configs.json（CLI 格式）', () => {
    const result = parseImportJson(JSON.stringify(configs));
    expect(result.feishu_configs).toEqual(configs);
    expect(result.options).toBeNull();
    expect(result.feishu_history).toBeNull();
  });

  it('带飞书历史的 bundle 可导出再导入；不带时为 null', () => {
    const history = [
      {
        spreadsheetToken: 'shtcnA',
        url: 'https://x.feishu.cn/sheets/shtcnA',
        title: '配置表',
        sheets: [{ sheetId: 's1', title: '武器' }],
        lastSheetId: 's1',
        configKey: 'prod',
        lastUsedAt: 123,
        sheetsFetchedAt: 100,
      },
    ];
    const withHistory = parseImportJson(JSON.stringify(buildExportBundle(configs, DEFAULT_OPTIONS, history)));
    expect(withHistory.feishu_history).toEqual(history);
    const without = parseImportJson(JSON.stringify(buildExportBundle(configs, DEFAULT_OPTIONS)));
    expect(without.feishu_history).toBeNull();
    expect('feishu_history' in buildExportBundle(configs, DEFAULT_OPTIONS, [])).toBe(false);
  });

  it('缺字段时补默认值', () => {
    const result = parseImportJson(JSON.stringify({ test: { app_id: 'x' } }));
    expect(result.feishu_configs?.test).toEqual({
      name: 'test',
      app_id: 'x',
      app_secret: '',
      description: '',
    });
  });

  it('无法识别的格式抛错', () => {
    expect(() => parseImportJson('{"foo": 1}')).toThrow();
    expect(() => parseImportJson('"hello"')).toThrow();
  });
});

describe('工作表名转表名', () => {
  it('清洗为合法标识符', () => {
    expect(tableNameFromSheetTitle('weapon')).toBe('weapon');
    expect(tableNameFromSheetTitle(' 武器表 weapon_cfg ')).toBe('weapon_cfg');
    expect(tableNameFromSheetTitle('reward-list v2')).toBe('reward_list_v2');
    expect(tableNameFromSheetTitle('2024rewards')).toBe('_2024rewards');
    expect(tableNameFromSheetTitle('武器表')).toBe('');
  });
});
