export const dynamic = 'force-dynamic';
import AccordionNews from '@/components/AccordionNews';
import MacroSummaryClient from '@/components/MacroSummaryClient';
import QuickNavClient from '@/components/QuickNavClient';
import UsageTracker from '@/components/UsageTracker';
import fs from 'fs';
import path from 'path';
import { USFlag, KRFlag } from '@/components/Flags';

// 미니 차트 (Sparkline) - 카드 배경을 가득 채우는 Area Chart 형태로 업그레이드
const Sparkline = ({ data, isPositive }: { data: number[], isPositive: boolean }) => {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data.map((d, i) => {
    const x = (i / (data.length - 1)) * 100;
    const y = 100 - ((d - min) / range) * 100;
    return `${x},${y}`;
  }).join(' ');
  
  const fillPoints = `0,100 ${points} 100,100`;
  const color = isPositive ? '#ef4444' : '#3b82f6';
  
  return (
    <svg 
      className="absolute bottom-0 left-0 w-full h-[65%] opacity-50 pointer-events-none" 
      preserveAspectRatio="none" 
      viewBox="0 -10 100 120"
    >
      <defs>
        <linearGradient id={`gradient-${isPositive ? 'pos' : 'neg'}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.8" />
          <stop offset="100%" stopColor={color} stopOpacity="0.05" />
        </linearGradient>
      </defs>
      <polygon fill={`url(#gradient-${isPositive ? 'pos' : 'neg'})`} points={fillPoints} />
      <polyline fill="none" stroke={color} strokeWidth="4" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
};

// 지수 카드 컴포넌트
const IndexCard = ({ title, data, highlight = false }: { title: React.ReactNode, data: any, highlight?: boolean }) => {
  if (!data || typeof data === 'string') {
    return (
      <div className={`bg-slate-800 p-3 md:p-4 rounded-xl flex flex-col justify-center border ${highlight ? 'border-blue-500/50 shadow-inner' : 'border-slate-700'}`}>
        <span className={`text-slate-300 text-sm md:text-base mb-0.5 ${highlight ? 'font-extrabold text-blue-300' : ''}`}>{title}</span>
        <span className="text-slate-400 text-lg md:text-xl font-bold">데이터 없음</span>
      </div>
    );
  }
  const is1dPos = parseFloat(data.percent1d) >= 0;
  const is5dPos = parseFloat(data.percent5d) >= 0;
  // 차콜 다크 배경이므로 400 계열 색상 사용
  const color1d = is1dPos ? 'text-red-400' : 'text-blue-400';
  const color5d = is5dPos ? 'text-red-400' : 'text-blue-400';
  
  return (
    <div className={`relative overflow-hidden bg-slate-800 p-3 md:p-4 rounded-xl flex flex-col justify-between border transition-all ${highlight ? 'border-blue-500/60 shadow-[0_0_15px_rgba(59,130,246,0.15)]' : 'border-slate-700 shadow-sm'}`}>
      
      <Sparkline data={data.history} isPositive={is1dPos} />

      <div className="relative z-10 mb-1.5 md:mb-2">
        <span className={`text-slate-100 text-sm md:text-[1.1rem] leading-snug break-keep block ${highlight ? 'font-extrabold text-blue-300' : 'font-bold'}`}>
          {title}
        </span>
      </div>
      
      {/* 폰트 약 15% 축소 (기존 1.6rem -> 1.35rem) */}
      <div className={`relative z-10 text-lg md:text-[1.35rem] font-extrabold tracking-tight ${color1d} mb-2.5 md:mb-3`}>
        {data.value}
      </div>
      
      {/* 1일/5일 두 줄 분리 (가로 잘림 방지) */}
      <div className="relative z-10 flex flex-col gap-1.5 text-xs md:text-[0.95rem] font-bold mb-2">
        <span className={`${color1d} bg-slate-900/60 backdrop-blur-sm px-1.5 py-1 rounded border border-slate-700 w-full text-center shadow-sm`}>
          1일 {is1dPos ? '+' : ''}{data.percent1d}%
        </span>
        <span className={`${color5d} bg-slate-900/60 backdrop-blur-sm px-1.5 py-1 rounded border border-slate-700 w-full text-center shadow-sm`}>
          5일 {is5dPos ? '+' : ''}{data.percent5d}%
        </span>
      </div>
      
      {data.timestamp && (
        <div className="relative z-10 text-right text-[10px] md:text-xs text-slate-400 font-medium mt-1">
          {new Date(data.timestamp).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
    </div>
  );
};

// 요약 텍스트 시각적 강조 헬퍼 (Data-to-Ink)
const parseFormatting = (text: string) => {
  const regex = /(\*\*.*?\*\*|!!.*?!!|\*(?!\*).*?\*(?!\*)|<b>.*?<\/b>|<strong>.*?<\/strong>)/g;
  const parts = text.split(regex);
  return parts.map((part, i) => {
    let innerText = null;
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('!!') && part.endsWith('!!'))) {
      innerText = part.slice(2, -2).trim();
    } else if (part.startsWith('*') && part.endsWith('*')) {
      innerText = part.slice(1, -1).trim();
    } else if (part.startsWith('<b>') && part.endsWith('</b>')) {
      innerText = part.slice(3, -4).trim();
    } else if (part.startsWith('<strong>') && part.endsWith('</strong>')) {
      innerText = part.slice(8, -9).trim();
    }

    if (innerText !== null) {
      const spaceCount = (innerText.match(/\s/g) || []).length;
      // 의미 단위 구절 하이라이트를 허용하되, 문장 전체나 너무 긴 덩어리는 취소 (방어막 완화)
      if (innerText.length < 2 || spaceCount >= 4 || innerText.length > 30) {
        return <span key={i}>{innerText}</span>;
      }
      return <strong key={i} className="font-bold text-[#000080] dark:text-[#7ba2eb]">{innerText}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
};

// 종목 요약 불릿 렌더링 컴포넌트
const SummaryList = ({ text }: { text: string }) => {
  if (!text) return null;
  const lines = text.split('\n').filter(line => line.trim());
  return (
    <ul className="space-y-1.5 md:space-y-2 mt-1">
      {lines.map((line, idx) => {
        let content = line.trim();
        let isBullet = false;
        if (content.startsWith('-')) {
          content = content.replace(/^-+\s*/, '');
          isBullet = true;
        } else if (content.startsWith('•')) {
          content = content.replace(/^•+\s*/, '');
          isBullet = true;
        }
        
        return isBullet ? (
          <li key={idx} className="flex items-start gap-2">
            <span className="text-[var(--primary)] mt-[0.35em] flex-shrink-0 text-sm md:text-base leading-none">▪</span>
            <span className="leading-relaxed break-keep text-[var(--foreground)]">{parseFormatting(content)}</span>
          </li>
        ) : (
          <li key={idx} className="leading-relaxed break-keep text-[var(--foreground)] mt-1.5 mb-1 font-semibold">{parseFormatting(content)}</li>
        );
      })}
    </ul>
  );
};

// 섹션2 키워드 하이라이트 렌더러
const HighlightedText = ({ text, keywords }: { text: string, keywords?: string[] }) => {
  if (!keywords || keywords.length === 0 || !text) return <>{text}</>;
  // 긴 키워드부터 매칭하여 부분 매칭 오류 방지
  const sortedKeywords = [...keywords].sort((a, b) => b.length - a.length);
  const escaped = sortedKeywords.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        keywords.includes(part)
          ? <strong key={i} className="font-bold text-[#000080] dark:text-[#7ba2eb]">{part}</strong>
          : <span key={i}>{part}</span>
      )}
    </>
  );
};

function getReportData(isDeepSeek: boolean) {
  try {
    const filePath = path.join(process.cwd(), 'src', 'data', isDeepSeek ? 'deepseek_report.json' : 'latest_report.json');
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return null;
  }
}

export default async function Home({ searchParams }: { searchParams: Promise<{ ai?: string }> }) {
  const resolvedParams = await searchParams;
  const isDeepSeek = resolvedParams?.ai === 'ds';
  const report = getReportData(isDeepSeek);

  const formatDate = (isoString: string) => {
    if (!isoString) return '업데이트 대기중';
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(new Date(isoString));
    const m = parts.find(p => p.type === 'month')?.value;
    const d = parts.find(p => p.type === 'day')?.value;
    return `${m}월 ${d}일 리포트`;
  };

  const s1 = report?.section1 || report?.market || {};
  const s2 = report?.section2 || { summary: "데이터 생성 중..." };
  const s2Summary = Array.isArray(s2.summary)
    ? s2.summary
    : Array.isArray(s2.summary?.sectors)
    ? s2.summary.sectors
    : s2.summary;
  const major = report?.section3_major || report?.stocks?.filter((s:any)=>s.type==='major') || [];
  const interest = report?.section4_interest || report?.stocks?.filter((s:any)=>s.type==='interest') || [];
  const watchlist = report?.section5_watchlist || [];

  return (
    <div className="min-h-screen bg-[var(--muted)]/20 max-w-[640px] mx-auto shadow-xl relative pb-20 overflow-x-hidden">
      <UsageTracker reportDate={report?.date || ''} />

      {/* Top Nav + Quick Jump Menu */}
      <QuickNavClient majorCount={major.length} interestCount={interest.length} />

      <div className="px-4 py-5 space-y-6">
        <div className="flex flex-col mb-2 px-1">
          <div className="text-[1.6rem] font-bold text-[var(--foreground)] flex items-center gap-2 mb-1">
            📅 {formatDate(report?.date)}
          </div>
          {report?.date && (
            <div className="text-[1.1rem] text-[var(--muted-foreground)] font-medium">
              {new Date(report.date).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 업데이트
            </div>
          )}
        </div>

        {/* 거시 및 글로벌 지수 */}
        <section id="section-macro" data-track-section="macro" className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 shadow-sm">
          <h2 className="font-bold text-[1.6rem] mb-3 text-[var(--primary)]">거시 및 글로벌 지수</h2>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <IndexCard title={<><USFlag /> 다우존스</>} data={s1.dowJones} />
            <IndexCard title={<><USFlag /> S&P 500</>} data={s1.sp500} />
            <IndexCard title={<><USFlag /> 나스닥</>} data={s1.nasdaq} />
            <IndexCard title={<><USFlag /> 필라델피아 반도체</>} data={s1.sox} highlight={true} />
            <IndexCard title={<><KRFlag /> 코스피</>} data={s1.kospi} />
            <IndexCard title={<><KRFlag /> 코스닥</>} data={s1.kosdaq} />
            <IndexCard title={<><span className="mr-1">💱</span> 원/달러 환율</>} data={s1.exchangeRate} />
            <IndexCard title={<><span className="mr-1">🛢️</span> WTI 원유</>} data={s1.wti} />
          </div>
          <MacroSummaryClient summaryData={s1.summary || s1.aiSummary} />
        </section>

        {/* 내 종목 맞춤 미국 섹터 */}
        <section id="section-us" data-track-section="us_sectors" className="bg-gradient-to-br from-[var(--primary)]/10 to-[var(--background)] border border-[var(--primary)]/20 rounded-2xl p-4 shadow-sm">
          <h2 className="font-bold text-[1.6rem] mb-3 text-[var(--primary)]">미국 섹터 동향 및 전망</h2>

          {Array.isArray(s2Summary) ? (
            <div className="space-y-3 md:space-y-4">
              {s2Summary.map((sector: any, idx: number) => {
                const keywords: string[] = sector.keywords || [];
                return (
                  <div key={idx} className="bg-[var(--card)] p-3 md:p-4 rounded-xl border border-[var(--border)] shadow-sm">
                    <h3 className="font-bold text-lg md:text-[1.4rem] mb-2 md:mb-3 flex items-center gap-2 flex-wrap">
                      <span className="text-2xl md:text-[1.8rem]">{sector.weather?.split(' ')[0]}</span>
                      <span>{sector.sectorName}</span>
                    </h3>
                    
                    {sector.peers && sector.peers.length > 0 && (
                      <div className="flex flex-col gap-1.5 md:gap-2 mb-2 md:mb-3">
                        {sector.peers.map((p: any, pIdx: number) => (
                          <div key={pIdx} className="flex justify-between items-center bg-[var(--muted)]/40 px-2 py-1.5 md:px-3 md:py-2 rounded-lg border border-[var(--border)] shadow-sm">
                            <div className="flex items-baseline gap-1 md:gap-2 flex-wrap">
                              <span>
  <span className="font-bold text-base md:text-[1.1rem] text-[var(--foreground)]">
    {p.name.includes('(') ? p.name.split('(')[0] : p.name}
  </span>
  {p.name.includes('(') && (
    <span className="text-gray-500 text-[80%] ml-1">({p.name.split('(')[1]}</span>
  )}
</span>
                              <span className="text-xs md:text-[0.8rem] text-[var(--muted-foreground)]">{p.market}</span>
                            </div>
                            <div className="flex items-baseline gap-2 md:gap-3">
                              <span className="font-semibold text-sm md:text-[1rem] text-[var(--muted-foreground)]">{p.price}</span>
                              <span className={`font-extrabold text-sm md:text-[1rem] ${p.change.startsWith('-') ? 'text-blue-500' : 'text-red-500'}`}>
                                {p.change}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="text-base md:text-[1.3rem] leading-relaxed mb-2 md:mb-3">
                      <span className="font-bold text-[#000080] dark:text-[#7ba2eb]">간밤 동향: </span>
                      <HighlightedText text={sector.overnightTrend} keywords={keywords} />
                    </div>
                    <div className="text-sm md:text-[1.2rem] leading-relaxed text-[var(--muted-foreground)] bg-[var(--muted)]/30 p-2 md:p-3 rounded-lg mb-2">
                      <span className="font-bold text-[var(--foreground)]">국내 영향: </span>
                      <HighlightedText text={sector.historicalImpact} keywords={keywords} />
                    </div>
                    {sector.outlook && (
                      <div className="text-sm md:text-[1.2rem] leading-relaxed bg-blue-50 dark:bg-blue-950/30 p-2 md:p-3 rounded-lg border border-blue-200 dark:border-blue-800">
                        <span className="font-bold text-black dark:text-white">오늘 전망: </span>
                        <span className="text-black dark:text-white"><HighlightedText text={sector.outlook} keywords={keywords} /></span>
                      </div>
                    )}
                    {keywords.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1 md:gap-1.5">
                        {keywords.map((kw: string, ki: number) => (
                          <span key={ki} className="text-sm md:text-[1.125rem] bg-yellow-100 dark:bg-yellow-900/40 text-yellow-800 dark:text-yellow-200 px-2 py-0.5 rounded-full border border-yellow-300 dark:border-yellow-700 font-semibold">
                            #{kw}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* 섹터별 번역 기사 Top 3 */}
                    {sector.news && sector.news.length > 0 && (
                      <div className="mt-3 md:mt-4 pt-3 border-t border-[var(--border)]">
                        <h4 className="font-bold text-base md:text-[1.2rem] mb-2 text-[var(--primary)] flex items-center gap-1">
                          <span className="text-lg md:text-[1.4rem]">📰</span> 섹터 주요 외신 (AI 번역)
                        </h4>
                        {sector.news.map((newsItem: any, index: number) => (
                          <AccordionNews key={index} stockName={`[미국섹터] ${sector.sectorName}`} category={newsItem.category} news={{ id: `sector-${idx}-news-${index}`, title: newsItem.title, content: newsItem.link, articleSummary: newsItem.articleSummary, isForeign: newsItem.isForeign }} />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="text-xs md:text-[1.05rem] text-[var(--muted-foreground)] text-right mt-2 mb-2">
                ※ 간밤 미국 섹터 동향 기반 참고 정보입니다.
              </div>
            </div>
          ) : (
            <p className="text-base md:text-[1.3rem] text-[var(--foreground)] leading-relaxed font-medium">
              {typeof s2Summary === 'string' ? s2Summary : "데이터 생성 중..."}
            </p>
          )}
        </section>

        {/* 주요 종목 */}
        <div id="section-major" data-track-section="major_stocks">
          <h2 className="font-bold text-[1.6rem] px-1 mb-3">주요 종목 <span className="text-[1.2rem] font-normal text-[var(--muted-foreground)]">(리포트/장외거래 포함)</span></h2>
          {major.length > 0 ? major.map((stock: any) => (
            <section key={stock.id || stock.name} data-track-stock={stock.name} className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 shadow-sm mb-4 border-l-4 border-l-blue-500">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-bold text-[1.625rem]">
                  {stock.name}
                  {stock.industry && <span className="text-[0.7em] text-[var(--muted-foreground)] font-normal ml-2">/ {stock.industry}</span>}
                </h3>
              </div>
              <div className="bg-[var(--muted)]/30 p-3 rounded-xl mb-3 text-base md:text-[1.3rem] leading-relaxed">
                 <strong className="text-[#000080] dark:text-[#7ba2eb] block mb-1">🤖 뉴스요약</strong>
                 <SummaryList text={stock.summary} />
              </div>
              {stock.news?.map((newsItem: any, index: number) => (
                <AccordionNews key={index} stockName={stock.name} category={newsItem.category} news={{ id: `${stock.name}-${index}`, title: newsItem.title, content: newsItem.link, articleSummary: newsItem.articleSummary }} />
              ))}
            </section>
          )) : <p className="text-[1.4rem] text-[var(--muted-foreground)] px-2">등록된 주요 종목이 없습니다.</p>}
        </div>

        {/* 관심 종목 */}
        <div id="section-interest" data-track-section="interest_stocks">
          <h2 className="font-bold text-[1.6rem] px-1 mb-3">관심 종목</h2>
          {interest.length > 0 ? interest.map((stock: any) => (
            <section key={stock.id || stock.name} data-track-stock={stock.name} className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 shadow-sm mb-4 border-l-4 border-l-gray-400">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-bold text-[1.625rem]">
                  {stock.name}
                  {stock.industry && <span className="text-[0.7em] text-[var(--muted-foreground)] font-normal ml-2">/ {stock.industry}</span>}
                </h3>
              </div>
              <div className="bg-[var(--muted)]/30 p-3 rounded-xl mb-3 text-base md:text-[1.3rem] leading-relaxed">
                 <strong className="text-[#000080] dark:text-[#7ba2eb] block mb-1">🤖 뉴스요약</strong>
                 <SummaryList text={stock.summary} />
              </div>
              {stock.news?.map((newsItem: any, index: number) => (
                <AccordionNews key={index} stockName={stock.name} category={newsItem.category} news={{ id: `${stock.name}-${index}`, title: newsItem.title, content: newsItem.link, articleSummary: newsItem.articleSummary }} />
              ))}
            </section>
          )) : <p className="text-[1.4rem] text-[var(--muted-foreground)] px-2">등록된 관심 종목이 없습니다.</p>}
        </div>

        {/* 관망 종목 (데이터 있을 때만 노출) */}
        {watchlist.length > 0 && (
          <section className="bg-[var(--background)] border border-[var(--border)] border-dashed rounded-2xl p-4 opacity-80">
            <h2 className="font-bold text-[1.6rem] mb-2 text-[var(--muted-foreground)]">관망 종목 (슬립모드 해제)</h2>
            {watchlist.map((stock: any) => <div key={stock.name}>{stock.name} 깨어남!</div>)}
          </section>
        )}

      </div>
    </div>
  );
}
