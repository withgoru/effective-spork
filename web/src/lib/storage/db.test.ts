import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stageFor, survey } from '../survey/schema';
import { addPhoto, countLoad, createEvaluation, db, getEvaluation, getOpen, getPhotoBlob, listDrafts, listPhotos, loadAnswers, removePhoto, saveAnswer, setOpen } from './db';

const photo = () => new File([new Uint8Array([1, 2, 3])], 'ticket.jpg', { type: 'image/jpeg', lastModified: 1 });
let id: string;

beforeEach(async () => {
  await db.delete();
  await db.open();
  id = await createEvaluation(survey);
});
afterEach(() => db.close());

describe('answers', () => {
  it('keeps one row per question and counts revisions', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await db.answers.update([id, 'end', 'opinion'], { ackedRev: 1, baseServerRev: 7 });
    await saveAnswer(id, 'end', 'opinion', 'ab');
    expect(await loadAnswers(id)).toMatchObject([{ value: 'ab', localRev: 2, ackedRev: 1, baseServerRev: 7 }]);
    expect((await getEvaluation(id))!.lastQuestion).toBe('opinion');
  });

  it('ends with the last value after rapid writes', async () => {
    await Promise.all(Array.from({ length: 50 }, (_, i) => saveAnswer(id, 'end', 'opinion', `v${i}`)));
    expect(await loadAnswers(id)).toMatchObject([{ value: 'v49', localRev: 50 }]);
  });

  it('keeps call order for writes made before the database has opened', async () => {
    db.close();
    const opened = db.open();
    await Promise.all([opened, ...Array.from({ length: 20 }, (_, i) => saveAnswer(id, 'end', 'opinion', i))]);
    expect(await loadAnswers(id)).toMatchObject([{ value: 19, localRev: 20 }]);
  });

  it('copies the value at call time, including proxies', async () => {
    const target = { score: 1 };
    const write = saveAnswer(id, 'before', 'q', new Proxy(target, {}));
    target.score = 5;
    await write;
    expect((await loadAnswers(id))[0].value).toEqual({ score: 1 });
  });

  it('rejects and writes nothing for an unknown evaluation', async () => {
    await expect(saveAnswer('nope', 'end', 'opinion', 'x')).rejects.toThrow();
    expect(await db.answers.count()).toBe(0);
  });

  it('rejects when the transaction is aborted after the requests succeeded', async () => {
    const hook = function (this: { onsuccess?: () => void }) {
      const tx = Dexie.currentTransaction!.idbtrans;
      this.onsuccess = () => tx.abort();
    };
    // Dexie의 타입이 훅별 오버로드를 가려내지 못해 좁혀 쓴다
    const creating = db.answers.hook('creating') as unknown as { subscribe(f: unknown): void; unsubscribe(f: unknown): void };
    creating.subscribe(hook);
    try {
      await expect(saveAnswer(id, 'end', 'opinion', 'x')).rejects.toThrow();
    } finally {
      creating.unsubscribe(hook);
    }
    expect(await db.answers.count()).toBe(0);
  });
});

describe('photos', () => {
  it('stores the original and removes only the file on delete', async () => {
    const photoId = await addPhoto(id, 'end', 'ticket-photo', photo());
    expect(await listPhotos(id)).toMatchObject([{ id: photoId, name: 'ticket.jpg', size: 3 }]);
    const blob = (await getPhotoBlob(photoId))!;
    expect(blob.type).toBe('image/jpeg');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    await removePhoto(photoId);
    expect(await listPhotos(id)).toEqual([]);
    expect(await getPhotoBlob(photoId)).toBeUndefined();
    expect((await db.photos.get(photoId))!.deleted).toBe(1);
  });

  it('leaves nothing behind when the evaluation is unknown', async () => {
    await expect(addPhoto('nope', 'end', 'ticket-photo', photo())).rejects.toThrow();
    expect([await db.photos.count(), await db.files.count()]).toEqual([0, 0]);
  });
});

it('keeps answers and photos of a repeated stage apart', async () => {
  for (const stage of ['stop-1', 'stop-2']) {
    await saveAnswer(id, stage, 'note', stage);
    await addPhoto(id, stage, 'shot', photo());
  }
  expect((await loadAnswers(id)).map((a) => [a.stageId, a.value])).toEqual([['stop-1', 'stop-1'], ['stop-2', 'stop-2']]);
  expect((await listPhotos(id)).map((p) => p.stageId).sort()).toEqual(['stop-1', 'stop-2']);
  expect(await getEvaluation(id)).toMatchObject({ lastStage: 'stop-2', lastQuestion: 'shot' });
});

it('places records saved without a stage in the first stage that has the question', () => {
  const stop = (n: number) => ({ id: `stop-${n}`, name: `${n}`, questions: [{ id: 'note', type: 'long' as const, label: 'n', required: false }] });
  const repeated = { ...survey, stages: [...survey.stages, stop(1), stop(2)] };
  expect(stageFor(survey, 'ticket-photo')).toBe('end');
  expect(stageFor(repeated, 'note')).toBe('stop-1');
  expect(stageFor(repeated, 'note', 'stop-2')).toBe('stop-2');
  // 구간과 문항이 어긋난 기록(옛 버전이 lastQuestion만 고친 경우)
  expect(stageFor(repeated, 'ticket-photo', 'stop-2')).toBe('end');
});

it('lists drafts newest first without deleted ones', async () => {
  const second = await createEvaluation(survey);
  await db.evaluations.update(id, { updatedAt: 1 });
  expect((await listDrafts()).map((e) => e.id)).toEqual([second, id]);
  await db.evaluations.update(second, { deleted: 1 });
  expect((await listDrafts()).map((e) => e.id)).toEqual([id]);
  expect(await getEvaluation(second)).toBeUndefined();
});

it('never overwrites a stored survey definition', async () => {
  const second = await createEvaluation({ ...survey, title: 'changed without a version bump' });
  expect(await db.surveys.get([survey.id, survey.version])).toEqual(survey);
  expect((await getEvaluation(second))!.surveyVersion).toBe(survey.version);
  const next = { ...survey, version: survey.version + 1, title: 'next' };
  await createEvaluation(next);
  expect(await db.surveys.toArray()).toEqual([survey, next]);
});

it('remembers the open evaluation and counts loads', async () => {
  expect(await getOpen()).toBeNull();
  await setOpen(id);
  expect(await getOpen()).toBe(id);
  await setOpen(null);
  expect(await getOpen()).toBeNull();
  expect([await countLoad(), await countLoad()]).toEqual([1, 2]);
});
