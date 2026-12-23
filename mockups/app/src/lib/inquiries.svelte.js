// 가짜 예시 문의. 평가자 시안과 관리자 시안은 따로 빌드되어 내용을 주고받지 않는다.
export const inquiries = $state([
  { id: 'q1', who: '평가자 1', title: '중간 역에서 내리면 어디에 적나요?', messages: [
    { role: '평가자', at: '12-18 14:02', text: '동대구에서 먼저 내렸습니다. 도착 후 항목도 적어야 하나요?' },
    { role: '관리자', at: '12-19 09:30', text: '아니요. 종착역에서 내리지 않았다고 답하면 "도중 하차역" 단계가 나타나니 거기에 적어 주세요.' },
  ] },
  { id: 'q2', who: '평가자 4', title: '승차권 사진이 안 올라갑니다', messages: [
    { role: '평가자', at: '12-22 18:40', text: '사진을 골라도 화면에 나타나지 않습니다.' },
  ] },
]);
// 보내기 전의 글. 화면을 옮겨도 남고, 로그아웃하면 지운다(시안이라 새로고침해도 사라짐).
export const drafts = $state({ title: '', body: '', replies: {} });
export function add(who, role, title, text) {
  const id = `q${Date.now()}`;
  inquiries.unshift({ id, who, title, messages: [{ role, at: '방금', text }] });
  return id;
}
export const waiting = (q) => q.messages.at(-1).role === '평가자';
