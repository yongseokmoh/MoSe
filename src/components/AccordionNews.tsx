'use client';
import { useState } from 'react';
import { emitTrackEvent } from '@/lib/analytics';

export default function AccordionNews({ news, category, stockName }: { news: any, category?: 'most_viewed' | 'sudden' | 'normal', stockName?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isScraping, setIsScraping] = useState(false);

  const handleScrap = async (e: React.MouseEvent) => {
    e.stopPropagation();
    emitTrackEvent({ type: 'scrap_click', target: cleanTitle, stock: stockName, category });
    setIsScraping(true);
    try {
      const res = await fetch('/api/scrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(news)
      });
      if (res.ok) {
        alert('💾 보관함에 성공적으로 저장되었습니다!');
      } else {
        alert('❌ 저장 실패 (Vercel 환경변수 확인)');
      }
    } catch {
      alert('오류 발생');
    }
    setIsScraping(false);
  };

  const cleanTitle = (news.title || '').replace(/<\/?[^>]+(>|$)/g, '');
  const articleUrl = news.link || news.content || '#';

  return (
    <div className={`border rounded-xl mb-2 overflow-hidden shadow-sm ${category === 'sudden' ? 'border-red-400 dark:border-red-800 bg-red-50/50 dark:bg-red-950/20' : category === 'most_viewed' ? 'border-blue-400 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20' : 'border-[var(--border)] bg-[var(--background)]'}`}>
      {/* 아코디언 헤더 */}
      <div
        className="p-3 md:p-4 flex flex-col gap-1.5 md:gap-2 cursor-pointer active:bg-[var(--muted)]/50 transition-colors"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next) {
            emitTrackEvent({ type: 'accordion_open', target: cleanTitle, stock: stockName, category });
          }
        }}
      >
        <span className="font-semibold text-base md:text-[1.3125rem] leading-snug w-full">
          {category === 'sudden' && <span className="inline-block text-xs md:text-[1rem] bg-red-100 text-red-700 dark:bg-red-900/80 dark:text-red-300 px-2 py-0.5 rounded mr-2 align-middle font-extrabold mb-1">🔥 급증</span>}
          {category === 'most_viewed' && <span className="inline-block text-xs md:text-[1rem] bg-blue-100 text-blue-700 dark:bg-blue-900/80 dark:text-blue-300 px-2 py-0.5 rounded mr-2 align-middle font-extrabold mb-1">👀 주목</span>}
          {(!category || category === 'normal') && <span className="inline-block text-xs md:text-[1rem] bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-300 px-2 py-0.5 rounded mr-2 align-middle font-extrabold mb-1">⭐ 중요</span>}
          {cleanTitle}
        </span>
        <div className="w-full flex justify-end">
          <span className="text-[var(--muted-foreground)] text-xs md:text-[1.2rem] bg-[var(--muted)] p-1 md:py-1 md:px-3 rounded-full px-2">
            {isOpen ? '닫기 ▲' : '열기 ▼'}
          </span>
        </div>
      </div>

      {/* 아코디언 바디 */}
      {isOpen && (
        <div className="p-3 md:p-4 bg-[var(--muted)]/20 border-t border-[var(--border)] leading-relaxed">
          {news.articleSummary && (
            <div className="mb-3 md:mb-4 text-base md:text-[1.3125rem] text-[var(--foreground)] bg-[var(--background)] p-3 rounded-lg border border-[var(--border)] shadow-inner whitespace-pre-line">
              <strong className="text-[var(--primary)] mb-1 block">💡 핵심 요약</strong>
              {news.articleSummary}
            </div>
          )}

          <div className="flex justify-between gap-2 md:gap-3">
            <a
              href={articleUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                emitTrackEvent({ type: 'article_click', target: cleanTitle, stock: stockName, category });
              }}
              className="flex-1 text-center text-base md:text-[1.3125rem] font-bold bg-blue-500 hover:bg-blue-600 active:scale-95 text-white py-2.5 md:py-3 rounded-lg md:rounded-xl shadow transition-all"
            >
              📰 원문 보기
            </a>
            <button
              onClick={handleScrap}
              disabled={isScraping}
              className="flex-1 text-base md:text-[1.3125rem] bg-[var(--primary)] hover:bg-[var(--primary)]/90 text-[var(--primary-foreground)] py-2.5 md:py-3 rounded-lg md:rounded-xl font-bold shadow transition-all active:scale-95 disabled:opacity-50"
            >
              {isScraping ? '저장중 ⏳' : '💾 저장'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
