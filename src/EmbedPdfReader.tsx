import { localEngine } from '@embedpdf/engine'
import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PDFViewer, Panel, ToolbarItem, type Viewer, type ViewerConfig, type Layout, type CommandDefinition, type EmbedPdfViewerElement } from '@embedpdf/viewer-react'
import { BookmarkPlus, Check, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, Highlighter, LoaderCircle, MessageSquareQuote, RefreshCw, Search, X } from 'lucide-react'
import { useAnimatedPresence } from './AnimatedSidebar'
import type { PdfAnnotation } from '../shared/pdf-markup.mjs'
import type { PdfReaderProps, PdfRegionSelection } from './PdfReader'
import type { PdfOutlineNode } from '../shared/pdf-outline.mjs'
import { pdfAnnotationFont } from './embedPdfAnnotationMapping'
import { useEmbedPdfAnnotations } from './useEmbedPdfAnnotations'
import { useEmbedPdfOutline, type EmbedPdfOutlineUpdate } from './useEmbedPdfOutline'
import { exportAnnotatedPdf } from './exportAnnotatedPdf'
import { installPageFrameRetention } from './embedPdfFrameRetention'
import { LOCALE_META, tCurrent, useI18n } from './i18n'
import './embed-pdf-reader.css'

export type EmbedPdfReaderProps = PdfReaderProps & {
  annotationUpdates?: {sourceId:string;page:number;revision:number}
  outlineUpdates?: EmbedPdfOutlineUpdate
  /** A host can retain the original reader as a recovery path. */
  onViewerError?: () => void
  onFocusQuestion?: () => void
  onNoteSaved?: (sourceId:string) => void
}

// Register before restoring annotations. A global CJK fallback can break source-page rendering.
// Local study materials remain immutable on disk; allow in-memory outline & annotation sync even
// when a source PDF carries owner-permission flags or signatures.
const engine = () => localEngine({fonts:[pdfAnnotationFont],signedDocumentPolicy:'permit'})
const viewerScope:ViewerConfig['scope'] = ['*']
const fonts:ViewerConfig['fonts'] = [{...pdfAnnotationFont,label:'思源黑体'}]
const plugins:ViewerConfig['plugins'] = {
  stage:{flow:'paged',spread:'none',zoom:{mode:'fit-width'},turnGestures:false,scrollChaining:false},
  actions:{javascript:{enabled:false},openSequence:'off',triggers:{document:false,page:false,annotation:false}},
  annotation:{editable:['free-text','square','circle','line','highlight','underline'],afterCreate:{select:true,tool:'default',editText:true},tools:[{id:'free-text',defaults:{fontFamily:pdfAnnotationFont.key,fontSize:18,fontColor:'#000000'}},{id:'line',defaults:{strokeWidth:2}},{id:'square',defaults:{strokeWidth:2}},{id:'circle',defaults:{strokeWidth:2}},{id:'highlight',defaults:{color:'#e9b818',opacity:0.4}},{id:'underline',defaults:{color:'#d52d29'}}]},
}
const features:ViewerConfig['features'] = {
  annotations:false,'annotations.text':true,'annotations.highlight':true,'annotations.markup':true,shapes:true,snapshots:true,
  comments:false,stamps:false,signatures:false,forms:false,pages:false,
  attachments:false,redaction:false,measurement:false,
  'outline.editing':false,'documents.open':false,'documents.tabs':false,'documents.download':false,
}
// The viewer retains its own adaptive toolbar, popovers, text editor and handles.
// Only the supported, persisted annotation kinds have creation buttons.
function readerLayout(layout:Layout){
  return layout.tabs('never').removeBar(['annotate','shapes','insert','form','redact','measure','pager','outline']).addBar('main',{
    place:'bottom',
    start:[{id:'navigation',importance:5,items:['panel:thumbnails','panel:outline']}],
    center:[{id:'study-tools',importance:3,titleKey:'study.tools',collapse:'menu',items:['tool:pointer','tool:highlight','tool:underline','tool:free-text','tool:line','tool:square','tool:circle','tool:snapshot','history:undo','history:redo']}],
    end:[{id:'zoom',importance:4,items:[{custom:'zoom',command:'menu:zoom',variants:['inline','button']}]},{id:'search',importance:3,items:['panel:search']}],
  }).addBar('outline-actions',{
    place:{panel:'outline'},
    start:[{id:'regenerate',importance:5,items:[{custom:'study-outline-regenerate',grow:true}]}],
  }).addBar('outline',{
    place:{panel:'outline'},
    start:[{id:'filter',items:[{custom:'outline-filter',variants:['wide','narrow']}]}],
    end:[{id:'items',items:['outline:add','outline:expand-all','outline:collapse-all']}],
  }).panel('thumbnails',{present:{compact:'overlay',medium:'overlay',expanded:'dock'}}).panel('outline',{present:{compact:'overlay',medium:'overlay',expanded:'dock'}}).add('study:quote-text',{to:'selection',group:'selection'}).add('study:quote-region',{to:'snapshot',group:'snapshot'})
}
type ReaderAppState={isComposing:()=>boolean;focusQuestion:()=>void;canFocusQuestion:()=>boolean;quoteRegion:()=>void;canQuoteRegion:()=>boolean}
const hiddenTools = ['tool:insert-text','tool:replace-text','tool:callout','tool:arrow','tool:polyline','tool:polygon','tool:cloud','tool:ink','tool:ink-highlight','tool:note','tool:link','tool:strikeout','tool:squiggly']
const commands:ViewerConfig<ReaderAppState>['commands'] = [
  {id:'panel:outline',visible:context=>context.viewer.documents.getActive()?.status==='ready',enabled:context=>context.viewer.documents.getActive()?.status==='ready'},
  ...hiddenTools.map(id=>({id,visible:()=>false,enabled:()=>false})),
  ...['highlight','underline','free-text','line','square','circle','snapshot'].map((tool):CommandDefinition<ReaderAppState>=>({
    id:'tool:'+tool,
    ...(tool==='snapshot'?{label:'框选区域',labelKey:'study.region'}:{iconAccent:()=>null}),
    run:async context=>{
      // The native edit handler consumes the next page gesture while editing.
      // End that session at an explicit tool change, never during an IME draft.
      if(context.appState.isComposing())return
      const annotation=context.tryGet('annotation')
      const ending=annotation?.text.getEditing()?annotation.text.end({signal:context.signal}):null
      // text.end clears its session synchronously; its returned promise saves it.
      context.tryGet('interaction')?.activateTool(tool)
      if(ending)await ending
    },
  })),
  ...['text','region'].map((kind):CommandDefinition<ReaderAppState>=>({
    id:'study:quote-'+kind,label:'引用到对话',labelKey:'study.quote',icon:'comment',
    visible:context=>context.appState.canFocusQuestion(),
    enabled:context=>kind==='region'?context.appState.canQuoteRegion():context.appState.canFocusQuestion(),
    run:context=>kind==='region'?context.appState.quoteRegion():context.appState.focusQuestion(),
  })),
]
const strings:ViewerConfig['strings'] = {
  en:{'study.region':'Select region','study.tools':'More annotation tools','study.quote':'Quote in chat'},
  'zh-CN':{'study.region':'框选区域','study.tools':'更多批注工具','study.quote':'引用到对话'},
}

