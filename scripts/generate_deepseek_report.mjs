import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchAllKRXCodes } from './krx_codes.mjs';

// ==========================================
// 0. 사용자 프로필 로드 (단일 경로: src/data/user_profile.json)
// ==========================================
let userProfile = { stocks: [], scraps: [] };
try {
  const localProfilePath = path.join(process.cwd(), 'src', 'data', 'user_profile.json');
  userProfile = JSON.parse(fs.readFileSync(localProfilePath, 'utf8'));
} catch (e) {
  console.error('Failed to load src/data/user_profile.json:', e.message);
  process.exit(1);
}

const MAJOR_STOCKS = (userProfile.stocks || []).filter(s => s.type === 'major');
const INTEREST_STOCKS = (userProfile.stocks || []).filter(s => s.type === 'interest');
const ARCHIVED_STOCKS = (userProfile.stocks || []).filter(s => s.type === 'archived');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 동시성 제한 병렬 실행 헬퍼
async function runWithConcurrency(items, concurrency, worker, staggerMs = 200) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runner() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx], idx);
      if (staggerMs > 0 && nextIndex < items.length) {
        await sleep(staggerMs);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

// KST 기준 MM/DD 포맷터
function formatToMMDD(dateObj) {
  const kst = new Date(dateObj.getTime() + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}`;
}

function formatToISODateKST(dateObj) {
  const kst = new Date(dateObj.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

// HTML 엔티티 디코딩 + 태그 제거 (Google RSS의 &lt;a href=...&gt; 오염 원천 차단)
function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function cleanHtmlText(str) {
  if (!str) return '';
  // Google RSS처럼 이중 인코딩된 엔티티까지 안전하게 디코딩 후 태그 제거
  const decoded = decodeHtmlEntities(decodeHtmlEntities(str));
  return decoded
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleForDedup(title) {
  return (title || '')
    .replace(/^\[★우선선택\]\s*/g, '')
    .replace(/^\[[^\]]+\]\s*/g, '')
    .replace(/\s*\(\d{2}\/\d{2}\)\s*$/g, '')
    .replace(/[^가-힣a-zA-Z0-9]/g, '')
    .toLowerCase();
}

// 도메인 → 한국 언론사명 매핑 (Naver API originallink 및 URL형 언론사명 정제용)
const DOMAIN_PUBLISHER_MAP = {
  'hankyung.com': '한국경제',
  'mk.co.kr': '매일경제',
  'yna.co.kr': '연합뉴스',
  'einfomax.co.kr': '연합인포맥스',
  'thebell.co.kr': '더벨',
  'investchosun.com': '인베스트조선',
  'bloter.net': '블로터',
  'numbers.co.kr': '넘버스',
  'news1.kr': '뉴스1',
  'newsis.com': '뉴시스',
  'etnews.com': '전자신문',
  'mt.co.kr': '머니투데이',
  'edaily.co.kr': '이데일리',
  'sedaily.com': '서울경제',
  'asiae.co.kr': '아시아경제',
  'fnnews.com': '파이낸셜뉴스',
  'heraldcorp.com': '헤럴드경제',
  'biz.chosun.com': '조선비즈',
  'chosun.com': '조선일보',
  'joongang.co.kr': '중앙일보',
  'donga.com': '동아일보',
  'hankookilbo.com': '한국일보',
  'khan.co.kr': '경향신문',
  'hani.co.kr': '한겨레',
  'newspim.com': '뉴스핌',
  'ajunews.com': '아주경제',
  'bizwatch.co.kr': '비즈워치',
  'dt.co.kr': '디지털타임스',
  'inews24.com': '아이뉴스24',
  'zdnet.co.kr': '지디넷',
  'ddaily.co.kr': '디지털데일리',
  'dealsite.co.kr': '딜사이트',
  'thelec.kr': '디일렉',
  'etoday.co.kr': '이투데이',
  'businesspost.co.kr': '비즈니스포스트',
  'sbs.co.kr': 'SBS',
  'kbs.co.kr': 'KBS',
  'imbc.com': 'MBC',
  'ytn.co.kr': 'YTN',
  'mbn.co.kr': 'MBN',
  'kyeonggi.com': '경기일보',
  'pinpointnews.co.kr': '핀포인트',
  'choicenews.co.kr': '초이스경제',
  'g-enews.com': '글로벌이코',
  'theguru.co.kr': '더구루',
};

const BLOCKED_PUBLISHERS = /주달|theconnectmoney|moneystorm/i;

function resolvePublisher(rawPublisher, urlStr = '') {
  const pub = (rawPublisher || '').trim();
  if (pub && !/^https?:\/\//i.test(pub) && !/^www\./i.test(pub)) {
    return pub;
  }
  const target = /^https?:\/\//i.test(pub) ? pub : urlStr;
  if (target) {
    try {
      const host = new URL(target).hostname.replace(/^www\./, '').toLowerCase();
      for (const [domain, name] of Object.entries(DOMAIN_PUBLISHER_MAP)) {
        if (host === domain || host.endsWith('.' + domain)) return name;
      }
      const rootLabel = host.split('.')[0];
      if (rootLabel) return rootLabel;
    } catch {
      // ignore invalid URL
    }
  }
  return '';
}

// ==========================================
// Layer 1: 통계 엔진 및 경량 캐시 관리 (v2.1)
// ==========================================
const CACHE_PATH = path.join(process.cwd(), 'src', 'data', 'news_cache.json');
const TRUSTED_PUBLISHERS = /한국경제|한경|매일경제|매경|더벨|thebell|인베스트조선|Invest Chosun|블로터|넘버스|연합뉴스|연합인포맥스|뉴스1|뉴시스|전자신문|머니투데이|MT|이데일리|edaily/i;

const KEYWORD_STOPWORDS = new Set([
  '오늘', '내일', '어제', '최근', '올해', '내년', '지난해', '관련', '주가', '종목',
  '특징주', '리포트', '브리핑', '기사', '뉴스', '속보', '단독', '종합', '오전',
  '오후', '장중', '마감', '상승', '하락', '급등', '급락', '강세', '약세', '전망',
  '분석', '시장', '투자', '증권', '목표가', '매수', '매도', '우선선택', '네이버',
]);

function parseSafeDate(dateInput, fallbackNow = new Date()) {
  if (!dateInput) return fallbackNow;
  if (dateInput instanceof Date && !isNaN(dateInput.getTime())) return dateInput;
  const s = String(dateInput).trim();
  // 레거시 MM/DD 포맷 방어 (2001년으로 파싱되는 버그 방지)
  const mmdd = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (mmdd) {
    const m = Number(mmdd[1]);
    const d = Number(mmdd[2]);
    let yr = fallbackNow.getUTCFullYear();
    if (m > fallbackNow.getUTCMonth() + 2) yr--;
    return new Date(Date.UTC(yr, m - 1, d));
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? fallbackNow : parsed;
}

function loadCache() {
  if (fs.existsSync(CACHE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
      if (parsed && parsed.stocks && typeof parsed.stocks === 'object') {
        return parsed;
      }
    } catch (e) {
      console.warn('Cache JSON parse failed; reinitializing cache:', e.message);
    }
  }
  return { version: '2.1', lastUpdated: '', stocks: {} };
}

function saveCache(cache) {
  // 저장소 비대화 방지를 위해 초경량 캐시만 저장 (compact JSON, description 미저장)
  const slim = {
    version: '2.1',
    lastUpdated: new Date().toISOString(),
    stocks: {},
  };

  for (const [stockName, stockData] of Object.entries(cache.stocks || {})) {
    slim.stocks[stockName] = {
      baseline: {
        entries: (stockData.baseline?.entries || []).slice(-200).map(e => ({
          date: e.date,
          keywords: (e.keywords || []).slice(0, 6),
        })),
      },
      output_pool: {
        entries: (stockData.output_pool?.entries || []).slice(0, 20).map(e => ({
          id: e.id,
          publishedAt: e.publishedAt,
          pubDate: e.pubDate,
          title: e.title,
          link: e.link,
          publisher: e.publisher,
          isTrusted: e.isTrusted,
          keywords: (e.keywords || []).slice(0, 8),
          stats: e.stats,
        })),
      },
      stockProfile: stockData.stockProfile,
    };
  }

  fs.writeFileSync(CACHE_PATH, JSON.stringify(slim), 'utf8');
}

function housekeeping(cache, activeStockNames) {
  const now = new Date();
  const nowTime = now.getTime();
  const activeSet = new Set(activeStockNames);

  for (const stockName of Object.keys(cache.stocks || {})) {
    // 삭제된 종목 캐시 정리
    if (!activeSet.has(stockName)) {
      delete cache.stocks[stockName];
      continue;
    }

    const stockData = cache.stocks[stockName];
    if (!stockData.baseline) stockData.baseline = { entries: [] };
    if (!stockData.output_pool) stockData.output_pool = { entries: [] };
    if (!stockData.stockProfile) {
      stockData.stockProfile = { registeredAt: now.toISOString(), avgDailyArticleCount: 0.0, warmupComplete: false };
    }

    // 91일 경과 baseline 삭제 (ISO 날짜 기준)
    stockData.baseline.entries = stockData.baseline.entries.filter(e => {
      const dt = parseSafeDate(e.date, now);
      return (nowTime - dt.getTime()) < 91 * 24 * 60 * 60 * 1000;
    });

    // 14일 경과 output_pool 삭제 (묵은 뉴스 박제 원천 차단)
    stockData.output_pool.entries = stockData.output_pool.entries.filter(e => {
      const dt = parseSafeDate(e.publishedAt || e.date || e.pubDate, now);
      return (nowTime - dt.getTime()) < 14 * 24 * 60 * 60 * 1000;
    });

    // 콜드스타트 보호 해제 확인 (14일 경과)
    if (!stockData.stockProfile.warmupComplete) {
      const regDate = parseSafeDate(stockData.stockProfile.registeredAt, now);
      if ((nowTime - regDate.getTime()) >= 14 * 24 * 60 * 60 * 1000) {
        stockData.stockProfile.warmupComplete = true;
      }
    }
  }
}

function getPublisherScore(publisher) {
  if (!publisher) return 0;
  const t1 = /한국경제|매일경제|연합뉴스|더벨|인베스트조선|블로터|넘버스/i;
  const t2 = /뉴스1|뉴시스|전자신문|연합인포맥스/i;
  const t3 = /머니투데이|이데일리/i;
  if (t1.test(publisher)) return 20;
  if (t2.test(publisher)) return 12;
  if (t3.test(publisher)) return 8;
  return 0;
}

function extractKeywords(title, stockName = '') {
  // [★우선선택] 및 [언론사] 태그 제거 후 핵심 키워드만 추출
  const cleaned = (title || '')
    .replace(/^\[★우선선택\]\s*/g, '')
    .replace(/^\[[^\]]+\]\s*/g, '')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/[^가-힣a-zA-Z0-9\s]/g, ' ');

  const stockNorm = stockName.replace(/\s+/g, '').toLowerCase();
  const tokens = cleaned
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length >= 2 && !KEYWORD_STOPWORDS.has(w))
    .filter(w => !stockNorm || w.toLowerCase() !== stockNorm);

  return [...new Set(tokens)].slice(0, 8);
}

function calculateScores(article, stockData) {
  const now = new Date();
  const pubDate = parseSafeDate(article.publishedAt || article.pubDate, now);
  const diffDays = Math.max(0, (now.getTime() - pubDate.getTime()) / (1000 * 60 * 60 * 24));

  // 1. Recency Score (최대 40점)
  let recencyScore = 0;
  if (diffDays <= 1) recencyScore = 40;
  else if (diffDays <= 3) recencyScore = 20;
  else if (diffDays <= 7) recencyScore = 10;

  // 2. Publisher Score (최대 20점)
  let publisherScore = getPublisherScore(article.publisher);

  // 3. Cluster Score (output_pool 내 핵심 키워드 2개 이상 겹치는 기사 수)
  const pool = stockData.output_pool.entries;
  let clusterMatchCount = 0;
  for (const poolItem of pool) {
    if (poolItem.id === article.id) continue;
    const matchCount = article.keywords.filter(k => (poolItem.keywords || []).includes(k)).length;
    if (matchCount >= 2) clusterMatchCount++;
  }
  let clusterScore = 0;
  if (clusterMatchCount >= 7) clusterScore = 30;
  else if (clusterMatchCount >= 4) clusterScore = 20;
  else if (clusterMatchCount >= 2) clusterScore = 10;

  // 4. Anomaly Score (baseline 최근 3일 vs 과거 일평균 폭증률)
  let anomalyScore = 0;
  const baseline = stockData.baseline.entries;
  const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const recentEntries = baseline.filter(e => parseSafeDate(e.date, now) >= threeDaysAgo);
  const pastEntries = baseline.filter(e => parseSafeDate(e.date, now) < threeDaysAgo);

  const regDate = parseSafeDate(stockData.stockProfile.registeredAt, now);
  const pastDays = Math.max(1, (threeDaysAgo.getTime() - regDate.getTime()) / (1000 * 60 * 60 * 24));

  let maxRatio = 0;
  for (const kw of article.keywords) {
    const recentCount = recentEntries.filter(e => (e.keywords || []).includes(kw)).length;
    const pastCount = pastEntries.filter(e => (e.keywords || []).includes(kw)).length;
    const dailyRecent = recentCount / 3;
    const dailyPast = pastCount / pastDays;
    const ratio = dailyRecent / (dailyPast + 0.35);
    if (ratio > maxRatio) maxRatio = ratio;
  }

  if (maxRatio >= 5.0) anomalyScore = 50;
  else if (maxRatio >= 3.0) anomalyScore = 30;
  else if (maxRatio >= 1.5) anomalyScore = 10;

  // 콜드스타트 보호 (등록 14일 미만)
  if (!stockData.stockProfile.warmupComplete) {
    anomalyScore = 0;
    recencyScore = Math.round(recencyScore * 1.3);
    publisherScore = Math.round(publisherScore * 1.3);
  }

  // 5. Decay Factor (0.85 ^ 경과일수)
  const decayFactor = Number(Math.pow(0.85, diffDays).toFixed(4));
  const totalScore = Number(((recencyScore + publisherScore + clusterScore + anomalyScore) * decayFactor).toFixed(2));

  return { recencyScore, publisherScore, clusterScore, anomalyScore, decayFactor, totalScore };
}

// ==========================================
// 뉴스 수집기: Naver News API + Google News RSS
// ==========================================
let naverErrorLogged = false;
let naverSuccessCount = 0;

async function fetchNaverNews(query, maxAgeDays = 14) {
  const NAVER_CLIENT_ID = (process.env.NAVER_CLIENT_ID || '').trim();
  const NAVER_CLIENT_SECRET = (process.env.NAVER_CLIENT_SECRET || '').trim();
  if (!NAVER_CLIENT_ID || !NAVER_CLIENT_SECRET) return [];

  const url = `https://naverapihub.apigw.ntruss.com/search/v1/news?query=${encodeURIComponent(query)}&display=20&start=1&sort=date&format=json`;
  const cutoff = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'X-NCP-APIGW-API-KEY-ID': NAVER_CLIENT_ID,
          'X-NCP-APIGW-API-KEY': NAVER_CLIENT_SECRET,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429 && attempt === 1) {
        await sleep(600);
        continue;
      }
      if (!res.ok) {
        if (!naverErrorLogged) {
          naverErrorLogged = true;
          const errBody = await res.text().catch(() => '');
          console.warn(`⚠️ Naver API HTTP ${res.status}: ${errBody.slice(0, 200)}`);
        }
        return [];
      }

      const data = await res.json();
      if (!data.items) return [];

      const items = [];
      for (const item of data.items) {
        const pubDate = new Date(item.pubDate);
        if (isNaN(pubDate.getTime()) || pubDate < cutoff) continue;

        const rawTitle = cleanHtmlText(item.title);
        const description = cleanHtmlText(item.description).substring(0, 300);
        if (!rawTitle || description.length < 15) continue;

        const publisher = resolvePublisher('', item.originallink || item.link) || '네이버';
        if (BLOCKED_PUBLISHERS.test(publisher)) continue;

        const isTrusted = TRUSTED_PUBLISHERS.test(publisher) || TRUSTED_PUBLISHERS.test(rawTitle);
        let finalTitle = `[${publisher}] ${rawTitle}`;
        if (isTrusted) finalTitle = `[★우선선택] ${finalTitle}`;

        // n.news.naver.com 링크는 모바일 광고가 적어 어머님 가독성에 유리
        const bestLink = (item.link && item.link.includes('news.naver.com')) ? item.link : (item.originallink || item.link);

        items.push({
          title: finalTitle,
          link: bestLink,
          publishedAt: pubDate.toISOString(),
          pubDate: formatToMMDD(pubDate),
          description,
          isTrusted,
          publisher,
          source: 'naver',
        });
      }
      naverSuccessCount += items.length;
      return items;
    } catch (e) {
      if (attempt === 2 && !naverErrorLogged) {
        naverErrorLogged = true;
        console.error('Naver API error:', e.message);
      } else {
        await sleep(400);
      }
    }
  }
  return [];
}

