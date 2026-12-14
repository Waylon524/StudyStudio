import {useCallback,useEffect,useRef,useState} from 'react'
import type {CSSProperties} from 'react'
import {Bookmark,Check,Maximize2,Minimize2,PanelRight,RotateCcw,Send,X} from 'lucide-react'
import {SandboxedHtmlFrame,buildCanvasDocument,type CanvasAskRequest,type CanvasReport} from './SandboxedHtmlFrame'
import {useI18n} from './i18n'
import type {CanvasSpec} from './study-types'
import './teaching-canvas.css'

export {buildCanvasDocument}

type Props={
  sessionKey?:string
  priorKey?:string
  canvas:CanvasSpec
  layout?:'regular'|'wide'
  onSave?:()=>Promise<void>
  saved?:boolean
  onReport?:(report:CanvasReport)=>void
  onAskAgent?:(text:string)=>void
  onOpenInReader?:()=>void
}

export function TeachingCanvas({sessionKey,priorKey,canvas,layout,onSave,saved=false,onReport,onAskAgent,onOpenInReader}:Props){
  const {t}=useI18n()
  const expandButton=useRef<HTMLButtonElement>(null),shell=useRef<HTMLDivElement>(null),container=useRef<HTMLElement>(null)
  const [run,setRun]=useState(0),[expanded,setExpanded]=useState(false),[saving,setSaving]=useState(false),[localSaved,setLocalSaved]=useState(saved)
  const [saveError,setSaveError]=useState('')
  const [measuredHeight,setMeasuredHeight]=useState<number|null>(null)
  const [pendingAsk,setPendingAsk]=useState<CanvasAskRequest|null>(null)
  const effectiveLayout=layout||canvas.layout||'regular'
  const initialHeight=Number.isInteger(canvas.height)?Math.min(900,Math.max(240,canvas.height!)):420
  const maxInlineHeight=effectiveLayout==='wide'?920:820
  const displayHeight=measuredHeight!==null?Math.max(160,Math.min(maxInlineHeight,measuredHeight)):initialHeight
  const [placeholderHeight,setPlaceholderHeight]=useState(displayHeight+40)

  useEffect(()=>{setLocalSaved(saved);setSaveError('')},[saved,canvas.id,canvas.html])
  useEffect(()=>{setMeasuredHeight(null);setPendingAsk(null)},[canvas.id,canvas.html,run])
  useEffect(()=>{
    if(!expanded)return
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null,overflow=document.body.style.overflow
    document.body.style.overflow='hidden';expandButton.current?.focus()
    const keydown=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();setExpanded(false)}}
    window.addEventListener('keydown',keydown,true)
    return()=>{document.body.style.overflow=overflow;window.removeEventListener('keydown',keydown,true);previous?.focus()}
  },[expanded])

  const handleResize=useCallback((nextHeight:number)=>{
    setMeasuredHeight(prev=>prev!==null&&Math.abs(prev-nextHeight)<4?prev:nextHeight)
  },[])

  const handleAskRequest=useCallback((request:CanvasAskRequest)=>{
    if(!onAskAgent)return
    setPendingAsk(request)
  },[onAskAgent])

  function confirmAsk(){
    if(!pendingAsk||!onAskAgent)return
    const prompt=pendingAsk.prompt
    setPendingAsk(null)
    if(expanded)setExpanded(false)
    onAskAgent(prompt)
  }

  function toggleExpanded(){if(!expanded)setPlaceholderHeight(container.current?.getBoundingClientRect().height||displayHeight+40);setExpanded(value=>!value)}
  function openInReader(){if(expanded)setExpanded(false);onOpenInReader?.()}
  async function save(){if(!onSave||localSaved||saving)return;setSaving(true);setSaveError('');try{await onSave();setLocalSaved(true)}catch(error){setSaveError(error instanceof Error?error.message:t('study.canvasSaveFailed'))}finally{setSaving(false)}}
  function focusEdge(last=false){const controls=shell.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');const target=last?controls?.[controls.length-1]:controls?.[0];target?.focus()}
  const style={'--teaching-canvas-height':displayHeight+'px',...(expanded?{height:placeholderHeight}:{})} as CSSProperties
  const rootClass='teaching-canvas'+(effectiveLayout==='wide'?' is-wide':'')+(measuredHeight!==null?' is-auto-sized':'')
  return <section className={rootClass} ref={container} style={style} data-canvas-id={canvas.id}>
    {expanded&&<div className="teaching-canvas-backdrop" onClick={()=>setExpanded(false)}/>}
    <div className={'teaching-canvas-shell'+(expanded?' is-expanded':'')} ref={shell} role={expanded?'dialog':undefined} aria-modal={expanded||undefined} aria-label={expanded?canvas.title:undefined}>
      {expanded&&<span tabIndex={0} className="sr-only" onFocus={()=>focusEdge(true)}/>}
      <header className="teaching-canvas-toolbar"><strong title={canvas.title}>{canvas.title}</strong><div className="teaching-canvas-actions">
        {(onSave||localSaved)&&<button type="button" className="teaching-canvas-save" title={localSaved?t('study.canvasSavedAria'):t('study.saveToPractice')} onClick={()=>void save()} disabled={localSaved||saving} aria-label={localSaved?t('study.canvasSavedAria'):saving?t('study.canvasSavingAria'):t('study.saveToPractice')}>{localSaved?<Check size={14}/>:<Bookmark size={14}/>}<span>{localSaved?t('app.saved'):saving?t('app.saving'):t('study.saveToPractice')}</span></button>}
        {onOpenInReader&&<button type="button" className="teaching-canvas-reader-btn" onClick={openInReader} aria-label={t('study.openInRightReaderTitle')} title={t('study.openInRightReaderTitle')}><PanelRight size={14}/><span>{t('study.openInRightReader')}</span></button>}
        <button type="button" className="teaching-canvas-icon" onClick={()=>setRun(value=>value+1)} aria-label={t('study.rerunAnimation')} title={t('study.rerun')}><RotateCcw size={14}/></button>
        <button type="button" ref={expandButton} className="teaching-canvas-icon" onClick={toggleExpanded} aria-label={expanded?t('study.collapseCanvas'):t('study.expandCanvas')} title={expanded?t('study.collapseCanvas'):t('study.expandCanvas')}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
      </div></header>
      <SandboxedHtmlFrame
        sessionKey={sessionKey} priorKey={priorKey}
        html={canvas.html}
        title={canvas.title}
        runKey={run}
        mode="canvas"
        layout={effectiveLayout}
        forceActive={expanded}
        onReport={onReport}
        onResize={expanded?undefined:handleResize}
        onAskRequest={onAskAgent?handleAskRequest:undefined}
        onEscapeClose={()=>setExpanded(false)}
        onRetry={()=>setRun(value=>value+1)}
      />
      {pendingAsk&&<div className="teaching-canvas-ask-bar" role="region" aria-label={pendingAsk.title||t('study.canvasAskConfirmTitle')}>
        <div className="teaching-canvas-ask-copy">
          <strong>{pendingAsk.title||t('study.canvasAskConfirmTitle')}</strong>
          <span>{pendingAsk.prompt}</span>
        </div>
        <div className="teaching-canvas-ask-actions">
          <button type="button" className="teaching-canvas-ask-send" onClick={confirmAsk}><Send size={12}/><span>{t('study.canvasAskSend')}</span></button>
          <button type="button" className="teaching-canvas-ask-cancel" onClick={()=>setPendingAsk(null)} aria-label={t('study.canvasAskCancel')}><X size={13}/></button>
        </div>
      </div>}
      {saveError&&<p className="teaching-canvas-save-error" role="alert">{saveError}</p>}
      {expanded&&<span tabIndex={0} className="sr-only" onFocus={()=>focusEdge()}/>}
    </div>
  </section>
}
