/**
 * 휴대폰 저장소. 모든 쓰기는 트랜잭션이 끝난 뒤에 성공으로 본다.
 * 답은 문항당 한 행. localRev > ackedRev 인 행이 나중에 서버로 보낼 대상이다.
 *
 * 같은 저장소에 대한 쓰기 트랜잭션은 만든 순서대로 실행되므로, 같은 문항을
 * 연달아 써도 마지막 값이 남는다. 그래서 별도의 대기열이나 지연 저장을 두지 않는다.
 */
import Dexie, { type EntityTable, type Table } from 'dexie';
import type { Survey } from '../survey/schema';
import { dbName, readAccount } from '../account/store';
import { keyed } from './keys';

export type Evaluation = { id: string; surveyId: string; surveyVersion: number; createdAt: number; updatedAt: number; lastStage?: string; lastQuestion?: string; deleted: 0 | 1 };
export type Answer = { evaluationId: string; stageId: string; questionId: string; value: unknown; localRev: number; ackedRev: number; baseServerRev: number; updatedAt: number; /** 서버에서 받은 값. 이 기기는 아직 그 값을 보낸 적이 없다 */ pulled?: 1 };
export type Photo = { id: string; evaluationId: string; stageId?: string; questionId: string; name: string; type: string; size: number; addedAt: number; deleted: 0 | 1; /** 아직 압축하지 않은 원본(compress.ts) */ raw?: 1; /** files의 data가 압축본(위치정보 없음)이다. 이 표시가 없는 사진은 올리기 전에 압축한다 */ clean?: 1 };
/** data가 보여주고 보내는 바이트. original은 서버가 받았다고 확인할 때까지 두는 원본 */
export type StoredFile = { id: string; data: ArrayBuffer; original?: ArrayBuffer };
/**
 * 아직 서버에 없는 공지·문의(talk/store.ts). draft는 쓰는 중인 글, 나머지는 보내기를 누른 것이며
 * ID는 누를 때 만들어 다시 보낼 때도 같은 것을 쓴다. read는 "확인했습니다".
 */
export type Outgoing = {
  key: string; kind: 'draft' | 'inquiry' | 'message' | 'notice' | 'edit' | 'remove' | 'read';
  title?: string; body?: string; important?: boolean; inquiryId?: string; messageId?: string; noticeId?: string;
  /** 공지: 발행 시각(없으면 바로). 고칠 때는 다시 확인받기와 바탕이 된 판, 확인할 때는 본 판 */
  publishAt?: number | null; reconfirm?: boolean; revision?: number; editId?: string;
  /** 쓰는 중인 글의 발행 시각 칸(한국 시간) */
  at?: string;
  /** 관리자가 새로 묻는 평가자 */
  evaluatorId?: string; evaluatorName?: string;
  createdAt: number;
  /** 다시 보내도 소용없는 거절의 code. 글은 그대로 둔다 */
  error?: string;
};

/**
 * 로그인한 계정의 저장소를 연다. 계정이 바뀌면 화면을 처음부터 다시 연다(account/session.ts).
 * 서버가 없는 빌드와 로그인 없는 개발 서버는 이름이 그대로다.
 */
export const ownerId = typeof __SYNC__ !== 'undefined' && __SYNC__ ? readAccount()?.userId : undefined;

// strict: 디스크에 내려간 뒤에 완료를 알리도록 요청한다. Chrome의 기본값(relaxed)은 그 전에 알린다.
export const db = new Dexie(dbName(ownerId), { chromeTransactionDurability: 'strict' }) as Dexie & {
  surveys: Table<Survey, [string, number]>;
  evaluations: EntityTable<Evaluation, 'id'>;
  answers: Table<Answer, [string, string, string]>;
  photos: EntityTable<Photo, 'id'>;
  files: Table<StoredFile, string>;
  meta: Table<{ key: string; value: unknown }, string>;
  /** 서버를 쓰는 빌드에만 있다 */
  outbox: Table<Outgoing, string>;
};

