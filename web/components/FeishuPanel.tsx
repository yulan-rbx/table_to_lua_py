'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import type { DataFrame } from '@/lib/dataframe';
import type { AppOptions, FeishuConfigs } from '@/lib/config';
import {
  fetchFeishuData,
  fetchFeishuSheets,
  validateFeishuConfig,
} from '@/lib/feishu-client';
import { tryResolveSpreadsheetToken } from '@/lib/feishu-url';
import {
  EMPTY_FEISHU_SESSION,
  FEISHU_HISTORY_LIMIT,
  findHistory,
  formatRelativeTime,
  historyLabel,
  removeHistory,
  sessionFromHistory,
  touchHistory,
  upsertHistory,
  type FeishuHistoryEntry,
  type FeishuSession,
} from '@/lib/feishu-history';
import { HelpLink } from './HelpDrawer';

interface Props {
  configs: FeishuConfigs;
  options: AppOptions;
  onOptionsPatch: (patch: Partial<AppOptions>) => void;
  onConfigsChange: (configs: FeishuConfigs) => void;
  onData: (df: DataFrame, sourceName: string, sheetTitle?: string) => void;
  onError: (msg: string) => void;
  onOpenConfigManager: () => void;
  history: FeishuHistoryEntry[];
  setHistory: Dispatch<SetStateAction<FeishuHistoryEntry[]>>;
  session: FeishuSession;
  setSession: Dispatch<SetStateAction<FeishuSession>>;
}

const inputCls =
  'mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600';
const btnCls = 'rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40';

