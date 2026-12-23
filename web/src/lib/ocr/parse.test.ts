// 모두 지어낸 내용이다. 실제 영수증의 모양은 확인하지 않았다.
import { describe, expect, test } from 'vitest';
import { emptyTicket } from '../survey/ticket';
import { parseReceipt } from './parse';
import { accept, propose, shown } from './proposal';

const receipt = `
승차권 구매 영수증
이용일자 2026년 11월 14일 (토)
서울 → 부산
10:00 → 12:40
KTX-산천 101 열차  5호차 3A
어른 1매  59,800원
발행일시 2026.11.01 21:44
`;

describe('parseReceipt', () => {
  test('날짜·역·시각·열차를 읽고 발행일시는 쓰지 않는다', () => {
    expect(parseReceipt(receipt)).toEqual({ date: '2026-11-14', departTime: '10:00', arriveTime: '12:40', from: '서울', to: '부산', trainType: 'KTX-산천', trainNumber: '101' });
  });

  test('OCR이 넣은 빈칸과 틀린 KTX 글자를 견딘다', () => {
    const noisy = '이 용 일 자 2026 . 11 . 14\n서 대 전  >  광 주 송 정\n10 : 05   12 : 10\nK7X 열 차 번 호 : 0 4 0 5';
    expect(parseReceipt(noisy)).toEqual({ date: '2026-11-14', departTime: '10:05', arriveTime: '12:10', from: '서대전', to: '광주송정', trainType: 'KTX', trainNumber: '0405' });
  });

  test('출발·도착 표시가 있는 모양', () => {
    expect(parseReceipt('출발역: 동대구\n도착역: 신경주\nITX-새마을 제 1001 열차')).toEqual({ from: '동대구', to: '신경주', trainType: 'ITX-새마을', trainNumber: '1001' });
  });

  test('한 줄에 이어진 날짜·시각·번호가 붙지 않는다', () => {
    expect(parseReceipt('2026.11.14 10:00 12:40\nKTX 101 5호차')).toEqual({ date: '2026-11-14', departTime: '10:00', arriveTime: '12:40', trainType: 'KTX', trainNumber: '101' });
  });

  test('시각은 둘이 함께 있는 줄에서만 읽는다', () => {
    expect(parseReceipt('9:41\n서울 → 부산\n10:00 → 12:40')).toMatchObject({ departTime: '10:00', arriveTime: '12:40' });
    for (const text of ['9:41', '9:41\n10:00\n12:40', '10:00 12:40\n13:00 15:40']) expect(parseReceipt(text)).toEqual({});
  });

  test.each(['KTX-이음', 'KTX-청룡', 'ITX-마음'])('%s', (type) => {
    expect(parseReceipt(`${type} 12`).trainType?.startsWith(type)).toBe(true);
  });

  test('모르는 것은 넣지 않는다', () => {
    expect(parseReceipt('')).toEqual({});
    expect(parseReceipt('아무 글자나 1234\n99:99\n2026.13.40\n발행일시 2026.11.01 21:44')).toEqual({});
    // 이용일 표시 없이 날짜가 둘이면 고르지 않는다
    expect(parseReceipt('2026.11.01\n2026.11.14').date).toBeUndefined();
    // 금액·좌석을 열차번호로 읽지 않는다
    expect(parseReceipt('KTX\n59,800원').trainNumber).toBeUndefined();
  });
});

describe('proposal', () => {
  const proposed = propose(parseReceipt(receipt));

  test('적어 둔 값은 고른 것만 바꾼다', () => {
    const typed = { ...emptyTicket, inspector: '점검자', from: '용산', to: '부산' };
    const kept = accept(typed, proposed, new Set());
    expect(kept.next).toMatchObject({ inspector: '점검자', from: '용산', inspectedAt: '2026-11-14T10:00', trainType: 'KTX-산천', trainNumber: '101' });
    expect(kept.changed).toEqual(['inspectedAt', 'trainType', 'trainNumber']);
    expect(accept(typed, proposed, new Set(['from'])).next.from).toBe('서울');
  });

  test('화면에는 점검일시의 T만 빈칸으로 보인다', () => {
    expect(shown('inspectedAt', '2026-11-14T10:00')).toBe('2026-11-14 10:00');
    expect(shown('trainType', 'KTX')).toBe('KTX');
  });

  test('날짜만 있으면 점검일시는 제안하지 않는다', () => {
    expect(propose({ date: '2026-11-14' })).toEqual([]);
  });
});