// 구조를 바꿀 때는 이 줄을 고치지 말고 version(2)를 추가한다
db.version(1).stores({
  surveys: '[id+version]',
  evaluations: 'id, updatedAt',
  answers: '[evaluationId+stageId+questionId], evaluationId',
  photos: 'id, evaluationId',
  files: 'id',
  meta: 'key'
});
// 서버가 없는 빌드의 저장소는 그대로 둔다
if (typeof __SYNC__ === 'undefined' || __SYNC__) db.version(2).stores({ outbox: 'key' });

/** 평가의 수정 시각을 갱신한다. 없거나 지운 평가면 던져서 트랜잭션 전체를 취소한다. */
async function touch(evaluationId: string, now: number, lastStage: string, lastQuestion: string): Promise<void> {
  const evaluation = await db.evaluations.get(evaluationId);
  if (!evaluation || evaluation.deleted) throw new Dexie.NotFoundError(`evaluation ${evaluationId}`);
  await db.evaluations.put({ ...evaluation, updatedAt: now, lastStage, lastQuestion });
}

/**
 * 저장해 둔 id+version 정의는 작성 중인 평가가 가리키므로 덮어쓰지 않는다. 버전을 올리지 않고
 * 내용만 바꾸면 새 평가도 저장된 정의를 따른다. 바꾼 문항을 쓰려면 version을 올려야 한다.
 */
export function createEvaluation(survey: Survey): Promise<string> {
  const id = crypto.randomUUID(), now = Date.now();
  const write = db.transaction('rw', db.surveys, db.evaluations, async () => {
    if (!(await db.surveys.get([survey.id, survey.version]))) await db.surveys.add(survey);
    await db.evaluations.add({ id, surveyId: survey.id, surveyVersion: survey.version, createdAt: now, updatedAt: now, deleted: 0 });
    return id;
  });
  return keyed(`create:${survey.id}:${survey.version}`, Promise.resolve(write));
}

/** 아직 아무것도 적지 않은 새 평가. 평가 목록과 전송에는 없고, 다시 열 수 있게 meta에 하나만 둔다. */
export type Blank = { id: string; survey: Survey };

export function createBlank(survey: Survey): Promise<Blank> {
  const id = crypto.randomUUID();
  const write = db.transaction('rw', db.surveys, db.meta, async () => {
    const blank: Blank = { id, survey: (await db.surveys.get([survey.id, survey.version])) ?? survey };
    await db.meta.put({ key: 'blank', value: blank });
    return blank;
  });
  return keyed(`create:${survey.id}:${survey.version}`, Promise.resolve(write));
}

export async function getBlank(): Promise<Blank | undefined> {
  return (await db.meta.get('blank'))?.value as Blank | undefined;
}

/** 첫 입력이면 평가를 만든다. 입력을 쓰는 트랜잭션(surveys, evaluations 포함) 안에서 부른다. */
async function begin(id: string, survey: Survey, now: number): Promise<void> {
  if (await db.evaluations.get(id)) return;
  if (!(await db.surveys.get([survey.id, survey.version]))) await db.surveys.add(survey);
  await db.evaluations.add({ id, surveyId: survey.id, surveyVersion: survey.version, createdAt: now, updatedAt: now, deleted: 0 });
}

/** value는 JSON으로 표현할 수 있는 값이어야 한다. */
export function saveAnswer(evaluationId: string, stageId: string, questionId: string, value: unknown, survey?: Survey): Promise<void> {
  const write = async () => {
    // 호출한 순간의 값을 복사한다. Svelte의 $state 프록시는 IndexedDB에 그대로 넣을 수 없다.
    const copy: unknown = value === undefined ? null : JSON.parse(JSON.stringify(value));
    await db.transaction('rw', db.answers, db.evaluations, db.surveys, async () => {
      const old = await db.answers.get([evaluationId, stageId, questionId]);
      const now = Date.now();
      if (survey) await begin(evaluationId, survey, now);
      await db.answers.put({ evaluationId, stageId, questionId, value: copy, localRev: (old?.localRev ?? 0) + 1, ackedRev: old?.ackedRev ?? 0, baseServerRev: old?.baseServerRev ?? 0, updatedAt: now });
      await touch(evaluationId, now, stageId, questionId);
    });
  };
  return keyed(`answer:${JSON.stringify([evaluationId, stageId, questionId])}`, write());
}

