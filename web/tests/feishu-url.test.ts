import { describe, expect, it } from 'vitest';
import { parseSpreadsheetUrl, tryResolveSpreadsheetToken } from '../lib/feishu-url';

describe('飞书 URL 解析', () => {
  it('标准 /sheets/ 路径', () => {
    expect(parseSpreadsheetUrl('https://abc.feishu.cn/sheets/shtcnAbCdEf123?sheet=xyz')).toBe('shtcnAbCdEf123');
  });
  it('spreadsheetToken 查询参数', () => {
    expect(parseSpreadsheetUrl('https://abc.feishu.cn/x?spreadsheetToken=shtcnXYZ')).toBe('shtcnXYZ');
  });
  it('长 token 路径兜底', () => {
    expect(parseSpreadsheetUrl('https://abc.feishu.cn/wiki/ABCDEFGHIJKLMNOPQRSTUV')).toBe('ABCDEFGHIJKLMNOPQRSTUV');
  });
  it('tryResolveSpreadsheetToken：裸 token / 空串 / 无法解析', () => {
    expect(tryResolveSpreadsheetToken('  shtcnRaw ')).toBe('shtcnRaw');
    expect(tryResolveSpreadsheetToken('')).toBeNull();
    expect(tryResolveSpreadsheetToken('https://abc.feishu.cn/')).toBeNull();
  });
});
