import {useEffect,useRef,useState} from 'react'
import {BookOpen,ChevronLeft,ChevronRight,Download,MessageSquareQuote,RotateCcw,X} from 'lucide-react'
import type {Source} from './CourseContextPanel'
import {tCurrent,useI18n} from './i18n'
import './document-reader.css'

type EpubSectionSummary={section:number;title:string;member?:string}
type EpubImageRef={member:string;name:string;alt?:string;caption?:string;order?:number;url:string}
type EpubResponse={
  sourceId:string
  name:string
  sectionCount:number
  sections?:EpubSectionSummary[]
  section:number
  title:string
  text:string
  textTruncated?:boolean
  imageRefs?:EpubImageRef[]
  warnings?:string[]
}

type Props={
  courseId:string
  source:Source
  section?:number
  onSectionChange?:(section:number)=>void
  onClose:()=>void
  onAskAboutDocument?:(source:Source,section?:number,title?:string)=>void
  onQuoteSelection?:(source:Source,excerpt:string)=>void
}

export function EpubReader({courseId,source,section=1,onSectionChange,onClose,onAskAboutDocument,onQuoteSelection}:Props){
  const {t,folderDisplayName}=useI18n()
  const [currentSection,setCurrentSection]=useState(Math.max(1,section))
  const [sections,setSections]=useState<EpubSectionSummary[]>([])
  const [sectionCount,setSectionCount]=useState(0)
  const [data,setData]=useState<EpubResponse|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [reloadCount,setReloadCount]=useState(0)
  const [selectedExcerpt,setSelectedExcerpt]=useState('')
  const loadedSource=useRef('')
  const articleRef=useRef<HTMLElement>(null)
  const stageRef=useRef<HTMLDivElement>(null)

  const docKey=`${courseId}:${source.id}`
  const downloadUrl=(source.url||`/api/courses/${encodeURIComponent(courseId)}/sources/${encodeURIComponent(source.id)}/file`)+'?download=1'

  useEffect(()=>{
    if(section>=1&&section!==currentSection)setCurrentSection(section)
  },[section])

  useEffect(()=>{
    const sameSource=loadedSource.current===docKey
    if(!sameSource){
      setSections([]);setSectionCount(0);setData(null);setSelectedExcerpt('')
    }
    setLoading(true);setError('')
    const controller=new AbortController()
    const needToc=!sameSource||!sections.length
    const url=`/api/courses/${encodeURIComponent(courseId)}/epub?sourceId=${encodeURIComponent(source.id)}&section=${currentSection}${needToc?'&toc=1':''}`
    fetch(url,{signal:controller.signal})
      .then(async res=>{
        const value=await res.json()
        if(!res.ok)throw new Error(value.error||tCurrent('doc.readEpubFailed'))
        return value as EpubResponse
      })
      .then(value=>{
        if(controller.signal.aborted)return
        loadedSource.current=docKey
        setData(value)
        if(Array.isArray(value.sections)&&value.sections.length)setSections(value.sections)
        if(value.sectionCount)setSectionCount(value.sectionCount)
        if(stageRef.current)stageRef.current.scrollTop=0
      })
      .catch(err=>{
        if(err.name==='AbortError')return
        setError(err.message||tCurrent('doc.readEpubFailed'))
      })
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return()=>controller.abort()
  },[courseId,source.id,docKey,currentSection,reloadCount])

  useEffect(()=>{
    if(!onQuoteSelection){setSelectedExcerpt('');return}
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
  },[onQuoteSelection])

  function goToSection(next:number){
    const max=sectionCount||sections.length||1
    const bounded=Math.max(1,Math.min(max,next))
    setCurrentSection(bounded)
    setSelectedExcerpt('')
    onSectionChange?.(bounded)
  }

  const folderLabel=source.folder?folderDisplayName(source.folder):''
  const total=sectionCount||sections.length||1
  const paragraphs=(data?.text||'').split(/\n{2,}/).map(part=>part.trim()).filter(Boolean)

  return <section className="doc-reader doc-reader-epub" aria-label={t('doc.readingEpubAria',{name:source.name})}>
    <header className="doc-reader-header">
      <span className="doc-reader-badge is-epub" aria-hidden="true"><BookOpen size={15}/></span>
      <div className="doc-reader-heading">
        <strong className="doc-reader-title" title={source.relativePath}>{source.name}</strong>
        {folderLabel&&<span className="doc-reader-folder" title={folderLabel}>{folderLabel}</span>}
      </div>
      <div className="doc-reader-actions">
        {selectedExcerpt&&onQuoteSelection
          ?<button type="button" className="doc-reader-pill-btn is-quote" onMouseDown={e=>e.preventDefault()} onClick={()=>{onQuoteSelection(source,selectedExcerpt);window.getSelection()?.removeAllRanges();setSelectedExcerpt('')}} title={t('doc.quoteSelectionTitle')}>
            <MessageSquareQuote size={14}/><span>{t('doc.quoteSelection')}</span>
          </button>
          :onAskAboutDocument&&<button type="button" className="doc-reader-pill-btn" onClick={()=>onAskAboutDocument(source,currentSection,data?.title)} title={t('doc.askEpubTitle')}><MessageSquareQuote size={14}/><span>{t('doc.ask')}</span></button>}
        <button type="button" className="doc-reader-icon" aria-label={t('doc.refreshDoc')} title={t('doc.refreshDoc')} disabled={loading} onClick={()=>setReloadCount(v=>v+1)}><RotateCcw size={15} className={loading?'doc-reader-spin':undefined}/></button>
        <a className="doc-reader-icon" href={downloadUrl} download={source.name} aria-label={t('pdf.downloadNamed',{name:source.name})} title={t('pdf.downloadNamed',{name:source.name})}><Download size={16}/></a>
        <button type="button" className="doc-reader-icon" onClick={onClose} aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')}><X size={18}/></button>
      </div>
    </header>

    <div className="doc-reader-epub-nav">
      <button type="button" disabled={loading||currentSection<=1} onClick={()=>goToSection(currentSection-1)}>
        <ChevronLeft size={14}/><span>{t('doc.epubPrev')}</span>
      </button>
      {sections.length>0
        ?<select aria-label={t('doc.epubSectionSelectAria')} value={currentSection} disabled={loading} onChange={e=>goToSection(Number(e.target.value))}>
          {sections.map(item=><option key={item.section} value={item.section}>{item.section}. {item.title}</option>)}
        </select>
        :<span style={{fontSize:12,color:'#7a746b'}}>{t('doc.epubSectionCounter',{current:currentSection,total})}</span>}
      <button type="button" disabled={loading||currentSection>=total} onClick={()=>goToSection(currentSection+1)}>
        <span>{t('doc.epubNext')}</span><ChevronRight size={14}/>
      </button>
    </div>

    <div className="doc-reader-body">
      <div className="doc-reader-stage doc-reader-md-stage" ref={stageRef}>
        {loading&&!data?<div className="doc-reader-status" role="status"><span className="spinner"/>{t('doc.openingEpub')}</div>
        :error&&!data?<div className="doc-reader-status is-error" role="alert"><p>{error}</p><button type="button" onClick={()=>setReloadCount(v=>v+1)}>{t('app.reload')}</button></div>
        :<div className="doc-reader-sheet">
          {error&&<div className="doc-reader-notice is-error" role="alert">{error}</div>}
          {data?.textTruncated&&<div className="doc-reader-notice is-warn" role="status">{t('doc.epubTruncated')}</div>}
          <article className="doc-reader-markdown" ref={articleRef}>
            {data?.title&&<h1 style={{fontSize:20,margin:'0 0 16px',paddingBottom:10,borderBottom:'1px solid #eeebe4',color:'#201f1c'}}>{data.title}</h1>}
            {paragraphs.length>0
              ?<div className="markdown">{paragraphs.map((para,index)=><p key={index} style={{whiteSpace:'pre-wrap'}}>{para}</p>)}</div>
              :<div className="doc-reader-empty">{t('doc.epubEmptySection')}</div>}
            {Boolean(data?.imageRefs?.length)&&<div className="doc-reader-epub-images">
              {data!.imageRefs!.map(img=><figure key={img.member}>
                <img src={img.url} alt={img.alt||img.caption||img.name} loading="lazy"/>
                {(img.caption||img.alt)&&<figcaption>{img.caption||img.alt}</figcaption>}
              </figure>)}
            </div>}
          </article>
        </div>}
      </div>
    </div>
  </section>
}
