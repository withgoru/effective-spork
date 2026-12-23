// 화면 모드(dark-mode-toggle 지침). '시스템'은 저장 값을 지운다.
const KEY = 'color-scheme';
const read = () => { try { return localStorage.getItem(KEY) ?? 'system'; } catch { return 'system'; } };
export const theme = $state({ value: read() });
function apply() {
  document.querySelector('meta[name="color-scheme"]').content = theme.value === 'system' ? 'light dark' : theme.value;
}
export function setTheme(value) {
  theme.value = value;
  try { value === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, value); } catch { /* 저장이 막힌 환경 */ }
  apply();
}
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { theme.value = read(); apply(); } });
