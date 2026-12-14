import {useEffect,useRef,useState} from 'react'
import {BookOpen,Check,Code2,Copy,Download,FileText,ListTree,MessageSquareQuote,Pencil,RotateCcw,Save,X} from 'lucide-react'
import {readDraft,writeDraft} from './drafts'
import {Markdown} from './Markdown'
import {useAnimatedPresence} from './AnimatedSidebar'
import type {Source} from './CourseContextPanel'
import {tCurrent,useI18n} from './i18n'
import './document-reader.css'

type HeadingItem={index:number;level:number;text:string}
type ReadResult={text?:string;version?:string;warning?:string|null;truncated?:boolean}

type Props={
  courseId:string
  source:Source
  revision?:number
  onClose:()=>void
  onOpenSource?:(id:string,page?:number)=>void
  onAskAboutDocument?:(source:Source)=>void
  onQuoteSelection?:(source:Source,excerpt:string)=>void
  onChanged?:()=>void
}

const SYSTEM_FILES=new Set(['agents.md','学习进度.md','课程重要信息.md'])

export function MarkdownReader({courseId,source,revision=0,onClose,onOpenSource,onAskAboutDocument,onQuoteSelection,onChanged}:Props){
  const {t,folderDisplayName}=useI18n()
  const [content,setContent]=useState<string|null>(null)
  const [version,setVersion]=useState<string>('')
  const [draft,setDraft]=useState<string>('')
  const [saving,setSaving]=useState(false)
  const [savedFlag,setSavedFlag]=useState(false)
  const [warning,setWarning]=useState<string|null>(null)
  const [truncated,setTruncated]=useState(false)
  const [loading,setLoading]=useState(true)
  const [refreshing,setRefreshing]=useState(false)
  const [error,setError]=useState('')
  const [viewMode,setViewMode]=useState<'preview'|'source'|'edit'>('preview')
  const [outlineOpen,setOutlineOpen]=useState(false)
  const [headings,setHeadings]=useState<HeadingItem[]>([])
  const [reloadCount,setReloadCount]=useState(0)
  const [copied,setCopied]=useState(false)
  const [selectedExcerpt,setSelectedExcerpt]=useState('')
  const loadedKey=useRef('')
  const articleRef=useRef<HTMLElement>(null)
  const stageRef=useRef<HTMLDivElement>(null)
  const copyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)

  const docKey=`${courseId}:${source.id}:${source.relativePath}`
  const draftKey='study-studio:note:'+courseId+':'+source.id
  const viewKey=draftKey+':view'
  useEffect(()=>{if(content!==null)writeDraft(viewKey,{viewMode,outlineOpen})},[viewKey,content,viewMode,outlineOpen])
  const editing=useRef(false)
  const baseVersion=useRef('')
  const [conflict,setConflict]=useState(false)
  const [compare,setCompare]=useState(false)
  const [storageFailed,setStorageFailed]=useState(false)
  const downloadUrl=(source.url||`/api/courses/${encodeURIComponent(courseId)}/sources/${encodeURIComponent(source.id)}/file`)+'?download=1'
  const canEdit=Boolean(version)&&!truncated&&!SYSTEM_FILES.has(source.relativePath.toLowerCase())&&!source.relativePath.startsWith('待整理/')&&!source.relativePath.startsWith('课件/')

  useEffect(()=>()=>{if(copyTimer.current)clearTimeout(copyTimer.current)},[])

  useEffect(()=>{
    const sameDoc=loadedKey.current===docKey
    if(!sameDoc){
      editing.current=false
      setConflict(false);setCompare(false)
      setContent(null);setVersion('');setDraft('');setWarning(null);setTruncated(false);setError('')
      setHeadings([]);setOutlineOpen(false);setViewMode('preview');setSelectedExcerpt('');setSavedFlag(false)
      setLoading(true)
    }else{
      setRefreshing(true)
    }
    const controller=new AbortController()
    const endpoint=`/api/courses/${encodeURIComponent(courseId)}/files/read?path=${encodeURIComponent(source.relativePath)}&mode=reader`
    fetch(endpoint,{signal:controller.signal})
      .then(async res=>{
        const data=await res.json()
        if(!res.ok)throw new Error(data.error||tCurrent('doc.readMdFailed'))
        return data as ReadResult
      })
      .then(data=>{
        if(controller.signal.aborted)return
        loadedKey.current=docKey
        const nextText=typeof data.text==='string'?data.text:''
        const diskVersion=data.version||''
        setContent(nextText)
        if(!sameDoc){
          const previous=readDraft<{viewMode:string,outlineOpen:boolean}>(viewKey)
          if(previous?.viewMode==='source')setViewMode('source')
          if(previous?.outlineOpen)setOutlineOpen(true)
          const saved=readDraft<{text:string;version:string}>(draftKey)
          if(saved&&saved.text!==nextText){
            editing.current=true
            baseVersion.current=saved.version
            setVersion(saved.version);setDraft(saved.text);setViewMode('edit')
          }else if(saved)writeDraft(draftKey,null)
          else if(previous?.viewMode==='edit'&&diskVersion&&!data.truncated&&!SYSTEM_FILES.has(source.relativePath.toLowerCase())&&!source.relativePath.startsWith('待整理/')&&!source.relativePath.startsWith('课件/')){
            editing.current=true;baseVersion.current=diskVersion
            setDraft(nextText);setVersion(diskVersion);setViewMode('edit')
          }
        }
        if(editing.current){
          setConflict(diskVersion!==baseVersion.current)
        }else{
          setVersion(diskVersion);setDraft(nextText);setConflict(false)
        }
        setWarning(data.warning||null)
        setTruncated(Boolean(data.truncated))
        setError('')
      })
      .catch(err=>{
        if(err.name==='AbortError')return
        if(!sameDoc)setContent(null)
        setError(err.message||tCurrent('doc.readMdFailed'))
      })
      .finally(()=>{
        if(!controller.signal.aborted){setLoading(false);setRefreshing(false)}
      })
    return()=>controller.abort()
  },[courseId,source.relativePath,docKey,revision,reloadCount])

  useEffect(()=>{
    if(viewMode!=='preview'||content===null||!articleRef.current){setHeadings([]);return}
    const nodes=Array.from(articleRef.current.querySelectorAll<HTMLElement>('h1,h2,h3,h4'))
    const items=nodes
      .map((node,index)=>({index,level:Number(node.tagName.slice(1)),text:(node.textContent||'').trim()}))
      .filter(item=>item.text)
    setHeadings(items)
    if(items.length<2)setOutlineOpen(false)
  },[content,viewMode])

  useEffect(()=>{
    if(viewMode!=='preview'||!onQuoteSelection){setSelectedExcerpt('');return}
    const handleSelection=()=>{
      const sel=window.getSelection()
      if(!sel||sel.isCollapsed||!articleRef.current){setSelectedExcerpt('');return}
      const anchor=sel.anchorNode,focus=sel.focusNode
      if(!anchor||!focus||!articleRef.current.contains(anchor)||!articleRef.current.contains(focus)){setSelectedExcerpt('');return}
      const text=sel.toString().replace(/\s+/g,' ').trim()
      setSelectedExcerpt(text.length>=2?text.slice(0,1200):'')
    }
    document.addEventListener('selectionchange',handleSelection)
    return()=>document.removeEventListener('selectionchange',handleSelection)
  },[viewMode,onQuoteSelection])

  function scrollToHeading(index:number){
    const nodes=articleRef.current?.querySelectorAll<HTMLElement>('h1,h2,h3,h4')
    const target=nodes?.[index]
    if(target)target.scrollIntoView({behavior:'smooth',block:'start'})
  }

  async function copyContent(){
    if(content===null)return
    try{
      await navigator.clipboard.writeText(content)
      setCopied(true)
      if(copyTimer.current)clearTimeout(copyTimer.current)
      copyTimer.current=setTimeout(()=>setCopied(false),1800)
    }catch{}
  }

  function clearSavedDraft(){
    const stored=readDraft<{text:string;version:string}>(draftKey)
    if(stored?.text===draft&&stored.version===version)writeDraft(draftKey,null)
  }
  async function saveEdit(){
    if(saving||!canEdit||conflict)return
    setSaving(true);setError('');setSavedFlag(false)
    try{
      const res=await fetch(`/api/courses/${encodeURIComponent(courseId)}/files/write`,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({relativePath:source.relativePath,content:draft,version}),
      })
      const value=await res.json()
      if(res.status===409){setConflict(true);setReloadCount(v=>v+1);return}
      if(!res.ok)throw new Error(value.error||tCurrent('doc.saveMdFailed'))
      editing.current=false
      clearSavedDraft()
      setContent(value.text)
      setVersion(value.version)
      setDraft(value.text)
      setSavedFlag(true)
      setViewMode('preview')
      onChanged?.()
      setTimeout(()=>setSavedFlag(false),2000)
    }catch(err:any){
      setError(err?.message||tCurrent('doc.saveMdFailed'))
    }finally{
      setSaving(false)
    }
  }

  function cancelEdit(){
    if(saving||((draft!==content||conflict)&&!window.confirm(t('draft.discard'))))return
    editing.current=false;setConflict(false);setCompare(false);writeDraft(draftKey,null)
    setDraft(content||'');setVersion('');setError('');setViewMode('preview');setReloadCount(n=>n+1)
  }

  async function saveCopy(){
    if(saving)return
    setSaving(true)
    try{
      const res=await fetch('/api/courses/'+encodeURIComponent(courseId)+'/notes',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({title:source.name.replace(/\.[^.]+$/,'')+' (2)',content:draft,folder:'笔记'})
      })
      const result=await res.json()
      if(!res.ok)throw Error(result.error||tCurrent('doc.saveMdFailed'))
      editing.current=false;clearSavedDraft();setViewMode('preview')
      setConflict(false);setCompare(false);setError('');setReloadCount(v=>v+1)
      onChanged?.();onOpenSource?.(result.sourceId)
    }catch(err:any){setError(err.message)}finally{setSaving(false)}
  }
  function startEdit(){
    if(!canEdit||content===null)return
    editing.current=true; baseVersion.current=version
    setDraft(content)
    setError('')
    setSavedFlag(false)
    setViewMode('edit')
  }

  const folderLabel=source.folder?folderDisplayName(source.folder):''
  const dirty=viewMode==='edit'&&draft!==content
  const showOutline=outlineOpen&&viewMode==='preview'&&headings.length>=2
  const outlinePresence=useAnimatedPresence(showOutline,230)

  return <section className="doc-reader doc-reader-md" aria-label={t('doc.readingMdAria',{name:source.name})}>
    <header className="doc-reader-header">
      <span className="doc-reader-badge is-markdown" aria-hidden="true"><FileText size={15}/></span>
      <div className="doc-reader-heading">
        <strong className="doc-reader-title" title={source.relativePath}>{source.name}</strong>
        {folderLabel&&<span className="doc-reader-folder" title={folderLabel}>{folderLabel}</span>}
      </div>
      <div className="doc-reader-actions">
        {selectedExcerpt&&onQuoteSelection
          ?<button type="button" className="doc-reader-pill-btn is-quote" onMouseDown={e=>e.preventDefault()} onClick={()=>{onQuoteSelection(source,selectedExcerpt);window.getSelection()?.removeAllRanges();setSelectedExcerpt('')}} title={t('doc.quoteSelectionTitle')}>
            <MessageSquareQuote size={14}/><span>{t('doc.quoteSelection')}</span>
          </button>
          :onAskAboutDocument&&viewMode!=='edit'&&<button type="button" className="doc-reader-pill-btn" onClick={()=>onAskAboutDocument(source)} title={t('doc.askMdTitle')}><MessageSquareQuote size={14}/><span>{t('doc.ask')}</span></button>}
        {viewMode==='edit'
          ?<>
            <button type="button" className="doc-reader-pill-btn is-save" disabled={saving||!dirty||conflict||!canEdit} onClick={()=>void saveEdit()}><Save size={13}/><span>{saving?t('app.saving'):t('doc.saveEdit')}</span></button>
            <button type="button" className="doc-reader-icon" aria-label={t('app.cancel')} title={t('app.cancel')} disabled={saving} onClick={cancelEdit}><X size={16}/></button>
          </>
          :<>
            {canEdit&&<button type="button" className="doc-reader-icon" aria-label={t('doc.editMd')} title={savedFlag?t('doc.savedEdit'):t('doc.editMd')} onClick={startEdit}>{savedFlag?<Check size={15}/>:<Pencil size={15}/>}</button>}
            {viewMode==='preview'&&headings.length>=2&&<button type="button" className={'doc-reader-icon'+(outlineOpen?' is-active':'')} aria-label={t('doc.outline')} title={t('doc.outline')} aria-expanded={outlineOpen} onClick={()=>setOutlineOpen(v=>!v)}><ListTree size={16}/></button>}
            <button type="button" className={'doc-reader-icon'+(viewMode==='source'?' is-active':'')} aria-label={viewMode==='preview'?t('doc.viewMdSource'):t('doc.backToReading')} title={viewMode==='preview'?t('doc.viewMdSource'):t('doc.backToReading')} onClick={()=>setViewMode(m=>m==='preview'?'source':'preview')}>{viewMode==='preview'?<Code2 size={16}/>:<BookOpen size={16}/>}</button>
            {viewMode==='source'&&content!==null&&<button type="button" className="doc-reader-icon" aria-label={t('doc.copyMdSource')} title={copied?t('app.copied'):t('doc.copySource')} onClick={()=>void copyContent()}>{copied?<Check size={16}/>:<Copy size={15}/>}</button>}
            <button type="button" className="doc-reader-icon" aria-label={t('doc.refreshDoc')} title={t('doc.refreshDoc')} disabled={loading||refreshing} onClick={()=>setReloadCount(v=>v+1)}><RotateCcw size={15} className={refreshing?'doc-reader-spin':undefined}/></button>
            <a className="doc-reader-icon" href={downloadUrl} download={source.name} aria-label={t('pdf.downloadNamed',{name:source.name})} title={t('pdf.downloadNamed',{name:source.name})}><Download size={16}/></a>
            <button type="button" className="doc-reader-icon" onClick={onClose} aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')}><X size={18}/></button>
          </>}
      </div>
    </header>

    <div className="doc-reader-body">
      {outlinePresence.present&&<div className={'doc-reader-outline-frame'+(outlinePresence.visible?' is-open':'')} aria-hidden={!showOutline||undefined} inert={!showOutline}>
        <aside className="doc-reader-outline" aria-label={t('doc.outline')}>
          <div className="doc-reader-outline-title">{t('doc.outlineHeading')}</div>
          <ul>
            {headings.map(item=><li key={item.index} className={'level-'+item.level}>
              <button type="button" title={item.text} onClick={()=>scrollToHeading(item.index)}>{item.text}</button>
            </li>)}
          </ul>
        </aside>
      </div>}

      <div className="doc-reader-stage doc-reader-md-stage" ref={stageRef}>
        {loading&&content===null?<div className="doc-reader-status" role="status"><span className="spinner"/>{t('doc.openingMd')}</div>
        :error&&content===null?<div className="doc-reader-status is-error" role="alert"><p>{error}</p><button type="button" onClick={()=>setReloadCount(v=>v+1)}>{t('app.reload')}</button></div>
        :<div className={'doc-reader-sheet'+(viewMode==='edit'?' is-editing':'')}>
          {storageFailed&&<div role="alert" className="doc-reader-notice is-warn">{t('draft.storage')}</div>}
          {viewMode==='edit'&&(conflict||error)&&<div className="doc-reader-notice is-warn" role="alert">
            {conflict&&t('draft.conflict')}
            <div className="study-inline-tools">
              <button type="button" onClick={()=>setCompare(v=>!v)} aria-expanded={compare}>{t('draft.compare')}</button>
              <button type="button" disabled={saving} onClick={()=>void saveCopy()}>{t('draft.copy')}</button>
              <button type="button" disabled={saving} onClick={cancelEdit}>{t('draft.reload')}</button>
            </div>
            {compare&&<pre className="study-version-view">{content}</pre>}
          </div>}
          {error&&<div className="doc-reader-notice is-error" role="alert">{error}</div>}
          {(warning||truncated)&&<div className="doc-reader-notice is-warn" role="status">{warning||t('doc.mdTruncated')}</div>}
          {viewMode==='edit'
            ?<textarea
              className="doc-reader-editor"
              aria-label={t('doc.editMdAria',{name:source.name})}
              value={draft}
              spellCheck={false}
              disabled={saving}
              onChange={e=>{const text=e.target.value;setDraft(text);setStorageFailed(!writeDraft(draftKey,text===content&&!conflict?null:{text,version:baseVersion.current}))}}
              onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(dirty)void saveEdit()}}}
            />
            :viewMode==='source'?<pre className="doc-reader-source"><code>{content||''}</code></pre>
            :content&&content.trim()?<article className="doc-reader-markdown" ref={articleRef}>
              <Markdown text={content} allowStudy={false} onOpenSource={onOpenSource}/>
            </article>
            :<div className="doc-reader-empty">{t('doc.mdEmpty')}</div>}
        </div>}
      </div>
    </div>
  </section>
}
