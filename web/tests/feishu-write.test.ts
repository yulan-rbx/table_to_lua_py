import { describe, expect, it } from 'vitest';
import {
  buildWritePlan,
  FEISHU_CELL_MAX_CHARS,
  FEISHU_WRITE_MAX_ROWS,
  parseCellRef,
  planSpan,
} from '../lib/feishu-write';

describe('parseCellRef', () => {
  it('普通单元格，列字母转大写', () => {
    expect(parseCellRef(' b12 ')).toEqual({ sheet: '', col: 'B', row: 12 });
    expect(parseCellRef('AA1')).toEqual({ sheet: '', col: 'AA', row: 1 });
  });
  it('带工作表前缀', () => {
    expect(parseCellRef('abc123!C3')).toEqual({ sheet: 'abc123', col: 'C', row: 3 });
  });
  it('非法输入', () => {
    expect(parseCellRef('')).toBeNull();
    expect(parseCellRef('A0')).toBeNull();
    expect(parseCellRef('12')).toBeNull();
    expect(parseCellRef('A1:B2')).toBeNull();
    expect(parseCellRef('!A1')).toBeNull();
  });
});

describe('buildWritePlan', () => {
  const start = { sheet: '', col: 'B', row: 3 };

  it('逐行写入：每行一个单元格，去掉末尾换行', () => {
    const plan = buildWritePlan('local a = {\n    x = 1,\n}\n', 'lines', start);
    expect(plan).toEqual([
      { range: 'B3:B5', values: [['local a = {'], ['    x = 1,'], ['}']] },
    ]);
    expect(planSpan(plan)).toBe('B3:B5');
  });

  it('整段写入单个单元格', () => {
    const plan = buildWritePlan('{\r\n  "a": 1\r\n}', 'cell', start);
    expect(plan).toEqual([{ range: 'B3:B3', values: [['{\n  "a": 1\n}']] }]);
    expect(planSpan(plan)).toBe('B3');
  });

  it('超过单次行数上限时分块', () => {
    const text = Array.from({ length: FEISHU_WRITE_MAX_ROWS + 2 }, (_, i) => String(i)).join('\n');
    const plan = buildWritePlan(text, 'lines', { sheet: '', col: 'A', row: 1 });
    expect(plan).toHaveLength(2);
    expect(plan[0].range).toBe(`A1:A${FEISHU_WRITE_MAX_ROWS}`);
    expect(plan[1].range).toBe(`A${FEISHU_WRITE_MAX_ROWS + 1}:A${FEISHU_WRITE_MAX_ROWS + 2}`);
    expect(planSpan(plan)).toBe(`A1:A${FEISHU_WRITE_MAX_ROWS + 2}`);
  });

  it('单元格超长报错', () => {
    expect(() => buildWritePlan('x'.repeat(FEISHU_CELL_MAX_CHARS + 1), 'cell', start)).toThrow(/逐行写入/);
  });
});
