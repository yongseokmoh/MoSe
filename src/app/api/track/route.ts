import { NextResponse } from 'next/server';
import { put } from '@vercel/blob';
import {
  detectDeviceFromUA,
  isBotUserAgent,
  type TrackSessionPayload,
} from '@/lib/analytics';

function getKstDateString(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = isNaN(d.getTime()) ? new Date() : d;
  const kst = new Date(safe.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export async function POST(req: Request) {
  try {
    const ua = req.headers.get('user-agent') || '';
    if (isBotUserAgent(ua)) {
      return NextResponse.json({ ok: true, skipped: 'bot' });
    }

    const rawText = await req.text();
    if (!rawText || rawText.length > 60_000) {
      return NextResponse.json({ error: 'Invalid payload size' }, { status: 400 });
    }

    const body = JSON.parse(rawText) as Partial<TrackSessionPayload>;
    if (!body.sessionId || typeof body.sessionId !== 'string') {
      return NextResponse.json({ error: 'sessionId required' }, { status: 400 });
    }

    // 안전한 sessionId 정제 (경로 조작 방지)
    const safeSessionId = body.sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (safeSessionId.length < 6) {
      return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 });
    }

    const totalDwellSec = Math.max(0, Math.min(7200, Math.round(Number(body.totalDwellSec) || 0)));
    const clicks = Array.isArray(body.clicks) ? body.clicks.slice(0, 200) : [];

    // 의미 없는 1초 미만 단순 리로드/프리페치는 저장 생략
    if (totalDwellSec < 2 && clicks.length === 0) {
      return NextResponse.json({ ok: true, skipped: 'short' });
    }

    const device = detectDeviceFromUA(ua);
    const startedAt = body.startedAt || new Date().toISOString();
    const kstDate = getKstDateString(startedAt);

    const record: TrackSessionPayload = {
      sessionId: safeSessionId,
      reportDate: String(body.reportDate || '').slice(0, 40),
      startedAt,
      updatedAt: new Date().toISOString(),
      device,
      userAgent: ua.slice(0, 200),
      totalDwellSec,
      maxScrollPct: Math.max(0, Math.min(100, Math.round(Number(body.maxScrollPct) || 0))),
      scrollDwell: body.scrollDwell && typeof body.scrollDwell === 'object' ? body.scrollDwell : {},
      scrollReached: Array.isArray(body.scrollReached)
        ? body.scrollReached.map(Number).filter(n => n >= 0 && n <= 90)
        : [],
      sectionRanges: body.sectionRanges && typeof body.sectionRanges === 'object' ? body.sectionRanges : undefined,
      sectionDwell: body.sectionDwell && typeof body.sectionDwell === 'object' ? body.sectionDwell : {},
      stockDwell: body.stockDwell && typeof body.stockDwell === 'object' ? body.stockDwell : {},
      clicks,
    };

    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ ok: true, local: true });
    }

    const pathname = `events/${kstDate}/${safeSessionId}.json`;
    await put(pathname, JSON.stringify(record), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Track API Error:', err);
    return NextResponse.json({ error: 'Failed to record analytics' }, { status: 500 });
  }
}
