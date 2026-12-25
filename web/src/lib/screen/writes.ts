/**
 * 화면에서 하는 모든 쓰기는 save()를 거친다. 저장 모듈이 돌려준 Promise를 그대로 track()에 넘기고,
 * 아직 저장이 끝나지 않은 입력은 다시 저장하거나 화면에 되살릴 수 있게 메모리에 남긴다.
 */
import { writeKeys } from '../storage/keys';
import { slot } from '../survey/schema';
import { dismiss, track } from '../storage/status.svelte';

type Entry = { write: () => Promise<unknown>; value?: unknown };
/** 쓰기 대상 → 가장 최근에 시도한 쓰기 */
const unsaved = new Map<string, Entry>();

export async function save<T>(write: () => Promise<T>, value?: unknown): Promise<{ ok: true; result: T } | { ok: false }> {
  const promise = write();
  const key = writeKeys.get(promise)!;
  const entry = { write, value };
  unsaved.set(key, entry);
  if (!(await track(promise))) return { ok: false };
  if (unsaved.get(key) === entry) unsaved.delete(key);
  return { ok: true, result: await promise };
}

export async function retry(key: string): Promise<boolean> {
  const entry = unsaved.get(key);
  return !!entry && (await save(entry.write, entry.value)).ok;
}

export function discard(key: string): void {
  unsaved.delete(key);
  dismiss(key);
}

export type Target =
  | { kind: 'answer' | 'photo'; evaluationId: string; stageId: string; questionId: string; fileName?: string }
  | { kind: 'other'; name: string };

/** 저장 모듈의 키를 사람에게 설명할 수 있는 형태로 푼다. */
export function parseKey(key: string): Target {
  const colon = key.indexOf(':');
  const kind = colon < 0 ? key : key.slice(0, colon);
  if (kind === 'answer') {
    const [evaluationId, stageId, questionId] = JSON.parse(key.slice(colon + 1));
    return { kind, evaluationId, stageId, questionId };
  }
  if (kind === 'photo') {
    const [evaluationId, stageId, questionId, fileName] = JSON.parse(key.slice(colon + 1));
    return { kind, evaluationId, stageId, questionId, fileName };
  }
  const names: Record<string, string> = { create: '새 평가 만들기', 'remove-photo': '사진 삭제', open: '마지막으로 보던 화면 기록', loads: '앱을 새로 연 횟수', talk: '문의·공지에 쓰던 글', general: '설문의 답' };
  return { kind: 'other', name: names[kind] ?? '저장 작업' };
}

/** 저장이 끝나지 않은 답. 저장된 답 위에 덮어 보여줘야 입력이 화면에서 사라지지 않는다. */
export function unsavedAnswers(evaluationId: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, entry] of unsaved) {
    const target = parseKey(key);
    if (target.kind === 'answer' && target.evaluationId === evaluationId) values[slot(target.stageId, target.questionId)] = entry.value;
  }
  return values;
}
