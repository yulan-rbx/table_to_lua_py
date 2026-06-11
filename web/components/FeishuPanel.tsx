'use client';

import { useState } from 'react';
import type { DataFrame } from '@/lib/dataframe';
import type { AppOptions, FeishuConfigs } from '@/lib/config';
import {
  fetchFeishuData,
  fetchFeishuSheets,
  validateFeishuConfig,
  type FeishuSheetInfo,
} from '@/lib/feishu-client';

interface Props {
  configs: FeishuConfigs;
  options: AppOptions;
  onOptionsChange: (options: AppOptions) => void;
  onConfigsChange: (configs: FeishuConfigs) => void;
  onData: (df: DataFrame, sourceName: string) => void;
  onError: (msg: string) => void;
  onOpenConfigManager: () => void;
}

export default function FeishuPanel({
  configs,
  options,
  onOptionsChange,
  onConfigsChange,
  onData,
  onError,
  onOpenConfigManager,
}: Props) {
  const [url, setUrl] = useState('');
  const [sheets, setSheets] = useState<FeishuSheetInfo[]>([]);
  const [sheetId, setSheetId] = useState('');
  const [busy, setBusy] = useState<'' | 'validate' | 'sheets' | 'data'>('');
  const [statusMsg, setStatusMsg] = useState('');

  const activeKey = options.active_config in configs ? options.active_config : Object.keys(configs)[0] ?? '';
  const active = configs[activeKey];
  const cred = { appId: active?.app_id ?? '', appSecret: active?.app_secret ?? '' };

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

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <label className="block flex-1 text-xs text-zinc-400">
          飞书配置
          <select
            value={activeKey}
            onChange={(e) => onOptionsChange({ ...options, active_config: e.target.value })}
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
          >
            {Object.entries(configs).map(([key, c]) => (
              <option key={key} value={key}>
                {c.name || key}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={onOpenConfigManager}
          className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600"
        >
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
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600"
          />
        </label>
        <label className="block text-xs text-zinc-400">
          App Secret
          <input
            type="password"
            value={cred.appSecret}
            onChange={(e) => updateActive({ app_secret: e.target.value })}
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
          />
        </label>
      </div>

      <label className="block text-xs text-zinc-400">
        表格 URL
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://xxx.feishu.cn/sheets/..."
          className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs text-zinc-400">
          工作表
          <select
            value={sheetId}
            onChange={(e) => setSheetId(e.target.value)}
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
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
          数据范围
          <input
            type="text"
            value={options.feishu_range}
            onChange={(e) => onOptionsChange({ ...options, feishu_range: e.target.value })}
            placeholder="A:Z"
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600"
          />
        </label>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={() =>
            run('validate', async () => {
              await validateFeishuConfig(cred);
              setStatusMsg('✅ 连接成功');
            })
          }
          disabled={busy !== '' || !cred.appId || !cred.appSecret}
          className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40"
        >
          {busy === 'validate' ? '测试中…' : '测试连接'}
        </button>
        <button
          onClick={() =>
            run('sheets', async () => {
              const list = await fetchFeishuSheets(cred, url);
              setSheets(list);
              setStatusMsg(`已获取 ${list.length} 个工作表`);
            })
          }
          disabled={busy !== '' || !url || !cred.appId || !cred.appSecret}
          className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40"
        >
          {busy === 'sheets' ? '获取中…' : '获取工作表'}
        </button>
        <button
          onClick={() =>
            run('data', async () => {
              const df = await fetchFeishuData(cred, url, sheetId || undefined, options.feishu_range || undefined);
              onData(df, '飞书表格');
              setStatusMsg(`已读取 ${df.rows.length} 行数据`);
            })
          }
          disabled={busy !== '' || !url || !cred.appId || !cred.appSecret}
          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          {busy === 'data' ? '读取中…' : '读取数据'}
        </button>
        {statusMsg && <span className="text-xs text-emerald-400">{statusMsg}</span>}
      </div>
      <p className="text-xs text-zinc-500">
        凭据仅保存在你的浏览器（localStorage），请求时经本站代理转发给飞书，服务器不存储。
      </p>
    </div>
  );
}
