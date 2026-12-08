'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DataFrame } from '@/lib/dataframe';
import { analyzeColumnStructure, dataframeToLuaTable, parseNestedRules } from '@/lib/converter';
import { dataframeToTsConfig } from '@/lib/typescript';
import { dataframeToJson } from '@/lib/json';
import {
  DEFAULT_FEISHU_CONFIGS,
  DEFAULT_OPTIONS,
  loadFeishuConfigs,
  loadOptions,
  saveFeishuConfigs,
  saveOptions,
  tableNameFromSheetTitle,
  type AppOptions,
  type FeishuConfigs,
} from '@/lib/config';
import {
  EMPTY_FEISHU_SESSION,
  findHistory,
  loadFeishuHistory,
  saveFeishuHistory,
  sessionFromHistory,
  type FeishuHistoryEntry,
  type FeishuSession,
} from '@/lib/feishu-history';
import SourcePanel, { type SourceTab } from './SourcePanel';
import OptionsPanel from './OptionsPanel';
import FeishuPanel from './FeishuPanel';
import ConfigManager from './ConfigManager';
import PreviewPanel from './PreviewPanel';
import ConfigWriter from './ConfigWriter';
import DataPreview from './DataPreview';
import HelpDrawer, { HelpContext } from './HelpDrawer';

