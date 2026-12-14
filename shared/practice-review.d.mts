import type { StudyAttempt, StudyQuestion } from '../src/study-types'

export type MasteryLevel = 'unanswered' | 'pending' | 'needs_review' | 'assisted' | 'self_assessed' | 'mastered'

export interface QuestionReviewState {
  mastery: MasteryLevel
  isMistake: boolean
  isDue: boolean
  nextReviewAt: number | null
  intervalDays: number
  ease: number
  attemptCount: number
  latestAttempt: StudyAttempt | null
}

export interface MasteryCounts {
  total: number
  mastered: number
  assisted: number
  selfAssessed: number
  needsReview: number
  pending: number
  unanswered: number
  dueCount: number
  mistakeCount: number
}

export interface UnitMasterySummary extends MasteryCounts {
  unit: string
}

export function evaluateQuestionReview(
  question: StudyQuestion,
  allAttempts?: readonly StudyAttempt[],
  nowMs?: number
): QuestionReviewState

export function summarizeUnitMastery(
  items: readonly StudyQuestion[],
  attempts?: readonly StudyAttempt[],
  nowMs?: number
): { overall: MasteryCounts; units: UnitMasterySummary[] }

type ReviewPeriod={total:number;independent:number;correct:number;assisted:number;self:number;pending:number}
export function reviewAnalytics(items:readonly StudyQuestion[],now?:number):{week:ReviewPeriod;month:ReviewPeriod;upcoming:number;weak:Array<[string,number]>}

export function exportAnkiTsv(
  items: readonly StudyQuestion[],
  options?: { courseName?: string; locale?: string }
): string

export function exportPracticeMarkdown(
  items: readonly StudyQuestion[],
  options?: { courseName?: string; includeAnswers?: boolean; locale?: string }
): string
