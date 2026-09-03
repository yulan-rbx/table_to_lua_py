import { describe, expect, it } from 'vitest';
import {
  FEISHU_HISTORY_LIMIT,
  formatRelativeTime,
  mergeHistory,
  normalizeHistory,
  removeHistory,
  sessionFromHistory,
  touchHistory,
  upsertHistory,
  type FeishuHistoryEntry,
} from '../lib/feishu-history';

function entry(token: string, lastUsedAt: number, extra: Partial<FeishuHistoryEntry> = {}): FeishuHistoryEntry {
  return {
    spreadsheetToken: token,
    url: `https://x.feishu.cn/sheets/${token}`,
    title: `表 ${token}`,
    sheets: [{ sheetId: 's1', title: 'Sheet1' }],
    lastSheetId: '',
    configKey: 'default',
    lastUsedAt,
    sheetsFetchedAt: lastUsedAt,
    ...extra,
  };
}

describe('飞书历史记录', () => {
  it('新增第 11 条时淘汰最久未使用的，而不是最早插入的', () => {
    let list: FeishuHistoryEntry[] = [];
    // 先插入 10 条，token t0..t9，使用时间递增
    for (let i = 0; i < FEISHU_HISTORY_LIMIT; i++) list = upsertHistory(list, entry(`t${i}`, 1000 + i));
    // t0 最早插入，但之后又被使用过（时间最新）；t1 变成最久未使用
    list = touchHistory(list, 't0', {}, 5000);
    list = upsertHistory(list, entry('t10', 6000));

    expect(list).toHaveLength(FEISHU_HISTORY_LIMIT);
    const tokens = list.map((e) => e.spreadsheetToken);
    expect(tokens).not.toContain('t1');
    expect(tokens).toContain('t0');
    expect(tokens).toContain('t10');
    // 按最近使用降序
    expect(tokens[0]).toBe('t10');
    expect(tokens[1]).toBe('t0');
  });

  it('同 token 重复 upsert 不新增槽位、会覆盖并置顶', () => {
    let list: FeishuHistoryEntry[] = [];
    for (let i = 0; i < FEISHU_HISTORY_LIMIT; i++) list = upsertHistory(list, entry(`t${i}`, 1000 + i));
    list = upsertHistory(list, entry('t3', 9000, { title: '改名' }));
    expect(list).toHaveLength(FEISHU_HISTORY_LIMIT);
    expect(list[0].spreadsheetToken).toBe('t3');
    expect(list[0].title).toBe('改名');
    expect(list.map((e) => e.spreadsheetToken)).toContain('t0');
  });

  it('touchHistory 只更新目标条目的时间与 patch', () => {
    const list = [entry('a', 100), entry('b', 200)];
    const next = touchHistory(list, 'a', { lastSheetId: 's9' }, 999);
    expect(next[0].spreadsheetToken).toBe('a');
    expect(next[0].lastUsedAt).toBe(999);
    expect(next[0].lastSheetId).toBe('s9');
    expect(next[1]).toEqual(list[1]);
    // 不存在的 token 原样返回
    expect(touchHistory(list, 'zzz', {}, 999)).toBe(list);
  });

  it('removeHistory', () => {
    const list = [entry('a', 100), entry('b', 200)];
    expect(removeHistory(list, 'a').map((e) => e.spreadsheetToken)).toEqual(['b']);
  });

  it('mergeHistory 导入项覆盖同 token 且受上限约束', () => {
    let local: FeishuHistoryEntry[] = [];
    for (let i = 0; i < 8; i++) local = upsertHistory(local, entry(`l${i}`, 1000 + i));
    const imported = [entry('l2', 6500, { title: '导入覆盖' }), entry('i1', 7000), entry('i2', 8000), entry('i3', 9000)];
    const merged = mergeHistory(local, imported);
    expect(merged).toHaveLength(FEISHU_HISTORY_LIMIT);
    expect(merged.find((e) => e.spreadsheetToken === 'l2')?.title).toBe('导入覆盖');
    expect(merged.map((e) => e.spreadsheetToken)).toEqual(expect.arrayContaining(['i1', 'i2', 'i3']));
    // 本地最久未使用的 l0 被淘汰
    expect(merged.map((e) => e.spreadsheetToken)).not.toContain('l0');
  });

  it('normalizeHistory 过滤脏数据并去重', () => {
    const raw = [
      null,
      { spreadsheetToken: '', url: 'x' },
      { spreadsheetToken: 'a', lastUsedAt: '5', sheets: [{ sheetId: 1, title: null }] },
      { spreadsheetToken: 'a', lastUsedAt: 9 },
    ];
    const list = normalizeHistory(raw);
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual({
      spreadsheetToken: 'a',
      url: '',
      title: '',
      sheets: [{ sheetId: '1', title: '' }],
      lastSheetId: '',
      configKey: '',
      lastUsedAt: 5,
      sheetsFetchedAt: 0,
    });
    expect(normalizeHistory('garbage')).toEqual([]);
  });

  it('sessionFromHistory 在上次工作表已不存在时回退到第一个', () => {
    const e = entry('a', 1, { lastSheetId: 'gone' });
    expect(sessionFromHistory(e).sheetId).toBe('');
    expect(sessionFromHistory({ ...e, lastSheetId: 's1' }).sheetId).toBe('s1');
  });

  it('formatRelativeTime', () => {
    const now = 10 * 24 * 3600 * 1000;
    expect(formatRelativeTime(0, now)).toBe('');
    expect(formatRelativeTime(now - 10_000, now)).toBe('刚刚');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe('3 小时前');
    expect(formatRelativeTime(now - 2 * 86400_000, now)).toBe('2 天前');
  });
});
