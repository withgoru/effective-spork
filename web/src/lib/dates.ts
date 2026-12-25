/** 화면에 쓰는 시각. 휴대폰의 시간대와 상관없이 업무 기준인 한국 시간으로 적는다. */
/** 읽을 수 없는 시각 대신 적는다. Intl은 이런 값에 예외를 던져 화면 그리기가 멈춘다 */
export const unreadable = '날짜를 읽을 수 없음';
const seoul = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', ...options });
  return (t: number) => (Number.isNaN(new Date(t).getTime()) ? unreadable : format.format(t));
};

/** "12월 24일 오후 3:05" */
export const when = seoul({ month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "12월 24일" */
export const monthDay = seoul({ month: 'long', day: 'numeric' });
/** "오후 3:05:09" */
export const clock = seoul({ hour: 'numeric', minute: '2-digit', second: '2-digit' });
