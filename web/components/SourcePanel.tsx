'use client';

import { useRef, useState } from 'react';
import type { DataFrame } from '@/lib/dataframe';
import { parseCsvFile, parseCsvText } from '@/lib/csv';
import { readExcelFile, sheetToDataFrame, type ExcelWorkbook } from '@/lib/excel';
import { HelpLink } from './HelpDrawer';

export type SourceTab = 'file' | 'paste' | 'feishu';

interface Props {
  tab: SourceTab;
  onTabChange: (tab: SourceTab) => void;
  onData: (df: DataFrame, sourceName: string, sheetTitle?: string) => void;
  onError: (msg: string) => void;
  feishuPanel: React.ReactNode;
}

export default function SourcePanel({ tab, onTabChange, onData, onError, feishuPanel }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [excelWb, setExcelWb] = useState<ExcelWorkbook | null>(null);
  const [excelSheet, setExcelSheet] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setExcelWb(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv')) {
        onData(await parseCsvFile(file), file.name);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const wb = await readExcelFile(file);
        setExcelWb(wb);
        const sheet = wb.sheetNames[0] ?? '';
        setExcelSheet(sheet);
        onData(sheetToDataFrame(wb, sheet), `${file.name} / ${sheet}`, sheet);
      } else {
        onError(`不支持的文件格式，支持: .csv, .xlsx, .xls`);
      }
    } catch (e) {
      onError(`读取文件失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handlePaste = (text: string) => {
    setPasteText(text);
    if (text.trim()) {
      try {
        onData(parseCsvText(text), '粘贴文本');
      } catch (e) {
        onError(`解析失败: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  };

  const tabs: { key: SourceTab; label: string }[] = [
    { key: 'file', label: '上传文件' },
    { key: 'paste', label: '粘贴文本' },
    { key: 'feishu', label: '飞书表格' },
  ];

  return (
    <section className="space-y-3 rounded-lg border border-zinc-700 bg-zinc-800/50 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300">
          数据源 <HelpLink anchor="3-数据源" />
        </h2>
        <div className="flex gap-1 rounded-md bg-zinc-900 p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => onTabChange(t.key)}
              className={`rounded px-3 py-1 text-xs ${
                tab === t.key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'file' && (
        <div>
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file) handleFile(file);
            }}
            className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center text-sm transition-colors ${
              dragOver
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300'
                : 'border-zinc-600 text-zinc-400 hover:border-zinc-500'
            }`}
          >
            {fileName ? (
              <span className="text-zinc-200">{fileName}（点击或拖拽更换）</span>
            ) : (
              <>点击选择或拖拽 CSV / Excel 文件到这里</>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
              e.target.value = '';
            }}
          />
          {excelWb && excelWb.sheetNames.length > 1 && (
            <label className="mt-2 block text-xs text-zinc-400">
              工作表
              <select
                value={excelSheet}
                onChange={(e) => {
                  setExcelSheet(e.target.value);
                  onData(sheetToDataFrame(excelWb, e.target.value), `${fileName} / ${e.target.value}`, e.target.value);
                }}
                className="mt-1 w-full rounded-md border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
              >
                {excelWb.sheetNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="mt-2 text-xs text-zinc-500">CSV 编码自动检测（UTF-8 / GBK）</p>
        </div>
      )}

      {tab === 'paste' && (
        <textarea
          value={pasteText}
          onChange={(e) => handlePaste(e.target.value)}
          placeholder={'粘贴 CSV 文本，例如：\nid,name,level\n1,火焰法师,25'}
          rows={8}
          className="w-full resize-y rounded-md border border-zinc-600 bg-zinc-900 p-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
        />
      )}

      {tab === 'feishu' && feishuPanel}
    </section>
  );
}
