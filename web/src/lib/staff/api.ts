/** 관리자·운영자 화면의 서버 요청(server/API.md). KTX_SYNC 빌드에만 들어간다. */
import { request, unauthorized } from '../account/session';
import { session } from '../account/state.svelte';
import type { Role } from '../account/store';
import type { Survey } from '../survey/schema';
import type { Draft } from './draft';

export type User = { id: string; name: string; email: string; role: Role; active: boolean };
export type CohortStatus = 'preparing' | 'running' | 'ended';
export type Cohort = { id: string; name: string; status: CohortStatus; forced: boolean; endedAt: number | null; survey?: { surveyId: string; version: number } | null };
export type SurveySummary = { id: string; title: string; rev: number; publishedRev: number | null; latestVersion: number | null; updatedAt: number };
export type SurveyDetail = SurveySummary & { draft: Draft; versions: { version: number; publishedAt: number }[] };
export type Member = { id: string; name: string; email: string; active: boolean };
export type Unresolved = { userId: string; name: string; hasDraft: boolean; submitted: number; lastSeenAt: number | null };
export type Session = { id: string; deviceId: string; userAgent: string | null; state: 'active' | 'expired' | 'wipe_pending' | 'wiped'; createdAt: number; lastUsedAt: number };
export type Status = 'submitted' | 'confirmed' | 'rejected';
export type Row = {
  id: string; ownerId: string; ownerName: string | null; cohortId: string | null; status: Status; submissionId: string;
  firstReceivedAt: number; latestReceivedAt: number; inspectedAt: string | null; inspector: string | null;
  late: boolean; editedLate: boolean; from: string | null; to: string | null; route: string | null; trainType: string | null; trainNumber: string | null;
};
/** 대시보드 집계. 지표는 서버(server/app/dashboard.py)가 정하고 화면은 모양대로 그린다. */
export type Chart = { id: string; title: string; note: string } & (
  | { type: 'bars'; rows: { label: string; value: number; text: string }[]; unit: string; valueLabel: string; max: number | null }
  | { type: 'distribution'; scale: string[]; rows: { label: string; counts: number[]; na: number }[] }
);
export type Dashboard = {
  summary: string; rules: string[]; tiles: { id: string; label: string; value: string }[]; charts: Chart[];
  pending: { count: number; rows: Row[] };
};
export type Submission = {
  id: string; receivedAt: number; submittedAt: number;
  answers: { stageId: string; questionId: string; value: unknown }[];
  photos: { id: string; stageId: string; questionId: string; type: string }[];
};
export type History = { action: 'confirmed' | 'rejected' | 'undone'; submissionId: string; reasonCode: ReasonCode | null; reason: string | null; actor: string; at: number };
export type Detail = Row & { surveyId: string; surveyVersion: number; submissions: Submission[]; history: History[] };
export type { Survey };

export const roleNames: Record<Role, string> = { evaluator: '평가자', admin: '관리자', operator: '운영자' };
export const cohortNames: Record<CohortStatus, string> = { preparing: '준비', running: '운영', ended: '종료' };
export const statusNames: Record<Status, string> = { submitted: '제출', confirmed: '확정', rejected: '불인정' };
/** 상태 뒤에 붙이는 기한 표시 */
export const deadlineFlags = (r: Pick<Row, 'late' | 'editedLate'>) => `${r.late ? ' · 기한 초과' : ''}${r.editedLate ? ' · 기한 후 수정' : ''}`;
export const reasonNames = { no_receipt: '영수증 없음', late: '기한 초과', duplicate_ticket: '중복 승차권', missing_items: '빠진 항목', other: '기타' };
export type ReasonCode = keyof typeof reasonNames;

