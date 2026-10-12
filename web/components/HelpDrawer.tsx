'use client';

import { createContext, useContext, useEffect, useRef } from 'react';

/** 打开帮助抽屉并滚动到指定章节（anchor 为标题 id，如 "9-嵌套规则"；空 = 顶部） */
export const HelpContext = createContext<(anchor?: string) => void>(() => {});

/** 选项旁的「?」小按钮，点击在抽屉中打开对应章节 */
export function HelpLink({ anchor, title = '查看帮助' }: { anchor: string; title?: string }) {
  const openHelp = useContext(HelpContext);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        openHelp(anchor);
      }}
      title={title}
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-[10px] leading-none text-zinc-400 hover:border-sky-400 hover:text-sky-300"
    >
      ?
    </button>
  );
}

interface Props {
  open: boolean;
  /** 打开时要滚动到的章节；每次打开请求递增 seq 以便重复跳转同一章节 */
  anchor: string;
  seq: number;
  onClose: () => void;
  children: React.ReactNode;
}

export default function HelpDrawer({ open, anchor, seq, onClose, children }: Props) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const body = bodyRef.current;
    if (!body) return;
    const target = anchor ? body.querySelector<HTMLElement>(`[id="${CSS.escape(anchor)}"]`) : null;
    body.scrollTo({ top: target ? target.offsetTop - 8 : 0 });
  }, [open, anchor, seq]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 文档内的目录链接（#章节）在抽屉内部滚动，不改动页面地址
  const handleClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href') ?? '';
    if (!href.startsWith('#') || !bodyRef.current) return;
    e.preventDefault();
    const target = bodyRef.current.querySelector<HTMLElement>(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`);
    if (target) bodyRef.current.scrollTo({ top: target.offsetTop - 8, behavior: 'smooth' });
  };

  return (
    <div className={`fixed inset-0 z-[60] ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 transition-opacity ${open ? 'opacity-100' : 'opacity-0'}`}
      />
      <aside
        className={`absolute top-0 right-0 flex h-full w-full max-w-2xl flex-col border-l border-zinc-700 bg-zinc-950 shadow-2xl transition-transform ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
          <span className="text-sm font-semibold text-zinc-200">📖 使用指南</span>
          <div className="flex items-center gap-3">
            <a
              href={anchor ? `/help#${anchor}` : '/help'}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-sky-400 hover:underline"
            >
              新标签页打开 ↗
            </a>
            <button onClick={onClose} className="text-zinc-400 hover:text-zinc-100" title="关闭（Esc）">
              ✕
            </button>
          </div>
        </div>
        <div ref={bodyRef} onClick={handleClick} className="relative flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>
      </aside>
    </div>
  );
}
