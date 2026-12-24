/** 서버가 객체 키의 순서를 바꿔 돌려줘도 같은 값으로 본다. */
export const canonical = (value: unknown) =>
  JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
