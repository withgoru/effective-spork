// 가짜 예시 데이터
export const cohorts = $state([
  { name: '제8기', start: '2026-10-01', end: '2026-12-31', status: '운영' },
  { name: '제7기', start: '2026-04-01', end: '2026-06-30', status: '종료' },
]);
export const accounts = $state([
  { email: 'operator@example.com', name: '운영자 1', role: '운영자', cohort: '전체', active: true },
  { email: 'admin@example.com', name: '관리자 1', role: '관리자', cohort: '전체', active: true },
  ...Array.from({ length: 12 }, (_, i) => ({ email: `user${i + 1}@example.com`, name: `평가자 ${i + 1}`, role: '평가자', cohort: '제8기', active: true })),
]);
// 작성 중 건은 존재만 알리고 내용·진행률은 보여주지 않는다
export const drafts = ['평가자 2', '평가자 9'];
