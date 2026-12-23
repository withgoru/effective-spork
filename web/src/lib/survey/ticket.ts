/** 승차권 정보. stageId 'ticket', questionId 'ticket'의 답 하나로 저장한다. */
export type Ticket = {
  /** 점검일시. datetime-local 값 'YYYY-MM-DDTHH:mm'(한국 시각) */
  inspectedAt: string;
  /** 점검자 */
  inspector: string;
  /** 점검 구간: 승차역, 하차역 */
  from: string;
  to: string;
  /** routes, trainTypes 중 하나. 아직 안 골랐으면 '' */
  route: string;
  trainType: string;
  /** 열차번호. 숫자만. 앞의 0을 지키려고 글자로 둔다 */
  trainNumber: string;
  /** 시발역에서 탔는지, 종착역에서 내렸는지. 아직 답하지 않았으면 null */
  boardedAtOrigin: boolean | null;
  alightedAtTerminus: boolean | null;
};

export const emptyTicket: Ticket = { inspectedAt: '', inspector: '', from: '', to: '', route: '', trainType: '', trainNumber: '', boardedAtOrigin: null, alightedAtTerminus: null };

export const routes = ['강릉선', '경부선', '경전선', '동해선(서울~포항)', '동해선(부전~강릉)', '장항선', '전라선', '중부내륙선', '중앙선', '호남선', '기타'];
export const trainTypes = ['KTX', 'KTX-산천', 'KTX-이음', 'KTX-청룡', 'ITX-새마을', '새마을(장항선)', 'ITX-마음(6량, 담당자 확인 후 진행)'];

export function ticketComplete(t: Ticket | undefined): boolean {
  if (!t) return false;
  const texts = [t.inspectedAt, t.inspector, t.from, t.to, t.route, t.trainType, t.trainNumber];
  return texts.every((v) => !!v?.trim()) && typeof t.boardedAtOrigin === 'boolean' && typeof t.alightedAtTerminus === 'boolean';
}
