import { liveQuery } from 'dexie';

/** 저장소를 지켜보는 값. 컴포넌트를 만들 때 부른다. query가 읽는 상태가 바뀌면 다시 구독한다. */
export function live<T>(query: () => () => Promise<T>): { readonly value: T | undefined } {
  let value = $state.raw<T>();
  $effect(() => {
    const subscription = liveQuery(query()).subscribe({ next: (v) => (value = v), error: () => {} });
    return () => subscription.unsubscribe();
  });
  return {
    get value() {
      return value;
    }
  };
}