/** 고른 즉시 원본을 저장한다. 압축은 저장한 뒤에 compress.ts가 한다. 파일 읽기는 트랜잭션 밖에서 끝낸다. 새 사진의 ID를 돌려준다. */
export function addPhoto(evaluationId: string, stageId: string, questionId: string, file: File, survey?: Survey): Promise<string> {
  const write = async () => {
    const data = await file.arrayBuffer();
    const id = crypto.randomUUID(), now = Date.now();
    await db.transaction('rw', db.photos, db.files, db.evaluations, db.surveys, async () => {
      if (survey) await begin(evaluationId, survey, now);
      await db.files.add({ id, data });
      await db.photos.add({ id, evaluationId, stageId, questionId, name: file.name, type: file.type, size: file.size, addedAt: now, deleted: 0, raw: 1 });
      await touch(evaluationId, now, stageId, questionId);
    });
    return id;
  };
  // 같은 파일을 다시 골라 저장에 성공했을 때만 이전 실패가 풀린다
  return keyed(`photo:${JSON.stringify([evaluationId, stageId, questionId, file.name, file.size, file.lastModified])}`, write());
}

/** 삭제 표시는 남기고 파일만 지운다 */
export function removePhoto(id: string): Promise<void> {
  const write = db.transaction('rw', db.photos, db.files, db.evaluations, async () => {
    const photo = await db.photos.get(id);
    if (!photo || photo.deleted) return;
    await db.photos.update(id, { deleted: 1 });
    await db.files.delete(id);
    await db.evaluations.update(photo.evaluationId, { updatedAt: Date.now() });
  });
  return keyed(`remove-photo:${id}`, Promise.resolve(write));
}

export function setOpen(id: string | null): Promise<void> {
  const write = db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: 'open', value: id });
  });
  return keyed('open', Promise.resolve(write));
}

export async function getOpen(): Promise<string | null> {
  return ((await db.meta.get('open'))?.value as string | null | undefined) ?? null;
}

/** 앱을 새로 연 횟수를 1 늘리고 돌려준다. */
export function countLoad(): Promise<number> {
  const write = db.transaction('rw', db.meta, async () => {
    const loads = (((await db.meta.get('loads'))?.value as number | undefined) ?? 0) + 1;
    await db.meta.put({ key: 'loads', value: loads });
    return loads;
  });
  return keyed('loads', Promise.resolve(write));
}

// 읽기. liveQuery(listDrafts)처럼 그대로 구독할 수 있다.

export async function getEvaluation(id: string): Promise<Evaluation | undefined> {
  const evaluation = await db.evaluations.get(id);
  return evaluation?.deleted ? undefined : evaluation;
}

/** 평가를 만들 때 저장해 둔 문항 정의 */
export function getSurvey(id: string, version: number): Promise<Survey | undefined> {
  return db.surveys.get([id, version]);
}

/** 지우지 않은 작성 중 평가. 최근에 고친 것부터. */
export function listDrafts(): Promise<Evaluation[]> {
  return db.evaluations.orderBy('updatedAt').reverse().filter((e) => !e.deleted).toArray();
}

export function loadAnswers(evaluationId: string): Promise<Answer[]> {
  return db.answers.where('evaluationId').equals(evaluationId).toArray();
}

/** 지우지 않은 사진. 추가한 순서. */
export function listPhotos(evaluationId: string): Promise<Photo[]> {
  return db.photos.where('evaluationId').equals(evaluationId).filter((p) => !p.deleted).sortBy('addedAt');
}

export function getPhotoBlob(id: string): Promise<Blob | undefined> {
  return db.transaction('r', db.photos, db.files, async () => {
    const [photo, file] = await Promise.all([db.photos.get(id), db.files.get(id)]);
    return photo && file ? new Blob([file.data], { type: photo.type }) : undefined;
  });
}