/** A separate instance owns one course/document, including every viewer listener. */
export function EmbedPdfReader(props:EmbedPdfReaderProps){
  return <ReaderBoundary key={JSON.stringify([props.courseId,props.source.id,props.source.url])} onError={props.onReaderError} onFallback={props.onViewerError}><DocumentReader {...props}/></ReaderBoundary>
}

function DocumentReader(props:EmbedPdfReaderProps){
  const {courseId,source,page,textSelectionReset=0,regionSelection,annotationUpdates,outlineUpdates,onAskSelection,onClose,onViewerError}=props
  const {locale,t}=useI18n()
  const [viewer,setViewer]=useState<Viewer|null>(null)
  const [error,setError]=useState('')
  const [pageCount,setPageCount]=useState(0)
  const [pageDraft,setPageDraft]=useState(String(page||1))
  const [downloadOpen,setDownloadOpen]=useState(false)
  const [exporting,setExporting]=useState(false)
  const [downloadError,setDownloadError]=useState('')
  const [confirmRegenerateOpen,setConfirmRegenerateOpen]=useState(false)
  const [notesDrawerOpen,setNotesDrawerOpen]=useState(false)
  const notesPresence=useAnimatedPresence(notesDrawerOpen,230)
  const [notesAuthorFilter,setNotesAuthorFilter]=useState<'all'|'user'|'agent'>('all')
  const [allPagesAnnotations,setAllPagesAnnotations]=useState<Array<{page:number;annotations:PdfAnnotation[]}>>([])
  const [loadingNotes,setLoadingNotes]=useState(false)
  const [savingNotesMd,setSavingNotesMd]=useState(false)
  const [savedNotesSourceId,setSavedNotesSourceId]=useState<string|null>(null)
  const [notesError,setNotesError]=useState('')
  const root=useRef<HTMLElement>(null)
  const viewerElement=useRef<EmbedPdfViewerElement|null>(null)
  const viewerRef=useRef<Viewer|null>(null)
  const stagedRegion=useRef<PdfRegionSelection|null>(null)
  const downloadMenu=useRef<HTMLDivElement>(null)
  const downloadTrigger=useRef<HTMLButtonElement>(null)
  const regenerateCancelRef=useRef<HTMLButtonElement>(null)
  const exportAbort=useRef<AbortController|null>(null)
  const exportBusy=useRef(false)
  const alive=useRef(true)
  const downloadUrls=useRef(new Map<string,ReturnType<typeof setTimeout>>())
  const callbacks=useRef(props)
  const lastRead=useRef(0)
  const localGesture=useRef(false)
  const suppressClear=useRef(false)
  const composing=useRef(false)
  callbacks.current=props
  viewerRef.current=viewer
  const currentRegion=():PdfRegionSelection|null=>{
    const currentViewer=viewerRef.current,snapshot=currentViewer?.tryGet('render')?.getSnapshot(),stage=currentViewer?.tryGet('stage')
    if(!currentViewer||!snapshot||!stage)return null
    const index=currentViewer.documents.getPageIndex(snapshot.page),layout=currentViewer.documents.getPage(snapshot.page)
    if(!layout||index!==stage.getCurrentPageIndex())return null
    const {width,height}=layout.size
    const x=Math.max(0,Math.min(1,snapshot.rect.x/width)),y=Math.max(0,Math.min(1,snapshot.rect.y/height))
    const w=Math.min(1-x,snapshot.rect.width/width),h=Math.min(1-y,snapshot.rect.height/height)
    return w>0&&h>0?{sourceId:callbacks.current.source.id,page:index+1,region:{x,y,width:w,height:h}}:null
  }
  const canQuoteRegion=()=>!!callbacks.current.onRegionSelectionChange&&!!currentRegion()
  const appState=useMemo<ReaderAppState>(()=>({
    isComposing:()=>composing.current,
    focusQuestion:()=>callbacks.current.onFocusQuestion?.(),
    canFocusQuestion:()=>!!callbacks.current.onFocusQuestion,
    canQuoteRegion,
    quoteRegion:()=>{const selection=currentRegion();if(!selection||!callbacks.current.onRegionSelectionChange)return;callbacks.current.onRegionSelectionChange(selection);callbacks.current.onFocusQuestion?.()},
  }),[])
  const ready=useCallback((next:Viewer)=>setViewer(next),[])
  const annotations=useEmbedPdfAnnotations({viewer,courseId,sourceId:source.id,annotationUpdates})
  const outlineSync=useEmbedPdfOutline({
    viewer,
    courseId,
    sourceId:source.id,
    locale,
    readyForWrites:annotations.status!=='loading'&&annotations.status!=='error'&&!exporting,
    outlineUpdates,
  })
  const outlineGenerating=outlineSync.generation.status==='generating'
  const useSlottedOutline=Boolean(outlineSync.fallbackNeeded&&outlineSync.customItems)
  useEffect(()=>{
    const el=viewerElement.current
    if(!el)return
    if(useSlottedOutline)el.setAttribute('data-study-custom-outline-panel','')
    else el.removeAttribute('data-study-custom-outline-panel')
  },[viewer,useSlottedOutline])
  useEffect(()=>{
    if(!confirmRegenerateOpen)return
    regenerateCancelRef.current?.focus()
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        event.preventDefault()
        event.stopPropagation()
        setConfirmRegenerateOpen(false)
      }
    }
    document.addEventListener('keydown',onKey,true)
    return()=>document.removeEventListener('keydown',onKey,true)
  },[confirmRegenerateOpen])

  useEffect(()=>{
    if(!viewer)return
    let disposeDocument=()=>{}
    let alive=true
    const attach=()=>{
      const info=viewer.documents.getActive()
      if(info?.status!=='ready')return
      disposeDocument()
      const doc=viewer.forDocument(info.id),stage=doc.get('stage'),selection=doc.get('selection'),render=doc.get('render')
      let disposed=false
      setPageCount(info.pageCount)
      const requested=Math.max(0,Math.min(info.pageCount-1,(callbacks.current.page||1)-1))
      stage.goToPage(requested,{behavior:'instant'})
      if(requested+1!==callbacks.current.page)callbacks.current.onPageChange(requested+1)
      const pageChanged=stage.onPageChanged(({pageIndex})=>{
        stagedRegion.current=null;render.clearSnapshot()
        if(pageIndex>=0&&pageIndex+1!==callbacks.current.page)callbacks.current.onPageChange(pageIndex+1)
      })
      const committed=selection.onCommitted(({range})=>{
        const first=viewer.documents.getPageIndex(range.start.page,info.id)
        const last=viewer.documents.getPageIndex(range.end.page,info.id)
        const current=stage.getCurrentPageIndex()
        // Quotes always name one real PDF page, never text from menus or sidebars.
        if(first!==current||last!==current)return
        const request=++lastRead.current
        void selection.readTextInRange(range).then(text=>{
          if(alive&&!disposed&&request===lastRead.current&&text.trim())callbacks.current.onTextSelectionChange?.({sourceId:source.id,page:current+1,text:text.trim()})
        }).catch(()=>{/* Copy-restricted PDFs remain readable. */})
      })
      const cleared=selection.onCleared(()=>{
        ++lastRead.current
        if(!suppressClear.current&&localGesture.current)callbacks.current.onTextSelectionChange?.(null)
      })
      const snapshot=render.onSnapshotChanged(({snapshot})=>{
        if(!snapshot){stagedRegion.current=null;return}
        // Snapshot images are viewer-owned; Agent uses the normalized source region.
        void snapshot.image.catch(()=>{})
        const index=viewer.documents.getPageIndex(snapshot.page,info.id)
        const layout=viewer.documents.getPage(snapshot.page,info.id)
        if(!layout||index<0)return
        const {width,height}=layout.size
        const x=Math.max(0,Math.min(1,snapshot.rect.x/width)),y=Math.max(0,Math.min(1,snapshot.rect.y/height))
        const w=Math.min(1-x,snapshot.rect.width/width),h=Math.min(1-y,snapshot.rect.height/height)
        if(w>0&&h>0&&index===stage.getCurrentPageIndex())stagedRegion.current={sourceId:source.id,page:index+1,region:{x,y,width:w,height:h}}
      })
      disposeDocument=()=>{disposed=true;pageChanged();committed();cleared();snapshot()}
      setError('')
    }
    const opened=viewer.documents.onOpened(attach)
    const failed=viewer.documents.onOpenFailed(({error})=>{
      const message=error.message||tCurrent('pdf.openFailed')
      setError(message);callbacks.current.onReaderError?.(message)
    })
    attach()
    return()=>{alive=false;++lastRead.current;opened();failed();disposeDocument()}
  },[viewer,source.id])

  useEffect(()=>{setPageDraft(String(page||1));stagedRegion.current=null;viewer?.tryGet('render')?.clearSnapshot()},[viewer,page])
  useEffect(()=>{
    const stage=viewer?.tryGet('stage')
    if(stage&&stage.getCurrentPageIndex()!==page-1)stage.goToPage(Math.max(0,page-1),{behavior:'instant'})
  },[viewer,page])
  useEffect(()=>{
    ++lastRead.current;suppressClear.current=true
    stagedRegion.current=null;viewer?.tryGet('render')?.clearSnapshot()
    viewer?.tryGet('selection')?.clear()
    suppressClear.current=false
  },[viewer,textSelectionReset])
  useEffect(()=>{
    if(!regionSelection){stagedRegion.current=null;viewer?.tryGet('render')?.clearSnapshot()}
  },[viewer,regionSelection])
  useEffect(()=>{
    const pointer=(event:PointerEvent)=>{
      const path=event.composedPath()
      localGesture.current=!!root.current&&path.includes(root.current)&&!path.some(node=>node instanceof HTMLElement&&(node.matches('button,input,textarea,select,[contenteditable="true"],[role="button"],[role="menuitem"]')))
    }
    const compositionStart=()=>{composing.current=true},compositionEnd=()=>{composing.current=false}
    const element=root.current
    element?.addEventListener('compositionstart',compositionStart,true)
    element?.addEventListener('compositionend',compositionEnd,true)
    window.document.addEventListener('pointerdown',pointer,true)
    return()=>{window.document.removeEventListener('pointerdown',pointer,true);element?.removeEventListener('compositionstart',compositionStart,true);element?.removeEventListener('compositionend',compositionEnd,true)}
  },[])
  useEffect(()=>{
    if(!viewer)return
    const keydown=(event:KeyboardEvent)=>{
      if(callbacks.current.keyboardEnabled===false||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!['ArrowLeft','ArrowRight'].includes(event.key))return
      if(window.document.querySelector('[aria-modal="true"]'))return
      const path=event.composedPath()
      if(path.some(node=>node instanceof HTMLElement&&(node.isContentEditable||node.matches('button,input,textarea,select,a,[role="button"],[role="textbox"],[role="slider"],[role="spinbutton"],[role="menu"],[role="menuitem"],[role="option"]'))))return
      // A global page shortcut must leave the composer's caret and other UI alone.
      const active=window.document.activeElement
      if(active&&active!==window.document.body&&!root.current?.contains(active))return
      const stage=viewer.tryGet('stage')
      if(!stage)return
      event.preventDefault();event.stopPropagation()
      if(event.key==='ArrowRight')stage.nextPage({behavior:'instant'});else stage.previousPage({behavior:'instant'})
    }
    window.document.addEventListener('keydown',keydown,true)
    return()=>window.document.removeEventListener('keydown',keydown,true)
  },[viewer])
  useEffect(()=>{
    const shadow=viewerElement.current?.shadowRoot
    if(!viewer||!shadow)return
    // The SDK exposes the whole panel-header as a part, not its switcher.
    // Scope this to navigation panels only; their bottom buttons and Escape close them.
    const style=document.createElement('style')
    style.dataset.studyNavigationHeader='true'
    style.textContent=[
      '[data-epdf-panel="thumbnails"] [data-epdf-panel-header],[data-epdf-panel="outline"] [data-epdf-panel-header]{display:none}',
      ':host([data-study-custom-outline-panel]) [data-epdf-panel="outline"] [data-bar="outline"]{display:none}',
      '[data-epdf-panel="outline"] [data-bar="outline-actions"]{padding:8px}',
      '[data-epdf-panel="outline"] [data-bar="outline-actions"] slot[name="item:study-outline-regenerate"]{display:flex;width:100%}',
      '[data-bar="main"] [part~="toolbar-button"]{color:#171717;background:transparent;border:none;box-shadow:none;outline:none}',
      '[data-bar="main"] [part~="toolbar-button"]:hover:not(:disabled){background:rgba(23,23,23,.06);box-shadow:none}',
      '[data-bar="main"] :is([part~="toolbar-button-active"],[part~="toolbar-button"][aria-pressed="true"],[part~="toolbar-button"][aria-expanded="true"]),[data-bar="main"] :is([part~="toolbar-button-active"],[part~="toolbar-button"][aria-pressed="true"],[part~="toolbar-button"][aria-expanded="true"]):hover:not(:disabled){color:var(--accent,#c8795c);background:transparent;border:none;box-shadow:none}',
      '[data-bar="main"] [part~="toolbar-button"]:disabled,[data-bar="main"] [part~="toolbar-button"]:disabled:hover{color:#9ca3af;opacity:1;background:transparent;box-shadow:none}',
      '[data-bar="main"] [part~="toolbar-button"]:focus-visible{outline:2px solid var(--accent,#c8795c);outline-offset:2px}',
      '[data-bar="main"] [part~="toolbar-button"] svg{color:currentColor}',
      '@keyframes study-epdf-bar-in{from{opacity:0;transform:translateY(-8px) scale(.985)}to{opacity:1;transform:none}}',
      '@keyframes study-epdf-scrim-in{from{opacity:0}to{opacity:1}}',
      '[data-epdf-panel][data-present="bar"]{animation:study-epdf-bar-in .2s cubic-bezier(.22,.8,.25,1) both}',
      '[data-epdf-scrim]{animation:study-epdf-scrim-in .18s ease both}',
      '@media(prefers-reduced-motion:reduce){[data-epdf-panel][data-present="bar"],[data-epdf-scrim]{animation:none}}',
    ].join('')
    shadow.append(style)
    const stopMotion=installPanelMotion(viewer,viewerElement.current!)
    const stopFrames=installPageFrameRetention(viewer,viewerElement.current!)
    return()=>{stopFrames();stopMotion();style.remove()}
  },[viewer])
  useEffect(()=>{
    if(!downloadOpen)return
    const outside=(event:PointerEvent)=>{if(!downloadMenu.current?.contains(event.target as Node))setDownloadOpen(false)}
    downloadMenu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();setDownloadOpen(false);downloadTrigger.current?.focus();return}
      if(!downloadMenu.current?.contains(event.target as Node)||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return
      const items=Array.from(downloadMenu.current.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'))
      if(!items.length)return
      event.preventDefault()
      const index=items.indexOf(document.activeElement as HTMLElement)
      const next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length
      items[next]?.focus()
    }
    document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true)
    return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true)}
  },[downloadOpen])
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;exportAbort.current?.abort();for(const [url,timer] of downloadUrls.current){clearTimeout(timer);URL.revokeObjectURL(url)}downloadUrls.current.clear()}},[])
  const navigate=(value:number)=>{const stage=viewer?.tryGet('stage');if(!stage||!Number.isFinite(value))return null;const index=Math.max(0,Math.min(stage.getPageCount()-1,Math.round(value)-1));stage.goToPage(index,{behavior:'instant'});return index+1}
  const commitPage=()=>{const value=pageDraft.trim(),target=/^\d+$/.test(value)?navigate(Number(value)):null;setPageDraft(String(target??page??1))}
  const downloadAnnotated=async()=>{
    if(exportBusy.current||composing.current||!viewer||annotations.status==='loading'||annotations.status==='error')return
    exportBusy.current=true;setExporting(true);setDownloadError('');setDownloadOpen(false);downloadTrigger.current?.focus()
    const controller=new AbortController();exportAbort.current=controller
    try{
      const blob=await exportAnnotatedPdf({viewer,courseId,sourceId:source.id,sourceUrl:source.url,signal:controller.signal})
      if(!alive.current||controller.signal.aborted)return
      const url=URL.createObjectURL(blob),anchor=document.createElement('a')
      const suffix=outlineSync.hasCustomOutline?t('pdf.exportWithOutlineSuffix'):t('pdf.exportSuffix')
      anchor.href=url;anchor.download=source.name.replace(/\.pdf$/i,'')+suffix+'.pdf';anchor.hidden=true
      document.body.append(anchor);anchor.click();anchor.remove()
      const timer=setTimeout(()=>{URL.revokeObjectURL(url);downloadUrls.current.delete(url)},300000)
      downloadUrls.current.set(url,timer)
    }catch(reason){if(alive.current&&!controller.signal.aborted)setDownloadError(reason instanceof Error?reason.message:t('pdf.exportFailed'))}
    finally{exportBusy.current=false;if(alive.current)setExporting(false);if(exportAbort.current===controller)exportAbort.current=null}
  }
  useEffect(()=>{
    if(!notesDrawerOpen)return
    const controller=new AbortController()
    setLoadingNotes(true);setNotesError('')
    fetch('/api/courses/'+encodeURIComponent(courseId)+'/pdf-annotations?'+new URLSearchParams({sourceId:source.id,all:'1'}),{signal:controller.signal})
      .then(async res=>{const value=await res.json();if(!res.ok)throw new Error(value.error||tCurrent('pdf.annotationSyncFailed'));return value})
      .then(value=>{if(!controller.signal.aborted)setAllPagesAnnotations(Array.isArray(value.pages)?value.pages:[])})
      .catch(err=>{if(err.name!=='AbortError'&&!controller.signal.aborted)setNotesError(err.message||tCurrent('pdf.annotationSyncFailed'))})
      .finally(()=>{if(!controller.signal.aborted)setLoadingNotes(false)})
    return()=>controller.abort()
  },[notesDrawerOpen,courseId,source.id,annotations.status,annotationUpdates?.revision])

  const filteredAnnotationPages=useMemo(()=>allPagesAnnotations.map(group=>({
    page:group.page,
    annotations:group.annotations.filter(a=>notesAuthorFilter==='all'||(notesAuthorFilter==='agent'?a.author==='agent':a.author!=='agent')),
  })).filter(group=>group.annotations.length>0),[allPagesAnnotations,notesAuthorFilter])

  const totalAnnotationCount=useMemo(()=>allPagesAnnotations.reduce((sum,g)=>sum+g.annotations.length,0),[allPagesAnnotations])

  const annotationKindLabel=(kind:PdfAnnotation['kind'])=>{
    if(kind==='highlight')return t('pdf.annotKind.highlight')
    if(kind==='underline')return t('pdf.annotKind.underline')
    if(kind==='text')return t('pdf.annotKind.text')
    if(kind==='line')return t('pdf.annotKind.line')
    if(kind==='rectangle')return t('pdf.annotKind.rectangle')
    return t('pdf.annotKind.ellipse')
  }

  async function exportAnnotationsAsNote(){
    if(savingNotesMd||!filteredAnnotationPages.length)return
    setSavingNotesMd(true);setNotesError('');setSavedNotesSourceId(null)
    try{
      const baseName=source.name.replace(/\.pdf$/i,'')
      const lines:string[]=[`# ${baseName} · ${t('pdf.annotationsTitle')}`,'']
      for(const group of filteredAnnotationPages){
        lines.push(`## ${t('sidebar.pageNumber',{page:group.page})}`,'')
        for(const item of group.annotations){
          const who=item.author==='agent'?t('pdf.annotAuthorAgent'):t('pdf.annotAuthorUser')
          const kindLabel=annotationKindLabel(item.kind)
          const bodyText='text' in item&&item.text?.trim()?item.text.trim():''
          lines.push(`- **[${kindLabel} · ${who}]** ${bodyText||t('pdf.annotVisualMark')} ([P${group.page}](study-source:${source.id}#page=${group.page}))`)
        }
        lines.push('')
      }
      const res=await fetch('/api/courses/'+encodeURIComponent(courseId)+'/notes',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({title:`${baseName}-${t('pdf.annotationsNoteSuffix')}`,content:lines.join('\n'),folder:'笔记'}),
      })
      const value=await res.json()
      if(!res.ok)throw new Error(value.error||t('msg.saveNoteFailed'))
      setSavedNotesSourceId(value.sourceId)
      props.onNoteSaved?.(value.sourceId)
    }catch(err:any){
      setNotesError(err?.message||t('msg.saveNoteFailed'))
    }finally{
      setSavingNotesMd(false)
    }
  }
  const askSelectionLabel=regionSelection?t('pdf.askRegion'):t('pdf.askSelection')
  const outlineActionsBar=<div className="embed-pdf-outline-actions">
    <button
      type="button"
      className="embed-pdf-outline-regenerate-btn"
      disabled={outlineGenerating}
      aria-busy={outlineGenerating||undefined}
      onClick={()=>setConfirmRegenerateOpen(true)}
    >
      {outlineGenerating?<LoaderCircle size={13} className="embed-pdf-reader-export-spinner"/>:<RefreshCw size={13}/>}
      <span>{outlineGenerating?t('pdf.regeneratingBookmarks'):t('pdf.regenerateBookmarks')}</span>
    </button>
    {outlineSync.generation.status==='failed'&&outlineSync.generation.error&&<div className="embed-pdf-outline-error" role="status">
      <span>{outlineSync.generation.error}</span>
      <button type="button" aria-label={t('pdf.dismissOutlineError')} onClick={outlineSync.dismissError}><X size={12}/></button>
    </div>}
  </div>
  return <section className="pdf-reader embed-pdf-reader" ref={root} aria-label={t('pdf.readerAria')}>
    <header className="embed-pdf-reader-header">
      <strong className="embed-pdf-reader-title" title={source.name}>{source.name}</strong>
      {onAskSelection&&<button type="button" className="embed-pdf-reader-ask" onClick={onAskSelection} aria-label={askSelectionLabel} title={askSelectionLabel}><MessageSquareQuote size={16}/><span>{askSelectionLabel}</span></button>}
      <form className="embed-pdf-reader-pages" aria-label={t('pdf.pagesAria')} onSubmit={event=>{event.preventDefault();commitPage()}}>
        <button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.prevPage')} title={t('pdf.prevPage')} disabled={!pageCount||page<=1} onClick={()=>navigate(viewer?.tryGet('stage')?.getCurrentPageIndex()??page-1)}><ChevronLeft size={17}/></button>
        <input aria-label={t('pdf.pageInputAria')} inputMode="numeric" pattern="[0-9]*" value={pageDraft} disabled={!pageCount} style={{width:Math.max(String(pageCount).length,2)+.5+'ch'}} onChange={event=>setPageDraft(event.target.value)} onBlur={commitPage}/>
        <span className="embed-pdf-reader-page-count">/ {pageCount||'—'}</span>
        <button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.nextPage')} title={t('pdf.nextPage')} disabled={!pageCount||page>=pageCount} onClick={()=>navigate((viewer?.tryGet('stage')?.getCurrentPageIndex()??page-1)+2)}><ChevronRight size={17}/></button>
      </form>
      <button type="button" className={'embed-pdf-reader-icon'+(notesDrawerOpen?' is-active':'')} aria-label={t('pdf.annotationsPanel')} aria-expanded={notesDrawerOpen} title={t('pdf.annotationsPanel')} onClick={()=>setNotesDrawerOpen(v=>!v)}><Highlighter size={16}/></button>
      <div className="embed-pdf-reader-download" ref={downloadMenu} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setDownloadOpen(false)}}>
        <button type="button" className="embed-pdf-reader-icon" ref={downloadTrigger} aria-label={t('pdf.download')} title={exporting?t('pdf.exporting'):t('pdf.download')} aria-haspopup="menu" aria-expanded={downloadOpen} onClick={()=>setDownloadOpen(open=>!open)}>{exporting?<LoaderCircle size={17} className="embed-pdf-reader-export-spinner"/>:<Download size={17}/>}</button>
        {downloadOpen&&<div className="embed-pdf-reader-download-menu" role="menu" aria-label={t('pdf.download')}>
          <a role="menuitem" href={source.url} download={source.name} onClick={()=>setDownloadOpen(false)}>{t('pdf.downloadOriginal')}</a>
          <button type="button" role="menuitem" disabled={!viewer||exporting||annotations.status==='loading'||annotations.status==='error'} onClick={()=>void downloadAnnotated()}>{exporting?t('pdf.exportingShort'):outlineSync.hasCustomOutline?t('pdf.exportAnnotatedAndOutline'):t('pdf.exportAnnotated')}</button>
        </div>}
      </div>
      <button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')} onClick={onClose}><X size={18}/></button>
    </header>
    <div className="embed-pdf-reader-viewer">
      <PDFViewer className="study-embed-viewer" elementRef={viewerElement} src={source.url} onReady={ready} engine={engine} scope={viewerScope} fonts={fonts} plugins={plugins} features={features} commands={commands} appState={appState} strings={strings} layout={readerLayout} locale={LOCALE_META[locale].embedPdfLocale} theme={{preference:'light',accent:'#9a634c'}} warnBeforeLeaving={false} readOnly={exporting||annotations.status==='loading'||annotations.status==='error'}>
        <ToolbarItem id="study-outline-regenerate">{outlineActionsBar}</ToolbarItem>
        {useSlottedOutline&&outlineSync.customItems&&<Panel id="outline">
          <SlottedOutlinePanel
            items={outlineSync.customItems}
            currentPage={page}
            onSelect={target=>{
              navigate(target)
              const present=viewerElement.current?.shadowRoot?.querySelector('[data-epdf-panel="outline"]')?.getAttribute('data-present')
              if(present&&present!=='dock')viewer?.tryGet('shell')?.close('outline')
            }}
          />
        </Panel>}
      </PDFViewer>
      {notesPresence.present&&<aside className={'embed-pdf-annotations-drawer'+(notesPresence.visible?' is-open':'')} aria-label={t('pdf.annotationsPanel')} aria-hidden={!notesDrawerOpen||undefined} inert={!notesDrawerOpen}>
        <header className="embed-pdf-annotations-head">
          <strong>{t('pdf.annotationsTitle')}{totalAnnotationCount>0&&<small>{totalAnnotationCount}</small>}</strong>
          <div className="embed-pdf-annotations-head-actions">
            {filteredAnnotationPages.length>0&&<button type="button" className="embed-pdf-annotations-export-btn" disabled={savingNotesMd} onClick={()=>void exportAnnotationsAsNote()} title={t('pdf.exportAnnotationsToNoteTitle')}>
              {savedNotesSourceId?<Check size={13}/>:<BookmarkPlus size={13}/>}
              <span>{savingNotesMd?t('app.saving'):savedNotesSourceId?t('pdf.exportedAnnotationsToNote'):t('pdf.exportAnnotationsToNote')}</span>
            </button>}
            <button type="button" className="embed-pdf-reader-icon" aria-label={t('app.close')} onClick={()=>setNotesDrawerOpen(false)}><X size={15}/></button>
          </div>
        </header>
        <div className="embed-pdf-annotations-filter" role="group" aria-label={t('pdf.annotationsFilterAria')}>
          {(['all','user','agent'] as const).map(f=><button key={f} type="button" className={notesAuthorFilter===f?'is-active':undefined} aria-pressed={notesAuthorFilter===f} onClick={()=>setNotesAuthorFilter(f)}>{f==='all'?t('practice.filter.all'):f==='user'?t('pdf.annotAuthorUser'):t('pdf.annotAuthorAgent')}</button>)}
        </div>
        {notesError&&<p className="embed-pdf-annotations-error" role="alert">{notesError}</p>}
        <div className="embed-pdf-annotations-list">
          {loadingNotes&&!allPagesAnnotations.length?<div className="embed-pdf-annotations-empty"><span className="spinner"/>{t('app.loading')}</div>
          :!filteredAnnotationPages.length?<p className="embed-pdf-annotations-empty">{t('pdf.annotationsEmpty')}</p>
          :filteredAnnotationPages.map(group=><section key={group.page} className="embed-pdf-annotations-page">
            <h4>{t('sidebar.pageNumber',{page:group.page})}</h4>
            <ul>{group.annotations.map(item=><li key={item.id}>
              <button type="button" className={'embed-pdf-annotation-row'+(group.page===page?' is-current-page':'')} onClick={()=>navigate(group.page)}>
                <span className={'embed-pdf-annotation-swatch color-'+item.color} aria-hidden="true"/>
                <span className="embed-pdf-annotation-meta">
                  <span className="embed-pdf-annotation-tags">
                    <strong>{annotationKindLabel(item.kind)}</strong>
                    <small className={item.author==='agent'?'is-agent':undefined}>{item.author==='agent'?t('pdf.annotAuthorAgent'):t('pdf.annotAuthorUser')}</small>
                  </span>
                  {'text' in item&&item.text?.trim()?<span className="embed-pdf-annotation-text">{item.text.trim()}</span>:<span className="embed-pdf-annotation-text is-muted">{t('pdf.annotVisualMark')}</span>}
                </span>
              </button>
            </li>)}</ul>
          </section>)}
        </div>
      </aside>}
    </div>
    {(error||downloadError||annotations.status==='error')&&<div className="embed-pdf-reader-error" role="status"><span>{error||downloadError||annotations.error}</span>{annotations.status==='error'&&<button type="button" onClick={annotations.retry}>{t('pdf.retrySave')}</button>}{error&&onViewerError&&<button type="button" onClick={onViewerError}>{t('pdf.useLegacyReader')}</button>}</div>}
    {confirmRegenerateOpen&&createPortal(<div className="pdf-outline-confirm-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setConfirmRegenerateOpen(false)}}>
      <div className="pdf-outline-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="pdf-outline-confirm-title" aria-describedby="pdf-outline-confirm-desc">
        <h2 id="pdf-outline-confirm-title">{t('pdf.regenerateBookmarksConfirmTitle')}</h2>
        <p id="pdf-outline-confirm-desc">{t('pdf.regenerateBookmarksConfirmBody',{name:source.name})}</p>
        <div className="pdf-outline-confirm-actions">
          <button ref={regenerateCancelRef} type="button" className="pdf-outline-confirm-cancel" onClick={()=>setConfirmRegenerateOpen(false)}>{t('app.cancel')}</button>
          <button type="button" className="pdf-outline-confirm-primary" disabled={outlineGenerating} onClick={()=>{setConfirmRegenerateOpen(false);void outlineSync.regenerate()}}>{t('pdf.regenerateBookmarksConfirmAction')}</button>
        </div>
      </div>
    </div>,document.body)}
  </section>
}

