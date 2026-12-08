import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { exportBaseName, gridToCsv, gridToXlsx } from '../lib/table-export';

describe('table-export', () => {
  it('gridToCsv 转义并补齐短行', () => {
    expect(gridToCsv([['id', 'name', 'note'], [1, 'a,b'], [2, 'say "hi"', 'x\ny']])).toBe(
      'id,name,note\r\n1,"a,b",\r\n2,"say ""hi""","x\ny"'
    );
  });

  it('gridToXlsx 可被读回', () => {
    const wb = XLSX.read(gridToXlsx([['id', 'name'], [1, '剑']], 'weapon'), { type: 'array' });
    expect(wb.SheetNames).toEqual(['weapon']);
    expect(XLSX.utils.sheet_to_json(wb.Sheets.weapon, { header: 1 })).toEqual([['id', 'name'], [1, '剑']]);
  });

  it('exportBaseName 去扩展名与非法字符', () => {
    expect(exportBaseName('weapon.lua')).toBe('weapon');
    expect(exportBaseName('a/b:c.json')).toBe('a_b_c');
    expect(exportBaseName('')).toBe('data');
  });
});
