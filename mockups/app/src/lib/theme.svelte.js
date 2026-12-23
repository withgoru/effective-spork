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
// dark-mode-toggle 지침의 2단 전환: 지금 보이는 화면의 반대로. 시스템과 같아지면 저장을 지운다.
export function toggleTheme() {
  const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const next = (theme.value === 'system' ? system : theme.value) === 'dark' ? 'light' : 'dark';
  setTheme(next === system ? 'system' : next);
}
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { theme.value = read(); apply(); } });
