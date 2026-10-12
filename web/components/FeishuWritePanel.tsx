'use client';

import { useState } from 'react';
import type { AppOptions, FeishuConfigs } from '@/lib/config';
import { fetchFeishuSheets, writeFeishuText, type FeishuSheetInfo } from '@/lib/feishu-client';
import { tryResolveSpreadsheetToken } from '@/lib/feishu-url';
import { findHistory, historyLabel, type FeishuHistoryEntry, type FeishuSession } from '@/lib/feishu-history';
import { buildWritePlan, parseCellRef, planSpan } from '@/lib/feishu-write';

interface Props {
  configs: FeishuConfigs;
  options: AppOptions;
  onOptionsPatch: (patch: Partial<AppOptions>) => void;
  /** 当前读取的飞书表格（「写回源表格」的目标） */
  session: FeishuSession;
  history: FeishuHistoryEntry[];
  outputs: { lua: string; json: string; ts: string };
}

const inputCls =
  'mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600';
const btnCls = 'rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40';

const FORMAT_LABEL = { lua: 'Lua', json: 'JSON', ts: 'TypeScript' } as const;

export default function FeishuWritePanel({ configs, options, onOptionsPatch, session, history, outputs }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'' | 'sheets' | 'write'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 指定表格时临时获取的工作表列表（不在历史里的表格）
  const [fetched, setFetched] = useState<{ token: string; sheets: FeishuSheetInfo[] } | null>(null);

  const activeKey = options.active_config in configs ? options.active_config : Object.keys(configs)[0] ?? '';
  const active = configs[activeKey];
  const cred = { appId: active?.app_id ?? '', appSecret: active?.app_secret ?? '' };

  const isSource = options.feishu_write_target === 'source';
  const targetUrl = isSource ? session.url : options.feishu_write_url;
  const targetToken = tryResolveSpreadsheetToken(targetUrl) ?? '';
  const entry = targetToken ? findHistory(history, targetToken) : undefined;
  const sheets: FeishuSheetInfo[] = isSource
    ? session.sheets
    : fetched && fetched.token === targetToken
      ? fetched.sheets
      : entry?.sheets ?? [];
  const sheetId = sheets.some((s) => s.sheetId === options.feishu_write_sheet_id)
    ? options.feishu_write_sheet_id
    : '';

  const text = outputs[options.feishu_write_format];
  const start = parseCellRef(options.feishu_write_start || 'A1');
  const startError = start ? '' : '起始单元格格式错误，应形如 A1 或 sheetId!B3';

  let preview = '';
  let planError = '';
  if (start && text) {
    try {
      preview = planSpan(buildWritePlan(text, options.feishu_write_mode, start));
    } catch (e) {
      planError = e instanceof Error ? e.message : String(e);
    }
  }

  const hasCred = !!cred.appId && !!cred.appSecret;
  const canWrite = busy === '' && hasCred && !!targetToken && !!text && !!start && !planError;

  const setTarget = (target: AppOptions['feishu_write_target']) => {
    onOptionsPatch({ feishu_write_target: target, feishu_write_sheet_id: '' });
    setMsg(null);
  };

  const loadSheets = async () => {
    setBusy('sheets');
    setMsg(null);
    try {
      const result = await fetchFeishuSheets(cred, targetUrl);
      setFetched({ token: targetToken, sheets: result.sheets });
      setMsg({ ok: true, text: `已获取 ${result.sheets.length} 个工作表` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy('');
    }
  };

  const write = async () => {
    const sheetTitle = start?.sheet
      ? start.sheet
      : sheets.find((s) => s.sheetId === sheetId)?.title ?? (sheetId || '第一个工作表');
    const docName = isSource ? session.title || targetToken.slice(0, 8) : entry ? historyLabel(entry) : targetToken.slice(0, 8);
    const ok = window.confirm(
      `将 ${FORMAT_LABEL[options.feishu_write_format]} 写入飞书表格「${docName} / ${sheetTitle}」的 ${preview}，` +
        `该范围内原有内容会被覆盖。确定继续？`
    );
    if (!ok) return;

    setBusy('write');
    setMsg(null);
    try {
      const result = await writeFeishuText(cred, targetUrl, {
        sheetId: sheetId || undefined,
        startCell: options.feishu_write_start || 'A1',
        text,
        mode: options.feishu_write_mode,
      });
      setMsg({ ok: true, text: `✅ 已写入 ${result.range}（${result.rows} 个单元格）` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="rounded-lg border border-zinc-700 bg-zinc-800/40">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs text-zinc-300 hover:text-white"
      >
        <span>⬆ 写回飞书表格</span>
        <span className="text-zinc-500">{open ? '收起 ▲' : '展开 ▼'}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-zinc-700 p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-zinc-400">
              写入内容
              <select
                value={options.feishu_write_format}
                onChange={(e) => onOptionsPatch({ feishu_write_format: e.target.value as AppOptions['feishu_write_format'] })}
                className={inputCls}
              >
                <option value="lua">Lua</option>
                <option value="json">JSON</option>
                <option value="ts">TypeScript</option>
              </select>
            </label>
            <label className="block text-xs text-zinc-400">
              写入方式
              <select
                value={options.feishu_write_mode}
                onChange={(e) => onOptionsPatch({ feishu_write_mode: e.target.value as AppOptions['feishu_write_mode'] })}
                className={inputCls}
              >
                <option value="lines">逐行写入（每行一个单元格，向下）</option>
                <option value="cell">整段写入一个单元格</option>
              </select>
            </label>
          </div>

          <div className="flex gap-1 rounded-md bg-zinc-900 p-1 text-xs">
            {(
              [
                ['source', '写回当前读取的表格'],
                ['custom', '写入指定表格'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTarget(key)}
                className={`flex-1 rounded px-3 py-1 ${
                  options.feishu_write_target === key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isSource ? (
            <p className="text-xs text-zinc-500">
              目标：
              {session.url ? (
                <span className="text-zinc-300">{session.title || targetToken.slice(0, 8) || session.url}</span>
              ) : (
                <span className="text-amber-400">尚未在「飞书在线表格」中填写表格 URL</span>
              )}
            </p>
          ) : (
            <div className="flex items-end gap-2">
              <label className="block flex-1 text-xs text-zinc-400">
                目标表格 URL
                <input
                  type="text"
                  value={options.feishu_write_url}
                  onChange={(e) => onOptionsPatch({ feishu_write_url: e.target.value, feishu_write_sheet_id: '' })}
                  placeholder="https://xxx.feishu.cn/sheets/..."
                  className={inputCls}
                />
              </label>
              {history.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const h = findHistory(history, e.target.value);
                    if (h) onOptionsPatch({ feishu_write_url: h.url, feishu_write_sheet_id: '' });
                  }}
                  className="mb-px w-28 rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-300"
                  title="从最近使用的表格中选择"
                >
                  <option value="">最近使用…</option>
                  {history.map((h) => (
                    <option key={h.spreadsheetToken} value={h.spreadsheetToken}>
                      {historyLabel(h)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-zinc-400">
              <span className="flex items-center justify-between">
                <span>工作表</span>
                {!isSource && (
                  <button
                    onClick={loadSheets}
                    disabled={busy !== '' || !hasCred || !targetToken}
                    className="text-[10px] text-sky-400 hover:text-sky-300 disabled:opacity-40"
                  >
                    {busy === 'sheets' ? '获取中…' : sheets.length > 0 ? '刷新' : '获取工作表'}
                  </button>
                )}
              </span>
              <select
                value={sheetId}
                onChange={(e) => onOptionsPatch({ feishu_write_sheet_id: e.target.value })}
                disabled={!!start?.sheet}
                className={inputCls}
              >
                <option value="">（第一个工作表）</option>
                {sheets.map((s) => (
                  <option key={s.sheetId} value={s.sheetId}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-zinc-400">
              起始单元格
              <input
                type="text"
                value={options.feishu_write_start}
                onChange={(e) => onOptionsPatch({ feishu_write_start: e.target.value })}
                placeholder="A1"
                className={inputCls}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={write}
              disabled={!canWrite}
              className="rounded-md bg-sky-600 px-3 py-1.5 text-xs text-white hover:bg-sky-500 disabled:opacity-40"
            >
              {busy === 'write' ? '写入中…' : `写入 ${FORMAT_LABEL[options.feishu_write_format]}`}
            </button>
            {preview && !msg && <span className="text-xs text-zinc-500">将写入 {preview}</span>}
            {msg && <span className={`text-xs ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</span>}
          </div>
          {(startError || planError || !hasCred || !text) && (
            <p className="text-xs text-amber-400">
              {startError || planError || (!hasCred ? '请先在飞书配置中填写 App ID / App Secret' : '暂无转换结果可写入')}
            </p>
          )}
          <p className="text-xs text-zinc-500">
            使用当前飞书配置的应用身份写入，应用需对目标表格有编辑权限。只覆盖写入范围内的单元格，
            新内容比上次短时，下方残留的旧行不会自动清除。
          </p>
        </div>
      )}
    </div>
  );
}
