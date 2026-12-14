import {readDraft,writeDraft} from './drafts'
import {useState} from 'react'
import {ChevronLeft,ChevronRight,ArrowUpRight,Eye,EyeOff} from 'lucide-react'
import {useI18n} from './i18n'
import type {StudyContextValue,UIBlock} from './study-types'
import './interactive.css'

export const interactiveTypes=new Set(['comparison','interactive_steps','timeline','explorer','diagram','form','annotated_figure'])
export function InteractiveBlock({block,context,disabled}:{block:UIBlock;context:StudyContextValue;disabled:boolean}){
 const zh=useI18n().locale==='zh-CN'
 const key=context.courseId&&context.itemId?'study-studio:section:'+JSON.stringify([context.courseId,context.threadId,context.itemId,block.id||[block.type,block.title,block.items?.[0]?.title]]):''
 const [initial]=useState(()=>key?readDraft<{index:number;hidden:boolean}>(key):null)
 const [index,setIndex]=useState(initial?.index||0),[hidden,setHidden]=useState(initial?.hidden||false),[broken,fail]=useState(false)
 function select(next:number){setIndex(next);if(key)writeDraft(key,{index:next,hidden})}
 function hide(next:boolean){setHidden(next);if(key)writeDraft(key,{index,hidden:next})}
 const [answers,setAnswers]=useState<string[]>([])
 const render=context.renderMarkdown||((text:string)=>text)
 const items=block.items||[],i=Math.max(0,Math.min(index,items.length-1))
 if(!items.length||!Array.isArray(items))return null
 const {type,title}=block,figure=type==='annotated_figure',steps=type==='interactive_steps'
 const bar=<div className="viz-nav">
  <button disabled={!i} onClick={()=>select(i-1)} aria-label={zh?'上一步':'Previous'}><ChevronLeft size={15}/></button>
  <span>{i+1} / {items.length}</span>
  <button disabled={i===items.length-1} onClick={()=>select(i+1)} aria-label={zh?'下一步':'Next'}><ChevronRight size={15}/></button>
 </div>
 return <section className={'smart-block smart-'+type}>
  {(title||steps||figure)&&<header><strong>{title}</strong>{figure&&<>
   <button aria-pressed={hidden} title={zh?'自测':'Self-test'} onClick={()=>hide(!hidden)}>{hidden?<Eye size={15}/>:<EyeOff size={15}/>}</button>
   <button onClick={()=>context.onOpenSource?.(block.sourceId!,block.page)}>{zh?'原页':'PDF'} {block.page}<ArrowUpRight size={13}/></button></>}{(steps||figure)&&bar}</header>}
  {type==='form'?<form onSubmit={e=>{e.preventDefault();context.onAskAgent?.([title,...items.map((v,k)=>v.title+' · '+answers[k])].join('\n'))}}>
   {items.map((v,k)=><label key={k}>{v.title}<input required maxLength={300} placeholder={v.text} value={answers[k]||''} onChange={e=>{const next=answers.slice();next[k]=e.target.value;setAnswers(next)}}/></label>)}
   <button type="submit" disabled={disabled||!context.onAskAgent||items.some((_,k)=>!answers[k]?.trim())}>{zh?'发送到对话':'Send to chat'}</button>
  </form>:type==='comparison'?<div className="smart-columns">{items.map((v,k)=><div key={k}><strong>{v.title}</strong>{render(v.text||'')}</div>)}</div>:<>
  {figure&&context.courseId&&(broken?<p role="alert">{zh?'原页无法加载，请检查资料。':'Source page unavailable.'}</p>:
   <div className="smart-figure">
    <img loading="lazy" alt={title||'PDF'} src={'/api/courses/'+encodeURIComponent(context.courseId)+'/sources/'+block.sourceId+'/figure/'+block.page+'?hash='+block.hash} onError={()=>fail(true)}/>
    {items.map((v,k)=><button key={k} aria-pressed={i===k} style={{left:(v.x!*100)+'%',top:(v.y!*100)+'%'}} title={hidden?String(k+1):v.title} onClick={()=>select(k)}>{k+1}</button>)}
   </div>)}
  {!figure&&!steps&&<nav>{items.map((v,k)=><button key={k} aria-pressed={i===k} onClick={()=>select(k)}>{v.title}</button>)}</nav>}
  <div className="smart-detail" aria-live="polite">{hidden?<button onClick={()=>hide(false)}>{zh?'查看讲解':'Reveal'}</button>:<>{(steps||figure)&&<strong>{items[i].title}</strong>}{render(items[i].text||'')}</>}</div>
  </>}
 </section>
}
