'use client';

import { useMemo, useRef, useState } from 'react';
import type { AppOptions, FeishuConfigs } from '@/lib/config';
import { fetchFeishuSheets, writeFeishuGrid, type FeishuSheetInfo } from '@/lib/feishu-client';
import { tryResolveSpreadsheetToken } from '@/lib/feishu-url';
import { findHistory, historyLabel, type FeishuHistoryEntry, type FeishuSession } from '@/lib/feishu-history';
import { parseConfigText, type ConfigFormat } from '@/lib/lua-parse';
import { configToTable, type TableResult } from '@/lib/config-to-table';
import { gridSpan, numberToCol, parseCellRef } from '@/lib/feishu-write';
import { downloadGrid, exportBaseName } from '@/lib/table-export';

interface Props {
  configs: FeishuConfigs;
  options: AppOptions;
  onOptionsPatch: (patch: Partial<AppOptions>) => void;
  /** 当前在「表格 → 配置」里读取的飞书表格（「写回源表格」的目标） */
  session: FeishuSession;
  history: FeishuHistoryEntry[];
  /** 「表格 → 配置」当前的转换结果，可一键载入 */
  outputs: { lua: string; json: string };
}

const inputCls =
  'mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600';
const btnCls = 'rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40';
const sectionCls = 'space-y-3 rounded-lg border border-zinc-700 bg-zinc-800/50 p-4';

