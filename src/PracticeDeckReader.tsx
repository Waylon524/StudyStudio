import {readDraft,writeDraft} from './drafts'
import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ChevronLeft,ChevronRight,Download,GraduationCap,Layers,MessageSquareQuote,RotateCcw,Sparkles,X} from 'lucide-react'
import {evaluateQuestionReview,exportAnkiTsv,exportPracticeMarkdown,summarizeUnitMastery} from '../shared/practice-review.mjs'
import {QuestionCard,StudyProvider,latestFor,useCourseLearning} from './StudyComponents'
import type {StudyQuestion} from './study-types'
import {useI18n} from './i18n'
import './document-reader.css'
import './practice-deck.css'

export type PracticeDeckMode='due'|'mistakes'|'unanswered'|'flashcards'|'all'

type Props={
  workspaceKey?:string
  questionIds?:string[]
  courseId:string
  courseName:string
  threadId:string|null
  revision?:number
  initialMode?:PracticeDeckMode
  initialUnit?:string
  onClose:()=>void
  onLearningChange:()=>void
  onAskAgent:(text:string)=>void
  renderMarkdown:(text:string)=>ReactNode
}

function downloadBlob(filename:string,content:string,mime:string){
  const blob=new Blob([content],{type:mime})
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url
  link.download=filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),4000)
}

