'use client';

import { useEffect, useMemo, useState } from 'react';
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
import FeishuWritePanel from './FeishuWritePanel';
import DataPreview from './DataPreview';

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [options, setOptions] = useState<AppOptions>(DEFAULT_OPTIONS);
  const [configs, setConfigs] = useState<FeishuConfigs>(DEFAULT_FEISHU_CONFIGS);
  const [tab, setTab] = useState<SourceTab>('file');
  const [df, setDf] = useState<DataFrame | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [error, setError] = useState('');
  const [managerOpen, setManagerOpen] = useState(false);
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
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-zinc-100">表格转 Lua 工具</h1>
          <p className="text-xs text-zinc-500">
            CSV / Excel / 飞书在线表格 → Lua 数据表（Roblox 配置）
          </p>
        </div>
        <button
          onClick={() => setManagerOpen(true)}
          className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
        >
          ⚙ 配置管理 / 导入导出
        </button>
      </header>

      {error && (
        <div className="flex items-center justify-between rounded-md border border-red-800 bg-red-950/60 px-3 py-2 text-sm text-red-300">
          <span>❌ {error}</span>
          <button onClick={() => setError('')} className="text-red-400 hover:text-red-200">
            ✕
          </button>
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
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
        <div className="flex flex-col gap-3 lg:sticky lg:top-6 lg:h-[calc(100vh-6rem)] lg:self-start">
          <div className="min-h-0 flex-1">
            <PreviewPanel
              lua={lua}
              ts={ts}
              json={json}
              tableName={options.table_name}
              rowCount={df ? df.rows.length : null}
              colCount={df ? df.columns.length : null}
            />
          </div>
          <FeishuWritePanel
            configs={configs}
            options={options}
            onOptionsPatch={patchOptions}
            session={feishuSession}
            history={feishuHistory}
            outputs={{ lua, json, ts }}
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
    </div>
  );
}
