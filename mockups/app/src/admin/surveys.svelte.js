export const types = { short: '단답형', long: '장문형', single: '객관식', multi: '체크박스', dropdown: '드롭다운', scale: '선형 배율', rating: '평가 (슬라이더)', group: '평가 묶음', number: '숫자', date: '날짜', time: '시간', photo: '파일 업로드 (사진)', info: '텍스트 블록' };
export const hasOptions = (t) => ['single', 'multi', 'dropdown'].includes(t);
let next = 0;
export const q = (type, title, extra = {}) => ({ uid: `q${next++}`, type, title, description: '', required: true, options: ['옵션 1'], other: false, items: [], min: 1, max: 5, minLabel: '', maxLabel: '', ...extra });
let nextSection = 0;
export const sec = (name, questions = [], extra = {}) => ({ uid: `s${nextSection++}`, name, questions, ...extra });
const ratings = (...items) => items.map((t) => q('rating', t));
const opinion = (title) => q('long', title, { required: false });

export const surveys = $state([
  { id: 'mon', title: '열차 서비스 모니터링 체크리스트', description: '열차를 타기 전, 타는 동안, 내린 뒤에 나누어 평가해 주세요.', kind: '모니터링 평가', term: '제8기', version: 1, deployed: false, anonymous: false, sections: [
    sec('승차권 정보', [], { locked: true }),
    sec('출발 전', [...ratings('지정 근무복 착용(청결, 단정)', '영접인사 시간 준수', '인사(30도) 및 안내(바른자세, 적극성)', '수신호 시행'), opinion('출발역 기타 의견')]),
    sec('운행 중', [q('short', '대상승무원 성명 (모르면 "미상")'), q('long', '대상승무원 인상착의'), ...ratings('고객 문의사항 확인 및 응답', '올바른 화법 및 정중한 응대', '객실 순회 적정성 및 목례(15도)', '객실(선반 포함) 및 통로 청결', '특실 직접 서비스'), opinion('운행중 기타 의견')]),
    sec('도중 정차역', [q('short', '도중 정차역명'), ...ratings('우선하차', '승강문·발판 지적확인', '인사(15도) 및 안내', '수신호', '안내방송 적의시행(방송품질 포함)'), opinion('도중 정차역 기타 의견')]),
    sec('도착 후', [q('group', '열차 도착 후', { items: ['우선하차', '승강문·발판 지적확인', '인사(15도) 및 안내(바른자세, 적극성)', '종착순회(미하차 고객·유실물 확인)'] }), opinion('도착후 기타 의견')]),
    sec('마무리', [q('photo', '승차권 사진 (최대 5장)'), q('long', '점검자 의견 (없으면 "의견 없음")')]),
  ] },
  { id: 'sat', title: '중간 만족도 조사', description: '', kind: '일반 설문', term: '제8기', version: 1, deployed: false, anonymous: true, sections: [
    sec('문항', [q('info', '', { description: '활동에 대한 의견을 듣기 위한 설문입니다. 2분이면 됩니다.' }), q('single', '활동에 만족하시나요?', { options: ['만족', '보통', '불만족'] }), opinion('하고 싶은 말')]),
  ] },
]);
export const editor = $state({ id: 'mon', dirty: false });
