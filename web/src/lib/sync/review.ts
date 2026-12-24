import { when } from '../screen/time';
import type { Review } from './sync';

const codes: Record<string, string> = { no_receipt: '영수증 없음', late: '기한 초과', duplicate_ticket: '중복 승차권', missing_items: '빠진 항목', other: '기타' };

export const reviewText = (r: Review) =>
  r.status === 'confirmed' ? `확정됐습니다 · ${when(r.at)}. 더 고칠 수 없습니다.`
  : `불인정됐습니다 · ${when(r.at)}. 사유: ${codes[r.reasonCode ?? ''] ?? r.reasonCode} – ${r.reason}`;
