'use client';

import type { AppOptions, OutputFormat } from '@/lib/config';
import { HelpLink } from './HelpDrawer';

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
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300">
        转换选项 <HelpLink anchor="4-转换选项" />
      </h2>

      <label className="block text-xs text-zinc-400">
        Lua 表名
        <input
          type="text"
          value={options.table_name}
          onChange={(e) => onChange({ ...options, table_name: e.target.value })}
          className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
        />
      </label>

      <label className="flex items-center gap-2 text-xs text-zinc-400">
        <input
          type="checkbox"
          checked={options.sheet_name_as_table}
          onChange={(e) => onChange({ ...options, sheet_name_as_table: e.target.checked })}
          className="accent-emerald-600"
        />
        读取飞书 / Excel 工作表时自动用工作表名作为表名
        <span className="text-[10px] text-zinc-500">（只保留字母数字下划线，纯中文名不生效）</span>
      </label>

      <div className="text-xs text-zinc-400">
        <span className="flex items-center gap-1.5">
          输出格式 <HelpLink anchor="5-输出格式详解" />
        </span>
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
        <HelpLink anchor="8-嵌套结构模式" />
      </label>

      {options.nested_mode && (
        <div className="text-xs text-zinc-400">
          <span className="flex items-center gap-1.5">
            嵌套规则（可选，分号或换行分隔）
            <HelpLink anchor="9-嵌套规则" />
          </span>
          <textarea
            value={options.nested_rules}
            onChange={(e) => onChange({ ...options, nested_rules: e.target.value })}
            rows={3}
            placeholder={'rewards            强制按嵌套解析（子表头取首行）\nrewards:id,num     指定子表头（首行直接当数据）；!列名 强制平铺\n~freereward        单对象模式：输出为单个对象（而非对象数组）\n[]tags             数组列：与后面的空表头列合并为值数组'}
            className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
          />
          <span className="mt-0.5 block text-[11px] leading-4 text-zinc-500">
            列名 = 强制嵌套；列名:子头1,子头2 = 手动指定子表头（首行当数据）；!列名 = 强制平铺；~列名 = 单对象模式（合并为单个对象，后覆盖前）；[]列名 = 强制数组列（首行像子表头时使用）
          </span>
        </div>
      )}

      <div className="flex items-center gap-4">
        <div className="text-xs text-zinc-400">
          缩进
          <div className="mt-1 flex gap-2">
            {([2, 4] as const).map((w) => (
              <button
                key={w}
                onClick={() => onChange({ ...options, indent_width: w })}
                className={`rounded-md px-3 py-1.5 text-xs ${
                  options.indent_width === w
                    ? 'bg-emerald-600 text-white'
                    : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                }`}
              >
                {w} 空格
              </button>
            ))}
          </div>
        </div>
        <label className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={options.header_comment}
            onChange={(e) => onChange({ ...options, header_comment: e.target.checked })}
            className="accent-emerald-600"
          />
          输出头部注释
        </label>
      </div>
    </section>
  );
}
