// 가짜 예시 문의. 평가자 시안과 관리자 시안은 따로 빌드되어 내용을 주고받지 않는다.
export const inquiries = $state([
  { id: 'q1', who: '평가자 1', title: '도중 정차역이 두 곳일 때 어떻게 적나요?', messages: [
    { role: '평가자', at: '12-18 14:02', text: '대전과 동대구에서 모두 내렸다 탔습니다. 한 번만 적으면 되나요?' },
    { role: '관리자', at: '12-19 09:30', text: '역마다 따로 적어 주세요. "도중 정차역 추가"를 누르면 됩니다.' },
  ] },
  { id: 'q2', who: '평가자 4', title: '승차권 사진이 안 올라갑니다', messages: [
    { role: '평가자', at: '12-22 18:40', text: '사진을 골라도 화면에 나타나지 않습니다.' },
  ] },
]);
export function add(who, role, title, text) {
  const id = `q${Date.now()}`;
  inquiries.unshift({ id, who, title, messages: [{ role, at: '방금', text }] });
  return id;
}
export const waiting = (q) => q.messages.at(-1).role === '평가자';
