'use client';

import { useState } from 'react';
import { downloadText } from '@/lib/config';

interface Props {
  lua: string;
  tableName: string;
  rowCount: number | null;
  colCount: number | null;
}

export default function PreviewPanel({ lua, tableName, rowCount, colCount }: Props) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(lua);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-300">
          Lua 预览
          {rowCount !== null && (
            <span className="ml-2 font-normal text-zinc-500">
              {rowCount} 行 × {colCount} 列
            </span>
          )}
        </h2>
        <div className="flex gap-2">
          <button
            onClick={copy}
            disabled={!lua}
            className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40"
          >
            {copied ? '已复制 ✓' : '复制'}
          </button>
          <button
            onClick={() => downloadText(`${tableName || 'data'}.lua`, lua)}
            disabled={!lua}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            下载 .lua
          </button>
        </div>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-xs leading-5 text-emerald-300">
        {lua || '— 选择数据源后这里会显示转换结果 —'}
      </pre>
    </div>
  );
}
