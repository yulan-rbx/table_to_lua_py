'use client';

import { useRef, useState } from 'react';
import {
  buildExportBundle,
  downloadJson,
  parseImportJson,
  type AppOptions,
  type FeishuConfigs,
} from '@/lib/config';
import { mergeHistory, type FeishuHistoryEntry } from '@/lib/feishu-history';
import { HelpLink } from './HelpDrawer';

interface Props {
  open: boolean;
  onClose: () => void;
  configs: FeishuConfigs;
  options: AppOptions;
  history: FeishuHistoryEntry[];
  onConfigsChange: (configs: FeishuConfigs) => void;
  onOptionsChange: (options: AppOptions) => void;
  onHistoryChange: (history: FeishuHistoryEntry[]) => void;
}

export default function ConfigManager({
  open,
  onClose,
  configs,
  options,
  history,
  onConfigsChange,
  onOptionsChange,
  onHistoryChange,
}: Props) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string>(Object.keys(configs)[0] ?? '');
  const [msg, setMsg] = useState('');

  if (!open) return null;

  const sel = configs[selected];

  const updateSelected = (patch: Partial<FeishuConfigs[string]>) => {
    if (!selected || !configs[selected]) return;
    onConfigsChange({ ...configs, [selected]: { ...configs[selected], ...patch } });
  };

  const addConfig = () => {
    let key = 'new_config';
    let n = 1;
    while (key in configs) key = `new_config_${n++}`;
    onConfigsChange({
      ...configs,
      [key]: { name: '新配置', app_id: '', app_secret: '', description: '' },
    });
    setSelected(key);
  };

  const removeConfig = () => {
    if (!selected) return;
    if (!confirm(`确定删除配置「${configs[selected]?.name || selected}」？`)) return;
    const next = { ...configs };
    delete next[selected];
    onConfigsChange(next);
    setSelected(Object.keys(next)[0] ?? '');
  };

  const renameConfig = (newKey: string) => {
    if (!selected || !newKey || newKey === selected || newKey in configs) return;
    const next: FeishuConfigs = {};
    for (const [k, v] of Object.entries(configs)) {
      next[k === selected ? newKey : k] = v;
    }
    onConfigsChange(next);
    if (options.active_config === selected) {
      onOptionsChange({ ...options, active_config: newKey });
    }
    setSelected(newKey);
  };

  const handleImport = async (file: File) => {
    try {
      const result = parseImportJson(await file.text());
      const importedNames = result.feishu_configs ? Object.keys(result.feishu_configs) : [];
      const summary = [
        importedNames.length > 0 ? `${importedNames.length} 套飞书配置（${importedNames.join(', ')}）` : '',
        result.options ? '转换选项' : '',
        result.feishu_history && result.feishu_history.length > 0
          ? `${result.feishu_history.length} 条飞书表格历史`
          : '',
      ]
        .filter(Boolean)
        .join('、');
      if (!confirm(`将导入 ${summary}。同名配置会被覆盖，继续？`)) return;
      if (result.feishu_configs) {
        onConfigsChange({ ...configs, ...result.feishu_configs });
      }
      if (result.options) {
        onOptionsChange(result.options);
      }
      if (result.feishu_history && result.feishu_history.length > 0) {
        onHistoryChange(mergeHistory(history, result.feishu_history));
      }
      setMsg('✅ 导入成功');
    } catch (e) {
      setMsg(`❌ 导入失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl border border-zinc-700 bg-zinc-800 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-zinc-100">
            配置管理 <HelpLink anchor="14-配置管理与数据存储" />
          </h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            ✕
          </button>
        </div>

        <div className="flex gap-4">
          {/* 配置列表 */}
          <div className="w-44 shrink-0 space-y-2">
            <ul className="space-y-1">
              {Object.entries(configs).map(([key, c]) => (
                <li key={key}>
                  <button
                    onClick={() => setSelected(key)}
                    className={`w-full rounded-md px-2 py-1.5 text-left text-xs ${
                      selected === key
                        ? 'bg-emerald-600/20 text-emerald-300'
                        : 'text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    {c.name || key}
                    <span className="block text-[10px] text-zinc-500">{key}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-1">
              <button
                onClick={addConfig}
                className="flex-1 rounded-md bg-zinc-700 px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-600"
              >
                + 新增
              </button>
              <button
                onClick={removeConfig}
                disabled={!selected}
                className="flex-1 rounded-md bg-red-900/60 px-2 py-1 text-xs text-red-200 hover:bg-red-800/60 disabled:opacity-40"
              >
                删除
              </button>
            </div>
          </div>

          {/* 配置编辑 */}
          <div className="min-w-0 flex-1 space-y-2">
            {sel ? (
              <>
                <label className="block text-xs text-zinc-400">
                  配置标识（key）
                  <input
                    type="text"
                    defaultValue={selected}
                    key={selected}
                    onBlur={(e) => renameConfig(e.target.value.trim())}
                    className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
                <label className="block text-xs text-zinc-400">
                  显示名称
                  <input
                    type="text"
                    value={sel.name}
                    onChange={(e) => updateSelected({ name: e.target.value })}
                    className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
                <label className="block text-xs text-zinc-400">
                  App ID
                  <input
                    type="text"
                    value={sel.app_id}
                    onChange={(e) => updateSelected({ app_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
                <label className="block text-xs text-zinc-400">
                  App Secret
                  <input
                    type="password"
                    value={sel.app_secret}
                    onChange={(e) => updateSelected({ app_secret: e.target.value })}
                    className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
                <label className="block text-xs text-zinc-400">
                  描述
                  <input
                    type="text"
                    value={sel.description}
                    onChange={(e) => updateSelected({ description: e.target.value })}
                    className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
              </>
            ) : (
              <p className="text-sm text-zinc-500">没有配置，点击「+ 新增」创建</p>
            )}
          </div>
        </div>

        {/* 导入 / 导出 */}
        <div className="mt-5 space-y-2 border-t border-zinc-700 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadJson('table-to-lua-config.json', buildExportBundle(configs, options, history))}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500"
            >
              导出全部配置
            </button>
            <button
              onClick={() => downloadJson('feishu_configs.json', configs)}
              className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
            >
              仅导出飞书配置（兼容 CLI）
            </button>
            <button
              onClick={() => importInputRef.current?.click()}
              className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
            >
              导入配置…
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImport(file);
                e.target.value = '';
              }}
            />
            {msg && <span className="text-xs text-zinc-300">{msg}</span>}
          </div>
          <p className="text-xs text-zinc-500">
            「导出全部配置」包含飞书表格历史；「飞书配置」与 Python 版 feishu_configs.json 格式一致，可直接给 CLI 使用；导入同时支持两种格式。
          </p>
        </div>
      </div>
    </div>
  );
}
