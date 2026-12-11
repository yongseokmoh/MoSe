'use client';
import { useEffect, useRef } from 'react';
import type { TrackClickEvent, TrackSessionPayload } from '@/lib/analytics';

function generateSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `s_${Date.now().toString(36)}_${rand}`;
}

export default function UsageTracker({ reportDate }: { reportDate: string }) {
  const initializedRef = useRef(false);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const sessionId = generateSessionId();
    const startedAt = new Date().toISOString();

    let totalDwellSec = 0;
    let maxScrollPct = 0;
    const scrollDwell: Record<string, number> = {};
    const scrollReachedSet = new Set<number>([0]);
    const sectionDwell: Record<string, number> = {};
    const stockDwell: Record<string, number> = {};
    const clicks: TrackClickEvent[] = [];

    const visibleSections = new Set<string>();
    const visibleStocks = new Set<string>();
    let lastFlushedKey = '';

    // 1. 현재 화면의 섹션별 상대 위치(%) 측정 (스크롤 히트맵 구간 라벨용)
    const measureSectionRanges = (): Record<string, [number, number]> => {
      const totalH = Math.max(1, document.documentElement.scrollHeight);
      const ranges: Record<string, [number, number]> = {};
      document.querySelectorAll<HTMLElement>('[data-track-section]').forEach((el) => {
        const key = el.dataset.trackSection;
        if (!key) return;
        const rect = el.getBoundingClientRect();
        const topAbs = rect.top + window.scrollY;
        const botAbs = topAbs + rect.height;
        ranges[key] = [
          Math.max(0, Math.min(100, Math.round((topAbs / totalH) * 100))),
          Math.max(0, Math.min(100, Math.round((botAbs / totalH) * 100))),
        ];
      });
      return ranges;
    };

    // 2. 현재 스크롤 깊이(%) 및 10% 단위 버킷 계산
    const getCurrentScrollInfo = () => {
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const viewportH = window.innerHeight || 600;
      const scrollH = Math.max(viewportH, doc.scrollHeight || viewportH);
      const scrollable = Math.max(1, scrollH - viewportH);

      // 화면 중앙 지점 기준으로 어느 위치(0~100%)를 읽고 있는지 계산
      const centerPct = Math.min(99, Math.max(0, Math.floor(((scrollTop + viewportH * 0.45) / scrollH) * 100)));
      const bucket = Math.min(90, Math.floor(centerPct / 10) * 10);

      // 도달 깊이 (화면 하단 기준 0~100%)
      const reachedPct = scrollH <= viewportH
        ? 100
        : Math.min(100, Math.max(0, Math.round(((scrollTop + viewportH) / scrollH) * 100)));
      const maxBucketReached = Math.min(90, Math.floor(Math.max(0, reachedPct - 1) / 10) * 10);

      // 맨 위부터 현재 도달 지점까지 모든 10% 버킷 기록
      for (let b = 0; b <= maxBucketReached; b += 10) {
        scrollReachedSet.add(b);
      }
      if (reachedPct > maxScrollPct) {
        maxScrollPct = reachedPct;
      }
      return { bucket, reachedPct, scrollable };
    };

    // 3. IntersectionObserver로 섹션 & 개별 종목 카드 가시성 추적
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.trackSection;
          if (!key) continue;
          if (entry.isIntersecting) visibleSections.add(key);
          else visibleSections.delete(key);
        }
      },
      { threshold: 0.05 }
    );

    const stockObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.trackStock;
          if (!key) continue;
          if (entry.isIntersecting) visibleStocks.add(key);
          else visibleStocks.delete(key);
        }
      },
      { threshold: 0.35 }
    );

    document.querySelectorAll<HTMLElement>('[data-track-section]').forEach((el) => sectionObserver.observe(el));
    document.querySelectorAll<HTMLElement>('[data-track-stock]').forEach((el) => stockObserver.observe(el));

    // 초기 스크롤 위치 기록
    getCurrentScrollInfo();

    const onScroll = () => {
      getCurrentScrollInfo();
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    // 4. 클릭/상호작용 이벤트 리스너
    const onCustomTrack = (ev: Event) => {
      const detail = (ev as CustomEvent<TrackClickEvent>).detail;
      if (!detail || !detail.type) return;
      if (clicks.length < 200) {
        clicks.push(detail);
      }
    };
    window.addEventListener('mose:track', onCustomTrack);

    // 5. 1초 간격 활성 체류 시간 누적 (탭이 화면에 보일 때만)
    const tickTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      totalDwellSec += 1;
      const { bucket } = getCurrentScrollInfo();
      const bKey = String(bucket);
      scrollDwell[bKey] = (scrollDwell[bKey] || 0) + 1;

      visibleSections.forEach((sec) => {
        sectionDwell[sec] = (sectionDwell[sec] || 0) + 1;
      });
      visibleStocks.forEach((st) => {
        stockDwell[st] = (stockDwell[st] || 0) + 1;
      });
    }, 1000);

    // 6. 전송 함수 (sendBeacon 우선 → fetch keepalive 폴백)
    const flush = () => {
      if (totalDwellSec < 2 && clicks.length === 0) return;
      const dedupKey = `${totalDwellSec}:${maxScrollPct}:${clicks.length}`;
      if (dedupKey === lastFlushedKey) return;
      lastFlushedKey = dedupKey;

      const payload: TrackSessionPayload = {
        sessionId,
        reportDate,
        startedAt,
        updatedAt: new Date().toISOString(),
        totalDwellSec,
        maxScrollPct,
        scrollDwell,
        scrollReached: Array.from(scrollReachedSet).sort((a, b) => a - b),
        sectionRanges: measureSectionRanges(),
        sectionDwell,
        stockDwell,
        clicks,
      };

      const body = JSON.stringify(payload);
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([body], { type: 'application/json' });
          navigator.sendBeacon('/api/track', blob);
          return;
        }
      } catch {
        // fallback below
      }
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    };

    // 장시간 체류 시 유실 방지를 위해 25초마다 체크포인트 저장 (동일 sessionId 덮어쓰기)
    const checkpointTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') flush();
    }, 25_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const onPageHide = () => flush();

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      flush();
      window.clearInterval(tickTimer);
      window.clearInterval(checkpointTimer);
      sectionObserver.disconnect();
      stockObserver.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('mose:track', onCustomTrack);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [reportDate]);

  return null;
}
