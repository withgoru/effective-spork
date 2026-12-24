// 시트에서 복사한 값(탭 구분)이나 CSV(쉼표·세미콜론)를 읽는다. 따옴표 안의 구분자와 줄바꿈도 처리한다.
export function cells(text: string): string[][] {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const sep = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const rows: string[][] = [[]];
  let value = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (c === '"' && !value.trim()) { quoted = true; value = ''; }
    else if (c === sep) { rows.at(-1)!.push(value.trim()); value = ''; }
    else if (c === '\n') { rows.at(-1)!.push(value.trim()); value = ''; rows.push([]); }
    else if (c !== '\r') value += c;
  }
  rows.at(-1)!.push(value.trim());
  return rows.filter((r) => r.some(Boolean));
}

export type Parsed = { name: string; email: string; problem: string };
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function parse(text: string, registered: Set<string>): Parsed[] {
  let rows = cells(text.replace(/^\uFEFF/, ''));
  // 머리글 행이 있으면 그 위치를 따른다
  let nameAt = -1, emailAt = -1;
  if (rows.length && !rows[0].some((v) => v.includes('@'))) {
    nameAt = rows[0].findIndex((v) => /이름|성명|^name$/i.test(v));
    emailAt = rows[0].findIndex((v) => /메일|e-?mail/i.test(v));
    if (nameAt >= 0 || emailAt >= 0) rows = rows.slice(1);
  }
  const seen = new Set<string>();
  return rows.map((r) => {
    const email = ((r[emailAt]?.includes('@') ? r[emailAt] : r.find((v) => v.includes('@'))) || r[emailAt] || '').toLowerCase();
    // 이름: 머리글이 없으면 번호·전화번호가 아닌 첫 칸
    const isName = (v: string | undefined) => !!v && !v.includes('@') && !/^[\d\s().+-]+$/.test(v);
    const name = (isName(r[nameAt]) ? r[nameAt] : r.find(isName)) || '';
    const problem = !email ? '이메일 없음' : !EMAIL.test(email) ? '이메일 형식 오류' : !name ? '이름 없음'
      : registered.has(email) ? '이미 등록됨' : seen.has(email) ? '목록 안에서 중복' : '';
    seen.add(email);
    return { name, email, problem };
  });
}

// 엑셀에서 저장한 한글 CSV는 EUC-KR인 경우가 많다
export function decode(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('euc-kr').decode(buffer);
  }
}
