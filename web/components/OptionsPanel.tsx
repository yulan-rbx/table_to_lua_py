'use client';

import type { AppOptions, OutputFormat } from '@/lib/config';

interface Props {
  options: AppOptions;
  onChange: (options: AppOptions) => void;
}

const FORMATS: { value: OutputFormat; label: string; hint: string }[] = [
  { value: 'keys', label: '键值对', hint: '列名作为键' },
  { value: 'array', label: '数组', hint: '紧凑数组格式' },
  { value: 'indexed', label: '数字索引', hint: '[1] = 值' },
];

export default function OptionsPanel({ options, onChange }: Props) {
  return (
    <section className="space-y-3 rounded-lg border border-zinc-700 bg-zinc-800/50 p-4">
      <h2 className="text-sm font-semibold text-zinc-300">转换选项</h2>

      <label className="block text-xs text-zinc-400">
        Lua 表名
        <input
          type="text"
          value={options.table_name}
          onChange={(e) => onChange({ ...options, table_name: e.target.value })}
          className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
        />
      </label>

      <div className="text-xs text-zinc-400">
        输出格式
        <div className="mt-1 flex gap-2">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              onClick={() => onChange({ ...options, format: f.value })}
              title={f.hint}
              className={`rounded-md px-3 py-1.5 text-xs ${
                options.format === f.value
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-zinc-400">
        <input
          type="checkbox"
          checked={options.nested_mode}
          onChange={(e) => onChange({ ...options, nested_mode: e.target.checked })}
          className="accent-emerald-600"
        />
        嵌套结构模式（多级表头自动解析）
      </label>
    </section>
  );
}
