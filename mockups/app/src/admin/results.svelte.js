// 가짜 예시 응답. 익명 설문 응답에는 이름과 시각을 두지 않는다.
export const results = [
  { id: 'edu', title: '사전 교육 만족도 조사', anonymous: true, closed: true, deadline: '10-10', answered: 18, invited: 20, questions: [
    { type: 'choice', title: '교육에 만족하시나요?', counts: [['만족', 11], ['보통', 5], ['불만족', 2]] },
    { type: 'choice', title: '도움이 된 내용 (여러 개 선택)', counts: [['평가 기준 설명', 14], ['앱 사용법', 9], ['모의 평가', 6]] },
    { type: 'text', title: '하고 싶은 말', answers: ['모의 평가 시간이 더 있으면 좋겠습니다.', '글씨가 큰 자료라 보기 편했습니다.', '질문할 시간이 짧았습니다.'] },
  ] },
  { id: 'meet', title: '11월 간담회 참석 여부', anonymous: false, closed: true, deadline: '11-05', answered: 6, invited: 20, questions: [
    { type: 'choice', title: '참석하시나요?', counts: [['참석', 4], ['불참', 2]], by: [['평가자 1', '참석'], ['평가자 2', '참석'], ['평가자 3', '불참'], ['평가자 5', '참석'], ['평가자 8', '불참'], ['평가자 9', '참석']] },
  ] },
  { id: 'app', title: '앱 개선 의견', anonymous: true, closed: true, deadline: '12-01', answered: 3, invited: 20, questions: [] },
  { id: 'sat', title: '중간 만족도 조사', anonymous: true, closed: false, deadline: '12-31', answered: 9, invited: 20, questions: [] },
];
// 익명 설문은 마감 후, 5건 이상일 때만 내용을 연다
export const hidden = (r) => !r.anonymous ? '' : !r.closed ? '마감 후에 볼 수 있습니다.' : r.answered < 5 ? '응답이 5건 미만이라 누가 답했는지 드러날 수 있어 내용을 숨깁니다.' : '';
export const view = $state({ id: 'edu' });
