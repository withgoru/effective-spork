/**
 * 저장하지 않은 설문 편집본(staff/Editor.svelte)의 자리. 이 탭의 sessionStorage에 계정별로 둔다.
 * 로그아웃과 원격 로그아웃 때 지운다.
 */
const PREFIX = 'survey-draft:';
export const draftKey = (userId: string | undefined, surveyId: string) => `${PREFIX}${userId}:${surveyId}`;

function keys(): string[] {
  try {
    return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k.startsWith(PREFIX));
  } catch {
    return []; // 저장이 막혀 있으면 남긴 것도 없다
  }
}
const of = (userId: string) => keys().filter((k) => k.startsWith(draftKey(userId, '')));

export const draftCount = (userId: string | undefined) => (userId ? of(userId).length : 0);
export const clearDrafts = (userId: string) => of(userId).forEach((k) => sessionStorage.removeItem(k));
/** 다른 창에서 로그아웃하거나 계정을 바꾼 뒤 이 탭에 남은 것을 지운다 */
export const pruneDrafts = (current: string | undefined) =>
  keys().filter((k) => !current || !k.startsWith(draftKey(current, ''))).forEach((k) => sessionStorage.removeItem(k));
