// 시안용. 메일 앱에 다녀오거나 새로고침해도 단계와 이메일이 남도록 기기에 저장한다.
const KEY = 'ktx-mockup-auth';
export function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}
export function save(value) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* 저장이 막힌 환경 */ }
}
