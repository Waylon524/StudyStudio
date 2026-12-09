import type { CanvasLayout } from './canvas-schema.mjs';
import type { StudySpec, StudyQuestion, UIBlock } from '../src/study-types';

export type StudyRenderEntry = {
  itemId: string;
  spec: StudySpec;
};

export type InlineRenderDirective = {
  id: string;
  layout?: CanvasLayout;
};

export type InlineRenderSegment =
  | { kind: 'markdown'; text: string }
  | { kind: 'pending'; key: string }
  | { kind: 'render'; key: string; itemId: string; spec: StudySpec; fullSpec: StudySpec; layout?: CanvasLayout };

export function extractBlockQuestions(blocks: UIBlock[] | undefined): StudyQuestion[];
export function normalizeRenderSpec(spec: unknown): StudySpec;
export function parseInlineRenderDirective(line: string): InlineRenderDirective | null;
export function isPendingInlineRenderLine(line: string): boolean;
export function collectRenderEmbedIds(spec: unknown, itemId?: string): Array<{ id: string; type: string; title?: string }>;
export function splitInlineRenders(
  text: string,
  renders?: StudyRenderEntry[],
  options?: { streaming?: boolean; incomplete?: boolean }
): InlineRenderSegment[];
export function stripInlineRenderDirectives(
  text: string,
  renders?: StudyRenderEntry[],
  options?: { mode?: 'plain' | 'note' }
): string;
export function restoreTurnMessages(
  thread: any,
  options?: { isContinuationMessage?: (item: any, action: any) => boolean }
): Array<{
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: any[];
  renders?: StudyRenderEntry[];
  incomplete?: boolean;
}>;
