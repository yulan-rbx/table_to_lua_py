import { describe, expect, it } from 'vitest';
import { buildExportBundle, parseImportJson, DEFAULT_OPTIONS } from '../lib/config';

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
