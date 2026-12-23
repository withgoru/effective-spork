/** 영수증에서 읽은 글자 → 승차권 값의 일부. 순수 함수다. 확실하지 않은 항목은 넣지 않는다. */
import { trainTypes } from '../survey/ticket';

export type Receipt = {
  /** 'YYYY-MM-DD' */
  date?: string;
  /** 'HH:mm' */
  departTime?: string;
  arriveTime?: string;
  from?: string;
  to?: string;
  trainType?: string;
  trainNumber?: string;
};

// 긴 이름부터 찾는다(예: 신경주를 경주보다 먼저, 서대전을 대전보다 먼저).
const stations = ('서울 용산 영등포 청량리 상봉 왕십리 수서 동탄 평택지제 광명 수원 행신 천안아산 천안 오송 조치원 대전 서대전 김천구미 김천 구미 서대구 동대구 대구 경산 밀양 구포 부산 부전 ' +
  '경주 신경주 포항 울산 태화강 창원중앙 창원 마산 진영 진주 계룡 논산 익산 김제 정읍 광주송정 나주 목포 전주 남원 곡성 구례구 순천 여천 여수EXPO ' +
  '양평 서원주 원주 만종 횡성 둔내 평창 진부 강릉 정동진 묵호 동해 삼척 제천 단양 풍기 영주 안동 의성 영천 충주 판교 부발 가남 감곡장호원 앙성온천 살미 수안보온천 연풍 문경 ' +
  '홍성 예산 온양온천 신창 광천 대천 웅천 서천 장항 군산 영덕 울진').split(' ').sort((a, b) => b.length - a.length);

// OCR은 글자 사이에 빈칸을 자주 넣으므로 지운다. 숫자와 숫자 사이는 남긴다(날짜·시각·번호가 붙지 않게).
const squash = (s: string) => s.replace(/(?<![\d\s])\s+|\s+(?![\d\s])/g, '').trim();
// 이용일·출발 시각이 아닌 줄
const notRide = /발행|발급|결제|구매|승인|예약|환불|변경일/;
const pad = (n: number) => String(n).padStart(2, '0');

function findDate(lines: string[]): string | undefined {
  const found: { date: string; labelled: boolean }[] = [];
  lines.forEach((line) => {
    if (notRide.test(line)) return;
    for (const m of line.matchAll(/(20\d\d)(?:년|[.\-/])(\d{1,2})(?:월|[.\-/])(\d{1,2})(?!\d)/g)) {
      const [y, mo, d] = [+m[1], +m[2], +m[3]];
      const real = new Date(Date.UTC(y, mo - 1, d));
      if (real.getUTCMonth() === mo - 1 && real.getUTCDate() === d) found.push({ date: `${y}-${pad(mo)}-${pad(d)}`, labelled: /이용일|승차일|출발일|탑승일/.test(line) });
    }
  });
  const best = found.some((f) => f.labelled) ? found.filter((f) => f.labelled) : found;
  // 서로 다른 날짜가 남으면 어느 것이 이용일인지 모른다
  return new Set(best.map((f) => f.date)).size === 1 ? best[0].date : undefined;
}

/**
 * 출발·도착 시각이 한 줄에 함께 있을 때만 쓴다. 화면 캡처 위쪽의 시계처럼
 * 혼자 있는 시각은 어느 것인지 알 수 없다. 그런 줄이 서로 다르면 고르지 않는다.
 */
function findTimes(lines: string[]): [string?, string?] {
  const pairs = lines
    .filter((l) => !notRide.test(l))
    .map((l) => [...l.matchAll(/(?<![\d:])([01]?\d|2[0-3])[:;：]([0-5]\d)(?![\d:])/g)].map((m) => `${pad(+m[1])}:${m[2]}`))
    .filter((times) => times.length === 2);
  const [first] = pairs;
  return first && pairs.every((p) => p[0] === first[0] && p[1] === first[1]) ? [first[0], first[1]] : [];
}

/** 한 줄에서 역 이름을 왼쪽부터 */
function stationsIn(line: string): string[] {
  const hits: { at: number; name: string }[] = [];
  let rest = line;
  for (const name of stations) {
    for (let at = rest.indexOf(name); at >= 0; at = rest.indexOf(name)) {
      hits.push({ at, name });
      rest = rest.slice(0, at) + ' '.repeat(name.length) + rest.slice(at + name.length);
    }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.name);
}

function findRoute(lines: string[]): { from?: string; to?: string } {
  const labelled = (label: string) => {
    // '출발 서울', '출발역: 서울'. '출발시각'·'출발일' 줄에는 역이 없다.
    for (const line of lines) {
      const at = line.indexOf(label);
      if (at < 0) continue;
      const after = line.slice(at + label.length).replace(/^역?[:：]?/, '');
      const name = stations.find((s) => after.startsWith(s));
      if (name) return name;
    }
  };
  const pairs = lines.filter((l) => !notRide.test(l)).map(stationsIn).filter((s) => s.length === 2 && s[0] !== s[1]);
  if (pairs.length && pairs.every((p) => p[0] === pairs[0][0] && p[1] === pairs[0][1])) return { from: pairs[0][0], to: pairs[0][1] };
  return { from: labelled('출발'), to: labelled('도착') };
}

function findTrain(lines: string[]): { trainType?: string; trainNumber?: string } {
  // OCR이 KTX의 글자를 자주 틀린다(K7X, KIX 등)
  const text = lines.join('\n')
    .toUpperCase().replace(/[KＫ][T7I1L|][XＸ×]/g, 'KTX').replace(/[I1L|]TX/g, 'ITX');
  const known: [RegExp, number][] = [
    [/KTX[-–—]?산[천첨]/, 1],
    [/KTX[-–—]?이[음읍]/, 2],
    [/KTX[-–—]?청[룡통]/, 3],
    [/ITX[-–—]?새마을/, 4],
    [/ITX[-–—]?마음/, 6],
    [/KTX/, 0],
    [/새마을/, 5]
  ];
  const type = known.find(([re]) => re.test(text));
  // 번호는 '열차번호' 표시 뒤(글자 사이가 벌어질 수 있다), 없으면 열차 종류 바로 뒤
  const number =
    /열차번호[:：]?(?:제)?(\d(?: ?\d){0,3})(?![\d:.\-/년월석호])/.exec(text)?.[1].replace(/ /g, '') ??
    (type && new RegExp(`(?:${type[0].source})(?:[-–—])?(?:제|열차)?#?(\\d{1,4})(?![\\d:.\\-/년월석호])`).exec(text)?.[1]);
  return { trainType: type && trainTypes[type[1]], trainNumber: number };
}

export function parseReceipt(text: string): Receipt {
  const lines = text.normalize('NFC').split('\n').map(squash).filter(Boolean);
  const [departTime, arriveTime] = findTimes(lines);
  const result: Receipt = { date: findDate(lines), departTime, arriveTime, ...findRoute(lines), ...findTrain(lines) };
  return Object.fromEntries(Object.entries(result).filter(([, v]) => v)) as Receipt;
}
