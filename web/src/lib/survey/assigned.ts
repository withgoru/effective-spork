/**
 * 평가자의 운영 중 기수에 지정된 배포본(server/API.md '설문 편집·배포'). 새 평가에 쓰려고 휴대폰에 담아 둔다.
 * 다 받은 때에만 바꾸고, 확인하지 못하면 전에 담은 것을 그대로 쓴다. KTX_SYNC 빌드에서만 쓴다.
 */
import { request, unauthorized } from '../account/session';
import { readAccount } from '../account/store';
import { db, ownerId } from '../storage/db';
import type { Survey } from './schema';

export type Assigned = { surveyId: string; version: number; cohortName: string };
type Cohort = { name: string; status: string; survey?: { surveyId: string; version: number } | null };
const KEY = 'assigned';

async function get(path: string): Promise<unknown> {
  const reply = await request('GET', path, undefined, 8000);
  if (!reply || (await unauthorized(reply.status, reply.data)) || reply.status !== 200) throw new Error('not available');
  return reply.data;
}

async function load(): Promise<void> {
  const account = readAccount();
  // 관리자·운영자는 기수의 구성원이 아니다
  if (!account?.userId || account.userId !== ownerId || account.role !== 'evaluator') return;
  const { cohorts } = (await get('/cohorts')) as { cohorts?: Cohort[] };
  if (!Array.isArray(cohorts)) return;
  const list: Assigned[] = [];
  const definitions: Survey[] = [];
  for (const { name, status, survey } of cohorts) {
    if (status !== 'running' || !survey || list.some((a) => a.surveyId === survey.surveyId && a.version === survey.version)) continue;
    const { surveyId, version } = survey;
    if (!(await db.surveys.get([surveyId, version]))) {
      const definition = (await get(`/surveys/${encodeURIComponent(surveyId)}/versions/${version}`)) as Survey;
      if (definition?.id !== surveyId || definition.version !== version || !Array.isArray(definition.stages)) return;
      definitions.push(definition);
    }
    list.push({ surveyId, version, cohortName: name });
  }
  await db.transaction('rw', db.surveys, db.meta, async () => {
    for (const d of definitions) {
      if (await db.surveys.get([d.id, d.version])) continue;
      await db.surveys.add(d);
      await db.meta.put({ key: `sync:survey:${d.id}:${d.version}`, value: true }); // 서버에 있는 것은 다시 올리지 않는다
    }
    await db.meta.put({ key: KEY, value: list });
  });
}

let running: Promise<void> | undefined;
/** 실패해도 던지지 않는다 */
export const refreshAssigned = (): Promise<void> => (running ??= load().catch(() => {}).finally(() => (running = undefined)));

/** 담아 둔 것. 한 번도 확인하지 못했으면 undefined. liveQuery로 구독할 수 있다. */
export async function assignedSurveys(): Promise<{ survey: Survey; cohortName: string }[] | undefined> {
  const list = (await db.meta.get(KEY))?.value as Assigned[] | undefined;
  if (!list) return;
  const found = await Promise.all(list.map(async (a) => ({ survey: await db.surveys.get([a.surveyId, a.version]), cohortName: a.cohortName })));
  return found.filter((x): x is { survey: Survey; cohortName: string } => !!x.survey);
}