export default function FeishuPanel({
  configs,
  options,
  onOptionsPatch,
  onConfigsChange,
  onData,
  onError,
  onOpenConfigManager,
  history,
  setHistory,
  session,
  setSession,
}: Props) {
  const [busy, setBusy] = useState<'' | 'validate' | 'sheets' | 'data'>('');
  const [statusMsg, setStatusMsg] = useState('');

  const activeKey = options.active_config in configs ? options.active_config : Object.keys(configs)[0] ?? '';
  const active = configs[activeKey];
  const cred = { appId: active?.app_id ?? '', appSecret: active?.app_secret ?? '' };

  const urlToken = tryResolveSpreadsheetToken(session.url) ?? '';
  const currentEntry = urlToken ? findHistory(history, urlToken) : undefined;
  const hasSheets = session.sheets.length > 0;

  const updateActive = (patch: Partial<{ app_id: string; app_secret: string }>) => {
    if (!activeKey) return;
    onConfigsChange({ ...configs, [activeKey]: { ...configs[activeKey], ...patch } });
  };

  const run = async (kind: 'validate' | 'sheets' | 'data', fn: () => Promise<void>) => {
    setBusy(kind);
    setStatusMsg('');
    try {
      await fn();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  /** 选择历史条目：恢复 URL / 工作表列表 / 上次工作表，并切回当时使用的配置 */
  const selectHistory = (token: string) => {
    if (!token) {
      setSession(EMPTY_FEISHU_SESSION);
      onOptionsPatch({ feishu_last_token: '' });
      return;
    }
    const entry = findHistory(history, token);
    if (!entry) return;
    setSession(sessionFromHistory(entry));
    const patch: Partial<AppOptions> = { feishu_last_token: token };
    if (entry.configKey && entry.configKey in configs && entry.configKey !== activeKey) {
      patch.active_config = entry.configKey;
    }
    onOptionsPatch(patch);
    setHistory((h) => touchHistory(h, token));
  };

  /** 手动改 URL：命中历史则直接带出缓存，否则视为新表格 */
  const changeUrl = (url: string) => {
    const token = tryResolveSpreadsheetToken(url) ?? '';
    const entry = token ? findHistory(history, token) : undefined;
    if (entry) {
      setSession({ ...sessionFromHistory(entry), url });
      onOptionsPatch({ feishu_last_token: token });
    } else {
      setSession({ ...EMPTY_FEISHU_SESSION, url, spreadsheetToken: token });
      if (options.feishu_last_token) onOptionsPatch({ feishu_last_token: '' });
    }
  };

  /** 获取 / 刷新工作表列表，并写入历史 */
  const loadSheets = async (): Promise<FeishuSession> => {
    const result = await fetchFeishuSheets(cred, session.url);
    const now = Date.now();
    const sheetId = result.sheets.some((s) => s.sheetId === session.sheetId) ? session.sheetId : '';
    const next: FeishuSession = {
      url: session.url,
      spreadsheetToken: result.spreadsheetToken,
      title: result.title,
      sheets: result.sheets,
      sheetId,
      sheetsFetchedAt: now,
    };
    setSession(next);
    setHistory((h) =>
      upsertHistory(h, {
        spreadsheetToken: result.spreadsheetToken,
        url: session.url,
        title: result.title,
        sheets: result.sheets,
        lastSheetId: sheetId,
        configKey: activeKey,
        lastUsedAt: now,
        sheetsFetchedAt: now,
      })
    );
    onOptionsPatch({ feishu_last_token: result.spreadsheetToken });
    return next;
  };

  const readData = async () => {
    // 首次使用尚无工作表列表时先自动获取，省一次点击
    const s = hasSheets ? session : await loadSheets();
    const df = await fetchFeishuData(cred, s.url, s.sheetId || undefined, options.feishu_range || undefined);
    const effectiveId = s.sheetId || s.sheets[0]?.sheetId || '';
    const sheetTitle = s.sheets.find((x) => x.sheetId === effectiveId)?.title ?? '';
    const docName = s.title || s.spreadsheetToken.slice(0, 8) || '飞书表格';
    onData(df, sheetTitle ? `${docName} / ${sheetTitle}` : docName, sheetTitle || undefined);
    if (s.spreadsheetToken) {
      setHistory((h) => touchHistory(h, s.spreadsheetToken, { lastSheetId: s.sheetId }));
    }
    setStatusMsg(`已读取 ${df.rows.length} 行数据`);
  };

  const selectSheet = (sheetId: string) => {
    setSession({ ...session, sheetId });
    if (currentEntry) setHistory((h) => touchHistory(h, currentEntry.spreadsheetToken, { lastSheetId: sheetId }));
  };

  const canRequest = busy === '' && !!session.url && !!cred.appId && !!cred.appSecret;

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <label className="block flex-1 text-xs text-zinc-400">
          飞书配置
          <select
            value={activeKey}
            onChange={(e) => onOptionsPatch({ active_config: e.target.value })}
            className={inputCls}
          >
            {Object.entries(configs).map(([key, c]) => (
              <option key={key} value={key}>
                {c.name || key}
              </option>
            ))}
          </select>
        </label>
        <button onClick={onOpenConfigManager} className={btnCls}>
          管理配置
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs text-zinc-400">
          App ID
          <input
            type="text"
            value={cred.appId}
            onChange={(e) => updateActive({ app_id: e.target.value })}
            placeholder="cli_..."
            className={inputCls}
          />
        </label>
        <label className="block text-xs text-zinc-400">
          App Secret
          <input
            type="password"
            value={cred.appSecret}
            onChange={(e) => updateActive({ app_secret: e.target.value })}
            className={inputCls}
          />
        </label>
      </div>

      <div className="flex items-end gap-2">
        <label className="block flex-1 text-xs text-zinc-400">
          最近使用（{history.length}/{FEISHU_HISTORY_LIMIT}）
          <select
            value={currentEntry ? currentEntry.spreadsheetToken : ''}
            onChange={(e) => selectHistory(e.target.value)}
            className={inputCls}
          >
            <option value="">（新表格 / 不使用历史）</option>
            {history.map((h) => (
              <option key={h.spreadsheetToken} value={h.spreadsheetToken}>
                {historyLabel(h)} · {h.sheets.length} 个工作表
                {h.configKey && configs[h.configKey] ? ` · ${configs[h.configKey].name || h.configKey}` : ''}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => setHistory((h) => removeHistory(h, currentEntry!.spreadsheetToken))}
          disabled={!currentEntry}
          title="从历史中移除当前表格"
          className={btnCls}
        >
          ✕ 移除
        </button>
      </div>

      <label className="block text-xs text-zinc-400">
        表格 URL
        <input
          type="text"
          value={session.url}
          onChange={(e) => changeUrl(e.target.value)}
          placeholder="https://xxx.feishu.cn/sheets/..."
          className={inputCls}
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs text-zinc-400">
          <span className="flex items-center justify-between">
            <span>工作表</span>
            {session.sheetsFetchedAt > 0 && (
              <span className="text-[10px] text-zinc-500">
                列表获取于 {formatRelativeTime(session.sheetsFetchedAt)}
              </span>
            )}
          </span>
          <select value={session.sheetId} onChange={(e) => selectSheet(e.target.value)} className={inputCls}>
            <option value="">（第一个工作表）</option>
            {session.sheets.map((s) => (
              <option key={s.sheetId} value={s.sheetId}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-zinc-400">
          数据范围
          <input
            type="text"
            value={options.feishu_range}
            onChange={(e) => onOptionsPatch({ feishu_range: e.target.value })}
            placeholder="留空读取整表，或填 A:Z"
            className={inputCls}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() =>
            run('validate', async () => {
              await validateFeishuConfig(cred);
              setStatusMsg('✅ 连接成功');
            })
          }
          disabled={busy !== '' || !cred.appId || !cred.appSecret}
          className={btnCls}
        >
          {busy === 'validate' ? '测试中…' : '测试连接'}
        </button>
        <button
          onClick={() =>
            run('sheets', async () => {
              const s = await loadSheets();
              setStatusMsg(`已获取 ${s.sheets.length} 个工作表`);
            })
          }
          disabled={!canRequest}
          className={btnCls}
        >
          {busy === 'sheets' ? '获取中…' : hasSheets ? '刷新工作表' : '获取工作表'}
        </button>
        <button
          onClick={() => run('data', readData)}
          disabled={!canRequest}
          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          {busy === 'data' ? '读取中…' : '读取数据'}
        </button>
        {statusMsg && <span className="text-xs text-emerald-400">{statusMsg}</span>}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-zinc-500">
          飞书应用怎么配置 <HelpLink anchor="12-飞书在线表格" />
        </span>
      </div>
      <p className="text-xs text-zinc-500">
        凭据仅保存在你的浏览器（localStorage），请求时经本站代理转发给飞书，服务器不存储。
        历史记录只保存表格链接、文件名和工作表列表，最多 {FEISHU_HISTORY_LIMIT} 条，满了淘汰最久未使用的。
      </p>
    </div>
  );
}
