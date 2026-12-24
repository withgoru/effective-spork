/**
 * drag-and-drop 지침: 손잡이로만 끌고, 놓을 때 한 번만 옮기며, 놓일 자리는 선으로 표시한다(mockups/app/src/admin/reorder.js).
 * 끌기 말고도 위·아래 버튼과 손잡이의 화살표 키가 있다(Editor.svelte).
 */
import { tick } from 'svelte';

export async function flip(list: HTMLElement, mutate: () => void): Promise<void> {
  const items = () => [...list.children] as HTMLElement[];
  const before = new Map(items().map((el) => [el.dataset.uid, el.getBoundingClientRect().top + scrollY]));
  for (const el of items()) el.style.translate = '';
  mutate();
  await tick();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of items()) {
    const delta = before.get(el.dataset.uid)! - (el.getBoundingClientRect().top + scrollY);
    if (delta) el.animate({ translate: [`0 ${delta}px`, '0 0'] }, { duration: 200, easing: 'ease-out' });
  }
}

export function startDrag(event: PointerEvent & { currentTarget: HTMLElement }, onDrop: (from: number, to: number) => void): void {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget, item = handle.closest('li')!, list = item.parentElement!;
  const { pointerId } = event;
  const from = [...list.children].indexOf(item);
  const startY = event.clientY + scrollY;
  let y = event.clientY, to = from, frame = 0;
  handle.setPointerCapture(pointerId);
  item.classList.add('dragging');
  document.documentElement.classList.add('grabbing');

  function update() {
    item.style.translate = `0 ${y + scrollY - startY}px`;
    const items = [...list.children] as HTMLElement[];
    const pointer = y - list.getBoundingClientRect().top;
    const before = items.findIndex((el) => pointer < el.offsetTop + el.offsetHeight / 2);
    const slot = before === -1 ? items.length : before;
    to = slot > from ? slot - 1 : slot;
    if (to === from) return void list.removeAttribute('data-drop');
    const rect = list.getBoundingClientRect();
    const last = items.at(-1)!;
    const line = slot === items.length ? rect.top + last.offsetTop + last.offsetHeight + 6 : rect.top + items[slot].offsetTop - 6;
    list.setAttribute('data-drop', '');
    list.style.setProperty('--drop-y', `${line}px`);
    list.style.setProperty('--drop-x', `${rect.left}px`);
    list.style.setProperty('--drop-w', `${rect.width}px`);
  }
  function scroll() {
    const edge = 80;
    const speed = y < edge * 2 ? y - edge * 2 : y > innerHeight - edge ? y - (innerHeight - edge) : 0;
    if (speed) (window.scrollBy(0, Math.max(-15, Math.min(15, speed / 6))), update());
    frame = requestAnimationFrame(scroll);
  }
  function end(drop: boolean) {
    cancelAnimationFrame(frame);
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key);
    list.removeAttribute('data-drop');
    item.classList.remove('dragging');
    document.documentElement.classList.remove('grabbing');
    if (drop && to !== from) onDrop(from, to);
    else item.style.translate = '';
  }
  const move = (e: PointerEvent) => void (e.pointerId === pointerId && ((y = e.clientY), update()));
  const up = (e: PointerEvent) => void (e.pointerId === pointerId && end(true));
  const cancel = (e: PointerEvent) => void (e.pointerId === pointerId && end(false));
  const key = (e: KeyboardEvent) => void (e.key === 'Escape' && end(false));
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key);
  frame = requestAnimationFrame(scroll);
}