const messages: Record<string, string> = {
  offline: '인터넷에 연결하지 못했습니다. 연결을 확인하고 다시 해 주세요.',
  forbidden: '이 작업을 할 권한이 없습니다.',
  email_taken: '이미 등록된 이메일이 있어 아무도 등록하지 않았습니다.',
  duplicate_item: '같은 이메일이 두 번 들어 있습니다.',
  invalid_request: '적은 내용을 다시 확인해 주세요.',
  user_inactive: '비활성 계정입니다.',
  operator_is_server_managed: '운영자 계정은 서버에서만 바꿀 수 있습니다.',
  not_an_evaluator: '평가자 계정만 기수에 넣을 수 있습니다.',
  unresolved_evaluations: '확정·불인정하지 않은 평가가 있습니다.',
  cohort_ended: '종료한 기수는 바꿀 수 없습니다. 운영자에게 요청해 주세요.',
  cohort_not_running: '운영 중인 기수만 종료할 수 있습니다.',
  not_a_member: '이 평가자는 그 기수의 구성원이 아닙니다.',
  submission_outdated: '그사이 새 제출본이 왔습니다. 새로 읽은 내용을 확인하고 다시 판정해 주세요.',
  already_reviewed: '다른 사람이 이미 판정했습니다. 새로 읽은 내용을 확인해 주세요.',
  not_reviewed: '해제할 판정이 없습니다.',
  unknown_evaluation: '평가를 찾을 수 없습니다. 지워졌을 수 있습니다.',
  session_already_ended: '이미 끝난 세션입니다.',
  unknown_survey: '설문을 찾을 수 없습니다.',
  invalid_definition: '설문의 형식이 맞지 않아 저장하지 못했습니다.',
  definition_too_large: '설문이 너무 커서 저장하지 못했습니다. 질문이나 설명, 옵션을 줄여 주세요.'
};

export class ApiError extends Error {
  constructor(readonly code: string, readonly detail: Record<string, unknown> = {}) {
    super(messages[code] ?? (code === 'login' ? '다시 로그인해야 합니다.' : `처리하지 못했습니다. 잠시 뒤 다시 해 주세요. (${code})`));
  }
}
export const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 401이면 앱의 규칙(삭제 지시·다시 로그인)을 따르고, 2xx가 아니면 던진다 */
async function check(status: number, data: unknown): Promise<void> {
  if (status >= 200 && status < 300) return;
  if (status === 401) {
    await unauthorized(status, data);
    throw new ApiError('login');
  }
  const detail = (data as { detail?: { code?: string } } | undefined)?.detail;
  throw new ApiError(detail?.code ?? String(status), detail as Record<string, unknown> | undefined);
}

export async function call<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await request(method, path, body);
  if (!reply) throw new ApiError('offline');
  await check(reply.status, reply.data);
  return reply.data as T;
}

/** 엑셀 파일을 받는다. 링크로 바로 열지 않는 것은 오류를 화면에 말하기 위해서다. */
export async function download(path: string, name: string): Promise<void> {
  let response: Response, file: Blob;
  try {
    response = await fetch(`/api${path}`, { cache: 'no-store', signal: AbortSignal.timeout(120_000) });
    file = await response.blob();
  } catch {
    throw new ApiError('offline');
  }
  if (!response.ok) await check(response.status, await file.text().then(JSON.parse).catch(() => undefined));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export const surveys = () => call<{ surveys: SurveySummary[] }>('GET', '/surveys').then((r) => r.surveys);
export const createSurvey = (body: { title?: string; copyFrom?: { id: string; version: number } }) => call<SurveyDetail>('POST', '/surveys', body);
export const users = () => call<{ users: User[] }>('GET', '/users').then((r) => r.users);
export const cohorts = () => call<{ cohorts: Cohort[] }>('GET', '/cohorts').then((r) => r.cohorts);
/** 기수와 구성원. 계정 목록에는 기수가 없어 여기서 모은다. */
export async function cohortsWithMembers(): Promise<(Cohort & { members: Member[] })[]> {
  return Promise.all((await cohorts()).map((c) => call<Cohort & { members: Member[] }>('GET', `/cohorts/${c.id}`)));
}

export const isOperator = () => !!session.account?.userId && session.account.role === 'operator';
