<script>
  // Iconoir SVG를 빌드 때 인라인. 장식용이므로 aria-hidden, 의미는 옆의 글자가 전달한다.
  const files = import.meta.glob(
    '/node_modules/iconoir/icons/regular/{menu,xmark,check-circle,warning-triangle,train,camera,home,megaphone,arrow-left,arrow-right,edit-pencil,send,info-circle,clipboard-check,download,arrow-up,arrow-down,more-horiz,copy,trash,plus,user,calendar,chat-bubble,multiple-pages,check,nav-arrow-right,half-moon,sun-light}.svg',
    { query: '?raw', import: 'default', eager: true });
  let { name } = $props();
</script>
<span class="icon" aria-hidden="true">{@html files[`/node_modules/iconoir/icons/regular/${name}.svg`]}</span>
