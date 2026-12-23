<script>
  import { Button } from '$lib/components/ui/button';
  import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
  import { Label } from '$lib/components/ui/label';
  let { onlogin } = $props();
  let role = $state('관리자');
  const options = [['관리자', '평가 열람·검토, 설문, 공지, 내보내기'], ['운영자', '관리자의 일 + 계정 등록, 접속 코드 발급, 기기 로그아웃, 강제 보관, 확정·불인정 해제']];
</script>

<h1>관리자·운영자 로그인</h1>
<form class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); onlogin(role); }}>
  <fieldset class="rule m-0 flex min-w-0 flex-col border-x-0 border-b-0 px-0 pb-0">
    <legend class="float-left w-full p-0 font-bold" id="role-legend">시안 데모: 어느 계정으로 볼까요?</legend>
    <p id="role-hint" class="m-0 text-muted-foreground">실제로는 이메일 접속 코드와 추가 인증으로 로그인하며, 역할은 계정에 정해져 있습니다.</p>
    <RadioGroup aria-labelledby="role-legend" aria-describedby="role-hint" bind:value={role}>
      {#each options as [value, can]}
        <div class="check-row">
          <RadioGroupItem id="role-{value}" {value} />
          <Label for="role-{value}"><span>{value}<span class="block text-sm font-normal text-muted-foreground">{can}</span></span></Label>
        </div>
      {/each}
    </RadioGroup>
  </fieldset>
  <Button type="submit" size="lg">{role}로 로그인</Button>
</form>
