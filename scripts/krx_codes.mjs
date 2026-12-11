import * as cheerio from 'cheerio';
import iconv from 'iconv-lite';

// KRX 접속 장애(해외 Runner 차단 등) 시에도 정렬이 유지되도록 주요/관심 종목 정적 백업 코드표
const FALLBACK_KRX_CODES = {
  '삼성전자': '005930',
  'SK하이닉스': '000660',
  '현대차': '005380',
  '현대자동차': '005380',
  '기아': '000270',
  '현대모비스': '012330',
  '현대글로비스': '086280',
  '현대건설': '000720',
  '현대제철': '004020',
  '현대로템': '064350',
  '현대오토에버': '307950',
  'LG전자': '066570',
  'LG화학': '051910',
  '삼성SDI': '006400',
  '삼성에스디에스': '018260',
  '삼성E&A': '028050',
  'SK스퀘어': '402340',
  'SK이노베이션': '096770',
  'SKC': '011790',
  'HD현대일렉트릭': '267260',
  '효성중공업': '298040',
  '두산에너빌리티': '034020',
  '두산로보틱스': '454910',
  '두산퓨얼셀': '336260',
  '한미반도체': '042700',
  '알테오젠': '196170',
  '에코프로': '086520',
  '에코프로비엠': '247540',
  '포스코퓨처엠': '003670',
  '롯데케미칼': '011170',
  '아모레퍼시픽': '090430',
  '한국콜마': '161890',
  'GS건설': '006360',
  '대우건설': '047040',
  'HL만도': '204320',
  'NHN': '181710',
  'LS전선': '006260',
  '가온전선': '000500',
  '대원전선': '006340',
  'KBI메탈': '024840',
  '클로봇': '466100',
  '씨메스': '475400',
  '씨메스로보틱스': '475400',
  '유일로보틱스': '388720',
  '로보스타': '090360',
  '에브리봇': '270660',
  '주성엔지니어링': '036930',
  '원익IPS': '240810',
  '원익홀딩스': '030530',
  'SFA반도체': '036540',
  '심텍': '222800',
  '코리아써키트': '007810',
  '삼화콘덴서': '001820',
  '삼화콘덴서공업': '001820',
  '예스티': '122640',
  '오킨스전자': '080580',
  '덕산하이메탈': '077360',
  '덕산네오룩스': '213420',
  '인텍플러스': '064290',
  '코세스': '089890',
  '싸이맥스': '160980',
  '샘씨엔에스': '252990',
  '아모텍': '052710',
  '대주전자재료': '078600',
  '비에이치아이': '083650',
  '카페24': '042000',
  '셀바스AI': '108860',
  '솔트룩스': '304100',
  '범한퓨얼셀': '382900',
  '애경케미칼': '161000',
  '한전산업': '130660',
  'PS일렉트로닉스': '332570',
  '자람테크놀로지': '389020',
};

// 공식 법인명과 통칭이 다른 종목 별칭 매핑
const NAME_ALIASES = {
  '현대차': '현대자동차',
  '삼화콘덴서': '삼화콘덴서공업',
  '씨메스': '씨메스로보틱스',
  'LS전선': 'LS',
};

export async function fetchAllKRXCodes() {
  const url = 'https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13';
  const stocks = { ...FALLBACK_KRX_CODES };

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const buffer = await res.arrayBuffer();
    const html = iconv.decode(Buffer.from(buffer), 'EUC-KR');
    const $ = cheerio.load(html);

    let liveCount = 0;
    $('table tbody tr').each((i, el) => {
      const name = $(el).find('td').eq(0).text().trim();
      const code = $(el).find('td').eq(2).text().trim();
      if (name && /^\d{6}$/.test(code)) {
        stocks[name] = code;
        liveCount++;
      }
    });

    // 별칭 동기화
    for (const [alias, official] of Object.entries(NAME_ALIASES)) {
      if (stocks[official]) {
        stocks[alias] = stocks[official];
      }
    }

    // 명시적 보정 (KRX 리스트에서 누락/표기 상이한 상장사)
    stocks['LS전선'] = '006260';
    stocks['PS일렉트로닉스'] = '332570';

    if (liveCount === 0) {
      console.warn('KRX live table returned 0 rows; using fallback KRX code map.');
    }
    return stocks;
  } catch (e) {
    console.warn('KRX code fetch failed; using fallback KRX code map:', e.message);
    return stocks;
  }
}
