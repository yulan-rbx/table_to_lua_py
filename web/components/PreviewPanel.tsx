'use client';

import { useState } from 'react';
import { downloadText } from '@/lib/config';

interface Props {
  lua: string;
  ts: string;
  json: string;
  tableName: string;
  rowCount: number | null;
  colCount: number | null;
}

type PreviewMode = 'lua' | 'ts' | 'json';

export default function PreviewPanel({ lua, ts, json, tableName, rowCount, colCount }: Props) {
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<PreviewMode>('lua');

  const content = mode === 'lua' ? lua : mode === 'ts' ? ts : json;
  const ext = mode;
  const colorCls = mode === 'lua' ? 'text-emerald-300' : mode === 'ts' ? 'text-sky-300' : 'text-amber-200';

  const copy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const tabs: { key: PreviewMode; label: string }[] = [
    { key: 'lua', label: 'Lua' },
    { key: 'ts', label: 'TypeScript' },
    { key: 'json', label: 'JSON' },
  ];

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-md bg-zinc-900 p-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setMode(t.key)}
                className={`rounded px-3 py-1 text-xs ${
                  mode === t.key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {rowCount !== null && (
            <span className="text-xs text-zinc-500">
              {rowCount} 行 × {colCount} 列
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={copy}
            disabled={!content}
            className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40"
          >
            {copied ? '已复制 ✓' : '复制'}
          </button>
          <button
            onClick={() => downloadText(`${tableName || 'data'}.${ext}`, content)}
            disabled={!content}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            下载 .{ext}
          </button>
        </div>
      </div>
      <pre
        className={`min-h-[200px] flex-1 overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-xs leading-5 max-h-[70vh] lg:max-h-none ${colorCls}`}
      >
        {content || '— 选择数据源后这里会显示转换结果 —'}
      </pre>
    </div>
  );
}
