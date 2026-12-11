'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { emitTrackEvent } from '@/lib/analytics';

interface QuickNavProps {
  majorCount: number;
  interestCount: number;
}

export default function QuickNavClient({ majorCount, interestCount }: QuickNavProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setShowTopBtn(window.scrollY > 450);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToSection = (id: string) => {
    setMenuOpen(false);
    emitTrackEvent({ type: 'quick_nav', target: id });
    const el = document.getElementById(id);
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  return (
    <>
      <div className="flex justify-between items-center px-5 py-4 border-b border-[var(--border)] bg-[var(--background)] sticky top-0 z-20 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMenuOpen(v => !v)}
            aria-label="섹션 빠른 이동 메뉴"
            className="text-[1.8rem] leading-none cursor-pointer active:scale-95 transition-transform px-1"
          >
            {menuOpen ? '✕' : '☰'}
          </button>
          <span className="font-extrabold text-[1.8rem] tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-blue-500 to-indigo-500">
            MoSe News
          </span>
        </div>
        <div className="flex gap-4 text-[1.8rem]">
          <Link href="/archive" prefetch={false} className="cursor-pointer" title="보관함">💾</Link>
          <Link href="/settings" prefetch={false} className="cursor-pointer" title="종목 설정">⚙️</Link>
        </div>
      </div>

      {menuOpen && (
        <div className="sticky top-[68px] z-20 bg-[var(--background)]/95 backdrop-blur-md border-b border-[var(--border)] shadow-md px-4 py-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => scrollToSection('section-macro')}
              className="text-left px-3 py-2.5 rounded-xl bg-[var(--muted)]/60 hover:bg-[var(--muted)] font-bold text-base active:scale-98 transition-all"
            >
              📊 거시 · 지수
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-us')}
              className="text-left px-3 py-2.5 rounded-xl bg-[var(--muted)]/60 hover:bg-[var(--muted)] font-bold text-base active:scale-98 transition-all"
            >
              🇺🇸 미국 섹터
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-major')}
              className="text-left px-3 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold text-base active:scale-98 transition-all"
            >
              🌟 주요 종목 ({majorCount})
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-interest')}
              className="text-left px-3 py-2.5 rounded-xl bg-[var(--muted)]/60 hover:bg-[var(--muted)] font-bold text-base active:scale-98 transition-all"
            >
              👀 관심 종목 ({interestCount})
            </button>
          </div>
        </div>
      )}

      {showTopBtn && (
        <button
          type="button"
          onClick={() => {
            emitTrackEvent({ type: 'quick_nav', target: 'top' });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label="맨 위로 이동"
          className="fixed bottom-5 right-5 z-30 w-12 h-12 rounded-full bg-[var(--foreground)]/85 text-[var(--background)] shadow-lg flex items-center justify-center text-xl font-extrabold active:scale-95 transition-transform backdrop-blur-sm"
        >
          ↑
        </button>
      )}
    </>
  );
}
