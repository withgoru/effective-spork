// 모두 가짜 예시 데이터
export const evaluations = $state([
  { id: 1, who: '평가자 1', date: '2026-12-20', route: '강릉선', train: 'KTX-이음 800', leg: '강릉 → 청량리', status: '제출', flags: [], arrived: '12-21 09:12', low: 0 },
  { id: 2, who: '평가자 2', date: '2026-12-18', route: '경부선', train: 'KTX 100', leg: '서울 → 부산', status: '제출', flags: ['영수증 없음'], arrived: '12-19 20:40', low: 2 },
  { id: 3, who: '평가자 3', date: '2026-12-11', route: '호남선', train: 'KTX-산천 500', leg: '용산 → 목포', status: '제출', flags: ['기한 초과'], arrived: '12-19 08:05', low: 1 },
  { id: 4, who: '평가자 4', date: '2026-12-09', route: '전라선', train: 'KTX 700', leg: '용산 → 여수EXPO', status: '확정', flags: [], arrived: '12-10 11:30', low: 0 },
  { id: 5, who: '평가자 1', date: '2026-12-05', route: '중앙선', train: 'KTX-이음 700', leg: '청량리 → 안동', status: '불인정', flags: ['중복 승차권'], arrived: '12-06 18:00', low: 0 },
]);
export const threads = $state({});
export const statuses = ['제출', '확정', '불인정'];
export const routes = ['강릉선', '경부선', '호남선', '전라선', '중앙선'];
export const ui = $state({ screen: 'dashboard', selected: 1, status: '' });
export const titles = { dashboard: '현황', list: '평가 목록', detail: '평가 검토', export: '내보내기', notices: '공지' };
export function announce(message) { ui.status = ''; setTimeout(() => (ui.status = message), 100); }
export function open(id) { ui.selected = id; location.hash = 'detail'; }