async function fetchNaverPollingData(code) {
  try {
    const res = await fetch(`https://polling.finance.naver.com/api/realtime/domestic/stock/${code}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { volume: 0, marketCap: 0 };
    const data = await res.json();
    const stock = data.datas?.[0];
    if (stock) {
      return {
        volume: parseFloat(stock.accumulatedTradingVolumeRaw || 0),
        marketCap: parseFloat(stock.marketValueFullRaw || 0),
      };
    }
  } catch (e) {
    console.error('Naver Polling Error:', code, e.message);
  }
  return { volume: 0, marketCap: 0 };
}

async function fetchGoogleNews(query, maxAgeDays = 14) {
  const datedQuery = maxAgeDays ? `(${query}) when:${maxAgeDays}d` : query;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(datedQuery)}&hl=ko&gl=KR&ceid=KR:ko`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return [];
    const text = await response.text();
    const items = [];

    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;
    const cutoff = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000);

    while ((match = itemRegex.exec(text)) !== null && items.length < 40) {
      const itemContent = match[1];
      const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/);
      const pubDateMatch = itemContent.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/);

      if (!titleMatch || !linkMatch) continue;

      let pubDateObj = new Date();
      if (pubDateMatch) {
        pubDateObj = new Date(pubDateMatch[1]);
        if (isNaN(pubDateObj.getTime()) || pubDateObj < cutoff) continue;
      }

      const sourceMatch = itemContent.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      const sourceUrlMatch = itemContent.match(/<source[^>]*url="([^"]+)"/);
      const rawPublisher = sourceMatch ? decodeHtmlEntities(sourceMatch[1]).trim() : '';
      const publisher = resolvePublisher(rawPublisher, sourceUrlMatch ? sourceUrlMatch[1] : '');

      if (BLOCKED_PUBLISHERS.test(publisher) || BLOCKED_PUBLISHERS.test(rawPublisher)) continue;

      let rawTitle = cleanHtmlText(titleMatch[1]);
      if (rawPublisher) {
        rawTitle = rawTitle.replace(new RegExp(`\\s*-\\s*${rawPublisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim();
      }
      if (!rawTitle || rawTitle.length < 6) continue;

      // HTML 엔티티 디코딩 후 정제된 순수 텍스트만 추출
      let description = descMatch ? cleanHtmlText(descMatch[1]).substring(0, 300) : '';
      if (!description || description.length < 15) {
        description = rawTitle;
      }

      const isTrusted = TRUSTED_PUBLISHERS.test(publisher) || TRUSTED_PUBLISHERS.test(rawTitle);
      let finalTitle = publisher ? `[${publisher}] ${rawTitle}` : rawTitle;
      if (isTrusted) {
        finalTitle = `[★우선선택] ${finalTitle}`;
      }

      items.push({
        title: finalTitle,
        link: linkMatch[1].trim(),
        publishedAt: pubDateObj.toISOString(),
        pubDate: formatToMMDD(pubDateObj),
        description,
        isTrusted,
        publisher,
        source: 'google',
      });
    }

    // 최신순 + 신뢰 매체 우선 정렬
    items.sort((a, b) => {
      const timeDiff = new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      if (Math.abs(timeDiff) > 24 * 60 * 60 * 1000) return timeDiff;
      return (b.isTrusted ? 1 : 0) - (a.isTrusted ? 1 : 0);
    });

    return items;
  } catch (e) {
    console.error(`Google RSS Error (${query.slice(0, 30)}):`, e.message);
    return [];
  }
}

// 2-Track 수집 및 Layer 1 파이프라인 처리
async function processLayer1(stockName, cache) {
  if (!cache.stocks[stockName]) {
    cache.stocks[stockName] = {
      baseline: { entries: [] },
      output_pool: { entries: [] },
      stockProfile: {
        registeredAt: new Date().toISOString(),
        avgDailyArticleCount: 0.0,
        warmupComplete: false,
      },
    };
  }

  const stockData = cache.stocks[stockName];

  // 2-Track 쿼리 병렬 수집 (최근 14일 기준)
  const query_main = `${stockName} (실적 OR 계약 OR 신사업 OR 투자 OR 인수 OR 신제품)`;
  const query_risk = `${stockName} (소송 OR 리스크 OR 조사 OR 지배구조 OR 매각 OR 분쟁)`;

  let [mainNews, riskNews, naverNews] = await Promise.all([
    fetchGoogleNews(query_main, 14),
    fetchGoogleNews(query_risk, 14),
    fetchNaverNews(stockName, 14),
  ]);

  // 소형주 등 14일 내 뉴스가 극히 적은 경우(3건 미만)에만 30일로 확장 폴백
  if (mainNews.length + riskNews.length + naverNews.length < 3) {
    const fallbackNews = await fetchGoogleNews(stockName, 30);
    mainNews = [...mainNews, ...fallbackNews];
  }

  // Naver 기사를 먼저 배치해 동일 기사 중복 시 광고 없는 네이버 링크 우선 채택
  const combinedNews = [...naverNews, ...mainNews, ...riskNews];
  const seenNormalizedTitles = new Set(
    stockData.output_pool.entries.map(e => normalizeTitleForDedup(e.title))
  );

  // 오늘 세션의 최신 기사들을 output_pool에 병합 (description은 이번 실행용 메모리 유지)
  const liveDescMap = new Map();

  for (const item of combinedNews) {
    const hash = crypto.createHash('sha256').update(item.link).digest('hex');
    item.id = hash;
    const normTitle = normalizeTitleForDedup(item.title);

    if (item.description) liveDescMap.set(hash, item.description);

    if (stockData.output_pool.entries.some(e => e.id === hash)) continue;
    if (normTitle && seenNormalizedTitles.has(normTitle)) continue;
    if (normTitle) seenNormalizedTitles.add(normTitle);

    item.keywords = extractKeywords(item.title, stockName);
    item.stats = calculateScores(item, stockData);

    stockData.output_pool.entries.push(item);
    stockData.baseline.entries.push({
      date: formatToISODateKST(parseSafeDate(item.publishedAt)),
      keywords: item.keywords,
    });
  }

  // 기존 풀 기사도 오늘 시점 기준으로 점수 재계산 (시간 감쇠 반영)
  for (const entry of stockData.output_pool.entries) {
    entry.stats = calculateScores(entry, stockData);
    if (!entry.description && liveDescMap.has(entry.id)) {
      entry.description = liveDescMap.get(entry.id);
    }
  }

  stockData.output_pool.entries.sort((a, b) => (b.stats?.totalScore || 0) - (a.stats?.totalScore || 0));
  return stockData.output_pool.entries.slice(0, 15);
}

// ==========================================
// DeepSeek API 호출기
// ==========================================
async function callDeepSeek(prompt, isJson = false, retries = 3, useReasoner = false) {
  const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
  if (!DEEPSEEK_API_KEY) {
    throw new Error('DEEPSEEK_API_KEY is not set');
  }

  const callModel = async () => {
    const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + DEEPSEEK_API_KEY,
      },
      body: JSON.stringify({
        model: useReasoner ? 'deepseek-reasoner' : 'deepseek-chat',
        messages: [{ role: 'user', content: prompt }],
        ...(isJson && !useReasoner && { response_format: { type: 'json_object' } }),
      }),
      signal: AbortSignal.timeout(90000),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    if (!data.choices || !data.choices[0].message) throw new Error('No content');

    let content = data.choices[0].message.content;
    if (isJson) {
      content = content.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
      return JSON.parse(content);
    }
    return content;
  };

  let lastErrMsg = '';
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await callModel();
    } catch (e) {
      lastErrMsg = e.message;
      console.log(`DeepSeek Error on attempt ${attempt}: ${lastErrMsg}. Waiting 3s...`);
      await sleep(3000);
    }
  }

  return isJson ? { summary: '딥시크 요약 에러 (' + lastErrMsg + ')', topNewsIndex: [0, 1] } : '딥시크 요약 실패';
}

// ==========================================
// 섹션 3, 4 종목별 요약 (Layer 2 & Layer 3)
// ==========================================
async function summarizeStock(stockName, newsItems, maxNewsCount) {
  if (newsItems.length === 0) return { summary: '최신 뉴스가 없습니다.', news: [], industry: '분류 불가' };

  const prompt = `
  다음은 '${stockName}'에 대한 최신 뉴스 헤드라인들이야.
  
  [분석 및 작성 지침 (할루시네이션 엄격 방지)]
  1. 🤖 AI 전체 요약(summary) 작성 규칙:
     - 수집된 기사들의 산발적인 정보들을 종합하여, 전체 흐름이 한눈에 읽히는 **단 3~4개의 핵심 불릿 포인트(-)**로 완벽하게 압축하라.
     - 굵직한 '원인'과 '결과' 중심으로 서술하되, 기사에 없는 시장 반응이나 수치는 절대 지어내지 마라.
     - ⚠️ 필수: 모든 불릿 포인트마다 핵심 주체·수치·방향성 구절을 반드시 마크다운 굵게(**...**)로 강조하라. (강조 누락 금지!)
  
  2. 🚫 홍보 복제 기사 탈락 규칙 (필수):
     다음 유형은 '홍보 복제 기사'로 분류하여 즉시 탈락시켜라:
       ① 여러 매체가 동일 내용을 베낀 단순 MOU/협약 기사
       ② 실적 수치 없이 "사상 최대" 등 미사여구만 있는 홍보성 기사
       ③ 주가 등락 수치만 단순 나열하는 시황 기사
     '주가 펀더멘털에 직접 영향을 주는 사건' 위주로만 최종 ${maxNewsCount}개를 선별하라.

  3. 뉴스 기사 클러스터링 및 중복 제거: 중복 이슈를 철저히 배제하여 최대 ${maxNewsCount}개의 '유니크한 이슈 대표 기사'만 선정하라. ([★우선선택] 마커가 최우선)
  4. 산업 분류: 이 종목이 속한 시장(코스피 또는 코스닥)과 공식 산업분류명(예: 코스피 전기전자)을 'industry'에 기재해.
  5. ⚠️ 할루시네이션 방지: 제공된 뉴스 목록에 없는 구체적 수치, 기업 관계, 인과관계를 절대 상상해 추가하지 마라.
  6. 시각적 강조(Semantic Skeleton) 규칙:
     - 각 문장에서 핵심 뼈대(주체+수치+방향성 동사)에만 마크다운(**)을 적용하라.
     - 강조된 부분만 이어 읽어도 핵심 문맥이 통하도록 구절 단위로 강조하되, 한 덩어리는 2~25자 이내로 유지하라.
       * Good: **3분기 매출 100조 원 돌파**하며 **어닝 서프라이즈 기록**
  7. 어법 단순화: 경제/금융 전문 용어는 보존하되 단문 위주로 명료하게 서술하라.
  
  뉴스 목록:
  ${newsItems.map((n, i) => `[인덱스: ${i}] (${n.pubDate}) 제목: ${n.title}\n미리보기: ${n.description || n.title}`).join('\n\n')}
  
  [출력 형식 (반드시 JSON 객체로 응답, 모든 필드 필수 포함)]
  {
    "summary": "- **핵심 주체**가 **핵심 수치·사건**을 발표하며 **방향성 결과**를 기록\\n- **두 번째 핵심 이슈**로 **펀더멘털 영향**이 부각됨\\n- **세 번째 핵심 요인**에 따른 **향후 관전 포인트**가 주목됨",
    "industry": "코스피 전기전자",
    "selectedNews": [
      {
        "index": 0,
        "newTitle": "기사 내용을 드러내는 짧고 깔끔한 요약 제목 (⚠️ 원본 제목 앞의 [언론사] 태그를 반드시 유지하되, 영문이거나 4글자 이상이라면 반드시 [마켓인], [매일경] 등 '한글 3글자'로 축약하여 통일할 것. 제목 끝에 날짜 추가 절대 금지)",
        "articleSummary": "해당 개별 기사에 대한 요약 (제공된 제목 및 미리보기 내용 내에서만 팩트 기반으로 2~3문장 작성)"
      }
    ]
  }
  `;

  let result = await callDeepSeek(prompt, true);

  // Validation: 하이라이트 누락 시 1회 재시도
  if (result && result.summary && !result.summary.includes('**')) {
    console.log(`[Validation] ${stockName} 하이라이트 누락 감지. 재시도 중...`);
    const retryPrompt = prompt + '\n\n⚠️ 경고: 직전 응답에서 마크다운(**) 하이라이트가 누락되었습니다. 반드시 모든 불릿 문장에 **핵심 구절**을 포함해 JSON으로 다시 출력하세요.';
    result = await callDeepSeek(retryPrompt, true);
  }

  // Layer 3 출력 렌더러 - 뱃지 판별 로직
  const categorizeNews = (stats, title) => {
    let isSudden = false;
    let isMostViewed = false;

    if (stats) {
      if (stats.anomalyScore >= 30) isSudden = true;
      else if (stats.clusterScore >= 20) isMostViewed = true;
    }

    if (!isSudden && /단독|최초|돌연|갑자기|급등|급락|신규|깜짝|속보|최고|최저|경고|상한가|하한가|돌파|폭등|폭락|수주|계약|흑자/.test(title)) {
      isSudden = true;
    }

    if (!isSudden && !isMostViewed) {
      let localMatchCount = 0;
      const words = extractKeywords(title, stockName);
      for (const n of newsItems) {
        if (n.title === title) continue;
        if (words.filter(w => n.title.includes(w)).length >= 2) localMatchCount++;
      }
      if (localMatchCount >= 2) isMostViewed = true;
    }

    if (isSudden) return 'sudden';
    if (isMostViewed) return 'most_viewed';
    return 'normal';
  };

  const selectedNews = (result.selectedNews || []).map(item => {
    const newsItem = newsItems[item.index];
    if (!newsItem) return null;

    let cleanTitle = item.newTitle
      ? item.newTitle.replace(/\[★우선선택\]\s*/g, '')
      : newsItem.title.replace(/\[★우선선택\]\s*/g, '');

    cleanTitle = cleanTitle.replace(/^\d+\.\s*/, '');

    // 언론사 이름 3글자 정규화
    cleanTitle = cleanTitle.replace(/^\[([^\]]+)\]/, (match, p1) => {
      let pub = p1.trim();
      if (pub.toLowerCase().includes('market in') || pub.toLowerCase() === 'mar') pub = '마켓인';
      else if (pub.toLowerCase().includes('news1') || pub.toLowerCase() === 'new') pub = '뉴스1';
      else if (pub.toLowerCase().includes('sr타')) pub = 'SR타';
      else if (pub.toLowerCase().includes('zdnet')) pub = '지디넷';
      return '[' + pub.substring(0, 3) + ']';
    });

    if (newsItem.pubDate && !cleanTitle.includes(newsItem.pubDate)) {
      cleanTitle += ` (${newsItem.pubDate})`;
    }

    const determinedCategory = categorizeNews(newsItem.stats, cleanTitle);

    // latest_report.json 경량화를 위해 UI에서 사용하지 않는 raw description/keywords 제외
    return {
      title: cleanTitle,
      link: newsItem.link,
      pubDate: newsItem.pubDate,
      publishedAt: newsItem.publishedAt,
      publisher: newsItem.publisher,
      isTrusted: newsItem.isTrusted,
      category: determinedCategory,
      articleSummary: item.articleSummary || '',
      stats: newsItem.stats,
    };
  }).filter(Boolean);

  return {
    summary: result.summary || '요약 생성 실패',
    industry: result.industry || '분류 불가',
    news: selectedNews,
  };
}

// Yahoo Finance RSS를 통한 최신 미국장 뉴스 수집 (병렬 + 티커별 균등 샘플링)
async function fetchYahooRSSNews(tickers) {
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const perTicker = await runWithConcurrency(tickers, 6, async (ticker) => {
    const tickerItems = [];
    try {
      const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${ticker}`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return [];
      const text = await response.text();

      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(text)) !== null) {
        const itemContent = match[1];
        const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/);
        const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/);
        const pubDateMatch = itemContent.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
        const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/);

        if (!titleMatch || !linkMatch || !pubDateMatch) continue;

        const pubDate = new Date(pubDateMatch[1]);
        if (isNaN(pubDate.getTime()) || pubDate < threeDaysAgo) continue;

        const title = cleanHtmlText(titleMatch[1]);
        const description = descMatch ? cleanHtmlText(descMatch[1]).substring(0, 350) : '';
        if (!description || description.length < 20) continue;

        tickerItems.push({
          ticker,
          title,
          link: linkMatch[1].trim(),
          publishedAt: pubDate.toISOString(),
          pubDate: formatToMMDD(pubDate),
          description,
        });
      }
    } catch (e) {
      console.error(`Yahoo RSS Error (${ticker}):`, e.message);
    }
    return tickerItems.slice(0, 3);
  }, 100);

  // 라운드 로빈으로 모든 섹터 티커의 뉴스를 고르게 섞어 앞부분 쏠림 방지
  const balanced = [];
  const seenLinks = new Set();
  for (let round = 0; round < 3; round++) {
    for (const list of perTicker) {
      const item = list[round];
      if (!item || seenLinks.has(item.link)) continue;
      seenLinks.add(item.link);
      balanced.push(item);
    }
  }
  return balanced;
}