type IndexedOutlineNode={key:string;parentKey:string|null;depth:number;node:PdfOutlineNode;children:IndexedOutlineNode[]}

function indexOutlineTree(nodes:readonly PdfOutlineNode[],parentKey:string|null=null,depth=0):IndexedOutlineNode[]{
  return nodes.map((node,idx)=>{
    const key=parentKey===null?String(idx):`${parentKey}.${idx}`
    const rawChildren=Array.isArray(node.children)?node.children:[]
    return {key,parentKey,depth,node,children:indexOutlineTree(rawChildren,key,depth+1)}
  })
}

function flattenIndexedOutline(nodes:readonly IndexedOutlineNode[],out:IndexedOutlineNode[]=[]):IndexedOutlineNode[]{
  for(const entry of nodes){
    out.push(entry)
    if(entry.children.length)flattenIndexedOutline(entry.children,out)
  }
  return out
}

function SlottedOutlinePanel({items,currentPage,onSelect}:{items:PdfOutlineNode[];currentPage:number;onSelect:(page:number)=>void}){
  const {t}=useI18n()
  const [filter,setFilter]=useState('')
  const tree=useMemo(()=>indexOutlineTree(items),[items])
  const entries=useMemo(()=>flattenIndexedOutline(tree),[tree])
  const [expanded,setExpanded]=useState<Record<string,boolean>>(()=>{
    const initial:Record<string,boolean>={}
    for(const entry of entries)if(entry.depth===0&&entry.children.length>0)initial[entry.key]=true
    return initial
  })
  useEffect(()=>{
    const next:Record<string,boolean>={}
    for(const entry of entries)if(entry.depth===0&&entry.children.length>0)next[entry.key]=true
    setExpanded(next)
  },[entries])

  const entryByKey=useMemo(()=>new Map(entries.map(entry=>[entry.key,entry])),[entries])
  const parentKeys=useMemo(()=>entries.filter(entry=>entry.children.length>0).map(entry=>entry.key),[entries])
  const needle=filter.trim().toLocaleLowerCase()

  const matchedKeys=useMemo(()=>{
    if(!needle)return null
    const shown=new Set<string>()
    for(const entry of entries){
      if(!entry.node.title.toLocaleLowerCase().includes(needle))continue
      for(let cursor:IndexedOutlineNode|undefined=entry;cursor;cursor=cursor.parentKey?entryByKey.get(cursor.parentKey):undefined){
        if(shown.has(cursor.key))break
        shown.add(cursor.key)
      }
    }
    return shown
  },[entries,entryByKey,needle])

  const visibleKeySet=useMemo(()=>{
    if(matchedKeys)return matchedKeys
    const shown=new Set<string>()
    for(const entry of entries){
      let hidden=false
      for(let parent=entry.parentKey;parent;parent=entryByKey.get(parent)?.parentKey??null){
        if(!expanded[parent]){hidden=true;break}
      }
      if(!hidden)shown.add(entry.key)
    }
    return shown
  },[entries,entryByKey,expanded,matchedKeys])

  const activeKey=useMemo(()=>{
    let matched:IndexedOutlineNode|null=null
    for(const entry of entries){
      if(entry.node.page<=currentPage)matched=entry
    }
    if(!matched)return null
    for(let cursor:IndexedOutlineNode|undefined=matched;cursor;cursor=cursor.parentKey?entryByKey.get(cursor.parentKey):undefined){
      if(visibleKeySet.has(cursor.key))return cursor.key
    }
    return null
  },[entries,entryByKey,visibleKeySet,currentPage])

  const toggleExpand=(key:string)=>setExpanded(prev=>prev[key]?Object.fromEntries(Object.entries(prev).filter(([k])=>k!==key)):{...prev,[key]:true})
  const expandAll=()=>{
    const next:Record<string,boolean>={}
    for(const key of parentKeys)next[key]=true
    setExpanded(next)
  }
  const collapseAll=()=>setExpanded({})

  const renderBranch=(entry:IndexedOutlineNode):ReactNode=>{
    if(matchedKeys&&!matchedKeys.has(entry.key))return null
    const hasChildren=entry.children.length>0
    const isOpen=needle?true:Boolean(expanded[entry.key])
    const isActive=entry.key===activeKey
    return <li key={entry.key} role="treeitem" aria-expanded={hasChildren?isOpen:undefined} aria-selected={isActive}>
      <div className={'embed-pdf-slotted-outline-row'+(isActive?' is-active':'')} style={{paddingLeft:8+entry.depth*14}}>
        {hasChildren?<button
          type="button"
          className="embed-pdf-slotted-outline-chevron"
          aria-label={isOpen?t('pdf.collapseBookmark',{title:entry.node.title}):t('pdf.expandBookmark',{title:entry.node.title})}
          onClick={()=>toggleExpand(entry.key)}
        ><ChevronRight size={13} className={'ui-chevron'+(isOpen?' is-open':'')}/></button>:<span className="embed-pdf-slotted-outline-spacer" aria-hidden="true"/>}
        <button
          type="button"
          className="embed-pdf-slotted-outline-item"
          title={entry.node.title}
          onClick={()=>onSelect(entry.node.page)}
        >
          <span>{entry.node.title}</span>
          <small>{entry.node.page}</small>
        </button>
      </div>
      {hasChildren&&<div className={'embed-pdf-outline-children'+(isOpen?' is-open':'')} aria-hidden={!isOpen||undefined} inert={!isOpen}>
        <div><ul role="group">{entry.children.map(renderBranch)}</ul></div>
      </div>}
    </li>
  }

  const hasVisible=matchedKeys?matchedKeys.size>0:tree.length>0

  return <div className="embed-pdf-slotted-outline" aria-label={t('pdf.outline')}>
    <div className="embed-pdf-slotted-outline-bar">
      <label className="embed-pdf-slotted-outline-search">
        <Search size={13} aria-hidden="true"/>
        <input
          type="search"
          value={filter}
          onChange={event=>setFilter(event.target.value)}
          placeholder={t('pdf.filterBookmarks')}
          aria-label={t('pdf.filterBookmarks')}
        />
      </label>
      {parentKeys.length>0&&<div className="embed-pdf-slotted-outline-tools">
        <button type="button" onClick={expandAll} aria-label={t('pdf.expandAllBookmarks')} title={t('pdf.expandAllBookmarks')}><ChevronsUpDown size={14}/></button>
        <button type="button" onClick={collapseAll} aria-label={t('pdf.collapseAllBookmarks')} title={t('pdf.collapseAllBookmarks')}><ChevronsDownUp size={14}/></button>
      </div>}
    </div>
    <div className="embed-pdf-slotted-outline-list" role="tree" aria-label={t('pdf.outlineItemsAria')}>
      {!hasVisible?<p className="embed-pdf-slotted-outline-empty">{needle?t('pdf.noMatchingBookmarks'):t('pdf.outlineEmpty')}</p>:<ul>
        {tree.map(renderBranch)}
      </ul>}
    </div>
  </div>
}
/** Animate EmbedPDF sidebars on both dock enter and dock/overlay/bar exit.
 * The SDK mounts dock panels directly at full width and removes closed panels
 * immediately; WAAPI dock enter and inert detached-DOM exits keep both smooth
 * without interfering with layout, resizing, or focus. */
