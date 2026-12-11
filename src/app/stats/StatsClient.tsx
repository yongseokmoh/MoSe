'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { DeviceType, TrackSessionPayload } from '@/lib/analytics';

const SECTION_LABELS: Record<string, string> = {
  macro: '📊 거시 · 글로벌 지수',
  us_sectors: '🇺🇸 미국 섹터 전망',
  major_stocks: '🌟 주요 종목',
  interest_stocks: '👀 관심 종목',
};

const SECTION_ORDER = ['macro', 'us_sectors', 'major_stocks', 'interest_stocks'];

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}분 ${rem}초` : `${m}분`;
}

function formatKstDateTime(iso: string): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getHeatColor(ratio: number): string {
  if (ratio <= 0.01) return 'bg-slate-100 dark:bg-slate-800/60 text-slate-500';
  if (ratio < 0.25) return 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200';
  if (ratio < 0.5) return 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200';
  if (ratio < 0.75) return 'bg-orange-200 dark:bg-orange-900/70 text-orange-950 dark:text-orange-100';
  return 'bg-red-500/85 text-white';
}

function getBarColor(ratio: number): string {
  if (ratio <= 0.01) return 'bg-slate-300 dark:bg-slate-700';
  if (ratio < 0.25) return 'bg-sky-400';
  if (ratio < 0.5) return 'bg-amber-400';
  if (ratio < 0.75) return 'bg-orange-500';
  return 'bg-red-500';
}

function deviceBadge(device?: DeviceType) {
  if (device === 'galaxy') {
    return <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">어머니 (Galaxy)</span>;
  }
  if (device === 'iphone') {
    return <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200">대표님 (iPhone)</span>;
  }
  return <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">PC/기타</span>;
}

export default function StatsClient({
  initialSessions,
  configured,
  nowMs,
}: {
  initialSessions: TrackSessionPayload[];
  configured: boolean;
  nowMs: number;
}) {
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'galaxy' | 'iphone'>('all');
  const [daysFilter, setDaysFilter] = useState<7 | 30 | 999>(30);

  const countsByDevice = useMemo(() => {
    const cutoff = daysFilter === 999 ? 0 : nowMs - daysFilter * 86400_000;
    let all = 0, galaxy = 0, iphone = 0;
    for (const s of initialSessions) {
      if (new Date(s.startedAt).getTime() < cutoff) continue;
      all++;
      if (s.device === 'galaxy') galaxy++;
      else if (s.device === 'iphone') iphone++;
    }
    return { all, galaxy, iphone };
  }, [initialSessions, daysFilter, nowMs]);

  const filtered = useMemo(() => {
    const cutoff = daysFilter === 999 ? 0 : nowMs - daysFilter * 86400_000;
    return initialSessions.filter((s) => {
      if (new Date(s.startedAt).getTime() < cutoff) return false;
      if (deviceFilter !== 'all' && s.device !== deviceFilter) return false;
      return true;
    });
  }, [initialSessions, deviceFilter, daysFilter, nowMs]);

  const metrics = useMemo(() => {
    const n = filtered.length;
    if (n === 0) return null;

    const totalDwell = filtered.reduce((sum, s) => sum + (s.totalDwellSec || 0), 0);
    const avgDwell = totalDwell / n;
    const avgMaxScroll = filtered.reduce((sum, s) => sum + (s.maxScrollPct || 0), 0) / n;

    // 1. 10% 단위 스크롤 히트맵 집계
    const scrollBuckets = Array.from({ length: 10 }, (_, idx) => {
      const band = idx * 10;
      const key = String(band);
      let dwellSum = 0;
      let reachedSessions = 0;
      for (const s of filtered) {
        dwellSum += Number(s.scrollDwell?.[key] || 0);
        if ((s.scrollReached || []).includes(band) || (s.maxScrollPct || 0) >= band + 5) {
          reachedSessions++;
        }
      }
      return {
        band,
        label: `${band}~${band + 10}%`,
        dwellSum,
        avgDwell: dwellSum / n,
        reachedPct: Math.round((reachedSessions / n) * 100),
      };
    });
    const maxBucketDwell = Math.max(...scrollBuckets.map((b) => b.dwellSum), 1);

    // 최신 세션의 sectionRanges로 각 10% 밴드 구간 힌트 추정
    const latestRanges = filtered.find((s) => s.sectionRanges)?.sectionRanges || {
      macro: [0, 8],
      us_sectors: [8, 22],
      major_stocks: [22, 65],
      interest_stocks: [65, 100],
    };

    const getBandSectionHint = (band: number) => {
      const mid = band + 5;
      for (const sec of SECTION_ORDER) {
        const range = latestRanges[sec];
        if (range && mid >= range[0] && mid <= range[1]) {
          return SECTION_LABELS[sec].replace(/^[^\s]+\s/, '');
        }
      }
      return '';
    };

    // 2. 섹션별 체류 집계
    const sections = SECTION_ORDER.map((key) => {
      let dwellSum = 0;
      let viewedSessions = 0;
      for (const s of filtered) {
        const d = Number(s.sectionDwell?.[key] || 0);
        dwellSum += d;
        if (d >= 1) viewedSessions++;
      }
      return {
        key,
        label: SECTION_LABELS[key],
        dwellSum,
        avgDwell: dwellSum / n,
        viewedPct: Math.round((viewedSessions / n) * 100),
      };
    });
    const maxSecDwell = Math.max(...sections.map((s) => s.dwellSum), 1);

    // 3. 종목별 체류 + 클릭 집계
    const stockMap = new Map<
      string,
      { name: string; dwellSum: number; sessions: number; accordionOpens: number; articleClicks: number }
    >();

    const recentClicks: Array<{
      ts: number;
      device?: DeviceType;
      type: string;
      stock?: string;
      target: string;
    }> = [];

    let totalAccordionOpens = 0;
    let totalArticleClicks = 0;
    let totalMacroKeywords = 0;

    for (const s of filtered) {
      for (const [name, sec] of Object.entries(s.stockDwell || {})) {
        const val = Number(sec || 0);
        if (val < 1) continue;
        const cur = stockMap.get(name) || { name, dwellSum: 0, sessions: 0, accordionOpens: 0, articleClicks: 0 };
        cur.dwellSum += val;
        cur.sessions += 1;
        stockMap.set(name, cur);
      }

      for (const c of s.clicks || []) {
        if (c.type === 'accordion_open') totalAccordionOpens++;
        else if (c.type === 'article_click') totalArticleClicks++;
        else if (c.type === 'macro_keyword') totalMacroKeywords++;

        if (c.stock) {
          const cur = stockMap.get(c.stock) || {
            name: c.stock,
            dwellSum: 0,
            sessions: 0,
            accordionOpens: 0,
            articleClicks: 0,
          };
          if (c.type === 'accordion_open') cur.accordionOpens++;
          if (c.type === 'article_click') cur.articleClicks++;
          stockMap.set(c.stock, cur);
        }

        recentClicks.push({
          ts: c.ts,
          device: s.device,
          type: c.type,
          stock: c.stock,
          target: c.target,
        });
      }
    }

    const topStocks = Array.from(stockMap.values())
      .sort((a, b) => b.dwellSum + b.articleClicks * 15 + b.accordionOpens * 8 - (a.dwellSum + a.articleClicks * 15 + a.accordionOpens * 8))
      .slice(0, 15);
    const maxStockDwell = Math.max(...topStocks.map((st) => st.dwellSum), 1);

    recentClicks.sort((a, b) => b.ts - a.ts);

    return {
      sessionCount: n,
      avgDwell,
      avgMaxScroll: Math.round(avgMaxScroll),
      totalClicks: totalAccordionOpens + totalArticleClicks + totalMacroKeywords,
      totalAccordionOpens,
      totalArticleClicks,
      totalMacroKeywords,
      scrollBuckets: scrollBuckets.map((b) => ({
        ...b,
        ratio: b.dwellSum / maxBucketDwell,
        hint: getBandSectionHint(b.band),
      })),
      sections: sections.map((s) => ({ ...s, ratio: s.dwellSum / maxSecDwell })),
      topStocks: topStocks.map((st) => ({ ...st, ratio: st.dwellSum / maxStockDwell })),
      recentClicks: recentClicks.slice(0, 25),
    };
  }, [filtered]);

  return (
    <div className="min-h-screen bg-[var(--muted)]/20 max-w-[680px] mx-auto pb-20">
      {/* Header */}
      <div className="flex justify-between items-center px-5 py-4 border-b border-[var(--border)] bg-[var(--background)] sticky top-0 z-20 shadow-sm">
        <Link href="/" className="text-2xl">⬅️</Link>
        <span className="font-extrabold text-xl tracking-tight">📈 MoSe 이용 통계 · 히트맵</span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="text-sm font-bold px-3 py-1.5 rounded-lg bg-[var(--muted)] active:scale-95"
        >
          새로고침
        </button>
      </div>

      <div className="p-4 space-y-5">
        {!configured && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-sm text-amber-900 dark:text-amber-200">
            로컬 환경에서는 <code>BLOB_READ_WRITE_TOKEN</code>이 없어 저장된 통계를 불러오지 않습니다. 프로덕션(Vercel)에서 자동 수집·표시됩니다.
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap gap-2 justify-between items-center bg-[var(--card)] p-3 rounded-2xl border border-[var(--border)]">
          <div className="flex gap-1.5 flex-wrap">
            {(
              [
                ['galaxy', `어머니 Galaxy (${countsByDevice.galaxy})`],
                ['iphone', `대표님 iPhone (${countsByDevice.iphone})`],
                ['all', `전체 (${countsByDevice.all})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDeviceFilter(val)}
                className={`px-3 py-1.5 rounded-xl text-sm font-bold transition-colors ${
                  deviceFilter === val
                    ? 'bg-[var(--primary)] text-white shadow-sm'
                    : 'bg-[var(--muted)] text-[var(--foreground)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {([7, 30, 999] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDaysFilter(d)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  daysFilter === d
                    ? 'bg-[var(--foreground)] text-[var(--background)]'
                    : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
                }`}
              >
                {d === 999 ? '전체' : `${d}일`}
              </button>
            ))}
          </div>
        </div>

        {!metrics ? (
          <div className="text-center py-16 px-6 bg-[var(--card)] rounded-2xl border border-[var(--border)] border-dashed text-[var(--muted-foreground)]">
            <div className="text-4xl mb-3">📊</div>
            <p className="font-bold text-base mb-1">선택한 조건의 이용 기록이 아직 없습니다.</p>
            <p className="text-sm">메인 리포트(/)를 열어 스크롤하거나 기사를 펼쳐보면 자동으로 기록됩니다.</p>
          </div>
        ) : (
          <>
            {/* KPI Summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <div className="bg-[var(--card)] p-3.5 rounded-2xl border border-[var(--border)]">
                <div className="text-xs text-[var(--muted-foreground)] font-semibold">방문 세션</div>
                <div className="text-2xl font-extrabold mt-1">{metrics.sessionCount}회</div>
              </div>
              <div className="bg-[var(--card)] p-3.5 rounded-2xl border border-[var(--border)]">
                <div className="text-xs text-[var(--muted-foreground)] font-semibold">평균 체류</div>
                <div className="text-2xl font-extrabold mt-1">{formatDuration(metrics.avgDwell)}</div>
              </div>
              <div className="bg-[var(--card)] p-3.5 rounded-2xl border border-[var(--border)]">
                <div className="text-xs text-[var(--muted-foreground)] font-semibold">평균 최대 스크롤</div>
                <div className="text-2xl font-extrabold mt-1 text-blue-600 dark:text-blue-400">{metrics.avgMaxScroll}%</div>
              </div>
              <div className="bg-[var(--card)] p-3.5 rounded-2xl border border-[var(--border)]">
                <div className="text-xs text-[var(--muted-foreground)] font-semibold">기사·키워드 클릭</div>
                <div className="text-2xl font-extrabold mt-1">{metrics.totalClicks}회</div>
                <div className="text-[11px] text-[var(--muted-foreground)] mt-0.5">
                  요약 {metrics.totalAccordionOpens} · 원문 {metrics.totalArticleClicks}
                </div>
              </div>
            </div>

            {/* 10-Band Scroll Heatmap */}
            <section className="bg-[var(--card)] p-4 rounded-2xl border border-[var(--border)] shadow-sm">
              <div className="flex justify-between items-baseline mb-3">
                <h2 className="font-bold text-lg">🔥 스크롤 히트맵 (페이지 깊이별 체류 · 도달률)</h2>
                <span className="text-xs text-[var(--muted-foreground)]">파랑 → 주황 → 빨강(체류 집중)</span>
              </div>
              <div className="space-y-1.5">
                {metrics.scrollBuckets.map((b) => (
                  <div
                    key={b.band}
                    className={`rounded-xl px-3 py-2 flex items-center gap-3 transition-colors ${getHeatColor(b.ratio)}`}
                  >
                    <div className="w-16 text-xs font-extrabold shrink-0">{b.label}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-xs font-bold mb-1">
                        <span className="truncate">{b.hint || '리포트 본문'}</span>
                        <span>
                          도달 {b.reachedPct}% · 평균 {formatDuration(b.avgDwell)}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-current opacity-75 rounded-full"
                          style={{ width: `${Math.max(b.reachedPct, 2)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Section Dwell Heatmap */}
            <section className="bg-[var(--card)] p-4 rounded-2xl border border-[var(--border)] shadow-sm">
              <h2 className="font-bold text-lg mb-3">📊 섹션별 체류 시간 &amp; 도달률</h2>
              <div className="space-y-2.5">
                {metrics.sections.map((sec) => (
                  <div key={sec.key} className="space-y-1">
                    <div className="flex justify-between text-sm font-bold">
                      <span>{sec.label}</span>
                      <span className="text-[var(--muted-foreground)]">
                        도달 {sec.viewedPct}% · 평균 {formatDuration(sec.avgDwell)} (누적 {formatDuration(sec.dwellSum)})
                      </span>
                    </div>
                    <div className="w-full h-3 bg-[var(--muted)] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${getBarColor(sec.ratio)}`}
                        style={{ width: `${Math.max(Math.round(sec.ratio * 100), sec.dwellSum > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Top Stocks Heatmap */}
            <section className="bg-[var(--card)] p-4 rounded-2xl border border-[var(--border)] shadow-sm">
              <h2 className="font-bold text-lg mb-3">🏆 가장 많이 본 종목 TOP 15</h2>
              {metrics.topStocks.length === 0 ? (
                <p className="text-sm text-[var(--muted-foreground)]">아직 개별 종목 체류 기록이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {metrics.topStocks.map((st, idx) => (
                    <div key={st.name} className="p-2.5 rounded-xl bg-[var(--muted)]/40 border border-[var(--border)]">
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-extrabold w-5 text-center text-[var(--muted-foreground)]">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-base truncate">{st.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs shrink-0">
                          <span className="font-bold">{formatDuration(st.dwellSum)}</span>
                          {st.accordionOpens > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200 font-bold">
                              요약 {st.accordionOpens}
                            </span>
                          )}
                          {st.articleClicks > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200 font-bold">
                              원문 {st.articleClicks}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${getBarColor(st.ratio)}`}
                          style={{ width: `${Math.max(Math.round(st.ratio * 100), 4)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Clicks */}
            {metrics.recentClicks.length > 0 && (
              <section className="bg-[var(--card)] p-4 rounded-2xl border border-[var(--border)] shadow-sm">
                <h2 className="font-bold text-lg mb-3">📰 최근 클릭한 기사 · 키워드</h2>
                <div className="divide-y divide-[var(--border)]">
                  {metrics.recentClicks.map((c, idx) => (
                    <div key={`${c.ts}-${idx}`} className="py-2.5 text-sm">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {deviceBadge(c.device)}
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-[var(--muted)]">
                          {c.type === 'article_click'
                            ? '📰 원문 클릭'
                            : c.type === 'accordion_open'
                            ? '💡 요약 펼침'
                            : c.type === 'macro_keyword'
                            ? '🔍 거시 키워드'
                            : c.type === 'scrap_click'
                            ? '💾 저장'
                            : '☰ 빠른 이동'}
                        </span>
                        {c.stock && <span className="text-xs font-bold text-blue-600 dark:text-blue-400">{c.stock}</span>}
                        <span className="text-xs text-[var(--muted-foreground)] ml-auto">
                          {formatKstDateTime(new Date(c.ts).toISOString())}
                        </span>
                      </div>
                      <div className="font-medium text-[var(--foreground)] line-clamp-2">{c.target}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Recent Sessions */}
            <section className="bg-[var(--card)] p-4 rounded-2xl border border-[var(--border)] shadow-sm">
              <h2 className="font-bold text-lg mb-3">🕒 최근 방문 세션</h2>
              <div className="divide-y divide-[var(--border)]">
                {filtered.slice(0, 20).map((s) => (
                  <div key={s.sessionId} className="py-2.5 flex justify-between items-center gap-2 text-sm">
                    <div className="flex items-center gap-2 flex-wrap">
                      {deviceBadge(s.device)}
                      <span className="font-semibold">{formatKstDateTime(s.startedAt)}</span>
                    </div>
                    <div className="text-xs font-bold text-[var(--muted-foreground)] shrink-0">
                      체류 {formatDuration(s.totalDwellSec)} · 스크롤 {s.maxScrollPct}% · 클릭 {s.clicks?.length || 0}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
