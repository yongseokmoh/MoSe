'use client';
import { useState } from 'react';
import { emitTrackEvent } from '@/lib/analytics';

export default function MacroSummaryClient({ summaryData }: { summaryData: any }) {
  const [selectedKeyword, setSelectedKeyword] = useState<any>(null);

  if (!summaryData) return <p className="text-[1.2rem] p-3">요약 데이터가 없습니다.</p>;

  // 문자열 형태인 경우 (구버전 호환)
  if (typeof summaryData === 'string') {
    return (
      <p className="text-[1.2rem] text-[var(--foreground)] leading-relaxed bg-[var(--background)] p-3 rounded-xl border border-[var(--border)]/50">
        {summaryData}
      </p>
    );
  }

  const { summaryText, keywords } = summaryData;

  // 키워드를 찾아 클릭 가능한 스팬 태그로 치환하는 로직
  const renderText = () => {
    const validKeywords = Array.isArray(keywords)
      ? keywords.filter((k: any) => typeof k?.word === 'string' && k.word.trim().length > 0)
      : [];
    if (validKeywords.length === 0 || !summaryText) return summaryText;

    // 긴 키워드부터 매칭하여 부분 매칭 및 빈 문자열 무한 루프 방지
    const sorted = [...validKeywords].sort((a: any, b: any) => b.word.length - a.word.length);
    const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${sorted.map((k: any) => escapeRegExp(k.word)).join('|')})`, 'g');
    
    const parts = [];
    let currentIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(summaryText)) !== null) { const currentMatch = match;
      if (currentMatch.index > currentIndex) {
        parts.push(summaryText.substring(currentIndex, currentMatch.index));
      }
      const keywordObj = keywords.find((k: any) => k.word === currentMatch[0]);
      parts.push(
        <span 
          key={currentMatch.index} 
          onClick={() => {
            setSelectedKeyword(keywordObj);
            if (keywordObj?.word) {
              emitTrackEvent({ type: 'macro_keyword', target: keywordObj.word });
            }
          }}
          className="text-blue-700 dark:text-blue-400 font-extrabold cursor-pointer border-b-2 border-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 active:bg-blue-200 transition-colors"
        >
          {currentMatch[0]}
        </span>
      );
      currentIndex = regex.lastIndex;
    }
    if (currentIndex < summaryText.length) {
      parts.push(summaryText.substring(currentIndex));
    }

    return parts;
  };

  return (
    <>
      <div className="text-base md:text-[1.2rem] text-[var(--foreground)] leading-relaxed md:leading-[1.8] bg-[var(--background)] p-3 md:p-4 rounded-xl border border-[var(--border)]/50 shadow-inner font-medium whitespace-pre-line">
        {renderText()}
        {keywords && keywords.length > 0 && (
          <div className="text-sm md:text-[1.1rem] text-[var(--muted-foreground)] mt-3 md:mt-4 flex items-center gap-1.5 font-bold bg-[var(--muted)]/50 p-2 rounded-lg w-fit">
            <span>👆</span> 파란색 단어를 누르면 배경 뉴스를 볼 수 있습니다.
          </div>
        )}
      </div>

      {/* 팝업 모달 */}
      {selectedKeyword && (
        <div 
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm" 
          onClick={() => setSelectedKeyword(null)}
        >
          <div 
            className="bg-[var(--background)] rounded-2xl md:rounded-3xl p-5 md:p-6 max-w-sm w-full shadow-2xl relative border border-[var(--border)]" 
            onClick={e => e.stopPropagation()}
          >
            <button 
              onClick={() => setSelectedKeyword(null)}
              className="absolute top-4 right-4 bg-[var(--muted)] hover:bg-[var(--border)] w-8 h-8 rounded-full flex items-center justify-center font-bold text-gray-500 transition-colors active:scale-95"
            >
              ✕
            </button>
            <h3 className="font-extrabold text-lg md:text-[1.3rem] mb-3 md:mb-4 pr-8 text-blue-700 bg-blue-50 dark:bg-blue-950 inline-block px-3 py-1.5 rounded-lg border border-blue-100 dark:border-blue-900">
              "{selectedKeyword.word}"
            </h3>
            <p className="text-base md:text-[1.2rem] leading-relaxed font-medium mb-5 md:mb-6 whitespace-pre-line">
              {selectedKeyword.newsSummary}
            </p>
            {selectedKeyword.originalLink && (
              <a 
                href={selectedKeyword.originalLink} 
                target="_blank" 
                rel="noreferrer" 
                className="block w-full text-center py-3 bg-[var(--foreground)] text-[var(--background)] rounded-xl font-bold text-base md:text-[1.125rem] hover:opacity-90 active:scale-95 transition-all shadow-md"
              >
                원문 기사 보러가기 🔗
              </a>
            )}
          </div>
        </div>
      )}
    </>
  );
}