// Yahoo Finance API 실시간 지수 수집
async function fetchYahooFinance(ticker) {
  try {
    const encodedTicker = encodeURIComponent(ticker);
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodedTicker}?interval=1d&range=10d`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const result = data.chart?.result?.[0];
    if (!result) return null;
    const closes = result.indicators.quote[0].close;

    const validCloses = closes.filter(c => c !== null);
    if (validCloses.length < 2) return null;

    const historyData = validCloses.slice(-22);
    const last5 = validCloses.slice(-5);

    const current = last5[last5.length - 1];
    const prev1d = last5[last5.length - 2] || current;
    const prev5d = last5[0] || current;

    const percent1d = ((current - prev1d) / prev1d) * 100;
    const percent5d = ((current - prev5d) / prev5d) * 100;

    const valueStr = ticker === 'KRW=X' ? current.toFixed(1) : current.toFixed(2);

    return {
      value: valueStr,
      percent1d: percent1d.toFixed(2),
      percent5d: percent5d.toFixed(2),
      history: historyData,
      timestamp: result.meta.regularMarketTime * 1000,
    };
  } catch (e) {
    console.error(`Yahoo Finance 에러 (${ticker}):`, e.message);
    return null;
  }
}

// ==========================================
// 메인 파이프라인
// ==========================================
async function main() {
  const startTime = Date.now();
  try {
    console.log(`🚀 Daily News Batch Started... (Major: ${MAJOR_STOCKS.length}, Interest: ${INTEREST_STOCKS.length})`);

    const cache = loadCache();
    const activeNames = [...MAJOR_STOCKS, ...INTEREST_STOCKS, ...ARCHIVED_STOCKS].map(s => s.name);
    housekeeping(cache, activeNames);

    const majorNames = MAJOR_STOCKS.map(s => s.name);
    const krxCodes = await fetchAllKRXCodes();

    console.log('Generating Section 1: Macro Summary & Indices...');
    const [
      macroNewsInitial,
      dowJones,
      sp500,
      nasdaq,
      sox,
      kospi,
      kosdaq,
      exchangeRate,
      wti,
    ] = await Promise.all([
      fetchGoogleNews('미국 증시 마감 OR 글로벌 경제', 7),
      fetchYahooFinance('^DJI'),
      fetchYahooFinance('^GSPC'),
      fetchYahooFinance('^IXIC'),
      fetchYahooFinance('^SOX'),
      fetchYahooFinance('^KS11'),
      fetchYahooFinance('^KQ11'),
      fetchYahooFinance('KRW=X'),
      fetchYahooFinance('CL=F'),
    ]);

    let macroNews = macroNewsInitial;
    if (macroNews.length < 3) {
      const extraMacro = await fetchGoogleNews('뉴욕증시 OR 미국 증시 OR 코스피', 7);
      macroNews = [...macroNews, ...extraMacro];
    }
    if (macroNews.length === 0) {
      macroNews = await fetchGoogleNews('미국 증시 마감 OR 글로벌 경제', 0);
    }

    const indexSnapshot = [
      dowJones && `다우존스 ${dowJones.value} (${dowJones.percent1d}%)`,
      sp500 && `S&P500 ${sp500.value} (${sp500.percent1d}%)`,
      nasdaq && `나스닥 ${nasdaq.value} (${nasdaq.percent1d}%)`,
      sox && `필라델피아반도체 ${sox.value} (${sox.percent1d}%)`,
      kospi && `코스피 ${kospi.value} (${kospi.percent1d}%)`,
      kosdaq && `코스닥 ${kosdaq.value} (${kosdaq.percent1d}%)`,
      exchangeRate && `원/달러 환율 ${exchangeRate.value} (${exchangeRate.percent1d}%)`,
      wti && `WTI 유가 ${wti.value} (${wti.percent1d}%)`,
    ].filter(Boolean).join(', ');

    const macroPrompt = `
    당신은 객관적이고 팩트에 기반한 시황 분석가입니다.
    수집된 국내외 주요 언론사들의 시황 분석 기사들을 종합하여, 오늘 글로벌 거시 경제와 증시 전반의 흐름을 요약하십시오.
    
    [작성 지침 및 할루시네이션 방지 규칙]
    1. "최근 글로벌 증시는..." 같은 뻔하고 영양가 없는 서론은 절대 사용하지 마라.
    2. 단순 사실이나 지표를 앵무새처럼 나열하지 말고, 의미 있는 정보만 요약하라.
    3. Market Direction: 제공된 기사들에서 공통적으로 시사하는 방향성(상승/하락/보합/섹터차별화 등)을 도출하라. 기사에 명시되지 않은 임의 예측·과장·창작은 엄격히 금지한다.
    4. 어머님이 모바일에서 읽기 편하도록, 한 가지 주제나 흐름이 끝날 때마다 반드시 줄바꿈(\\n\\n)을 두 번씩 넣어서 3~4개의 굵직한 문단으로 구성하라.
    5. ⚠️ 할루시네이션 철저 배제: 제공된 뉴스 데이터와 실제 지표에 입각해서만 서술하라.
    6. 어법 단순화(명확성): 경제/금융 전문 용어는 보존하되, 문장의 길이를 짧게 끊어 쓰는 '단문' 위주로 서술하라.
    
    [⭐특수 기능 지시사항 (가장 중요)⭐]
    생성한 요약 텍스트 안에서 가장 핵심이 되는 중요한 단어나 어구(키워드) 3~5개를 선정해.
    각 키워드에 대해, 그 배경이 된 원본 뉴스의 '한국어 요약본(2문장 내외)'과 해당 뉴스의 인덱스 번호(newsIndex)를 매핑해서 JSON 형식으로 출력해.
    ⚠️ 주의: "word" 필드의 값은 반드시 "summaryText" 문장 안에 존재하는 정확히 일치하는 부분 문자열이어야 한다.
    
    [주요 지수 현황]
    ${indexSnapshot}

    [뉴스 데이터]
    ${macroNews.slice(0, 25).map((n, i) => `[인덱스: ${i}] (${n.pubDate}) 제목: ${n.title}\n미리보기: ${n.description}`).join('\n\n')}
    
    [출력 형식 (반드시 JSON)]
    {
      "summaryText": "위 지침에 따라 3~4개 문단(\\n\\n 포함)으로 작성된 거시 경제 요약 및 명확한 방향성 결론",
      "keywords": [
        {
          "word": "summaryText 안에 실제로 존재하는 정확히 일치하는 단어/어구",
          "newsSummary": "해당 단어의 배경이 된 뉴스의 구체적인 한국어 요약",
          "newsIndex": 0
        }
      ]
    }
    `;
    const macroSummary = await callDeepSeek(macroPrompt, true, 3, true);

    if (macroSummary.keywords) {
      macroSummary.keywords.forEach(kw => {
        if (typeof kw.newsIndex === 'number' && macroNews[kw.newsIndex]) {
          kw.originalLink = macroNews[kw.newsIndex].link;
        }
      });
    }

    console.log('Generating Section 2: Sector Summary & News...');
    const usPeerTickers = {
      NVDA: '엔비디아(AI반도체)', TSM: 'TSMC(파운드리)', AMD: 'AMD(반도체)', INTC: '인텔(반도체)', ASML: 'ASML(반도체장비)', AMAT: 'AMAT(반도체장비)', QCOM: '퀄컴(팹리스)', MU: '마이크론(메모리)', AVGO: '브로드컴(네트워크반도체)',
      AAPL: '애플(IT기기)', MSFT: '마이크로소프트(SW)', GOOGL: '알파벳(플랫폼)', META: '메타(SNS)', AMZN: '아마존(상거래)', NFLX: '넷플릭스(미디어)',
      TSLA: '테슬라(전기차)', TM: '도요타(완성차)',
      LLY: '일라이릴리(비만치료제)', JNJ: '존슨앤존슨(제약)', NVO: '노보노디스크(바이오)', UNH: '유나이티드헬스(의료)',
      JPM: 'JP모건(은행)', BAC: '뱅크오브아메리카(은행)', V: '비자(결제)', GS: '골드만삭스(투자은행)',
      XOM: '엑손모빌(정유)', CVX: '쉐브론(에너지)', LIN: '린데(화학가스)', ALB: '알버말(리튬)', FCX: '프리포트-맥모란(구리)', DOW: '다우(화학)',
      WMT: '월마트(유통)', KO: '코카콜라(식음료)', PG: 'P&G(필수소비재)',
      LMT: '록히드마틴(방산)', CAT: '캐터필러(기계장비)',
    };

    const peerData = {};
    const entries = Object.entries(usPeerTickers);
    for (let i = 0; i < entries.length; i += 10) {
      const chunk = entries.slice(i, i + 10);
      await Promise.all(chunk.map(async ([ticker, name]) => {
        const d = await fetchYahooFinance(ticker);
        if (d) {
          const isPos = parseFloat(d.percent1d) >= 0;
          peerData[name] = {
            name,
            market: ticker.includes('.') ? '기타' : (ticker === 'TSM' ? 'NYSE' : 'NASDAQ'),
            price: d.value,
            change: (isPos ? '+' : '') + d.percent1d + '%',
          };
        }
      }));
      await sleep(150);
    }

    const peerChangeLine = Object.values(peerData).map(p => `${p.name} ${p.change}`).join(', ');

    console.log('Fetching Yahoo Finance RSS News for US Peers (balanced)...');
    const rawYahooNews = await fetchYahooRSSNews(Object.keys(usPeerTickers));

    const sectorPrompt = `
    너는 팩트 기반의 글로벌 투자 전략가야.
    현재 나의 주요 투자 종목은 [${majorNames.join(', ')}] 이야.
    아래 **미국 GICS 11대 주요 섹터(정보기술, 임의소비재, 산업재, 커뮤니케이션 서비스, 헬스케어, 소재, 금융, 에너지, 유틸리티, 필수소비재, 부동산)** 중에서 총 4개의 섹터를 선정하여 분석하라.
    
    [섹터 선정 기준]
    - 고정 섹터 3개: 나의 주요 종목([${majorNames.join(', ')}])들의 사업 영역과 가장 직결되는 핵심 섹터 3개를 선정하라.
    - 핫이슈 섹터 1개: 위 3개를 제외한 나머지 섹터 중 간밤 미국 시장에서 가장 유의미한 움직임이나 큰 뉴스가 있었던 섹터 1개를 추가하라.

    [분석 지침 및 할루시네이션 방지 규칙]
    1. 섹터 선정: 반드시 위 11대 GICS 섹터명 목록에서만 총 4개를 토씨 하나 바꾸지 말고 그대로 사용하라.
    2. overnightTrend: 아래 [미국장 뉴스]와 실제 등락률을 중심으로 3~4문장 요약. (기사에 없는 수치 창작 금지)
    3. historicalImpact: 이 미국 섹터의 간밤 흐름이 나의 한국 주요 종목에 오늘 어떤 영향을 미칠지 논리적 상관관계 위주로 2~3문장 서술. (근거 없는 퍼센트 창작 금지)
    4. outlook: 오늘 한국 시장 개장 시 해당 섹터에 대한 시장의 지배적 의견 2~3문장 요약.
    5. keywords: 핵심 명사 키워드 3~5개 (반드시 작성한 문장 안에 정확히 존재하는 짧은 단어).
    6. usPeers: 해당 섹터에 속하는 미국 대장주를 아래 [미국장 대장주 목록]에서 원문 문자열 그대로(괄호 포함, 예: "엔비디아(AI반도체)") 선택하라.

    [미국장 대장주 목록 및 간밤 등락률]
    ${peerChangeLine}

    [미국장 뉴스 (섹터 균등 샘플링)]
    ${rawYahooNews.map(n => `[${n.ticker}] ${n.title}\n미리보기: ${n.description}`).join('\n\n').substring(0, 14000)}

    [출력 형식 - 반드시 JSON 객체로 응답]
    {
      "sectors": [
        {
          "weather": "☀️ 맑음 OR ⛅ 구름 OR 🌧️ 흐림 OR ⛈️ 폭풍",
          "sectorName": "정보기술",
          "usPeers": ["엔비디아(AI반도체)", "AMD(반도체)", "TSMC(파운드리)"],
          "overnightTrend": "간밤 동향 3~4문장 (실제 등락률 포함)...",
          "historicalImpact": "한국 주요 종목에 미치는 영향 2~3문장...",
          "outlook": "오늘 전망 2~3문장...",
          "keywords": ["엔비디아", "반도체", "AI"]
        }
      ]
    }
    `;
    const sectorSummary = await callDeepSeek(sectorPrompt, true);

    console.log('Generating Section 2: Translated Top 3 News per Sector...');
    const translatePrompt = `
    다음은 수집된 미국 주요 종목의 최신 영문 뉴스 목록이야.
    앞서 분석한 4개의 핵심 섹터는 다음과 같아: [ ${(sectorSummary.sectors || []).map(s => `"${s.sectorName}"`).join(', ')} ].

    [지시사항 및 할루시네이션 방지 규칙]
    1. 앞서 분석한 4개의 핵심 섹터 각각에 대해, 아래 [뉴스 목록]에서 가장 중요하고 임팩트 있는 기사를 딱 3개씩 선별하라. (총 12개)
    2. ⚠️ 종목 다양성 규칙: 한 섹터 내 3개 기사는 한 기업에 쏠리지 않도록 최대 2개까지만 허용하며, 가급적 서로 다른 기업이나 이슈로 구성하라.
    3. 선별된 12개 기사의 '제목(title)'과 '핵심 요약(articleSummary)'을 자연스러운 한국어로 번역·요약하라.
    4. ⚠️ 할루시네이션 방지: 제공된 미리보기(description) 내용만으로 요약하고 없는 내용을 지어내지 마라.
    5. ⚠️ 섹터명 맵핑 규칙: JSON의 'sectorName'은 위 4개 섹터명 중 하나와 100% 동일한 문자열로 적어라.

    [뉴스 목록]
    ${rawYahooNews.slice(0, 70).map((n, i) => `[인덱스: ${i}] ${n.ticker}: ${n.title}\n미리보기: ${n.description}`).join('\n\n')}

    [출력 형식 - 반드시 JSON 객체로 응답]
    {
      "news": [
        {
          "index": 0,
          "title": "한국어로 번역된 간결한 기사 제목",
          "articleSummary": "제공된 미리보기 기반 한국어 핵심 요약 (2~3문장)",
          "sectorName": "위 4개의 섹터명 중 하나와 정확히 일치하는 문자열"
        }
      ]
    }
    `;
    const translatedNewsResult = await callDeepSeek(translatePrompt, true);

    const EN_STOP = new Set(['with', 'from', 'that', 'this', 'have', 'will', 'after', 'over', 'into', 'about', 'stock', 'stocks', 'shares', 'says', 'amid', 'more', 'than']);
    const finalSectorNews = (translatedNewsResult.news || []).map(item => {
      const rawNews = rawYahooNews[item.index];
      if (!rawNews) return null;

      // 영문 원제 기준으로 클러스터링 매칭 (기존 한국어↔영어 비교 버그 수정)
      const enWords = rawNews.title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 4 && !EN_STOP.has(w));
      let matchCount = 0;
      for (const n of rawYahooNews) {
        if (n.link === rawNews.link) continue;
        const lower = n.title.toLowerCase();
        if (enWords.filter(w => lower.includes(w)).length >= 2) matchCount++;
      }

      let determinedCategory = 'normal';
      if (/단독|최초|돌연|갑자기|급등|급락|신규|깜짝|속보|최고|최저|폭등|폭락|경고/.test(item.title) || /\b(plunge|surge|soar|tumble|slump|record|warning|probe|antitrust)\b/i.test(rawNews.title)) {
        determinedCategory = 'sudden';
      } else if (matchCount >= 2) {
        determinedCategory = 'most_viewed';
      }

      return {
        title: `${item.title} (${rawNews.pubDate})`,
        link: rawNews.link,
        pubDate: rawNews.pubDate,
        publishedAt: rawNews.publishedAt,
        category: determinedCategory,
        articleSummary: item.articleSummary,
        isForeign: true,
        sectorName: item.sectorName,
      };
    }).filter(Boolean);

    if (sectorSummary.sectors) {
      for (const sector of sectorSummary.sectors) {
        sector.peers = (sector.usPeers || []).map(p => peerData[p]).filter(Boolean);
        sector.news = finalSectorNews.filter(n => n.sectorName === sector.sectorName).slice(0, 3);
      }
    }

    // 섹션 3: 주요 종목 (병렬 처리: 동시성 4)
    console.log(`Processing Section 3: Major Stocks (${MAJOR_STOCKS.length})...`);
    const majorResults = await runWithConcurrency(MAJOR_STOCKS, 4, async (stock) => {
      const top15News = await processLayer1(stock.name, cache);
      const code = krxCodes[stock.name] || krxCodes[stock.name + '우'] || null;
      const [aiResult, pollingData] = await Promise.all([
        summarizeStock(stock.name, top15News, 5),
        code ? fetchNaverPollingData(code) : Promise.resolve({ volume: 0, marketCap: 0 }),
      ]);

      return {
        ...stock,
        summary: aiResult.summary,
        industry: aiResult.industry,
        news: aiResult.news,
        volume: pollingData.volume,
        marketCap: pollingData.marketCap,
      };
    }, 200);

    // 거래량 + 시가총액 복합 점수 정렬 (장전 거래량 0일 시 시총 단독 폴백)
    const maxVol = Math.max(...majorResults.map(s => s.volume || 0), 0);
    const maxCap = Math.max(...majorResults.map(s => s.marketCap || 0), 0);

    majorResults.forEach(s => {
      const normVol = maxVol > 0 ? (s.volume / maxVol) * 100 : 0;
      const normCap = maxCap > 0 ? (s.marketCap / maxCap) * 100 : 0;
      s.combinedScore = maxVol > 0
        ? Number(((normVol * 0.5) + (normCap * 0.5)).toFixed(4))
        : Number(normCap.toFixed(4));
    });
    majorResults.sort((a, b) => b.combinedScore - a.combinedScore);

    // 섹션 4: 관심 종목 (병렬 처리: 동시성 4)
    console.log(`Processing Section 4: Interest Stocks (${INTEREST_STOCKS.length})...`);
    const interestResults = await runWithConcurrency(INTEREST_STOCKS, 4, async (stock) => {
      const top15News = await processLayer1(stock.name, cache);
      const aiResult = await summarizeStock(stock.name, top15News, 5);
      return {
        ...stock,
        summary: aiResult.summary,
        industry: aiResult.industry,
        news: aiResult.news,
      };
    }, 200);

    const report = {
      date: new Date().toISOString(),
      section1: {
        dowJones,
        sp500,
        nasdaq,
        sox,
        kospi,
        kosdaq,
        exchangeRate,
        wti,
        summary: macroSummary,
      },
      section2: {
        summary: sectorSummary,
        news: finalSectorNews,
      },
      section3_major: majorResults,
      section4_interest: interestResults,
      section5_watchlist: [],
    };

    // 경량 캐시 저장 (news_cache.json) + 최종 리포트 저장 (latest_report.json)
    saveCache(cache);
    const outPath = path.join(process.cwd(), 'src', 'data', 'latest_report.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf-8');

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`✅ Daily News Batch Completed in ${elapsedSec}s! (Naver collected: ${naverSuccessCount})`);
  } catch (err) {
    console.error('FATAL ERROR:', err);
    process.exit(1);
  }
}

main();
