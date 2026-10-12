import { describe, expect, it } from 'vitest';
import {
  buildGridPlan,
  colToNumber,
  FEISHU_CELL_MAX_CHARS,
  FEISHU_WRITE_MAX_COLS,
  FEISHU_WRITE_MAX_ROWS,
  gridSpan,
  numberToCol,
  parseCellRef,
} from '../lib/feishu-write';

describe('列字母换算', () => {
  it('双向一致', () => {
    for (const [s, n] of [['A', 1], ['Z', 26], ['AA', 27], ['AZ', 52], ['ZZ', 702], ['AAA', 703]] as const) {
      expect(colToNumber(s)).toBe(n);
      expect(numberToCol(n)).toBe(s);
    }
  });
});

describe('parseCellRef', () => {
  it('普通单元格，列字母不区分大小写', () => {
    expect(parseCellRef(' b12 ')).toEqual({ sheet: '', col: 2, row: 12 });
    expect(parseCellRef('AA1')).toEqual({ sheet: '', col: 27, row: 1 });
  });
  it('带工作表前缀', () => {
    expect(parseCellRef('abc123!C3')).toEqual({ sheet: 'abc123', col: 3, row: 3 });
  });
  it('非法输入', () => {
    expect(parseCellRef('')).toBeNull();
    expect(parseCellRef('A0')).toBeNull();
    expect(parseCellRef('12')).toBeNull();
    expect(parseCellRef('A1:B2')).toBeNull();
    expect(parseCellRef('!A1')).toBeNull();
  });
});

describe('buildGridPlan', () => {
  const start = { sheet: '', col: 2, row: 3 };

  it('补齐为矩形', () => {
    const plan = buildGridPlan([['id', 'name'], [1]], start);
    expect(plan).toEqual([{ range: 'B3:C4', values: [['id', 'name'], [1, '']] }]);
    expect(gridSpan(2, 2, start)).toBe('B3:C4');
    expect(gridSpan(1, 1, start)).toBe('B3');
  });

  it('空表格没有写入块', () => {
    expect(buildGridPlan([], start)).toEqual([]);
  });

  it('超过行 / 列上限时分块', () => {
    const grid = Array.from({ length: FEISHU_WRITE_MAX_ROWS + 1 }, () =>
      new Array(FEISHU_WRITE_MAX_COLS + 1).fill(0)
    );
    const plan = buildGridPlan(grid, { sheet: '', col: 1, row: 1 });
    expect(plan.map((c) => c.range)).toEqual([
      `A1:CV${FEISHU_WRITE_MAX_ROWS}`,
      `CW1:CW${FEISHU_WRITE_MAX_ROWS}`,
      `A${FEISHU_WRITE_MAX_ROWS + 1}:CV${FEISHU_WRITE_MAX_ROWS + 1}`,
      `CW${FEISHU_WRITE_MAX_ROWS + 1}:CW${FEISHU_WRITE_MAX_ROWS + 1}`,
    ]);
  });

  it('单元格超长报错', () => {
    expect(() => buildGridPlan([['x'.repeat(FEISHU_CELL_MAX_CHARS + 1)]], start)).toThrow(/B3/);
  });
});
