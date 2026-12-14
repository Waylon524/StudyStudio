import type { ReactNode } from 'react'

export type StudyType = 'true_false' | 'choice' | 'fill_blank' | 'short_answer' | 'flashcard'
export type StudyAnswer = boolean | string | string[]
export type StudyAnswerImage = { id:string; name:string; mime:string; size:number; url:string; width?:number; height?:number }
export type StudyAttempt = {
  id: string
  questionId: string
  questionVersion?:number
  sequence?:number
  answer: StudyAnswer
  images?: StudyAnswerImage[]
  hintUsed?: boolean
  revealed?: boolean
  createdAt: string
  grade: { status: 'graded' | 'pending_feedback' | 'self_assessed'; correct: boolean | null }
  feedback?: string | { feedback?: string; text?: string; correct?: boolean; score?: number; createdAt?: string } | null
}
export type PracticeCategory = { unit: string; knowledgePoint: string }
export type StudyQuestion = {
  revealKind?:string
  version?:number
  previousAttempts?:StudyAttempt[]
  priorVersions?:Record<number,StudyQuestion>
  id?: string
  sourceId?: string
  setId?: string
  threadId?: string
  itemId?: string
  type: StudyType
  prompt: string
  options?: { id: string; text: string }[]
  multiple?: boolean
  answer?: StudyAnswer
  acceptedAnswers?: string[]
  explanation?: string
  tags?: string[]
  rubric?: string
  unit?: string
  knowledgePoint?: string
  organizedBy?: 'ai' | 'user'
  organizedAt?: string
  editedAt?: string
  attempts?: StudyAttempt[]
  latestAttempt?: StudyAttempt | null
  reveals?: unknown[]
}
export type CanvasRef={threadId?:string;itemId?:string;id:string;state?:unknown}
export type CanvasLayout = 'regular' | 'wide'
export type CanvasSpec = {family?:string;previous?:string;id:string;title:string;html:string;height?:number;layout?:CanvasLayout}
export type SavedCanvas = CanvasSpec & {sourceId:string;threadId:string;itemId:string;savedAt:string;lastOpenedAt?:string;lastReport?:{label:string;value?:string;createdAt:string;source:'animation_report'}}
export type UIBlock = {type: string; id?:string; html?:string; height?:number; layout?:CanvasLayout; title?: string; text?: string; content?: string; tone?: string; columns?: string[]; rows?: string[][]; prediction?:boolean; hash?:string; sourceId?:string; page?:number; items?: {title?:string;text?:string;x?:number;y?:number}[]; tabs?: {label:string;blocks:UIBlock[]}[]; blocks?: UIBlock[]; labels?: string[]; values?: number[]; kind?: string; question?: StudyQuestion}
export type StudySpec = { id?: string; title?: string; items: StudyQuestion[]; blocks?: UIBlock[] }
export type StudyRenderEntry = { itemId: string; spec: StudySpec }
export type LearningData = {
  compact?:boolean
  questionHistory?:Record<string,Record<number,StudyQuestion>>
  items: StudyQuestion[]
  attempts: StudyAttempt[]
  canvases?: SavedCanvas[]
  categories?: PracticeCategory[]
  workspacePath?: string
  importantInfo?: string
  progress?: string | Record<string, unknown>
}
export type OpenCanvasMeta = {
  savedCanvas?: SavedCanvas
  threadId?: string
  itemId?: string
}
export type StudyContextValue = {
  onOpenSource?:(id:string,page?:number)=>void
  courseId?: string
  threadId?: string | null
  itemId?: string
  revision?: number
  onLearningChange?: () => void
  onAskAgent?: (text: string, ref?:CanvasRef) => void
  onOpenCanvas?: (canvas: CanvasSpec, meta?: OpenCanvasMeta) => void
  renderMarkdown?: (text: string) => ReactNode
}