function installPanelMotion(viewer:Viewer,element:EmbedPdfViewerElement){
  const shadow=element.shadowRoot
  if(!shadow)return()=>{}
  const startPanels=new Set(['thumbnails','outline'])
  const endPanels=new Set(['search'])
  const animatedPanels=new Set([...startPanels,...endPanels])
  const sideOf=(id:string):'start'|'end'=>endPanels.has(id)?'end':'start'
  const sameSideSet=(side:'start'|'end')=>side==='end'?endPanels:startPanels
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  type Exit={id:string;side:'start'|'end';present:string;panel:HTMLElement;parent:HTMLElement;left:number;top:number;width:number;height:number}
  const pending=new Map<HTMLElement,Exit>()
  const ghosts=new Map<HTMLElement,{side:'start'|'end';animation:Animation;timer:number}>()
  const enterAnims=new Map<HTMLElement,{animation:Animation;cleanup:()=>void}>()
  const seenPanels=new WeakSet<HTMLElement>()
  const recentCloseBySide=new Map<'start'|'end',number>()
  let live=true,stopShell=()=>{}
  const removeGhost=(ghost:HTMLElement)=>{const entry=ghosts.get(ghost);ghosts.delete(ghost);if(entry){clearTimeout(entry.timer);entry.animation.cancel()}ghost.remove()}
  const clearSideGhosts=(side:'start'|'end')=>{for(const [ghost,entry] of [...ghosts.entries()])if(entry.side===side)removeGhost(ghost)}
  const stopEnter=(panel:HTMLElement)=>{const entry=enterAnims.get(panel);if(!entry)return;enterAnims.delete(panel);entry.animation.cancel();entry.cleanup()}
  const clearAll=()=>{pending.clear();for(const ghost of [...ghosts.keys()])removeGhost(ghost);for(const panel of [...enterAnims.keys()])stopEnter(panel)}

  const animateDockEnter=(panel:HTMLElement)=>{
    if(!live||reduced.matches||seenPanels.has(panel))return
    const id=panel.getAttribute('data-epdf-panel')||''
    if(!animatedPanels.has(id)||panel.getAttribute('data-present')!=='dock'||typeof panel.animate!=='function')return
    seenPanels.add(panel)
    const side=sideOf(id)
    const switchedSameSide=performance.now()-(recentCloseBySide.get(side)??-1000)<100
    if(switchedSameSide){
      const anim=panel.animate([{opacity:0.4},{opacity:1}],{duration:140,easing:'ease'})
      const cleanup=()=>{}
      enterAnims.set(panel,{animation:anim,cleanup})
      void anim.finished.finally(()=>{if(enterAnims.get(panel)?.animation===anim)enterAnims.delete(panel)})
      return
    }
    const targetWidth=Math.round(panel.getBoundingClientRect().width)
    if(!targetWidth)return
    const prevOverflow=panel.style.overflow
    panel.style.overflow='hidden'
    const lockedChildren:Array<{el:HTMLElement;prevMinWidth:string}>=[]
    for(const child of Array.from(panel.children)){
      if(!(child instanceof HTMLElement)||child.hasAttribute('data-epdf-panel-edge'))continue
      lockedChildren.push({el:child,prevMinWidth:child.style.minWidth})
      child.style.minWidth=`${targetWidth}px`
    }
    const cleanup=()=>{
      panel.style.overflow=prevOverflow
      for(const item of lockedChildren)item.el.style.minWidth=item.prevMinWidth
    }
    const anim=panel.animate([{width:'0px',opacity:0},{width:`${targetWidth}px`,opacity:1}],{duration:220,easing:'cubic-bezier(.22,.8,.25,1)'})
    enterAnims.set(panel,{animation:anim,cleanup})
    void anim.finished.finally(()=>{if(enterAnims.get(panel)?.animation===anim){enterAnims.delete(panel);cleanup()}})
  }

  const scanNewPanels=()=>{
    if(!live||reduced.matches)return
    for(const panel of shadow.querySelectorAll<HTMLElement>('[data-epdf-panel][data-present="dock"]')){
      if(!seenPanels.has(panel))animateDockEnter(panel)
    }
  }

  // Mark any already-mounted panels on initialization so they don't animate retroactively.
  for(const panel of shadow.querySelectorAll<HTMLElement>('[data-epdf-panel]'))seenPanels.add(panel)

  const finishRemoved=()=>{
    for(const [panel,exit] of pending){
      if(panel.isConnected)continue
      pending.delete(panel)
      if(!live||reduced.matches||!exit.parent.isConnected)continue
      const ghost=document.createElement('div')
      ghost.dataset.studyNavigationExit=exit.id
      ghost.inert=true;ghost.setAttribute('aria-hidden','true')
      Object.assign(ghost.style,{position:'absolute',left:exit.left+'px',top:exit.top+'px',width:exit.width+'px',height:exit.height+'px',overflow:'hidden',pointerEvents:'none',userSelect:'none',zIndex:'41'})
      // Reusing the detached DOM retains already-decoded thumbnail pixels, with
      // none of the SDK's render subscriptions, handlers or focusable hitboxes.
      panel.removeAttribute('data-epdf-panel');panel.removeAttribute('id');panel.removeAttribute('role')
      panel.inert=true;panel.setAttribute('aria-hidden','true')
      panel.querySelector<HTMLElement>('[data-epdf-panel-header]')?.setAttribute('hidden','')
      for(const slot of panel.querySelectorAll('slot'))slot.remove()
      Object.assign(panel.style,{position:'absolute',inset:'0',width:'100%',height:'100%',minWidth:'0',maxWidth:'none',margin:'0',transform:'none',translate:'none',transition:'none',animation:'none',pointerEvents:'none'})
      ghost.append(panel);exit.parent.append(ghost)
      let animation:Animation
      if(exit.present==='bar'){
        animation=ghost.animate([{transform:'translateY(0) scale(1)',opacity:1},{transform:'translateY(-8px) scale(.985)',opacity:0}],{duration:180,easing:'cubic-bezier(.22,.8,.25,1)',fill:'both'})
      }else{
        const rtl=getComputedStyle(exit.parent).direction==='rtl'
        const direction=(exit.side==='end')!==rtl?'100%':'-100%'
        animation=ghost.animate([{transform:'translateX(0)',opacity:1},{transform:`translateX(${direction})`,opacity:0}],{duration:200,easing:'cubic-bezier(.22,.8,.25,1)',fill:'both'})
      }
      const timer=window.setTimeout(()=>removeGhost(ghost),240)
      ghosts.set(ghost,{side:exit.side,animation,timer})
      void animation.finished.then(()=>removeGhost(ghost),()=>removeGhost(ghost))
    }
    scanNewPanels()
  }
  const onPointerDown=(event:Event)=>{
    const target=event.target as HTMLElement|null
    if(target?.closest?.('[data-epdf-panel-edge]')){
      for(const panel of [...enterAnims.keys()])stopEnter(panel)
    }
  }
  shadow.addEventListener('pointerdown',onPointerDown,true)
  const observer=new MutationObserver(finishRemoved)
  observer.observe(shadow,{childList:true,subtree:true})
  const stopWatch=viewer.watch(()=>viewer.tryGet('shell'),shell=>{
    stopShell();clearAll();stopShell=()=>{}
    if(!shell)return
    const closed=shell.onSurfaceClosed(({id})=>{
      if(!animatedPanels.has(id))return
      const side=sideOf(id)
      recentCloseBySide.set(side,performance.now())
      clearSideGhosts(side)
      // A switch on the same side should immediately show the new panel, without an old overlay.
      if(reduced.matches||[...sameSideSet(side)].some(other=>other!==id&&shell.isOpen(other)))return
      const panel=shadow.querySelector<HTMLElement>(`[data-epdf-panel="${id}"]`),parent=panel?.parentElement
      if(!panel||!parent||typeof panel.animate!=='function')return
      stopEnter(panel)
      const rect=panel.getBoundingClientRect(),base=parent.getBoundingClientRect()
      if(!rect.width||!rect.height)return
      if(panel.contains(shadow.activeElement)){
        const label=viewer.commands.resolveCommand('panel:'+id)?.label
        Array.from(shadow.querySelectorAll<HTMLButtonElement>('[part~="toolbar-main"] button')).find(button=>button.getAttribute('aria-label')===label)?.focus()
      }
      const scaleX=parent.offsetWidth?base.width/parent.offsetWidth:1,scaleY=parent.offsetHeight?base.height/parent.offsetHeight:1
      pending.set(panel,{id,side,present:panel.getAttribute('data-present')||'dock',panel,parent,left:(rect.left-base.left)/scaleX+parent.scrollLeft,top:(rect.top-base.top)/scaleY+parent.scrollTop,width:rect.width/scaleX,height:rect.height/scaleY})
      queueMicrotask(finishRemoved)
    })
    const opened=shell.onSurfaceOpened(({id})=>{
      if(animatedPanels.has(id))clearSideGhosts(sideOf(id))
      queueMicrotask(scanNewPanels)
    })
    stopShell=()=>{closed();opened()}
  },{immediate:true})
  const resize=new ResizeObserver(clearAll)
  resize.observe(element)
  reduced.addEventListener('change',clearAll)
  return()=>{live=false;shadow.removeEventListener('pointerdown',onPointerDown,true);stopWatch();stopShell();observer.disconnect();resize.disconnect();reduced.removeEventListener('change',clearAll);clearAll()}
}

class ReaderBoundary extends Component<{children:ReactNode;onError?: (message:string)=>void;onFallback?:()=>void},{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return{failed:true}}
  componentDidCatch(error:Error,_info:ErrorInfo){this.props.onError?.(error.message||tCurrent('pdf.readerUnavailable'))}
  render(){return this.state.failed?<div className="embed-pdf-reader-error" role="alert">{tCurrent('pdf.readerUnavailable')}{this.props.onFallback&&<button type="button" onClick={this.props.onFallback}>{tCurrent('pdf.useLegacyReader')}</button>}</div>:this.props.children}
}
