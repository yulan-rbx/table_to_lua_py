// 帮助内容：构建时读取仓库根目录 docs/使用指南.md 渲染（文档单一来源，改文档即改帮助页）
// 仅在服务端组件中使用；页面静态预渲染，运行时不再读文件

import { readFileSync } from 'node:fs';
import path from 'node:path';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';

const GUIDE_PATH = path.join(process.cwd(), '..', 'docs', '使用指南.md');

function loadGuide(): string {
  try {
    return readFileSync(GUIDE_PATH, 'utf-8');
  } catch {
    return '# 使用指南\n\n未找到 `docs/使用指南.md`。';
  }
}

const components: Components = {
  h1: (p) => <h1 {...p} className="mb-4 text-xl font-bold text-zinc-100" />,
  h2: (p) => (
    <h2 {...p} className="mt-8 mb-3 scroll-mt-4 border-b border-zinc-700 pb-1 text-base font-semibold text-emerald-300" />
  ),
  h3: (p) => <h3 {...p} className="mt-5 mb-2 scroll-mt-4 text-sm font-semibold text-zinc-200" />,
  p: (p) => <p {...p} className="my-2 leading-6" />,
  ul: (p) => <ul {...p} className="my-2 list-disc space-y-1 pl-5" />,
  ol: (p) => <ol {...p} className="my-2 list-decimal space-y-1 pl-5" />,
  a: ({ href = '', ...p }) => (
    <a
      {...p}
      href={href}
      target={href.startsWith('#') ? undefined : '_blank'}
      rel="noreferrer"
      className="text-sky-400 hover:underline"
    />
  ),
  blockquote: (p) => (
    <blockquote {...p} className="my-3 border-l-2 border-amber-500/60 bg-amber-500/5 px-3 py-1 text-zinc-300" />
  ),
  hr: () => <hr className="my-6 border-zinc-800" />,
  table: (p) => (
    <div className="my-3 overflow-x-auto">
      <table {...p} className="w-full border-collapse text-xs" />
    </div>
  ),
  th: (p) => <th {...p} className="border border-zinc-700 bg-zinc-800 px-2 py-1 text-left font-semibold" />,
  td: (p) => <td {...p} className="border border-zinc-700 px-2 py-1 align-top" />,
  pre: (p) => (
    <pre {...p} className="my-3 overflow-x-auto rounded-md border border-zinc-700 bg-zinc-900 p-3 text-xs leading-5" />
  ),
  code: ({ className, ...p }) =>
    className ? (
      <code {...p} className={`${className} text-emerald-300`} />
    ) : (
      <code {...p} className="rounded bg-zinc-800 px-1 py-0.5 text-[0.85em] text-amber-200" />
    ),
};

export default function HelpContent() {
  return (
    <article className="text-sm text-zinc-300">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} components={components}>
        {loadGuide()}
      </ReactMarkdown>
    </article>
  );
}
