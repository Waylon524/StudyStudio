import type {MessageAttachment} from './ConversationMessages'

// Keep an in-session copy even when WebKit storage is full or disabled.
const fallback = new Map<string, string | null>()
export function readDraft<T>(key:string):T|null {
  try {
    const raw = fallback.has(key) ? fallback.get(key) : localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}
export function writeDraft(key:string, value:unknown):boolean {
  const raw = value==null ? null : JSON.stringify(value)
  try {
    if (raw===null) localStorage.removeItem(key)
    else localStorage.setItem(key,raw)
    fallback.delete(key)
    return true
  } catch {
    fallback.set(key,raw)
    return false
  }
}
export type ComposerDraft={text:string;files:MessageAttachment[]}
export type OutboxItem=ComposerDraft & {id:string}
export type ComposerState=ComposerDraft & {failed:OutboxItem[]}
export const composerKey=(course:string)=>'study-studio:draft:'+course
export function loadComposer(course:string):ComposerState {
  const saved=readDraft<ComposerState>(composerKey(course))
  return {text:saved?.text||'',files:saved?.files||[],failed:saved?.failed||[]}
}