export default function App({ help }: { help: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [options, setOptions] = useState<AppOptions>(DEFAULT_OPTIONS);
  const [configs, setConfigs] = useState<FeishuConfigs>(DEFAULT_FEISHU_CONFIGS);
  const [tab, setTab] = useState<SourceTab>('file');
  const [df, setDf] = useState<DataFrame | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [error, setError] = useState('');
  const [managerOpen, setManagerOpen] = useState(false);
  // 顶部工作区：表格 → 配置 / 配置 → 表格（普通表格下载或写入飞书）（两个都常驻挂载，切换不丢状态）
  const [workspace, setWorkspace] = useState<'convert' | 'write'>('convert');
  const [helpState, setHelpState] = useState({ open: false, anchor: '', seq: 0 });
  const openHelp = useCallback(
    (anchor = '') => setHelpState((h) => ({ open: true, anchor, seq: h.seq + 1 })),
    []
  );
  const closeHelp = useCallback(() => setHelpState((h) => ({ ...h, open: false })), []);
  // 飞书面板状态放在这里：切换数据源 tab 时 FeishuPanel 会卸载，状态不能丢
  const [feishuHistory, setFeishuHistory] = useState<FeishuHistoryEntry[]>([]);
  const [feishuSession, setFeishuSession] = useState<FeishuSession>(EMPTY_FEISHU_SESSION);

  // localStorage 仅在客户端可用，挂载后加载
  useEffect(() => {
    const opts = loadOptions();
    const history = loadFeishuHistory();
    setOptions(opts);
    setConfigs(loadFeishuConfigs());
    setFeishuHistory(history);
    const last = opts.feishu_last_token ? findHistory(history, opts.feishu_last_token) : undefined;
    if (last) setFeishuSession(sessionFromHistory(last));
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveOptions(options);
  }, [options, hydrated]);

  useEffect(() => {
    if (hydrated) saveFeishuConfigs(configs);
  }, [configs, hydrated]);

  useEffect(() => {
    if (hydrated) saveFeishuHistory(feishuHistory);
  }, [feishuHistory, hydrated]);

  const patchOptions = (patch: Partial<AppOptions>) => setOptions((o) => ({ ...o, ...patch }));

  const handleData = (newDf: DataFrame, name: string, sheetTitle?: string) => {
    setDf(newDf);
    setSourceName(name);
    setError('');
    if (options.sheet_name_as_table && sheetTitle) {
      const tableName = tableNameFromSheetTitle(sheetTitle);
      if (tableName) patchOptions({ table_name: tableName });
    }
  };

  const nestedRules = useMemo(() => parseNestedRules(options.nested_rules), [options.nested_rules]);

  const lua = useMemo(() => {
    if (!df) return '';
    try {
      return dataframeToLuaTable(df, {
        tableName: options.table_name || 'data',
        useFirstRowAsKeys: options.format === 'keys',
        indexBased: options.format === 'array',
        nestedMode: options.nested_mode,
        indentWidth: options.indent_width,
        headerComment: options.header_comment,
        nestedRules,
      });
    } catch (e) {
      return `-- 转换出错: ${e instanceof Error ? e.message : String(e)}`;
    }
  }, [df, options.table_name, options.format, options.nested_mode, options.indent_width, options.header_comment, nestedRules]);

  const ts = useMemo(() => {
    if (!df) return '';
    try {
      return dataframeToTsConfig(df, {
        tableName: options.table_name || 'data',
        useFirstRowAsKeys: options.format === 'keys',
        indexBased: options.format === 'array',
        nestedMode: options.nested_mode,
        indentWidth: options.indent_width,
        headerComment: options.header_comment,
        nestedRules,
      });
    } catch (e) {
      return `// 转换出错: ${e instanceof Error ? e.message : String(e)}`;
    }
  }, [df, options.table_name, options.format, options.nested_mode, options.indent_width, options.header_comment, nestedRules]);

  const json = useMemo(() => {
    if (!df) return '';
    try {
      return dataframeToJson(df, {
        tableName: options.table_name || 'data',
        useFirstRowAsKeys: options.format === 'keys',
        indexBased: options.format === 'array',
        nestedMode: options.nested_mode,
        indentWidth: options.indent_width,
        headerComment: options.header_comment,
        nestedRules,
      });
    } catch (e) {
      return `// 转换出错: ${e instanceof Error ? e.message : String(e)}`;
    }
  }, [df, options.table_name, options.format, options.nested_mode, options.indent_width, options.header_comment, nestedRules]);

  const structure = useMemo(
    () => (df && options.nested_mode ? analyzeColumnStructure(df, nestedRules) : null),
    [df, options.nested_mode, nestedRules]
  );

  return (
    <HelpContext.Provider value={openHelp}>
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-4 p-4 lg:p-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-zinc-100">表格转 Lua 工具</h1>
            <p className="text-xs text-zinc-500">
              CSV / Excel / 飞书在线表格 → Lua 数据表（Roblox 配置）
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => openHelp()}
              className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
            >
              📖 帮助
            </button>
            <button
              onClick={() => setManagerOpen(true)}
              className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
            >
              ⚙ 配置管理 / 导入导出
            </button>
          </div>
        </header>

        {error && (
          <div className="flex items-center justify-between rounded-md border border-red-800 bg-red-950/60 px-3 py-2 text-sm text-red-300">
            <span>❌ {error}</span>
            <button onClick={() => setError('')} className="text-red-400 hover:text-red-200">
              ✕
            </button>
          </div>
        )}

        <nav className="flex gap-1 self-start rounded-md bg-zinc-900 p-1 text-sm">
          {(
            [
              ['convert', '表格 → 配置'],
              ['write', '配置 → 表格'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setWorkspace(key)}
              className={`rounded px-4 py-1.5 ${
                workspace === key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className={workspace === 'write' ? 'flex flex-1 flex-col' : 'hidden'}>
          <ConfigWriter
            configs={configs}
            options={options}
            onOptionsPatch={patchOptions}
            session={feishuSession}
            history={feishuHistory}
            outputs={{ lua, json }}
          />
        </div>

        <main className={`grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2 ${workspace === 'convert' ? '' : 'hidden'}`}>
          <div className="space-y-4">
            <SourcePanel
              tab={tab}
              onTabChange={setTab}
              onData={handleData}
              onError={setError}
              feishuPanel={
                <FeishuPanel
                  configs={configs}
                  options={options}
                  onOptionsPatch={patchOptions}
                  onConfigsChange={setConfigs}
                  onData={handleData}
                  onError={setError}
                  onOpenConfigManager={() => setManagerOpen(true)}
                  history={feishuHistory}
                  setHistory={setFeishuHistory}
                  session={feishuSession}
                  setSession={setFeishuSession}
                />
              }
            />
            <OptionsPanel options={options} onChange={setOptions} />
            {df && (
              <DataPreview df={df} structure={structure} nestedMode={options.nested_mode} />
            )}
            {df && (
              <p className="text-xs text-zinc-500">
                当前数据源：{sourceName} · {df.rows.length} 行 × {df.columns.length} 列
              </p>
            )}
          </div>

          {/* 大屏下固定在视口内，预览内容超长时面板内部滚动，不拉长页面 */}
          <div className="lg:sticky lg:top-6 lg:h-[calc(100vh-6rem)] lg:self-start">
            <PreviewPanel
              lua={lua}
              ts={ts}
              json={json}
              tableName={options.table_name}
              rowCount={df ? df.rows.length : null}
              colCount={df ? df.columns.length : null}
            />
          </div>
        </main>

        <ConfigManager
          open={managerOpen}
          onClose={() => setManagerOpen(false)}
          configs={configs}
          options={options}
          history={feishuHistory}
          onConfigsChange={setConfigs}
          onOptionsChange={setOptions}
          onHistoryChange={setFeishuHistory}
        />

        <footer className="text-center text-xs text-zinc-600">
          转换在浏览器本地完成；飞书凭据仅存于浏览器，经本站代理请求飞书 API。
        </footer>

        <HelpDrawer open={helpState.open} anchor={helpState.anchor} seq={helpState.seq} onClose={closeHelp}>
          {help}
        </HelpDrawer>
      </div>
    </HelpContext.Provider>
  );
}
