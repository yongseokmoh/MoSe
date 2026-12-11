export type DeviceType = 'galaxy' | 'iphone' | 'desktop' | 'other';

export interface TrackClickEvent {
  type: 'accordion_open' | 'article_click' | 'scrap_click' | 'macro_keyword' | 'quick_nav';
  target: string;
  stock?: string;
  category?: string;
  ts: number;
}

export interface TrackSessionPayload {
  sessionId: string;
  reportDate: string;
  startedAt: string;
  updatedAt: string;
  device?: DeviceType;
  userAgent?: string;
  totalDwellSec: number;
  maxScrollPct: number;
  // 10% 단위 스크롤 히트맵 (키: "0" | "10" | ... | "90", 값: 체류 초)
  scrollDwell: Record<string, number>;
  // 도달한 10% 구간 목록 (예: [0, 10, 20, 30])
  scrollReached: number[];
  // 각 섹션의 페이지 내 위치 범위 (% 단위, 예: { macro: [0, 10], ... })
  sectionRanges?: Record<string, [number, number]>;
  // 섹션별 체류 시간 (초)
  sectionDwell: Record<string, number>;
  // 종목별 체류 시간 (초)
  stockDwell: Record<string, number>;
  // 클릭/상호작용 이벤트 목록
  clicks: TrackClickEvent[];
}

export function emitTrackEvent(event: Omit<TrackClickEvent, 'ts'>) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('mose:track', {
        detail: { ...event, ts: Date.now() },
      })
    );
  } catch {
    // ignore tracking errors
  }
}

export function detectDeviceFromUA(ua: string): DeviceType {
  const s = ua || '';
  if (/SamsungBrowser|Android/i.test(s)) return 'galaxy';
  if (/iPhone|iPad|iOS/i.test(s)) return 'iphone';
  if (/Windows|Macintosh|Linux/i.test(s)) return 'desktop';
  return 'other';
}

export function isBotUserAgent(ua: string): boolean {
  return /HeadlessChrome|Googlebot|OAI-SearchBot|bingbot|facebookexternalhit|Facebot|Twitterbot|bot|crawler|spider|vercel-screenshot/i.test(
    ua || ''
  );
}
