import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {readDraft,writeDraft} from './drafts'
import {Ellipsis,NotebookPen,Bookmark,Check,Code2,Copy,Download,Eye,Globe,MessageSquareQuote,RotateCcw,X} from 'lucide-react'
import {CanvasVersions} from './CanvasVersions'
import {session} from './canvas-session'
import {SandboxedHtmlFrame,buildStandaloneHtmlFile,type CanvasReport} from './SandboxedHtmlFrame'
import type {Source} from './CourseContextPanel'
import type {CanvasSpec} from './study-types'
import {tCurrent,useI18n} from './i18n'
import './document-reader.css'

type ReadResult={text?:string;warning?:string|null;truncated?:boolean}

type FileProps={
  kind:'file'
  courseId:string
  source:Source
  revision?:number
  visible?:boolean
  onClose:()=>void
  onAskAboutDocument?:(source:Source)=>void
}

type CanvasProps={
  kind:'canvas'
  toolsHost?:HTMLDivElement|null
  courseId:string
  threadId?:string
  itemId?:string
  onAsk?:(text:string)=>void
  onVersion?:(canvas:CanvasSpec,threadId:string,itemId:string)=>void
  canvas:CanvasSpec
  saved?:boolean
  onSave?:()=>Promise<void>
  onReport?:(report:CanvasReport)=>void
  visible?:boolean
  onClose:()=>void
  onAskAboutCanvas?:(canvas:CanvasSpec)=>void
}

export type HtmlReaderProps=FileProps|CanvasProps

