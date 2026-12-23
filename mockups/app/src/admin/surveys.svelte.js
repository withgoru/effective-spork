export const types = { info: '안내문', short: '짧은 글', long: '긴 글', number: '숫자', datetime: '날짜·시각', single: '하나 선택', multi: '여러 개 선택', rating: '평가 묶음', photo: '사진' };
export const hasOptions = (t) => ['single', 'multi', 'rating'].includes(t);
let next = 0;
export const q = (type, label, extra = {}) => ({ uid: `q${next++}`, type, label, required: true, options: '', ...extra });
const rating = (label, items) => q('rating', label, { options: items.join('\n') });
const opinion = (label) => q('long', label, { required: false });

export const surveys = $state([
  { id: 'mon', title: '열차 서비스 모니터링 체크리스트', kind: '모니터링 평가', term: '제8기', version: 1, deployed: false, anonymous: false, sections: [
    { name: '승차권 정보', locked: true, questions: [] },
    { name: '출발 전', questions: [rating('열차 출발 전', ['지정 근무복 착용(청결, 단정)', '영접인사 시간 준수', '인사(30도) 및 안내(바른자세, 적극성)', '수신호 시행']), opinion('출발역 기타 의견')] },
    { name: '운행 중', questions: [q('short', '대상승무원 성명 (모르면 "미상")'), q('long', '대상승무원 인상착의'), rating('열차 운행중', ['고객 문의사항 확인 및 응답', '올바른 화법 및 정중한 응대', '객실 순회 적정성 및 목례(15도)', '객실(선반 포함) 및 통로 청결', '특실 직접 서비스']), opinion('운행중 기타 의견')] },
    { name: '도중 정차역', questions: [q('short', '도중 정차역명'), rating('도중 정차역', ['우선하차', '승강문·발판 지적확인', '인사(15도) 및 안내', '수신호', '안내방송 적의시행(방송품질 포함)']), opinion('도중 정차역 기타 의견')] },
    { name: '도착 후', questions: [rating('열차 도착 후', ['우선하차', '승강문·발판 지적확인', '인사(15도) 및 안내(바른자세, 적극성)', '종착순회(미하차 고객·유실물 확인)']), opinion('도착후 기타 의견')] },
    { name: '마무리', questions: [q('photo', '승차권 사진 (최대 5장)'), q('long', '점검자 의견 (없으면 "의견 없음")')] },
  ] },
  { id: 'sat', title: '중간 만족도 조사', kind: '일반 설문', term: '제8기', version: 1, deployed: false, anonymous: true, sections: [
    { name: '문항', questions: [q('single', '활동에 만족하시나요?', { options: '만족\n보통\n불만족' }), opinion('하고 싶은 말')] },
  ] },
]);
export const editor = $state({ id: 'mon', dirty: false });
