import { list, get } from '@vercel/blob';
import StatsClient from './StatsClient';
import type { TrackSessionPayload } from '@/lib/analytics';

export const dynamic = 'force-dynamic';

async function readStreamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let result = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  result += decoder.decode();
  return result;
}

async function loadSessions(): Promise<{ sessions: TrackSessionPayload[]; configured: boolean; nowMs: number }> {
  const nowMs = Date.now();
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { sessions: [], configured: false, nowMs };
  }

  try {
    const { blobs } = await list({ prefix: 'events/', limit: 300 });
    // 최신순 정렬 후 최대 150개 세션 조회
    const sorted = [...blobs]
      .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
      .slice(0, 150);

    const sessions: TrackSessionPayload[] = [];
    const chunkSize = 12;

    for (let i = 0; i < sorted.length; i += chunkSize) {
      const chunk = sorted.slice(i, i + chunkSize);
      const loaded = await Promise.all(
        chunk.map(async (b) => {
          try {
            const res = await get(b.pathname, { access: 'private' });
            if (!res || res.statusCode !== 200 || !res.stream) return null;
            const text = await readStreamToText(res.stream);
            return JSON.parse(text) as TrackSessionPayload;
          } catch {
            return null;
          }
        })
      );
      for (const item of loaded) {
        if (item && item.sessionId) sessions.push(item);
      }
    }

    sessions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    return { sessions, configured: true, nowMs };
  } catch (err) {
    console.error('Failed to load analytics sessions:', err);
    return { sessions: [], configured: true, nowMs };
  }
}

export default async function StatsPage() {
  const { sessions, configured, nowMs } = await loadSessions();
  return <StatsClient initialSessions={sessions} configured={configured} nowMs={nowMs} />;
}