/** 分段切换按钮组 */
function Segmented<K extends string>({
  value,
  items,
  onChange,
}: {
  value: K;
  items: readonly (readonly [K, string])[];
  onChange: (key: K) => void;
}) {
  return (
    <div className="flex gap-1 rounded-md bg-zinc-900 p-1 text-xs">
      {items.map(([key, label]) => (
        <button
          key={key}
          onClick={() => onChange(key)}
          className={`flex-1 rounded px-3 py-1 ${
            value === key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const PREVIEW_ROWS = 100;
const SHAPE_LABEL: Record<TableResult['shape'], string> = {
  records: '记录列表',
  rows: '数组（无表头）',
  dict: '字典（键展开为 key 列）',
};

type Parsed = { ok: true; format: ConfigFormat; table: TableResult } | { ok: false; error: string } | null;

export default function ConfigWriter({ configs, options, onOptionsPatch, session, history, outputs }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [inputMode, setInputMode] = useState<'paste' | 'upload'>('paste');
  const [dragging, setDragging] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState('');
  const [busy, setBusy] = useState<'' | 'sheets' | 'write'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rulesApplied, setRulesApplied] = useState(false);
  // 指定表格时临时获取的工作表列表（不在历史里的表格）
  const [fetched, setFetched] = useState<{ token: string; sheets: FeishuSheetInfo[] } | null>(null);

  const parsed: Parsed = useMemo(() => {
    if (!text.trim()) return null;
    try {
      const { format, value } = parseConfigText(text);
      return { ok: true, format, table: configToTable(value) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }, [text]);
  const table = parsed?.ok ? parsed.table : null;
  const gridWidth = table ? Math.max(0, ...table.grid.map((r) => r.length)) : 0;

  const activeKey = options.active_config in configs ? options.active_config : Object.keys(configs)[0] ?? '';
  const active = configs[activeKey];
  const cred = { appId: active?.app_id ?? '', appSecret: active?.app_secret ?? '' };
  const hasCred = !!cred.appId && !!cred.appSecret;

  const toFeishu = options.config_output === 'feishu';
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

  const start = parseCellRef(options.feishu_write_start || 'A1');
  const span = table && start ? gridSpan(table.grid.length, gridWidth, start) : '';
  const canWrite = busy === '' && hasCred && !!targetToken && !!table && table.grid.length > 0 && !!start;

  const loadText = (value: string, name: string) => {
    setText(value);
    setSourceName(name);
    setMsg(null);
    setDownloadMsg('');
    setRulesApplied(false);
  };

  const download = () => {
    if (!table) return;
    // 上传的文件用原文件名，其余用表名
    const isFile = /\.[A-Za-z0-9]+$/.test(sourceName);
    const base = exportBaseName(isFile ? sourceName : options.table_name || 'data');
    try {
      const filename = downloadGrid(table.grid, base, options.config_download_format);
      setDownloadMsg(`✅ 已下载 ${filename}`);
    } catch (e) {
      setDownloadMsg(`❌ 导出失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleFile = async (file: File) => {
    try {
      loadText(await file.text(), file.name);
    } catch (e) {
      setMsg({ ok: false, text: `读取文件失败: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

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
    if (!table) return;
    const sheetTitle = start?.sheet
      ? start.sheet
      : sheets.find((s) => s.sheetId === sheetId)?.title ?? (sheetId || '第一个工作表');
    const docName = isSource
      ? session.title || targetToken.slice(0, 8)
      : entry
        ? historyLabel(entry)
        : targetToken.slice(0, 8);
    const clearNote = options.feishu_write_clear_below
      ? `，并清空 ${numberToCol(start!.col)}~${numberToCol(start!.col + gridWidth - 1)} 列下方的旧内容`
      : '';
    const ok = window.confirm(
      `将 ${table.grid.length} 行 × ${gridWidth} 列写入飞书表格「${docName} / ${sheetTitle}」的 ${span}${clearNote}。\n` +
        `该范围内原有内容会被覆盖，确定继续？`
    );
    if (!ok) return;

    setBusy('write');
    setMsg(null);
    try {
      const result = await writeFeishuGrid(cred, targetUrl, {
        sheetId: sheetId || undefined,
        startCell: options.feishu_write_start || 'A1',
        values: table.grid,
        clearBelow: options.feishu_write_clear_below,
      });
      const cleared = result.cleared > 0 ? `，清空下方 ${result.cleared} 行` : '';
      setMsg({ ok: true, text: `✅ 已写入「${result.sheetTitle}」${result.range}（${result.rows} 行${cleared}）` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy('');
    }
  };

  const applyRules = () => {
    if (!table) return;
    onOptionsPatch({ format: 'keys', nested_mode: table.nestedRules !== '', nested_rules: table.nestedRules });
    setRulesApplied(true);
  };

  return (
    <main className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <section className={sectionCls}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-300">配置内容（Luau / JSON）</h2>
            {parsed?.ok && (
              <span className="text-xs text-zinc-500">识别为 {parsed.format === 'json' ? 'JSON' : 'Luau'}</span>
            )}
          </div>
          <Segmented
            value={inputMode}
            items={[
              ['paste', '粘贴内容'],
              ['upload', '上传文件'],
            ] as const}
            onChange={setInputMode}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".lua,.luau,.json,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />

          {inputMode === 'paste' ? (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => loadText(outputs.lua, '当前转换结果（Lua）')}
                  disabled={!outputs.lua}
                  className={btnCls}
                  title="载入「表格 → 配置」页当前的 Lua 输出"
                >
                  载入当前转换结果 Lua
                </button>
                <button
                  onClick={() => loadText(outputs.json, '当前转换结果（JSON）')}
                  disabled={!outputs.json}
                  className={btnCls}
                >
                  载入当前转换结果 JSON
                </button>
                <button onClick={() => loadText('', '')} disabled={!text} className={btnCls}>
                  清空
                </button>
              </div>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setSourceName('粘贴内容');
                  setRulesApplied(false);
                  setDownloadMsg('');
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f);
                }}
                spellCheck={false}
                placeholder={'粘贴 Luau 或 JSON 配置\n\nlocal data = {\n    { id = 1, name = "剑", drops = {1, 2} },\n}\nreturn data'}
                className="h-80 w-full resize-y rounded-md border border-zinc-600 bg-zinc-900 p-3 font-mono text-xs leading-5 text-zinc-100 placeholder:text-zinc-600"
              />
            </>
          ) : (
            <>
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f);
                }}
                className={`flex h-40 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-sm ${
                  dragging ? 'border-sky-500 bg-sky-950/30 text-sky-300' : 'border-zinc-600 text-zinc-400 hover:border-zinc-500'
                }`}
              >
                <span>点击选择或拖入配置文件</span>
                <span className="text-xs text-zinc-500">支持 .lua / .luau / .json / .txt</span>
              </div>
              {text && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-zinc-300">
                    已载入 {sourceName || '内容'} · {text.split('\n').length} 行
                  </span>
                  <span className="flex shrink-0 gap-3">
                    <button onClick={() => setInputMode('paste')} className="text-sky-400 hover:text-sky-300">
                      查看 / 编辑
                    </button>
                    <button onClick={() => loadText('', '')} className="text-zinc-400 hover:text-zinc-200">
                      清空
                    </button>
                  </span>
                </div>
              )}
            </>
          )}
          {inputMode === 'paste' && sourceName && text && <p className="text-xs text-zinc-500">来源：{sourceName}</p>}
          {parsed && !parsed.ok && <p className="text-xs text-red-400">❌ 解析失败：{parsed.error}</p>}
          <p className="text-xs text-zinc-500">
            只解析数据表字面量，不执行代码。支持本工具导出的所有格式（键值对 / 嵌套 / 单对象 / 数组列 / 数组 / 数字索引），
            以及 <code>{'{ key = {...} }'}</code> 字典；<code>Vector3.new(1,2,3)</code> 等会还原成 <code>Vector3(1,2,3)</code>。
          </p>
        </section>

        <section className={sectionCls}>
          <h2 className="text-sm font-semibold text-zinc-300">输出表格</h2>
          <Segmented
            value={options.config_output}
            items={[
              ['file', '普通表格'],
              ['feishu', '飞书表格'],
            ] as const}
            onChange={(key) => onOptionsPatch({ config_output: key })}
          />

          {!toFeishu && (
            <>
              <label className="block text-xs text-zinc-400">
                文件格式
                <select
                  value={options.config_download_format}
                  onChange={(e) =>
                    onOptionsPatch({ config_download_format: e.target.value as AppOptions['config_download_format'] })
                  }
                  className={inputCls}
                >
                  <option value="xlsx">Excel（.xlsx）</option>
                  <option value="csv">CSV（.csv，UTF-8）</option>
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={download}
                  disabled={!table || table.grid.length === 0}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs text-white hover:bg-sky-500 disabled:opacity-40"
                >
                  下载表格
                </button>
                {downloadMsg ? (
                  <span className={`text-xs ${downloadMsg.startsWith('✅') ? 'text-emerald-400' : 'text-red-400'}`}>
                    {downloadMsg}
                  </span>
                ) : (
                  table && (
                    <span className="text-xs text-zinc-500">
                      {table.grid.length} 行 × {gridWidth} 列
                    </span>
                  )
                )}
              </div>
              <p className="text-xs text-zinc-500">
                转换在浏览器本地完成。下载的表格可直接在「表格 → 配置」中上传，配合右侧的嵌套规则转回原配置。
              </p>
            </>
          )}

          {toFeishu && (
            <>
              <Segmented
                value={options.feishu_write_target}
                items={[
                  ['source', '写回当前读取的表格'],
                  ['custom', '写入指定表格'],
                ] as const}
                onChange={setTarget}
              />

              {isSource ? (
                <p className="text-xs text-zinc-500">
                  目标：
                  {session.url ? (
                    <span className="text-zinc-300">{session.title || targetToken.slice(0, 8) || session.url}</span>
                  ) : (
                    <span className="text-amber-400">尚未在「表格 → 配置」的飞书数据源中填写表格 URL</span>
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

              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={options.feishu_write_clear_below}
                  onChange={(e) => onOptionsPatch({ feishu_write_clear_below: e.target.checked })}
                />
                同时清空写入列下方的旧内容（新数据比原来短时避免残留旧行）
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={write}
                  disabled={!canWrite}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs text-white hover:bg-sky-500 disabled:opacity-40"
                >
                  {busy === 'write' ? '写入中…' : '写入飞书'}
                </button>
                {span && !msg && <span className="text-xs text-zinc-500">将写入 {span}</span>}
                {msg && <span className={`text-xs ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</span>}
              </div>
              {(!start || !hasCred) && (
                <p className="text-xs text-amber-400">
                  {!start ? '起始单元格格式错误，应形如 A1 或 sheetId!B3' : '请先在「表格 → 配置」的飞书数据源中填写 App ID / App Secret'}
                </p>
              )}
              <p className="text-xs text-zinc-500">
                使用当前飞书配置（{active?.name || activeKey || '未配置'}）的应用身份写入，应用需对目标表格有编辑权限；
                写入范围超出工作表大小时会自动追加行列。
              </p>
            </>
          )}
        </section>
      </div>

      <div className="min-w-0 space-y-4">
        <section className={sectionCls}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-300">解析出的表格</h2>
            {table && (
              <span className="text-xs text-zinc-500">
                {SHAPE_LABEL[table.shape]} · {table.recordCount} 条记录 → {table.grid.length} 行 × {gridWidth} 列
              </span>
            )}
          </div>

          {!table && <p className="text-xs text-zinc-500">— 粘贴或上传配置后这里显示转换出的表格 —</p>}

          {table && table.nestedRules && (
            <div className="space-y-1 rounded-md border border-zinc-700 bg-zinc-900/60 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">读回时需要的嵌套规则</span>
                <button onClick={applyRules} className="text-sky-400 hover:text-sky-300">
                  {rulesApplied ? '已应用 ✓' : '应用到转换选项'}
                </button>
              </div>
              <code className="block break-all text-amber-200">{table.nestedRules}</code>
              <p className="text-zinc-500">
                在「表格 → 配置」中开启嵌套模式并填入这些规则，读回的表格即可转换出与原配置相同的结构。
              </p>
            </div>
          )}

          {table && table.warnings.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-400">
              {table.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          {table && (
            <div className="max-h-[70vh] overflow-auto rounded-md border border-zinc-700">
              <table className="min-w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-zinc-800">
                  <tr>
                    <th className="border border-zinc-700 px-2 py-1 text-zinc-500" />
                    {Array.from({ length: gridWidth }, (_, i) => (
                      <th key={i} className="border border-zinc-700 px-2 py-1 font-normal text-zinc-500">
                        {numberToCol((toFeishu ? start?.col ?? 1 : 1) + i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.grid.slice(0, PREVIEW_ROWS).map((row, ri) => (
                    <tr key={ri} className={ri === 0 && table.shape !== 'rows' ? 'bg-emerald-950/40' : ''}>
                      <td className="border border-zinc-700 px-2 py-1 text-right text-zinc-500">
                        {(toFeishu ? start?.row ?? 1 : 1) + ri}
                      </td>
                      {Array.from({ length: gridWidth }, (_, ci) => (
                        <td
                          key={ci}
                          className={`max-w-[16rem] truncate whitespace-nowrap border border-zinc-700 px-2 py-1 ${
                            ri === 0 && table.shape !== 'rows' ? 'font-semibold text-emerald-300' : 'text-zinc-200'
                          }`}
                          title={String(row[ci] ?? '')}
                        >
                          {String(row[ci] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {table.grid.length > PREVIEW_ROWS && (
                <p className="px-2 py-1 text-xs text-zinc-500">
                  仅预览前 {PREVIEW_ROWS} 行，下载 / 写入时包含全部 {table.grid.length} 行
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
