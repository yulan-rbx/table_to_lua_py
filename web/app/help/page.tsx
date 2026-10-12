import type { Metadata } from 'next';
import HelpContent from '@/components/HelpContent';

export const metadata: Metadata = {
  title: '使用指南 · 表格转 Lua 工具',
};

export default function HelpPage() {
  return (
    <div className="mx-auto w-full max-w-3xl p-4 lg:p-8">
      <a href="/" className="text-xs text-sky-400 hover:underline">
        ← 返回工具
      </a>
      <div className="mt-4">
        <HelpContent />
      </div>
    </div>
  );
}