export function PracticeDeckReader({
  workspaceKey,questionIds,courseId,courseName,threadId,revision,initialMode='due',initialUnit='',
  onClose,onLearningChange,onAskAgent,renderMarkdown
}:Props){
  const {locale,t,collator}=useI18n()
  const {data,loading}=useCourseLearning(courseId,revision)
  const draftKey='study-studio:deck:'+courseId+':'+workspaceKey
  const [saved]=useState(()=>readDraft<{mode:PracticeDeckMode,unit:string,index:number,ids:string[],round:number,reviewId:string,order?:{session:string;ids:string[]}}>(draftKey))
  const [mode,setMode]=useState<PracticeDeckMode>(saved?.mode||initialMode)
  const [unit,setUnit]=useState(saved?.unit??initialUnit)
  const [index,setIndex]=useState(saved?.index||0)
  const [exportOpen,setExportOpen]=useState(false)
  const [sessionAnsweredIds,setSessionAnsweredIds]=useState<Set<string>>(()=>new Set(saved?.ids))
  const exportRef=useRef<HTMLDivElement>(null)

  useEffect(()=>{
    if(!exportOpen)return
    const onDown=(e:PointerEvent)=>{if(!exportRef.current?.contains(e.target as Node))setExportOpen(false)}
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setExportOpen(false)}
    document.addEventListener('pointerdown',onDown)
    document.addEventListener('keydown',onKey)
    return()=>{document.removeEventListener('pointerdown',onDown);document.removeEventListener('keydown',onKey)}
  },[exportOpen])

  const items=data.items||[]
  const attempts=data.attempts||[]
  const summary=useMemo(()=>summarizeUnitMastery(items,attempts),[items,attempts])

  const units=useMemo(()=>{
    const set=new Set<string>()
    for(const item of items){const u=(item.unit||'').trim();if(u)set.add(u)}
    return [...set].sort((a,b)=>collator.compare(a,b))
  },[items,collator])

  const [round,setRound]=useState(saved?.round||0)
  const session=JSON.stringify([courseId,mode,unit,round])
  const lastSession=useRef(session)
  const reviewId=useMemo(()=>lastSession.current===session&&saved?.reviewId||crypto.randomUUID(),[session])
  const [order,setOrder]=useState<{session:string;ids:string[]}|undefined>(saved?.order)
  const deck=useMemo(()=>{
    const nowMs=Date.now()
    const enriched=items
      .filter(q=>!questionIds||questionIds.includes(q.id!))
      .filter(q=>!unit||(q.unit||'').trim()===unit)
      .map(q=>({question:q,review:evaluateQuestionReview(q,attempts,nowMs)}))
    if(order?.session===session){
      const map=new Map(enriched.map(row=>[row.question.id,row]))
      return order.ids.flatMap(id=>map.get(id)??[])
    }
    const filtered=enriched.filter(({question,review})=>{
      if(mode==='due')return review.isDue
      if(mode==='mistakes')return review.isMistake
      if(mode==='unanswered')return review.mastery==='unanswered'
      if(mode==='flashcards')return question.type==='flashcard'
      return true
    })
    // Prioritize mistakes and overdue items first in review modes.
    if(mode==='due'||mode==='mistakes'){
      filtered.sort((a,b)=>{
        if(a.review.isMistake!==b.review.isMistake)return a.review.isMistake?-1:1
        return (a.review.nextReviewAt??0)-(b.review.nextReviewAt??0)
      })
    }
    return filtered
  },[items,attempts,mode,unit,order,session,questionIds])
  useEffect(()=>{
    if(!loading&&deck.length&&order?.session!==session)setOrder({session,ids:deck.map(row=>row.question.id!)})
  },[deck,loading,order,session])

  const safeIndex=deck.length?Math.min(index,deck.length-1):0
  const current=deck[safeIndex]||null

  useEffect(()=>{
    if(lastSession.current!==session){lastSession.current=session;setIndex(0);setSessionAnsweredIds(new Set());return}
    if(workspaceKey)writeDraft(draftKey,{mode,unit,round,index,order,reviewId,ids:[...sessionAnsweredIds]})
  },[draftKey,session,order,index,reviewId,sessionAnsweredIds])

  const prev=useCallback(()=>setIndex(i=>Math.max(0,i-1)),[])
  const next=useCallback(()=>setIndex(i=>Math.min(Math.max(0,deck.length-1),i+1)),[deck.length])

  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey)return
      const tag=(e.target as HTMLElement|null)?.tagName
      if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||(e.target as HTMLElement|null)?.isContentEditable)return
      if(e.key==='ArrowLeft'){e.preventDefault();prev()}
      else if(e.key==='ArrowRight'){e.preventDefault();next()}
    }
    window.addEventListener('keydown',onKey)
    return()=>window.removeEventListener('keydown',onKey)
  },[prev,next])

  function askTutorReview(){
    const weak=deck.filter(entry=>entry.review.isMistake||entry.review.mastery==='needs_review').slice(0,5)
    const scopeText=unit?t('deck.reviewScopeUnit',{unit}):t('deck.reviewScopeCurrent')
    if(!weak.length){
      onAskAgent(t('deck.askTutorGeneral',{scope:scopeText}))
      return
    }
    const topics=[...new Set(weak.map(e=>e.question.knowledgePoint||e.question.unit||e.question.prompt.slice(0,40)))].slice(0,4).join('、')
    onAskAgent(t('deck.askTutorWeak',{scope:scopeText,count:weak.length,topics}))
  }

  function handleExport(kind:'anki'|'md-answers'|'md-blank'){
    setExportOpen(false)
    const targetItems:StudyQuestion[]=deck.length?deck.map(d=>d.question):items
    const safeCourse=(courseName||'study-studio').replace(/[\/\\:*?"<>|]/g,' ').trim()||'study-studio'
    if(kind==='anki'){
      downloadBlob(`${safeCourse}-anki.tsv`,exportAnkiTsv(targetItems,{courseName,locale}),'text/tab-separated-values;charset=utf-8')
    }else if(kind==='md-answers'){
      downloadBlob(`${safeCourse}-review.md`,exportPracticeMarkdown(targetItems,{courseName,includeAnswers:true,locale}),'text/markdown;charset=utf-8')
    }else{
      downloadBlob(`${safeCourse}-quiz.md`,exportPracticeMarkdown(targetItems,{courseName,includeAnswers:false,locale}),'text/markdown;charset=utf-8')
    }
  }

  const modeTabs:Array<{id:PracticeDeckMode;label:string;count?:number}>=[
    {id:'due',label:t('deck.mode.due'),count:summary.overall.dueCount},
    {id:'mistakes',label:t('deck.mode.mistakes'),count:summary.overall.mistakeCount},
    {id:'unanswered',label:t('deck.mode.unanswered'),count:summary.overall.unanswered},
    {id:'flashcards',label:t('deck.mode.flashcards'),count:items.filter(q=>q.type==='flashcard').length},
    {id:'all',label:t('deck.mode.all'),count:items.length},
  ]

  return <section className="doc-reader practice-deck-reader" aria-label={t('deck.aria')}>
    <header className="doc-reader-header">
      <span className="doc-reader-badge is-practice" aria-hidden="true"><GraduationCap size={15}/></span>
      <div className="doc-reader-heading">
        <strong className="doc-reader-title">{t('deck.title')}</strong>
        <span className="doc-reader-folder">{t('deck.masterySummary',{mastered:summary.overall.mastered,total:summary.overall.total,due:summary.overall.dueCount})}</span>
      </div>
      <div className="doc-reader-actions">
        <button type="button" className="doc-reader-pill-btn" onClick={askTutorReview} disabled={!items.length} title={t('deck.askTutorTitle')}>
          <MessageSquareQuote size={14}/><span>{t('deck.askTutor')}</span>
        </button>
        <div className="practice-export-wrap" ref={exportRef}>
          <button type="button" className={'doc-reader-icon'+(exportOpen?' is-active':'')} aria-label={t('deck.export')} aria-expanded={exportOpen} title={t('deck.export')} disabled={!items.length} onClick={()=>setExportOpen(v=>!v)}>
            <Download size={16}/>
          </button>
          {exportOpen&&<div className="practice-export-menu" role="menu">
            <button type="button" role="menuitem" onClick={()=>handleExport('anki')}><Layers size={13}/><span>{t('deck.exportAnki')}</span></button>
            <button type="button" role="menuitem" onClick={()=>handleExport('md-answers')}><Download size={13}/><span>{t('deck.exportMdWithAnswers')}</span></button>
            <button type="button" role="menuitem" onClick={()=>handleExport('md-blank')}><Download size={13}/><span>{t('deck.exportMdBlank')}</span></button>
          </div>}
        </div>
        <button type="button" className="doc-reader-icon" onClick={onClose} aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')}><X size={18}/></button>
      </div>
    </header>

    <div className="practice-deck-controls">
      <div className="practice-deck-modes" role="tablist" aria-label={t('deck.modeAria')}>
        {modeTabs.map(tab=><button key={tab.id} type="button" role="tab" aria-selected={mode===tab.id} className={mode===tab.id?'is-active':undefined} onClick={()=>setMode(tab.id)}>
          <span>{tab.label}</span>
          {Boolean(tab.count)&&<small>{tab.count}</small>}
        </button>)}
      </div>
      {units.length>0&&<select className="practice-deck-unit" aria-label={t('deck.unitFilterAria')} value={unit} onChange={e=>setUnit(e.target.value)}>
        <option value="">{t('deck.allUnits')}</option>
        {units.map(u=><option key={u} value={u}>{u}</option>)}
      </select>}
    </div>

    <div className="practice-deck-stage">
      {loading&&!items.length?<div className="doc-reader-status"><span className="spinner"/>{t('app.loading')}</div>
      :!deck.length?<div className="practice-deck-empty">
        <div className="practice-deck-empty-icon"><Sparkles size={22}/></div>
        <h3>{mode==='due'?t('deck.emptyDueTitle'):mode==='mistakes'?t('deck.emptyMistakesTitle'):t('deck.emptyTitle')}</h3>
        <p>{mode==='due'?t('deck.emptyDueDesc'):mode==='mistakes'?t('deck.emptyMistakesDesc'):t('deck.emptyDesc')}</p>
        {mode!=='all'&&items.length>0&&<button type="button" className="practice-deck-switch-btn" onClick={()=>setMode('all')}>{t('deck.viewAllQuestions')}</button>}
      </div>
      :current&&<div className="practice-deck-card-wrap">
        <div className="practice-deck-meta">
          <span className="practice-deck-counter">{safeIndex+1} / {deck.length}</span>
          {(current.question.unit||current.question.knowledgePoint)&&<span className="practice-deck-topic">
            {[current.question.unit,current.question.knowledgePoint].filter(Boolean).join(' · ')}
          </span>}
          <span className={'practice-deck-badge is-'+current.review.mastery}>
            {t('deck.mastery.'+current.review.mastery as any)}
          </span>
        </div>
        <div className="practice-deck-progress" aria-hidden="true">
          <div style={{width:`${Math.round(((safeIndex+1)/deck.length)*100)}%`}}/>
        </div>
        <StudyProvider value={{
          courseId,
          threadId:current.question.threadId||threadId||undefined,
          itemId:current.question.itemId,
          onAskAgent,
          onLearningChange,
          renderMarkdown,
        }}>
          <QuestionCard
            question={current.question}
            number={safeIndex+1}
            key={session}
            reviewId={reviewId}
            latestAttempt={sessionAnsweredIds.has(current.question.id!)?latestFor(current.question,attempts):null}
            onAskAgent={onAskAgent}
            onSaved={()=>{
              if(current.question.id)setSessionAnsweredIds(prev=>new Set(prev).add(current.question.id!))
            }}
          />
        </StudyProvider>
        {sessionAnsweredIds.has(current.question.id!)&&current.review.nextReviewAt!==null&&
          <div className="study-footnote">{current.review.isDue?t('analytics.again'):t('analytics.next',{date:new Date(current.review.nextReviewAt).toLocaleDateString(locale)})}</div>}
        <div className="practice-deck-nav">
          <button type="button" onClick={prev} disabled={safeIndex===0}><ChevronLeft size={15}/><span>{t('deck.prev')}</span></button>
          <span className="practice-deck-session-stat">
            {sessionAnsweredIds.size>0?t('deck.sessionCompleted',{count:sessionAnsweredIds.size}):t('deck.keyboardHint')}
          </span>
          {safeIndex<deck.length-1
            ?<button type="button" className="is-primary" onClick={next}><span>{t('deck.next')}</span><ChevronRight size={15}/></button>
            :<button type="button" className="is-primary" onClick={()=>setRound(n=>n+1)}><RotateCcw size={14}/><span>{t('deck.restartDeck')}</span></button>}
        </div>
      </div>}
    </div>
  </section>
}
