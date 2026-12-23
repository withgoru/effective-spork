import { stages, scale, NA } from '$lib/data.js';
// 모두 가짜 예시 데이터. 고정된 난수라 열 때마다 같다.
export const terms = ['제8기', '제7기'];
export const statuses = ['제출', '확정', '불인정'];
export const routes = ['강릉선', '경부선', '호남선', '전라선', '중앙선'];
export const items = stages.flatMap((s) => s.items.map((label, i) => ({ key: `${s.id}-${i}`, stage: s.name, label })));
export const rating = (v) => (v === 0 ? NA : scale[v - 1]);

const legs = { 강릉선: ['KTX-이음 901', '강릉 → 청량리'], 경부선: ['KTX 100', '서울 → 부산'], 호남선: ['KTX-산천 500', '용산 → 목포'], 전라선: ['KTX 700', '용산 → 여수EXPO'], 중앙선: ['KTX-이음 700', '청량리 → 안동'] };
let seed = 7;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pickFrom = (list) => list[Math.floor(rand() * list.length)];
const pad = (n) => String(n).padStart(2, '0');

function make(term, count, months) {
  return Array.from({ length: count }, (_, n) => {
    const route = pickFrom(routes);
    const month = months[Math.floor(rand() * months.length)];
    const day = 1 + Math.floor(rand() * 20);
    const bias = route === '호남선' ? 0.1 : 0;
    const ratings = Object.fromEntries(items.map(({ key }) => {
      const r = rand() - bias;
      return [key, rand() < 0.03 ? 0 : r < 0.04 ? 1 : r < 0.12 ? 2 : r < 0.3 ? 3 : r < 0.68 ? 4 : 5];
    }));
    const status = term === '제7기' ? (rand() < 0.9 ? '확정' : '불인정') : pickFrom(['제출', '확정', '확정', '확정', '제출', '불인정']);
    const flags = rand() < 0.08 ? ['기한 초과'] : rand() < 0.05 ? ['영수증 없음'] : [];
    return {
      id: `${term}-${n}`, term, who: `평가자 ${1 + Math.floor(rand() * 12)}`, date: `2026-${pad(month)}-${pad(day)}`,
      route, train: legs[route][0], leg: legs[route][1], status, flags, arrived: `${pad(month)}-${pad(day + 1)} ${pad(8 + Math.floor(rand() * 12))}:${pad(Math.floor(rand() * 60))}`,
      ratings, low: Object.values(ratings).filter((v) => v === 1 || v === 2).length,
    };
  });
}
export const evaluations = $state([...make('제8기', 46, [10, 11, 12]), ...make('제7기', 58, [4, 5, 6])]);
export const evaluatorsOf = (term) => [...new Set(evaluations.filter((e) => e.term === term).map((e) => e.who))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
export const threads = $state({});
// 시안 로그인 상태. 실제 역할은 계정에 정해져 있고, 여기서는 보는 사람이 고른다.
const SESSION = 'ktx-mockup-admin';
export const roles = { 관리자: '관리자 1', 운영자: '운영자 1' };
const stored = () => { try { const role = localStorage.getItem(SESSION); return role in roles ? role : ''; } catch { return ''; } };
export function setRole(role) {
  ui.role = role;
  try { role ? localStorage.setItem(SESSION, role) : localStorage.removeItem(SESSION); } catch { /* 저장이 막힌 환경 */ }
}
export const ui = $state({ role: stored(), screen: 'dashboard', selected: '제8기-0', term: '제8기', status: '' });
export const titles = { dashboard: '대시보드', list: '평가 목록', detail: '평가 검토', export: '내보내기', notices: '공지', surveys: '설문', editor: '설문 편집', accounts: '계정', cohorts: '기수', inquiries: '문의', results: '설문 결과' };
export function announce(message) { ui.status = ''; setTimeout(() => (ui.status = message), 100); }
export function open(id) { ui.selected = id; location.hash = 'detail'; }
