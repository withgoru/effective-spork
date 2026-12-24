import { describe, expect, test } from 'vitest';
import { decode, parse } from './bulk';

describe('여러 명 등록 읽기', () => {
  test('시트에서 복사한 두 열, 머리글, 중복과 이미 등록됨', () => {
    const rows = parse('이메일\t성명\nA@example.com\t가\nb@example.com\t나\na@example.com\t다\nnot-mail\t라', new Set(['b@example.com']));
    expect(rows.map((r) => r.problem)).toEqual(['', '이미 등록됨', '목록 안에서 중복', '이메일 형식 오류']);
    expect(rows[0]).toEqual({ name: '가', email: 'a@example.com', problem: '' });
  });
  test('머리글 없는 CSV와 따옴표, EUC-KR', () => {
    expect(parse('"홍, 길동",hong@example.com', new Set())[0].name).toBe('홍, 길동');
    expect(decode(new Uint8Array([0xc7, 0xd1]).buffer)).toBe('한');
  });
});
