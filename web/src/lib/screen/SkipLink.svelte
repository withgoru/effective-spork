<script lang="ts">
  // accessibility 지침: 되풀이되는 머리글을 건너뛴다. # 이동은 화면을 고르는 데 쓰므로(talk/route) 초점만 옮긴다.
  function skip(event: MouseEvent) {
    event.preventDefault();
    const main = document.querySelector<HTMLElement>('main')!;
    // 제목이 있으면 제목에서, 없으면 본문에서 시작한다. 본문 안 닫힌 창의 제목은 빼고 찾는다
    const target = [...main.querySelectorAll('h1')].find((h) => !h.closest('dialog')) ?? main;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }
</script>

<a class="skip-link visually-hidden" href="#content" onclick={skip}>본문으로 건너뛰기</a>
