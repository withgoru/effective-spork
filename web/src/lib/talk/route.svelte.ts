/** 주소의 #로 고르는 화면. 평가자(talk/Shell)와 관리자(staff/Shell)가 함께 쓴다. */
import { tick } from 'svelte';
import { goto } from '$app/navigation';

class Route {
  hash = $state(location.hash.slice(1));
}
export const route = new Route();

/** 주소가 바뀌었다(뒤로·앞으로 가기) */
export function read(): void {
  const next = location.hash.slice(1);
  if (next === route.hash || next === 'content') return;
  route.hash = next;
  window.scrollTo(0, 0);
}

/**
 * 상태가 빈 새 history 항목으로 옮긴다. 브라우저의 # 이동에 맡기면 SvelteKit이 앞 항목의 상태
 * (열어 둔 평가)를 새 항목에 복사한다.
 */
export async function go(hash: string, replace = false): Promise<void> {
  window.scrollTo(0, 0);
  if (hash && hash === location.hash.slice(1)) return;
  // 화면을 먼저 바꾼다. 평가 작성 화면이 남은 채 상태가 비면 열어 둔 평가를 닫은 것으로 적는다.
  route.hash = hash;
  await tick();
  await goto(hash ? `#${hash}` : location.pathname + location.search, { shallow: true, replace, state: {}, persistState: true });
}

/** 화면 링크를 누르면 go()로 간다. known이 아닌 링크는 브라우저에 맡긴다. */
export function follow(event: MouseEvent, known: (screen: string) => boolean): string | undefined {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const href = (event.target as Element).closest('a')?.getAttribute('href');
  if (!href?.startsWith('#') || !known(href.slice(1).split('/')[0])) return;
  event.preventDefault();
  return href.slice(1);
}