export function HtmlReader(props:HtmlReaderProps){
  const {t,locale,folderDisplayName}=useI18n()
  const zh=locale==='zh-CN'
  const link=props.kind==='canvas'?session(props.courseId,props.threadId,props.itemId,props.canvas):null
  const [ask,setAsk]=useState('')
  const assets=useRef(new Map<string,string>())
  const noteKey=link?.key?link.key+':note':''
  const [note,setNote]=useState<string|null>(()=>noteKey?readDraft<string>(noteKey):null),[noteBusy,setNoteBusy]=useState(false),[noteName,setNoteName]=useState('')
  async function saveNote(){
    if(props.kind!=='canvas'||noteBusy)return
    setNoteBusy(true);setSaveError('')
    try{
      const content=buildStandaloneHtmlFile(props.canvas.title,props.canvas.html,link?.ref().state,note||'',assets.current)
      const response=await fetch('/api/courses/'+encodeURIComponent(props.courseId)+'/canvas/note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:props.canvas.title,content})})
      const data=await response.json()
      if(!response.ok)throw Error(data.error)
      writeDraft(noteKey,null);setNote(null);setNoteName(data.name)
    }catch(e){setSaveError(String(e))}finally{setNoteBusy(false)}
  }
  const [fileHtml,setFileHtml]=useState<string|null>(null)
  const [warning,setWarning]=useState<string|null>(null)
  const [truncated,setTruncated]=useState(false)
  const [loading,setLoading]=useState(props.kind==='file')
  const [refreshing,setRefreshing]=useState(false)
  const [error,setError]=useState('')
  const [viewMode,setViewMode]=useState<'preview'|'source'>('preview')
  const [run,setRun]=useState(0)
  const [reloadCount,setReloadCount]=useState(0)
  const [saving,setSaving]=useState(false)
  const [localSaved,setLocalSaved]=useState(props.kind==='canvas'?Boolean(props.saved):false)
  const [saveError,setSaveError]=useState('')
  const [copied,setCopied]=useState(false)

  const loadedKey=useRef('')
  const copyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const downloadUrls=useRef(new Map<string,ReturnType<typeof setTimeout>>())

  const fileCourseId=props.kind==='file'?props.courseId:''
  const fileSourceId=props.kind==='file'?props.source.id:''
  const filePath=props.kind==='file'?props.source.relativePath:''
  const fileRevision=props.kind==='file'?(props.revision??0):0
  const canvasId=props.kind==='canvas'?props.canvas.id:''
  const canvasHtml=props.kind==='canvas'?props.canvas.html:''
  const canvasSaved=props.kind==='canvas'?Boolean(props.saved):false
  const docKey=props.kind==='file'?`file:${fileCourseId}:${fileSourceId}:${filePath}`:`canvas:${canvasId}`

  useEffect(()=>()=>{
    if(copyTimer.current)clearTimeout(copyTimer.current)
    for(const [url,timer] of downloadUrls.current){clearTimeout(timer);URL.revokeObjectURL(url)}
    downloadUrls.current.clear()
  },[])

  useEffect(()=>{
    setLocalSaved(canvasSaved);setSaveError('')
  },[canvasSaved,canvasId,canvasHtml])

  useEffect(()=>{
    if(props.kind!=='file'){
      loadedKey.current=docKey
      setLoading(false);setRefreshing(false);setError('');setWarning(null);setTruncated(false)
      setViewMode('preview')
      return
    }
    const sameDoc=loadedKey.current===docKey
    if(!sameDoc){
      setFileHtml(null);setWarning(null);setTruncated(false);setError('')
      setViewMode('preview');setLoading(true)
    }else{
      setRefreshing(true)
    }
    const controller=new AbortController()
    const endpoint=`/api/courses/${encodeURIComponent(fileCourseId)}/files/read?path=${encodeURIComponent(filePath)}&mode=reader`
    fetch(endpoint,{signal:controller.signal})
      .then(async res=>{
        const data=await res.json()
        if(!res.ok)throw new Error(data.error||tCurrent('doc.readHtmlFailed'))
        return data as ReadResult
      })
      .then(data=>{
        if(controller.signal.aborted)return
        loadedKey.current=docKey
        const nextText=typeof data.text==='string'?data.text:''
        setFileHtml(prev=>prev===nextText?prev:nextText)
        setWarning(data.warning||null)
        setTruncated(Boolean(data.truncated))
        setError('')
      })
      .catch(err=>{
        if(err.name==='AbortError')return
        if(!sameDoc)setFileHtml(null)
        setError(err.message||tCurrent('doc.readHtmlFailed'))
      })
      .finally(()=>{
        if(!controller.signal.aborted){setLoading(false);setRefreshing(false)}
      })
    return()=>controller.abort()
  },[props.kind,fileCourseId,filePath,docKey,fileRevision,reloadCount])

  const html=props.kind==='canvas'?props.canvas.html:fileHtml
  const title=props.kind==='canvas'?props.canvas.title:props.source.name
  const subtitle=props.kind==='canvas'?t('doc.interactiveCanvas'):(props.source.folder?folderDisplayName(props.source.folder):'')
  const visible=props.visible!==false

  function reload(){
    setRun(v=>v+1)
    if(props.kind==='file')setReloadCount(v=>v+1)
  }

  async function handleSaveCanvas(){
    if(props.kind!=='canvas'||!props.onSave||localSaved||saving)return
    setSaving(true);setSaveError('')
    try{await props.onSave();setLocalSaved(true)}
    catch(err){setSaveError(err instanceof Error?err.message:t('study.canvasSaveFailed'))}
    finally{setSaving(false)}
  }

  function downloadCanvasHtml(){
    if(props.kind!=='canvas')return
    const standalone=buildStandaloneHtmlFile(props.canvas.title,props.canvas.html,link?.ref().state,note||'',assets.current)
    const blob=new Blob([standalone],{type:'text/html;charset=utf-8'})
    const url=URL.createObjectURL(blob)
    const fallbackName=t('doc.interactiveCanvas')
    const safeName=(props.canvas.title||fallbackName).replace(/[\/\\:*?"<>|]/g,'_').trim()||fallbackName
    const anchor=document.createElement('a')
    anchor.href=url;anchor.download=safeName.endsWith('.html')?safeName:`${safeName}.html`;anchor.hidden=true
    document.body.append(anchor);anchor.click();anchor.remove()
    const timer=setTimeout(()=>{URL.revokeObjectURL(url);downloadUrls.current.delete(url)},120000)
    downloadUrls.current.set(url,timer)
  }

  async function copySource(){
    if(html===null)return
    try{
      await navigator.clipboard.writeText(html)
      setCopied(true)
      if(copyTimer.current)clearTimeout(copyTimer.current)
      copyTimer.current=setTimeout(()=>setCopied(false),1800)
    }catch{}
  }

  const fileDownloadUrl=props.kind==='file'
    ?(props.source.url||`/api/courses/${encodeURIComponent(props.courseId)}/sources/${encodeURIComponent(props.source.id)}/file`)+'?download=1'
    :''

  return <section className={'doc-reader doc-reader-html'+(link?' canvas-reader':'')} aria-label={t('doc.readingHtmlAria',{title})}>
    {props.kind==='canvas'?props.toolsHost&&createPortal(<div className="viz-actions">
        {link&&<button type="button" className="doc-reader-icon" title={zh?'交互笔记':'Interactive note'} onClick={()=>{setNoteName('');setNote(note??'')}}><NotebookPen size={15}/></button>}
        {props.kind==='canvas'&&link&&props.onVersion&&<CanvasVersions courseId={props.courseId} target={link.ref()} open={props.onVersion}/>}
        {props.kind==='canvas'&&(props.onSave||localSaved)&&<button type="button" className={'doc-reader-pill-btn'+(localSaved?' is-saved':'')} onClick={()=>void handleSaveCanvas()} disabled={localSaved||saving} title={localSaved?t('doc.savedToPractice'):t('study.saveToPractice')}>
          {localSaved?<Check size={14}/>:<Bookmark size={14}/>}
          <span>{localSaved?t('app.saved'):saving?t('app.saving'):t('study.saveToPractice')}</span>
        </button>}
        {props.kind==='canvas'&&props.onAskAboutCanvas&&<button type="button" className="doc-reader-icon" onClick={()=>props.onAskAboutCanvas?.(props.canvas)} aria-label={t('doc.askCanvasTitle')} title={t('doc.askCanvasTitle')}><MessageSquareQuote size={15}/></button>}
      <details className="viz-more" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}>
       <summary title={zh?'更多操作':'More actions'} aria-label={zh?'更多操作':'More actions'}><Ellipsis size={16}/></summary>
       <div onClick={e=>{e.currentTarget.closest('details')!.open=false}}>
        <button onClick={()=>setViewMode(m=>m==='preview'?'source':'preview')}><Code2 size={15}/>{viewMode==='preview'?t('doc.viewHtmlSource'):t('doc.backToPreview')}</button>
        {viewMode==='source'&&<button onClick={()=>void copySource()}><Copy size={15}/>{copied?t('app.copied'):t('doc.copyCode')}</button>}
        <button onClick={reload}><RotateCcw size={15}/>{t('study.rerun')}</button>
        <button onClick={downloadCanvasHtml}><Download size={15}/>{t('doc.downloadStandaloneHtml')}</button>
       </div>
      </details>
    </div>,props.toolsHost):(
    <header className="doc-reader-header">
      <span className="doc-reader-badge is-html" aria-hidden="true"><Globe size={15}/></span>
      <div className="doc-reader-heading">
        <strong className="doc-reader-title" title={props.source.relativePath}>{title}</strong>
        {subtitle&&<span className="doc-reader-folder" title={subtitle}>{subtitle}</span>}
      </div>
      <div className="doc-reader-actions">
        {props.onAskAboutDocument&&<button type="button" className="doc-reader-pill-btn" onClick={()=>props.onAskAboutDocument?.(props.source)} title={t('doc.askHtmlTitle')}><MessageSquareQuote size={14}/><span>{t('doc.ask')}</span></button>}
        <button type="button" className={'doc-reader-icon'+(viewMode==='source'?' is-active':'')} aria-label={viewMode==='preview'?t('doc.viewHtmlSource'):t('doc.backToPreview')} title={viewMode==='preview'?t('doc.viewHtmlSource'):t('doc.backToPreview')} onClick={()=>setViewMode(m=>m==='preview'?'source':'preview')}>{viewMode==='preview'?<Code2 size={16}/>:<Eye size={16}/>}</button>
        {viewMode==='source'&&html!==null&&<button type="button" className="doc-reader-icon" aria-label={t('doc.copyHtmlSource')} title={copied?t('app.copied'):t('doc.copyCode')} onClick={()=>void copySource()}>{copied?<Check size={16}/>:<Copy size={15}/>}</button>}
        <button type="button" className="doc-reader-icon" aria-label={t('doc.rerunPage')} title={t('study.rerun')} disabled={loading||refreshing} onClick={reload}><RotateCcw size={15} className={refreshing?'doc-reader-spin':undefined}/></button>
        <a className="doc-reader-icon" href={fileDownloadUrl} download={props.source.name} aria-label={t('pdf.downloadNamed',{name:props.source.name})} title={t('pdf.downloadNamed',{name:props.source.name})}><Download size={16}/></a>
        <button type="button" className="doc-reader-icon" onClick={props.onClose} aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')}><X size={18}/></button>
      </div>
    </header>

    )}
    {note!==null&&<div className="viz-note"><textarea maxLength={4000} autoFocus value={note} onChange={e=>{setNote(e.target.value);if(noteKey)writeDraft(noteKey,e.target.value)}} placeholder={zh?'记录观察结果…':'Your observations…'}/><button disabled={noteBusy} onClick={saveNote}>{zh?'存为交互笔记':'Save interactive note'}</button><button disabled={noteBusy} onClick={()=>{writeDraft(noteKey,null);setNote(null)}}>{t('app.cancel')}</button></div>}
    {noteName&&<button className="viz-confirm" onClick={()=>setNoteName('')}>✓ {noteName}</button>}
    {ask&&props.kind==='canvas'&&<div className="teaching-canvas-ask-bar"><div className="teaching-canvas-ask-copy">{ask}</div>
     <div className="teaching-canvas-ask-actions"><button className="teaching-canvas-ask-send" onClick={()=>{props.onAsk?.(ask);setAsk('')}}>{zh?'发送':'Send'}</button><button className="teaching-canvas-ask-cancel" onClick={()=>setAsk('')}>{zh?'取消':'Cancel'}</button></div></div>}
    {saveError&&<div className="doc-reader-top-alert is-error" role="alert">{saveError}</div>}
    {props.kind==='file'&&(warning||truncated)&&<div className="doc-reader-top-alert is-warn" role="status">{warning||t('doc.htmlTruncated')}</div>}
    {props.kind==='file'&&error&&fileHtml!==null&&<div className="doc-reader-top-alert is-error" role="alert">{error}</div>}

    <div className="doc-reader-body">
      {loading&&html===null?<div className="doc-reader-stage doc-reader-html-stage"><div className="doc-reader-status" role="status"><span className="spinner"/>{t('doc.openingHtml')}</div></div>
      :error&&html===null?<div className="doc-reader-stage doc-reader-html-stage"><div className="doc-reader-status is-error" role="alert"><p>{error}</p><button type="button" onClick={reload}>{t('app.reload')}</button></div></div>
      :viewMode==='source'?<div className="doc-reader-stage doc-reader-md-stage"><div className="doc-reader-sheet"><pre className="doc-reader-source"><code>{html||''}</code></pre></div></div>
      :html&&html.trim()?<SandboxedHtmlFrame
        className="doc-reader-html-frame"
        html={html}
        title={title}
        runKey={run}
        mode={props.kind==='canvas'?'canvas':'document'}
        forceActive={visible}
        paused={!visible}
        loadingLabel={props.kind==='canvas'?t('study.frameOpeningCanvas'):t('study.frameRenderingPage')}
        exportAssets={link?assets.current:undefined}
        sessionKey={link?.key} priorKey={link?.prior}
        onAskRequest={props.kind==='canvas'?r=>setAsk(r.prompt):undefined}
        onReport={props.kind==='canvas'?props.onReport:undefined}
        onEscapeClose={()=>{if(window.innerWidth<900)props.onClose()}}
        onRetry={reload}
        onViewSource={()=>setViewMode('source')}
      />
      :<div className="doc-reader-stage doc-reader-html-stage"><div className="doc-reader-empty">{t('doc.htmlEmpty')}</div></div>}
    </div>
  </section>
}
