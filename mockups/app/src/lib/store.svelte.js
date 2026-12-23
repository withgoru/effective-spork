import { load } from './auth.js';
export const app = $state({ loggedIn: !!load().loggedIn, screen: 'home', stage: 'before', answers: {}, fields: {}, reasons: {}, opinion: '', textSize: 'large', noticeRead: false, submitted: false, pending: false, server: null, tried: false, status: '' });
export const titles = { login: '로그인', home: '홈', upload: '영수증 올리기', ticket: '승차권 확인', check: '단계별 평가', review: '검수와 제출', notices: '공지사항', surveys: '설문', inquiries: '문의' };
export function go(screen) { location.hash = screen; }
let timer;
export function saved() {
  app.status = '';
  clearTimeout(timer);
  timer = setTimeout(() => (app.status = '저장되었습니다'), 400);
}
