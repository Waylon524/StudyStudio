import {memo,useMemo,useState,type ReactNode} from 'react'
import {BookmarkPlus,Check,Copy,ExternalLink,FileText} from 'lucide-react'
import {Markdown} from './Markdown'
import {StudyProvider,StudySpecBlock} from './StudyComponents'
import {splitInlineRenders,stripInlineRenderDirectives} from '../shared/inline-render.mjs'
import {useI18n} from './i18n'
import type {CanvasLayout,CanvasSpec,OpenCanvasMeta,StudyContextValue,StudyRenderEntry,StudySpec} from './study-types'

export type MessageAttachment={id:string;name:string;mime:string;scope?:'chat'|'material';url?:string;warning?:string}
export type ConversationMessage={id:string;role:'user'|'assistant';text:string;attachments?:MessageAttachment[];renders?:StudyRenderEntry[];streaming?:boolean;incomplete?:boolean}
type Props={
  messages:ConversationMessage[]
  courseId:string
  threadId:string|null
  onLearningChange:()=>void
  onAskAgent:(text:string)=>void
  onOpenSource:(id:string,page?:number)=>void
  onOpenAttachment:(attachment:MessageAttachment)=>void
  onOpenCanvas?:(canvas:CanvasSpec,meta?:OpenCanvasMeta)=>void
  onNoteSaved?:(sourceId:string)=>void
  searchMatchIds?:Set<string>
  activeSearchMessageId?:string|null
  renderMarkdown:(text:string)=>ReactNode
}
type MessageProps=Omit<Props,'messages'|'searchMatchIds'|'activeSearchMessageId'>&{
  message:ConversationMessage
  isSearchMatch?:boolean
  isActiveSearchMatch?:boolean
}

const PURE_STUDY_FENCE=/^`{3,}(?:study|ui)\s*\n[\s\S]*\n`{3,}\s*$/

