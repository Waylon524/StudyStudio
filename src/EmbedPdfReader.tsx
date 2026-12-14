import { localEngine } from '@embedpdf/engine'
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PDFViewer, Panel, ToolbarItem, type Viewer, type ViewerConfig, type Layout, type CommandDefinition, type EmbedPdfViewerElement } from '@embedpdf/viewer-react'
import { Bookmark, BookmarkPlus, Check, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, Highlighter, LoaderCircle, MessageSquareQuote, RefreshCw, Search, X } from 'lucide-react'
import { useAnimatedPresence } from './AnimatedSidebar'
import type { PdfAnnotation } from '../shared/pdf-markup.mjs'
import {readDraft,writeDraft} from './drafts'
import type { PdfReaderProps, PdfRegionSelection } from './PdfReader'
import type { PdfOutlineNode } from '../shared/pdf-outline.mjs'
import { pdfAnnotationFont } from './embedPdfAnnotationMapping'
import { useEmbedPdfAnnotations } from './useEmbedPdfAnnotations'
import { useEmbedPdfOutline, type EmbedPdfOutlineUpdate } from './useEmbedPdfOutline'
import { usePdfBookmarks } from './usePdfBookmarks'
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
const icons:ViewerConfig['icons'] = {
  bookmark:'M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
}
const plugins:ViewerConfig['plugins'] = {
  stage:{flow:'paged',spread:'none',zoom:{mode:'fit-width'},turnGestures:false,scrollChaining:false},
  thumbnails:{layout:'vertical',sizing:'uniform',zoom:{mode:'fit-width'},padding:16,gap:{px:14}},
  actions:{javascript:{enabled:false},openSequence:'off',triggers:{document:false,page:false,annotation:false}},
  annotation:{
    editable:['free-text','square','circle','line','highlight','underline'],
    afterCreate:{select:true,tool:'default',editText:true},
    tools:[
      {id:'free-text',defaults:{fontFamily:pdfAnnotationFont.key,fontSize:18,fontColor:'#000000',strokeWidth:0,interiorColor:null}},
      {id:'line',enables:['annotation-draw'],clickCreate:false,ghost:false,defaults:{strokeWidth:2}},
      {id:'square',enables:['annotation-draw'],clickCreate:false,ghost:false,defaults:{strokeWidth:2}},
      {id:'circle',enables:['annotation-draw'],clickCreate:false,ghost:false,defaults:{strokeWidth:2}},
      {id:'highlight',defaults:{color:'#e9b818',opacity:0.4}},
      {id:'underline',defaults:{color:'#d52d29'}},
    ],
  },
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
    start:[{id:'navigation',importance:5,items:['panel:thumbnails','panel:outline','panel:bookmarks']}],
    center:[{id:'study-tools',importance:3,titleKey:'study.tools',collapse:'menu',items:['tool:pointer','tool:highlight','tool:underline','tool:free-text','tool:line','tool:square','tool:circle','tool:snapshot','history:undo','history:redo']}],
    end:[{id:'zoom',importance:4,items:[{custom:'zoom',command:'menu:zoom',variants:['inline','button']}]},{id:'search',importance:3,items:['panel:search']}],
  }).addBar('outline-actions',{
    place:{panel:'outline'},
    start:[{id:'regenerate',importance:5,items:[{custom:'study-outline-regenerate',grow:true}]}],
  }).addBar('outline',{
    place:{panel:'outline'},
    start:[{id:'filter',items:[{custom:'outline-filter',variants:['wide','narrow']}]}],
    end:[{id:'items',items:['outline:add','outline:expand-all','outline:collapse-all']}],
  }).addPanel('bookmarks',{
    side:'start',
    titleKey:'panels.bookmarks',
    icon:'bookmark',
    present:{compact:'overlay',medium:'overlay',expanded:'dock'},
    width:{initial:200,min:200},
  }).panel('thumbnails',{
    present:{compact:'overlay',medium:'overlay',expanded:'dock'},
    width:{initial:200,min:200},
  }).panel('outline',{
    present:{compact:'overlay',medium:'overlay',expanded:'dock'},
  }).add('study:quote-text',{to:'selection',group:'selection'}).add('study:quote-region',{to:'snapshot',group:'snapshot'})
}
type ReaderAppState={
  isComposing:()=>boolean
  canQuoteText:()=>boolean
  beginTextQuote:()=>number
  commitTextQuote:(request:number,page:number,text:string)=>boolean
  quoteRegion:()=>void
  canQuoteRegion:()=>boolean
}
type ReaderCommandContext=Parameters<NonNullable<CommandDefinition<ReaderAppState>['run']>>[0]
type ComparableTextRange={start:{page:{objectNumber:number};index:number};end:{page:{objectNumber:number};index:number}}
function sameTextRange(a:ComparableTextRange|null|undefined,b:ComparableTextRange|null|undefined){
  return Boolean(a&&b&&a.start.page.objectNumber===b.start.page.objectNumber&&a.start.index===b.start.index&&a.end.page.objectNumber===b.end.page.objectNumber&&a.end.index===b.end.index)
}
function quotableTextSelection(context:ReaderCommandContext){
  const docId=context.documentId
  if(!docId)return null
  const selection=context.tryGet('selection'),stage=context.tryGet('stage')
  if(!selection||!stage||!selection.hasSelection()||!selection.canCopy())return null
  const range=selection.getRange()
  if(!range)return null
  const first=context.viewer.documents.getPageIndex(range.start.page,docId)
  const last=context.viewer.documents.getPageIndex(range.end.page,docId)
  const current=stage.getCurrentPageIndex()
  // Quotes always name one real PDF page, never text from menus or sidebars.
  if(first<0||first!==current||last!==current)return null
  return {docId,selection,stage,range,pageIndex:current}
}
const hiddenTools = ['tool:insert-text','tool:replace-text','tool:callout','tool:arrow','tool:polyline','tool:polygon','tool:cloud','tool:ink','tool:ink-highlight','tool:note','tool:link','tool:strikeout','tool:squiggly']
const commands:ViewerConfig<ReaderAppState>['commands'] = [
  {id:'panel:outline',visible:context=>context.viewer.documents.getActive()?.status==='ready',enabled:context=>context.viewer.documents.getActive()?.status==='ready'},
  {
    id:'panel:bookmarks',
    labelKey:'panels.bookmarks',
    icon:'bookmark',
    visible:context=>context.viewer.documents.getActive()?.status==='ready',
    enabled:context=>context.viewer.documents.getActive()?.status==='ready',
    active:context=>context.tryGet('shell')?.isOpen('bookmarks')??false,
    run:context=>context.tryGet('shell')?.toggle('bookmarks'),
  },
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
  {
    id:'study:quote-text',label:'引用到对话',labelKey:'study.quote',icon:'comment',
    visible:context=>Boolean(context.tryGet('selection')?.hasSelection())&&context.appState.canQuoteText(),
    enabled:context=>context.appState.canQuoteText()&&Boolean(quotableTextSelection(context)),
    run:async context=>{
      const target=quotableTextSelection(context)
      if(!target||!context.appState.canQuoteText())return
      const request=context.appState.beginTextQuote()
      let raw=''
      try{
        raw=await target.selection.readTextInRange(target.range,{signal:context.signal})
      }catch{
        /* Copy-restricted PDFs remain readable. */
        return
      }
      const text=raw.trim()
      if(!text||context.signal?.aborted)return
      if(context.viewer.documents.getActiveId()!==target.docId||target.stage.getCurrentPageIndex()!==target.pageIndex)return
      if(!context.appState.commitTextQuote(request,target.pageIndex+1,text))return
      if(sameTextRange(target.selection.getRange(),target.range))target.selection.clear()
    },
  },
  {
    id:'study:quote-region',label:'引用到对话',labelKey:'study.quote',icon:'comment',
    visible:context=>Boolean(context.tryGet('render')?.getSnapshot())&&context.appState.canQuoteRegion(),
    enabled:context=>context.appState.canQuoteRegion(),
    run:context=>context.appState.quoteRegion(),
  },
]
const strings:ViewerConfig['strings'] = {
  en:{
    'study.region':'Select region',
    'study.tools':'More annotation tools',
    'study.quote':'Quote in chat',
    'panels.outline':'Table of Contents',
    'panels.bookmarks':'Bookmarks',
    'outline.filter':'Filter contents',
    'outline.loading':'Loading table of contents…',
    'outline.failed':'Could not read table of contents.',
    'outline.empty':'This document has no table of contents',
    'outline.noMatches':'No matching items',
    'outline.incomplete':'Some entries could not be read.',
  },
  'zh-CN':{
    'study.region':'框选区域',
    'study.tools':'更多批注工具',
    'study.quote':'引用到对话',
    'panels.outline':'目录',
    'panels.bookmarks':'书签',
    'outline.filter':'筛选目录',
    'outline.loading':'正在加载目录…',
    'outline.failed':'无法读取目录。',
    'outline.empty':'此文档暂无目录',
    'outline.noMatches':'没有匹配的目录',
    'outline.incomplete':'部分目录无法读取。',
    'commands.outline.add':'添加目录项',
    'commands.outline.addChild':'添加子目录',
    'commands.notAllowed.doc-outline-modify':'不允许更改目录',
  },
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
    canQuoteText:()=>!!callbacks.current.onTextSelectionChange,
    beginTextQuote:()=>++lastRead.current,
    commitTextQuote:(request,pageNumber,text)=>{
      if(!alive.current||request!==lastRead.current||!callbacks.current.onTextSelectionChange)return false
      callbacks.current.onTextSelectionChange({sourceId:callbacks.current.source.id,page:pageNumber,text})
      callbacks.current.onFocusQuestion?.()
      return true
    },
    canQuoteRegion,
    quoteRegion:()=>{const selection=currentRegion();if(!selection||!callbacks.current.onRegionSelectionChange)return;callbacks.current.onRegionSelectionChange(selection);callbacks.current.onFocusQuestion?.()},
  }),[])
  const ready=useCallback((next:Viewer)=>setViewer(next),[])
  const annotations=useEmbedPdfAnnotations({viewer,courseId,sourceId:source.id,annotationUpdates})
  const bookmarks=usePdfBookmarks({courseId,sourceId:source.id,pageCount})
  const currentPageNumber=Math.max(1,page||1)
  const currentPageBookmarked=bookmarks.isBookmarked(currentPageNumber)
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

  useLayoutEffect(()=>{
    if(!viewer)return
    let disposeDocument=()=>{}
    const attach=()=>{
      const info=viewer.documents.getActive()
      if(info?.status!=='ready')return
      disposeDocument()
      const doc=viewer.forDocument(info.id),stage=doc.get('stage'),render=doc.get('render')
      setPageCount(info.pageCount)
      const requested=Math.max(0,Math.min(info.pageCount-1,(callbacks.current.page||1)-1))
      const cameraKey='study-studio:camera:'+(props.workspaceKey||source.id)
      const last=readDraft<{page:number,zoom:number,mode:ReturnType<typeof stage.getZoomMode>,camera:ReturnType<typeof stage.getCamera>}>(cameraKey)
      if(last)stage.zoomTo(last.mode==='custom'?last.zoom:{mode:last.mode})
      stage.goToPage(requested,{behavior:'instant'})
      if(last?.page===requested&&last.mode==='custom')stage.setCamera(last.camera)
      let timer:ReturnType<typeof setTimeout>
      function saveCamera(){
        writeDraft(cameraKey,{zoom:stage.getZoomLevel(),mode:stage.getZoomMode(),page:stage.getCurrentPageIndex(),camera:stage.getCamera()})
      }
      const camera=stage.onCameraChanged(()=>{clearTimeout(timer);timer=setTimeout(saveCamera,150)})
      if(requested+1!==callbacks.current.page)callbacks.current.onPageChange(requested+1)
      const shell=doc.get('shell')
      const panelKey=cameraKey+':panel'
      const savedPanel=readDraft<string>(panelKey)
      if(savedPanel)shell.open(savedPanel)
      const panel=viewer.watch(()=>['outline','bookmarks','thumbnails'].find(id=>shell.isOpen(id)),v=>writeDraft(panelKey,v||null))
      if(callbacks.current.quote)void doc.get('search').search({text:callbacks.current.quote},{from:requested}).catch(()=>{})
      const pageChanged=stage.onPageChanged(({pageIndex})=>{
        ++lastRead.current
        stagedRegion.current=null;render.clearSnapshot()
        if(pageIndex>=0&&pageIndex+1!==callbacks.current.page)callbacks.current.onPageChange(pageIndex+1)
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
      disposeDocument=()=>{clearTimeout(timer);camera();panel();pageChanged();snapshot();try{saveCamera()}catch{ /* already disposed */ }}
      setError('')
    }
    const opened=viewer.documents.onOpened(attach)
    const failed=viewer.documents.onOpenFailed(({error})=>{
      const message=error.message||tCurrent('pdf.openFailed')
      setError(message);callbacks.current.onReaderError?.(message)
    })
    attach()
    return()=>{++lastRead.current;opened();failed();disposeDocument()}
  },[viewer,source.id])

  useLayoutEffect(()=>{
    const search=viewer?.tryGet('search')
    if(search&&props.quote)void search.search({text:props.quote},{from:page-1}).catch(()=>{})
    return()=>{if(props.quote&&viewerElement.current?.isConnected)search?.clear()}
  },[viewer,props.quote])
  useEffect(()=>{++lastRead.current;setPageDraft(String(page||1));stagedRegion.current=null;viewer?.tryGet('render')?.clearSnapshot()},[viewer,page])
  useEffect(()=>{
    const stage=viewer?.tryGet('stage')
    if(stage&&stage.getCurrentPageIndex()!==page-1)stage.goToPage(Math.max(0,page-1),{behavior:'instant'})
  },[viewer,page])
  useEffect(()=>{
    ++lastRead.current
    viewer?.tryGet('selection')?.clear()
    if(!callbacks.current.regionSelection){
      stagedRegion.current=null
      viewer?.tryGet('render')?.clearSnapshot()
    }
  },[viewer,textSelectionReset])
  useEffect(()=>{
    if(!regionSelection){stagedRegion.current=null;viewer?.tryGet('render')?.clearSnapshot()}
  },[viewer,regionSelection])
  useEffect(()=>{
    const compositionStart=()=>{composing.current=true},compositionEnd=()=>{composing.current=false}
    const element=root.current
    element?.addEventListener('compositionstart',compositionStart,true)
    element?.addEventListener('compositionend',compositionEnd,true)
    return()=>{element?.removeEventListener('compositionstart',compositionStart,true);element?.removeEventListener('compositionend',compositionEnd,true)}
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
      '[data-epdf-panel="thumbnails"] [data-epdf-panel-header],[data-epdf-panel="outline"] [data-epdf-panel-header],[data-epdf-panel="bookmarks"] [data-epdf-panel-header]{display:none}',
      ':host([data-study-custom-outline-panel]) [data-epdf-panel="outline"] [data-bar="outline"]{display:none}',
      '[data-epdf-panel="outline"] [data-bar="outline-actions"]{padding:8px}',
      '[data-epdf-panel="outline"] [data-bar="outline-actions"] slot[name="item:study-outline-regenerate"]{display:flex;width:100%}',
      '[data-bar="main"] [part~="toolbar-button"]{color:#171717;background:transparent;border:none;box-shadow:none;outline:none}',
      '[data-bar="main"] [part~="toolbar-button"]:hover:not(:disabled){background:rgba(23,23,23,.06);box-shadow:none}',
      '[data-bar="main"] :is([part~="toolbar-button-active"],[part~="toolbar-button"][aria-pressed="true"],[part~="toolbar-button"][aria-expanded="true"]),[data-bar="main"] :is([part~="toolbar-button-active"],[part~="toolbar-button"][aria-pressed="true"],[part~="toolbar-button"][aria-expanded="true"]):hover:not(:disabled){color:var(--accent,#c8795c);background:transparent;border:none;box-shadow:none}',
      '[data-bar="main"] [part~="toolbar-button"]:disabled,[data-bar="main"] [part~="toolbar-button"]:disabled:hover{color:#9ca3af;opacity:1;background:transparent;box-shadow:none}',
      '[data-bar="main"] [part~="toolbar-button"]:focus-visible{outline:2px solid var(--accent,#c8795c);outline-offset:2px}',
      '[data-bar="main"] [part~="toolbar-button"] svg{color:currentColor}',
      '@keyframes study-epdf-start-in{from{opacity:0;transform:translateX(calc(-100% - 12px))}to{opacity:1;transform:translateX(0)}}',
      '@keyframes study-epdf-start-in-rtl{from{opacity:0;transform:translateX(calc(100% + 12px))}to{opacity:1;transform:translateX(0)}}',
      '@keyframes study-epdf-end-in{from{opacity:0;transform:translateX(calc(100% + 12px))}to{opacity:1;transform:translateX(0)}}',
      '@keyframes study-epdf-end-in-rtl{from{opacity:0;transform:translateX(calc(-100% - 12px))}to{opacity:1;transform:translateX(0)}}',
      '@keyframes study-epdf-switch-in{from{opacity:.35}to{opacity:1}}',
      '@keyframes study-epdf-bar-in{from{opacity:0;transform:translateY(-8px) scale(.985)}to{opacity:1;transform:none}}',
      '@keyframes study-epdf-scrim-in{from{opacity:0}to{opacity:1}}',
      '[data-epdf-panel="thumbnails"],[data-epdf-panel="outline"],[data-epdf-panel="bookmarks"]{transition:none!important;translate:none!important;will-change:transform,opacity;animation:study-epdf-start-in .22s cubic-bezier(.22,.8,.25,1) backwards}',
      ':dir(rtl) [data-epdf-panel="thumbnails"],:dir(rtl) [data-epdf-panel="outline"],:dir(rtl) [data-epdf-panel="bookmarks"]{animation-name:study-epdf-start-in-rtl}',
      '[data-epdf-panel="search"]:not([data-present="bar"]){transition:none!important;translate:none!important;will-change:transform,opacity;animation:study-epdf-end-in .22s cubic-bezier(.22,.8,.25,1) backwards}',
      ':dir(rtl) [data-epdf-panel="search"]:not([data-present="bar"]){animation-name:study-epdf-end-in-rtl}',
      ':host([data-study-panel-switch="start"]) [data-epdf-panel="thumbnails"],:host([data-study-panel-switch="start"]) [data-epdf-panel="outline"],:host([data-study-panel-switch="start"]) [data-epdf-panel="bookmarks"]{animation:study-epdf-switch-in .15s ease backwards}',
      ':host([data-study-panel-switch="end"]) [data-epdf-panel="search"]:not([data-present="bar"]){animation:study-epdf-switch-in .15s ease backwards}',
      '[data-epdf-panel][data-study-motion-settled]{animation:none!important;will-change:auto}',
      '[data-epdf-panel][data-present="bar"]{animation:study-epdf-bar-in .2s cubic-bezier(.22,.8,.25,1) backwards}',
      '[data-epdf-scrim]{background:rgba(28,24,18,.14)!important;transition:none!important;animation:study-epdf-scrim-in .18s ease backwards}',
      ':host([data-study-panel-switch="start"]) [data-epdf-scrim]{animation:none!important}',
      '@media(prefers-reduced-motion:reduce){[data-epdf-panel],[data-epdf-scrim]{animation:none!important;transition:none!important}}',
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
  const controls=(
    <header className="embed-pdf-reader-header">
      {!props.toolsHost&&<strong className="embed-pdf-reader-title" title={source.name}>{source.name}</strong>}
      {onAskSelection&&<button type="button" className="embed-pdf-reader-ask" onClick={onAskSelection} aria-label={askSelectionLabel} title={askSelectionLabel}><MessageSquareQuote size={16}/><span>{askSelectionLabel}</span></button>}
      <form className="embed-pdf-reader-pages" aria-label={t('pdf.pagesAria')} onSubmit={event=>{event.preventDefault();commitPage()}}>
        <button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.prevPage')} title={t('pdf.prevPage')} disabled={!pageCount||page<=1} onClick={()=>navigate(viewer?.tryGet('stage')?.getCurrentPageIndex()??page-1)}><ChevronLeft size={17}/></button>
        <input aria-label={t('pdf.pageInputAria')} inputMode="numeric" pattern="[0-9]*" value={pageDraft} disabled={!pageCount} style={{width:Math.max(String(pageCount).length,2)+.5+'ch'}} onChange={event=>setPageDraft(event.target.value)} onBlur={commitPage}/>
        <span className="embed-pdf-reader-page-count">/ {pageCount||'—'}</span>
        <button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.nextPage')} title={t('pdf.nextPage')} disabled={!pageCount||page>=pageCount} onClick={()=>navigate((viewer?.tryGet('stage')?.getCurrentPageIndex()??page-1)+2)}><ChevronRight size={17}/></button>
      </form>
      <button
        type="button"
        className={'embed-pdf-reader-icon'+(currentPageBookmarked?' is-active':'')}
        aria-label={currentPageBookmarked?t('pdf.bookmarkRemove'):t('pdf.bookmarkAdd')}
        aria-pressed={currentPageBookmarked}
        title={currentPageBookmarked?t('pdf.bookmarkRemove'):t('pdf.bookmarkAdd')}
        disabled={!pageCount}
        onClick={()=>bookmarks.toggleBookmark(currentPageNumber)}
      >
        <Bookmark size={16} fill={currentPageBookmarked?'currentColor':'none'}/>
      </button>
      <button type="button" className={'embed-pdf-reader-icon'+(notesDrawerOpen?' is-active':'')} aria-label={t('pdf.annotationsPanel')} aria-expanded={notesDrawerOpen} title={t('pdf.annotationsPanel')} onClick={()=>setNotesDrawerOpen(v=>!v)}><Highlighter size={16}/></button>
      <div className="embed-pdf-reader-download" ref={downloadMenu} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setDownloadOpen(false)}}>
        <button type="button" className="embed-pdf-reader-icon" ref={downloadTrigger} aria-label={t('pdf.download')} title={exporting?t('pdf.exporting'):t('pdf.download')} aria-haspopup="menu" aria-expanded={downloadOpen} onClick={()=>setDownloadOpen(open=>!open)}>{exporting?<LoaderCircle size={17} className="embed-pdf-reader-export-spinner"/>:<Download size={17}/>}</button>
        {downloadOpen&&<div className="embed-pdf-reader-download-menu" role="menu" aria-label={t('pdf.download')}>
          <a role="menuitem" href={source.url} download={source.name} onClick={()=>setDownloadOpen(false)}>{t('pdf.downloadOriginal')}</a>
          <button type="button" role="menuitem" disabled={!viewer||exporting||annotations.status==='loading'||annotations.status==='error'} onClick={()=>void downloadAnnotated()}>{exporting?t('pdf.exportingShort'):outlineSync.hasCustomOutline?t('pdf.exportAnnotatedAndOutline'):t('pdf.exportAnnotated')}</button>
        </div>}
      </div>
      {!props.toolsHost&&<button type="button" className="embed-pdf-reader-icon" aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')} onClick={onClose}><X size={18}/></button>}
    </header>
  )
  return <section className="pdf-reader embed-pdf-reader" ref={root} aria-label={t('pdf.readerAria')}>
    {props.toolsHost?createPortal(controls,props.toolsHost):controls}
    <div className="embed-pdf-reader-viewer">
      <PDFViewer className="study-embed-viewer" elementRef={viewerElement} src={source.url} onReady={ready} engine={engine} scope={viewerScope} fonts={fonts} icons={icons} plugins={plugins} features={features} commands={commands} appState={appState} strings={strings} layout={readerLayout} locale={LOCALE_META[locale].embedPdfLocale} theme={{preference:'light',accent:'#9a634c'}} warnBeforeLeaving={false} readOnly={exporting||annotations.status==='loading'||annotations.status==='error'}>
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
        <Panel id="bookmarks">
          <PdfBookmarksPanel
            viewer={viewer}
            pages={bookmarks.pages}
            currentPage={currentPageNumber}
            pageCount={pageCount}
            loading={bookmarks.loading}
            error={bookmarks.error}
            currentPageBookmarked={currentPageBookmarked}
            onToggleCurrentPage={()=>bookmarks.toggleBookmark(currentPageNumber)}
            onRemove={bookmarks.removeBookmark}
            onDismissError={bookmarks.clearError}
            onSelect={target=>{
              navigate(target)
              const present=viewerElement.current?.shadowRoot?.querySelector('[data-epdf-panel="bookmarks"]')?.getAttribute('data-present')
              if(present&&present!=='dock')viewer?.tryGet('shell')?.close('bookmarks')
            }}
          />
        </Panel>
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
function PdfBookmarksPanel({
  viewer,
  pages,
  currentPage,
  pageCount,
  loading,
  error,
  currentPageBookmarked,
  onToggleCurrentPage,
  onRemove,
  onDismissError,
  onSelect,
}:{
  viewer:Viewer|null
  pages:number[]
  currentPage:number
  pageCount:number
  loading:boolean
  error:string
  currentPageBookmarked:boolean
  onToggleCurrentPage:()=>void
  onRemove:(page:number)=>void
  onDismissError:()=>void
  onSelect:(page:number)=>void
}){
  const {t}=useI18n()
  const listRef=useRef<HTMLDivElement>(null)
  const [panelOpen,setPanelOpen]=useState(false)
  const [renderWidth,setRenderWidth]=useState(384)
  const [visiblePages,setVisiblePages]=useState<Record<number,boolean>>({})
  const [pageVersions,setPageVersions]=useState<Record<number,number>>({})
  const cardNodes=useRef(new Map<number,HTMLElement>())

  useEffect(()=>{
    if(!viewer){setPanelOpen(false);return}
    return viewer.watch(()=>Boolean(viewer.tryGet('shell')?.isOpen('bookmarks')),setPanelOpen,{immediate:true})
  },[viewer])

  useEffect(()=>{
    if(!viewer)return
    let stopInvalidated=()=>{}
    const stopWatch=viewer.watch(()=>viewer.tryGet('render'),render=>{
      stopInvalidated();stopInvalidated=()=>{}
      if(!render)return
      stopInvalidated=render.onInvalidated(({pages:changed})=>{
        const affected=new Set<number>()
        for(const ref of changed){
          const idx=viewer.documents.getPageIndex(ref)
          if(idx>=0)affected.add(idx+1)
        }
        if(!affected.size)return
        setPageVersions(prev=>{
          const next={...prev}
          for(const p of affected)next[p]=(next[p]||0)+1
          return next
        })
      })
    },{immediate:true})
    return()=>{stopWatch();stopInvalidated()}
  },[viewer])

  useEffect(()=>{
    if(!panelOpen)return
    const node=listRef.current
    if(!node)return
    const measure=()=>{
      const innerWidth=Math.max(120,node.clientWidth-32)
      const dpr=Math.min(3,window.devicePixelRatio||1)
      const bucket=Math.min(1280,Math.max(256,Math.ceil((innerWidth*dpr)/128)*128))
      setRenderWidth(prev=>prev===bucket?prev:bucket)
    }
    measure()
    const frame=requestAnimationFrame(measure)
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    return()=>{cancelAnimationFrame(frame);observer.disconnect()}
  },[panelOpen])

  useEffect(()=>{
    if(!panelOpen)return
    const rootNode=listRef.current
    if(!rootNode)return
    if(typeof IntersectionObserver==='undefined'){
      const all:Record<number,boolean>={}
      for(const p of pages)all[p]=true
      setVisiblePages(all)
      return
    }
    const observer=new IntersectionObserver(entries=>{
      setVisiblePages(prev=>{
        let changed=false
        const next={...prev}
        for(const entry of entries){
          const num=Number((entry.target as HTMLElement).dataset.bookmarkPage)
          if(!Number.isFinite(num))continue
          if(entry.isIntersecting&&!next[num]){next[num]=true;changed=true}
        }
        return changed?next:prev
      })
    },{root:rootNode,rootMargin:'240px 0px'})
    for(const el of cardNodes.current.values())observer.observe(el)
    return()=>observer.disconnect()
  },[panelOpen,pages])

  useEffect(()=>{
    if(!panelOpen||!currentPageBookmarked)return
    const card=cardNodes.current.get(currentPage)
    card?.scrollIntoView({block:'nearest'})
  },[panelOpen,currentPage,currentPageBookmarked])

  const bindCard=useCallback((pageNum:number)=>(node:HTMLElement|null)=>{
    if(node)cardNodes.current.set(pageNum,node)
    else cardNodes.current.delete(pageNum)
  },[])

  return <div className="embed-pdf-bookmarks-panel" aria-label={t('pdf.bookmarksPanelAria')}>
    <div className="embed-pdf-bookmarks-bar">
      <span className="embed-pdf-bookmarks-title">
        <strong>{t('pdf.bookmarks')}</strong>
        {pages.length>0&&<small>{pages.length}</small>}
      </span>
      <button
        type="button"
        className={'embed-pdf-bookmarks-toggle'+(currentPageBookmarked?' is-active':'')}
        disabled={!pageCount}
        onClick={onToggleCurrentPage}
      >
        <Bookmark size={12} fill={currentPageBookmarked?'currentColor':'none'}/>
        <span>{currentPageBookmarked?t('pdf.bookmarkRemove'):t('pdf.bookmarkAddCurrentPage',{page:currentPage})}</span>
      </button>
    </div>
    {error&&<div className="embed-pdf-bookmarks-error" role="status">
      <span>{error}</span>
      <button type="button" aria-label={t('app.close')} onClick={onDismissError}><X size={12}/></button>
    </div>}
    <div ref={listRef} className="embed-pdf-bookmarks-list" role="listbox" aria-label={t('pdf.bookmarksPanelAria')}>
      {loading&&!pages.length?<div className="embed-pdf-bookmarks-empty"><span className="spinner"/><span>{t('app.loading')}</span></div>
      :!pages.length?<div className="embed-pdf-bookmarks-empty">
        <Bookmark size={22} className="embed-pdf-bookmarks-empty-icon"/>
        <strong>{t('pdf.bookmarksEmpty')}</strong>
        <p>{t('pdf.bookmarksEmptyHint')}</p>
        {pageCount>0&&<button type="button" className="embed-pdf-bookmarks-empty-btn" onClick={onToggleCurrentPage}>
          <Bookmark size={13}/>
          <span>{t('pdf.bookmarkAddCurrentPage',{page:currentPage})}</span>
        </button>}
      </div>
      :pages.map((pageNum,idx)=><BookmarkThumbnailCard
        key={pageNum}
        cardRef={bindCard(pageNum)}
        viewer={viewer}
        pageNumber={pageNum}
        current={pageNum===currentPage}
        active={panelOpen&&(Boolean(visiblePages[pageNum])||idx<6)}
        renderWidth={renderWidth}
        version={pageVersions[pageNum]||0}
        onSelect={onSelect}
        onRemove={onRemove}
      />)}
    </div>
  </div>
}

function BookmarkThumbnailCard({
  cardRef,
  viewer,
  pageNumber,
  current,
  active,
  renderWidth,
  version,
  onSelect,
  onRemove,
}:{
  cardRef:(node:HTMLElement|null)=>void
  viewer:Viewer|null
  pageNumber:number
  current:boolean
  active:boolean
  renderWidth:number
  version:number
  onSelect:(page:number)=>void
  onRemove:(page:number)=>void
}){
  const {t}=useI18n()
  const [imageUrl,setImageUrl]=useState<string|null>(null)
  const [failed,setFailed]=useState(false)
  const revokeRef=useRef<(()=>void)|null>(null)
  const lastRenderedRef=useRef<{width:number;version:number}|null>(null)

  const aspectRatio=useMemo(()=>{
    const info=viewer?.documents.getPage(pageNumber-1)
    if(!info?.size?.width||!info?.size?.height)return 3/4
    const turned=((info.rotation||0)%180)!==0
    const w=turned?info.size.height:info.size.width
    const h=turned?info.size.width:info.size.height
    return h>0?w/h:3/4
  },[viewer,pageNumber])

  useEffect(()=>{
    return()=>{
      const prev=revokeRef.current
      revokeRef.current=null
      if(prev)window.setTimeout(prev,350)
    }
  },[])

  useEffect(()=>{
    if(!viewer||!active)return
    if(lastRenderedRef.current&&lastRenderedRef.current.width>=renderWidth&&lastRenderedRef.current.version===version)return
    const render=viewer.tryGet('render')
    if(!render)return
    let alive=true
    const controller=new AbortController()
    const run=async()=>{
      try{
        const pageIndex=pageNumber-1
        const image=render.canRender()
          ?await render.renderPage(pageIndex,{width:renderWidth,includeAnnotations:true,signal:controller.signal})
          :await render.renderThumbnail(pageIndex,{includeAnnotations:true,signal:controller.signal})
        if(!alive||controller.signal.aborted)return
        const handle=await image.objectUrl().abortWith(controller.signal)
        if(!alive||controller.signal.aborted){handle.revoke();return}
        const prevRevoke=revokeRef.current
        revokeRef.current=handle.revoke
        lastRenderedRef.current={width:renderWidth,version}
        setFailed(false)
        setImageUrl(handle.url)
        if(prevRevoke)window.setTimeout(prevRevoke,350)
      }catch(err:any){
        if(!alive||controller.signal.aborted||err?.name==='AbortError')return
        if(!revokeRef.current)setFailed(true)
      }
    }
    void run()
    return()=>{alive=false;controller.abort()}
  },[viewer,pageNumber,active,renderWidth,version])

  return <div ref={cardRef} className={'embed-pdf-bookmark-card'+(current?' is-current':'')} data-bookmark-page={pageNumber}>
    <button
      type="button"
      role="option"
      aria-selected={current}
      aria-current={current?'page':undefined}
      aria-label={t('pdf.goToPage',{page:pageNumber})}
      className="embed-pdf-bookmark-btn"
      onClick={()=>onSelect(pageNumber)}
    >
      <span className="embed-pdf-bookmark-frame" style={{aspectRatio:String(aspectRatio)}}>
        {imageUrl?<img src={imageUrl} alt="" draggable={false}/>
        :failed?<span className="embed-pdf-bookmark-fallback">{pageNumber}</span>
        :<span className="embed-pdf-bookmark-loading" aria-hidden="true"><span className="spinner"/></span>}
      </span>
      <span className="embed-pdf-bookmark-page">{pageNumber}</span>
    </button>
    <button
      type="button"
      className="embed-pdf-bookmark-remove"
      aria-label={t('pdf.bookmarkRemovePage',{page:pageNumber})}
      title={t('pdf.bookmarkRemovePage',{page:pageNumber})}
      onClick={event=>{event.stopPropagation();onRemove(pageNumber)}}
    >
      <X size={12}/>
    </button>
  </div>
}

/** Animate EmbedPDF sidebars smoothly on both enter and exit (dock, overlay, and bar)
 * with matching timing/easing to the right-side annotations drawer, preserving
 * both Shadow DOM thumbnails and Light DOM slotted panel content during exit. */
function installPanelMotion(viewer:Viewer,element:EmbedPdfViewerElement){
  const shadow=element.shadowRoot
  if(!shadow)return()=>{}
  const startPanels=new Set(['thumbnails','outline','bookmarks'])
  const endPanels=new Set(['search'])
  const animatedPanels=new Set([...startPanels,...endPanels])
  const sideOf=(id:string):'start'|'end'=>endPanels.has(id)?'end':'start'
  const sameSideSet=(side:'start'|'end')=>side==='end'?endPanels:startPanels
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  type SlotClone={node:HTMLElement;left:number;top:number;width:number;height:number}
  type Exit={
    id:string
    side:'start'|'end'
    present:string
    panel:HTMLElement
    scrim:HTMLElement|null
    parent:HTMLElement
    left:number
    top:number
    width:number
    height:number
    hostLeft:number
    hostTop:number
    hostWidth:number
    hostHeight:number
    slotClones:SlotClone[]
  }
  type GhostEntry={side:'start'|'end';elements:HTMLElement[];animations:Animation[];timer:number}
  const pending=new Map<HTMLElement,Exit>()
  const ghosts=new Set<GhostEntry>()
  const recentCloseBySide=new Map<'start'|'end',number>()
  const switchTimers=new Map<'start'|'end',number>()
  let live=true,stopShell=()=>{}

  const removeGhost=(entry:GhostEntry)=>{
    if(!ghosts.delete(entry))return
    clearTimeout(entry.timer)
    for(const anim of entry.animations)anim.cancel()
    for(const el of entry.elements)el.remove()
  }
  const clearSideGhosts=(side:'start'|'end')=>{
    for(const entry of [...ghosts])if(entry.side===side)removeGhost(entry)
  }
  const clearSwitchFlag=(side?: 'start'|'end')=>{
    if(side){
      const timer=switchTimers.get(side)
      if(timer){clearTimeout(timer);switchTimers.delete(side)}
      if(element.getAttribute('data-study-panel-switch')===side)element.removeAttribute('data-study-panel-switch')
      return
    }
    for(const timer of switchTimers.values())clearTimeout(timer)
    switchTimers.clear()
    element.removeAttribute('data-study-panel-switch')
  }
  const markSwitch=(side:'start'|'end')=>{
    clearSwitchFlag(side)
    element.setAttribute('data-study-panel-switch',side)
    const timer=window.setTimeout(()=>clearSwitchFlag(side),200)
    switchTimers.set(side,timer)
  }
  const clearAll=()=>{
    pending.clear()
    for(const entry of [...ghosts])removeGhost(entry)
    clearSwitchFlag()
  }

  const unwrapBoxElements=(elements:Element[]):HTMLElement[]=>{
    const out:HTMLElement[]=[]
    for(const el of elements){
      if(!(el instanceof HTMLElement))continue
      if(getComputedStyle(el).display==='contents'){
        out.push(...unwrapBoxElements(Array.from(el.children)))
      }else{
        out.push(el)
      }
    }
    return out
  }

  const cloneWithScroll=(source:HTMLElement):HTMLElement=>{
    const clone=source.cloneNode(true) as HTMLElement
    clone.removeAttribute('id')
    clone.inert=true
    clone.setAttribute('aria-hidden','true')
    const sourceAll=[source,...Array.from(source.querySelectorAll<HTMLElement>('*'))]
    const cloneAll=[clone,...Array.from(clone.querySelectorAll<HTMLElement>('*'))]
    for(let i=0;i<sourceAll.length&&i<cloneAll.length;i++){
      if(sourceAll[i].scrollTop)cloneAll[i].scrollTop=sourceAll[i].scrollTop
      if(sourceAll[i].scrollLeft)cloneAll[i].scrollLeft=sourceAll[i].scrollLeft
    }
    return clone
  }

  const captureSlotClones=(panel:HTMLElement,panelRect:DOMRect):SlotClone[]=>{
    const clones:SlotClone[]=[]
    for(const slot of panel.querySelectorAll<HTMLSlotElement>('slot')){
      const boxes=unwrapBoxElements(slot.assignedElements({flatten:true}))
      for(const box of boxes){
        const r=box.getBoundingClientRect()
        if(!r.width||!r.height)continue
        const node=cloneWithScroll(box)
        node.style.background='transparent'
        clones.push({node,left:r.left-panelRect.left,top:r.top-panelRect.top,width:r.width,height:r.height})
      }
    }
    return clones
  }

  // Mark any already-mounted panels on initialization so they don't animate retroactively.
  for(const panel of shadow.querySelectorAll<HTMLElement>('[data-epdf-panel]'))panel.setAttribute('data-study-motion-settled','')

  const finishRemoved=()=>{
    for(const [panel,exit] of pending){
      if(panel.isConnected)continue
      pending.delete(panel)
      if(!live||reduced.matches||!exit.parent.isConnected)continue
      const elements:HTMLElement[]=[]
      const animations:Animation[]=[]
      if(exit.scrim&&!exit.scrim.isConnected){
        const scrim=exit.scrim
        scrim.removeAttribute('data-epdf-scrim')
        scrim.inert=true;scrim.setAttribute('aria-hidden','true')
        Object.assign(scrim.style,{pointerEvents:'none',animation:'none',transition:'none',willChange:'opacity'})
        exit.parent.append(scrim)
        elements.push(scrim)
        animations.push(scrim.animate([{opacity:1},{opacity:0}],{duration:180,easing:'ease',fill:'both'}))
      }
      const ghost=document.createElement('div')
      ghost.dataset.studyNavigationExit=exit.id
      ghost.inert=true;ghost.setAttribute('aria-hidden','true')
      Object.assign(ghost.style,{position:'absolute',left:exit.left+'px',top:exit.top+'px',width:exit.width+'px',height:exit.height+'px',overflow:'hidden',pointerEvents:'none',userSelect:'none',zIndex:'41',willChange:'transform, opacity'})
      // Reusing the detached DOM retains already-decoded thumbnail pixels, with
      // none of the SDK's render subscriptions, handlers or focusable hitboxes.
      panel.removeAttribute('data-epdf-panel');panel.removeAttribute('id');panel.removeAttribute('role')
      panel.inert=true;panel.setAttribute('aria-hidden','true')
      panel.querySelector<HTMLElement>('[data-epdf-panel-header]')?.setAttribute('hidden','')
      for(const slot of panel.querySelectorAll('slot'))slot.remove()
      Object.assign(panel.style,{position:'absolute',inset:'0',width:'100%',height:'100%',minWidth:'0',maxWidth:'none',margin:'0',transform:'none',translate:'none',transition:'none',animation:'none',pointerEvents:'none'})
      ghost.append(panel);exit.parent.append(ghost)
      elements.push(ghost)

      const rtl=getComputedStyle(exit.parent).direction==='rtl'
      const direction=(exit.side==='end')!==rtl?'calc(100% + 12px)':'calc(-100% - 12px)'
      const keyframes=exit.present==='bar'
        ?[{transform:'translateY(0) scale(1)',opacity:1},{transform:'translateY(-8px) scale(.985)',opacity:0}]
        :[{transform:'translateX(0)',opacity:1},{transform:`translateX(${direction})`,opacity:0}]
      const timing:KeyframeAnimationOptions={duration:exit.present==='bar'?180:220,easing:'cubic-bezier(.22,.8,.25,1)',fill:'both'}
      const primaryAnim=ghost.animate(keyframes,timing)
      animations.push(primaryAnim)

      const lightHost=element.parentElement
      if(exit.slotClones.length>0&&lightHost&&lightHost.isConnected){
        const slotGhost=document.createElement('div')
        slotGhost.dataset.studyNavigationSlotExit=exit.id
        slotGhost.inert=true;slotGhost.setAttribute('aria-hidden','true')
        Object.assign(slotGhost.style,{position:'absolute',left:exit.hostLeft+'px',top:exit.hostTop+'px',width:exit.hostWidth+'px',height:exit.hostHeight+'px',overflow:'hidden',pointerEvents:'none',userSelect:'none',zIndex:'34',willChange:'transform, opacity'})
        for(const item of exit.slotClones){
          Object.assign(item.node.style,{position:'absolute',left:item.left+'px',top:item.top+'px',width:item.width+'px',height:item.height+'px',margin:'0',pointerEvents:'none'})
          slotGhost.append(item.node)
        }
        lightHost.append(slotGhost)
        elements.push(slotGhost)
        animations.push(slotGhost.animate(keyframes,timing))
      }

      const entry:GhostEntry={side:exit.side,elements,animations,timer:0}
      entry.timer=window.setTimeout(()=>removeGhost(entry),280)
      ghosts.add(entry)
      void primaryAnim.finished.then(()=>removeGhost(entry),()=>removeGhost(entry))
    }
  }

  const onAnimationEnd=(event:Event)=>{
    const animEvent=event as AnimationEvent
    const target=event.target as HTMLElement|null
    if(target?.hasAttribute?.('data-epdf-panel')&&animEvent.animationName?.startsWith('study-epdf-')){
      target.setAttribute('data-study-motion-settled','')
    }
  }
  const onPointerDown=(event:Event)=>{
    const target=event.target as HTMLElement|null
    const edge=target?.closest?.('[data-epdf-panel-edge]')
    if(edge){
      const panel=edge.closest<HTMLElement>('[data-epdf-panel]')
      panel?.setAttribute('data-study-motion-settled','')
    }
  }
  shadow.addEventListener('animationend',onAnimationEnd,true)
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
      // A switch on the same side should crossfade cleanly without an exit overlay.
      if(reduced.matches||[...sameSideSet(side)].some(other=>other!==id&&shell.isOpen(other)))return
      const panel=shadow.querySelector<HTMLElement>(`[data-epdf-panel="${id}"]`),parent=panel?.parentElement
      if(!panel||!parent||typeof panel.animate!=='function')return
      const rect=panel.getBoundingClientRect(),base=parent.getBoundingClientRect()
      if(!rect.width||!rect.height)return
      const activeLight=document.activeElement
      const focusInsideSlotted=Boolean(activeLight&&Array.from(panel.querySelectorAll<HTMLSlotElement>('slot')).some(slot=>slot.assignedElements({flatten:true}).some(node=>node===activeLight||node.contains(activeLight))))
      if(panel.contains(shadow.activeElement)||focusInsideSlotted){
        const label=viewer.commands.resolveCommand('panel:'+id)?.label
        Array.from(shadow.querySelectorAll<HTMLButtonElement>('[part~="toolbar-main"] button')).find(button=>button.getAttribute('aria-label')===label)?.focus()
      }
      const present=panel.getAttribute('data-present')||'dock'
      const prevSibling=panel.previousElementSibling
      const scrim=present==='overlay'&&prevSibling instanceof HTMLElement&&prevSibling.hasAttribute('data-epdf-scrim')?prevSibling:null
      const scaleX=parent.offsetWidth?base.width/parent.offsetWidth:1,scaleY=parent.offsetHeight?base.height/parent.offsetHeight:1
      const lightHost=element.parentElement
      const lightBase=lightHost?.getBoundingClientRect()
      const slotClones=captureSlotClones(panel,rect)
      pending.set(panel,{
        id,
        side,
        present,
        panel,
        scrim,
        parent,
        left:(rect.left-base.left)/scaleX+parent.scrollLeft,
        top:(rect.top-base.top)/scaleY+parent.scrollTop,
        width:rect.width/scaleX,
        height:rect.height/scaleY,
        hostLeft:lightBase?rect.left-lightBase.left:0,
        hostTop:lightBase?rect.top-lightBase.top:0,
        hostWidth:rect.width,
        hostHeight:rect.height,
        slotClones,
      })
      queueMicrotask(finishRemoved)
    })
    const opened=shell.onSurfaceOpened(({id})=>{
      if(!animatedPanels.has(id))return
      const side=sideOf(id)
      clearSideGhosts(side)
      const switching=[...sameSideSet(side)].some(other=>other!==id&&shell.isOpen(other))||(performance.now()-(recentCloseBySide.get(side)??-1000)<120)
      if(switching)markSwitch(side)
      else clearSwitchFlag(side)
    })
    stopShell=()=>{closed();opened()}
  },{immediate:true})
  const resize=new ResizeObserver(clearAll)
  resize.observe(element)
  reduced.addEventListener('change',clearAll)
  return()=>{
    live=false
    shadow.removeEventListener('animationend',onAnimationEnd,true)
    shadow.removeEventListener('pointerdown',onPointerDown,true)
    stopWatch()
    stopShell()
    observer.disconnect()
    resize.disconnect()
    reduced.removeEventListener('change',clearAll)
    clearAll()
  }
}

class ReaderBoundary extends Component<{children:ReactNode;onError?: (message:string)=>void;onFallback?:()=>void},{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return{failed:true}}
  componentDidCatch(error:Error,_info:ErrorInfo){this.props.onError?.(error.message||tCurrent('pdf.readerUnavailable'))}
  render(){return this.state.failed?<div className="embed-pdf-reader-error" role="alert">{tCurrent('pdf.readerUnavailable')}{this.props.onFallback&&<button type="button" onClick={this.props.onFallback}>{tCurrent('pdf.useLegacyReader')}</button>}</div>:this.props.children}
}
