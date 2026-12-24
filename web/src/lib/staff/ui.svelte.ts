/** 화면 아래에 잠깐 알리는 말(정렬, 저장 결과) */
class Announcer {
  text = $state('');
  #timer: ReturnType<typeof setTimeout> | undefined;
  say(text: string) {
    clearTimeout(this.#timer);
    this.text = text;
    this.#timer = setTimeout(() => (this.text = ''), 6000);
  }
}
export const announcer = new Announcer();

/** 화면이 바뀌면 제목에서 시작한다 */
export const startHere = (heading: HTMLElement) => heading.focus({ preventScroll: true });