function deriveNoteTitle(text:string,fallback:string){
  const cleaned=text.replace(/`{3,}(?:study|ui)\s*\n[\s\S]*?\n`{3,}/g,'').trim()
  const heading=/^#{1,4}\s+(.+)$/m.exec(cleaned)?.[1]
  const firstLine=heading||cleaned.split(/\n+/).map(line=>line.trim()).find(line=>line&&!/^[-*>]?\s*```/.test(line))||''
  const plain=firstLine
    .replace(/!\[[^\]]*\]\([^)]*\)/g,'')
    .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
    .replace(/[`*_~#>]+/g,'')
    .replace(/\$\$?([^$]+)\$\$?/g,'$1')
    .replace(/[\/\\:*?"<>|]/g,' ')
    .replace(/\s+/g,' ')
    .trim()
  return (plain.slice(0,48).trim()||fallback)
}

type InlineRenderSlotProps={
  baseContext:StudyContextValue
  itemId:string
  spec:StudySpec
  fullSpec:StudySpec
  layout?:CanvasLayout
}

function sameSpecSlice(a:StudySpec,b:StudySpec){
  if(a===b)return true
  if(a.id!==b.id||a.title!==b.title)return false
  const ab=a.blocks,bb=b.blocks
  if(Boolean(ab)!==Boolean(bb))return false
  if(ab&&bb){
    if(ab.length!==bb.length)return false
    for(let i=0;i<ab.length;i++)if(ab[i]!==bb[i])return false
  }
  const ai=a.items,bi=b.items
  if(ai.length!==bi.length)return false
  for(let i=0;i<ai.length;i++)if(ai[i]!==bi[i])return false
  return true
}

const InlineRenderSlot=memo(function InlineRenderSlot({baseContext,itemId,spec,fullSpec,layout}:InlineRenderSlotProps){
  const entryContext=useMemo(()=>({...baseContext,itemId}),[baseContext,itemId])
  return <StudyProvider value={entryContext}><StudySpecBlock spec={spec} fullSpec={fullSpec} layout={layout}/></StudyProvider>
},(prev,next)=>
  prev.baseContext===next.baseContext
  &&prev.itemId===next.itemId
  &&prev.layout===next.layout
  &&prev.fullSpec===next.fullSpec
  &&sameSpecSlice(prev.spec,next.spec)
)

// Existing message objects are retained when the live tail changes. Neither
// typing nor reader updates need to revisit the saved conversation subtree.
const Message=memo(function Message({
  message,courseId,threadId,onLearningChange,onAskAgent,onOpenSource,onOpenAttachment,onOpenCanvas,onNoteSaved,
  isSearchMatch=false,isActiveSearchMatch=false,renderMarkdown
}:MessageProps){
  const {t}=useI18n()
  const [copied,setCopied]=useState(false)
  const [savingNote,setSavingNote]=useState(false)
  const [savedNote,setSavedNote]=useState<{sourceId:string;name:string}|null>(null)
  const [saveError,setSaveError]=useState('')
  const context=useMemo(()=>({courseId,threadId:threadId||undefined,itemId:message.id,onLearningChange,onAskAgent,onOpenCanvas,renderMarkdown}),[courseId,threadId,message.id,onLearningChange,onAskAgent,onOpenCanvas,renderMarkdown])
  const segments=useMemo(()=>
    message.role==='assistant'
      ?splitInlineRenders(message.text,message.renders,{streaming:Boolean(message.streaming),incomplete:Boolean(message.incomplete)})
      :[]
  ,[message.role,message.text,message.renders,message.streaming,message.incomplete])
  const lastMarkdownIndex=useMemo(()=>{
    for(let i=segments.length-1;i>=0;i--)if(segments[i].kind==='markdown')return i
    return -1
  },[segments])
  const cleanCopyText=useMemo(()=>
    message.role==='assistant'?stripInlineRenderDirectives(message.text,message.renders,{mode:'plain'}):message.text
  ,[message.role,message.text,message.renders])
  const showActions=message.role==='assistant'&&!message.streaming&&!message.incomplete&&Boolean(cleanCopyText.trim())&&!PURE_STUDY_FENCE.test(message.text.trim())

  async function copyReply(){
    try{
      await navigator.clipboard.writeText(cleanCopyText)
      setCopied(true)
      setTimeout(()=>setCopied(false),1800)
    }catch{}
  }

  async function saveAsNote(){
    if(savingNote)return
    setSavingNote(true);setSaveError('')
    try{
      const noteContent=stripInlineRenderDirectives(message.text,message.renders,{mode:'note'})
      const title=deriveNoteTitle(cleanCopyText,t('msg.defaultNoteTitle'))
      const res=await fetch('/api/courses/'+encodeURIComponent(courseId)+'/notes',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({title,content:noteContent,folder:'笔记'}),
      })
      const value=await res.json()
      if(!res.ok)throw new Error(value.error||t('msg.saveNoteFailed'))
      setSavedNote({sourceId:value.sourceId,name:value.name})
      onLearningChange()
      onNoteSaved?.(value.sourceId)
    }catch(error:any){
      setSaveError(error?.message||t('msg.saveNoteFailed'))
    }finally{
      setSavingNote(false)
    }
  }

  const className='message '+message.role+(message.streaming?' is-streaming':'')+(isSearchMatch?' is-search-match':'')+(isActiveSearchMatch?' is-search-current':'')
  return <article className={className} aria-busy={message.streaming||undefined} data-message-id={message.id}>
    {message.role==='user'
      ?<div className="user-bubble">{message.text}{!!message.attachments?.length&&<div className="message-attachments">{message.attachments.map(attachment=><button key={attachment.id} type="button" aria-label={t('composer.viewAttachment',{name:attachment.name})} onClick={()=>onOpenAttachment(attachment)}>{attachment.mime?.startsWith('image/')?<img src={attachment.url||'/api/courses/'+encodeURIComponent(courseId)+'/attachments/'+encodeURIComponent(attachment.id)} alt={attachment.name}/>:<FileText size={18}/>}<span>{attachment.name}</span></button>)}</div>}</div>
      :<>
        {segments.map((segment,index)=>{
          if(segment.kind==='markdown'){
            return <StudyProvider key={'md-'+index} value={context}><Markdown text={segment.text} streaming={Boolean(message.streaming&&index===lastMarkdownIndex)} incomplete={message.incomplete} allowStudy={!message.incomplete} onOpenSource={onOpenSource}/></StudyProvider>
          }
          if(segment.kind==='render'){
            return <InlineRenderSlot key={segment.key} baseContext={context} itemId={segment.itemId} spec={segment.spec} fullSpec={segment.fullSpec} layout={segment.layout}/>
          }
          return null
        })}
        {message.incomplete&&<span className="answer-incomplete">{t('app.replyIncomplete')}</span>}
        {showActions&&<div className={'message-actions'+(savedNote||saveError?' is-visible':'')}>
          <button type="button" className="message-action-btn" onClick={()=>void copyReply()} title={t('msg.copyMarkdownTitle')}>
            {copied?<Check size={13}/>:<Copy size={13}/>}
            <span>{copied?t('app.copied'):t('msg.copyMarkdown')}</span>
          </button>
          {savedNote
            ?<button type="button" className="message-action-btn is-saved" onClick={()=>onOpenSource(savedNote.sourceId)} title={savedNote.name}>
              <Check size={13}/>
              <span>{t('msg.openSavedNote')}</span>
              <ExternalLink size={11}/>
            </button>
            :<button type="button" className="message-action-btn" disabled={savingNote} onClick={()=>void saveAsNote()} title={t('msg.saveAsNoteTitle')}>
              <BookmarkPlus size={13}/>
              <span>{savingNote?t('app.saving'):t('msg.saveAsNote')}</span>
            </button>}
          {saveError&&<span className="message-action-error" role="alert">{saveError}</span>}
        </div>}
      </>}
  </article>
})

export const ConversationMessages=memo(function ConversationMessages({messages,searchMatchIds,activeSearchMessageId,...context}:Props){
  return <>{messages.map(message=><Message key={message.id} message={message} isSearchMatch={Boolean(searchMatchIds?.has(message.id))} isActiveSearchMatch={activeSearchMessageId===message.id} {...context}/>)}</>
})
