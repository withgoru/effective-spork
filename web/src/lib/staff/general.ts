/** 관리자·운영자의 일반 설문 요청(server/API.md '일반 설문') */
import type { Answers } from '../general/store';
import type { QuestionType } from '../survey/schema';
import { call } from './api';
import type { Draft } from './draft';

export type GeneralSummary = {
  id: string; title: string; anonymous: boolean; opensAt: number | null; closesAt: number | null; closed: boolean;
  rev: number; publishedAt: number | null; cohortIds: string[] | null; responses: number; invited: number;
};
export type GeneralDetail = GeneralSummary & { draft: Draft };
export type Tally = { stageId: string; questionId: string; type: QuestionType; label: string; answered: number; counts: Record<string, number>; values: unknown[] };
export type Results = GeneralSummary & {
  hidden: 'not_published' | 'open' | 'too_few' | null;
  questions?: Tally[];
  responders?: { userId: string; name: string; submittedAt: number; answers: Answers }[];
};
export type GeneralBody = { baseRev: number; draft: Draft; anonymous: boolean; cohortIds?: string[]; opensAt?: number; closesAt?: number };

export const path = (id: string) => `/general-surveys/${encodeURIComponent(id)}`;
export const generalSurveys = () => call<{ surveys: GeneralSummary[] }>('GET', '/general-surveys').then((r) => r.surveys);
export const putGeneral = (id: string, body: GeneralBody) => call<GeneralDetail>('PUT', path(id), body);

export const statusOf = (s: GeneralSummary) =>
  !s.publishedAt ? '작성 중' : s.closed ? '마감' : (s.opensAt ?? 0) > Date.now() ? '열기 전' : '진행 중';
