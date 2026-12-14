import {MAX_MATERIAL_BYTES,MATERIAL_SIZE_LABEL} from '../shared/file-limits.mjs';
import {resolveDropZone,type DropZone} from '../shared/drop-zone.mjs'
import {boundPdfSelection} from '../shared/pdf-selection.mjs'
import {boundPdfRegion} from '../shared/pdf-markup.mjs'
import React,{lazy,memo,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Plus,ArrowUp,ArrowDown,Square,PanelLeft,PanelRight,ChevronDown,ChevronUp,StepForward,AtSign,BookOpen,Layers,Paperclip,Settings,X,FileText,FolderOpen,Presentation,MessageSquarePlus,Download,Search,History,MessagesSquare,ScanEye} from 'lucide-react'
import {Markdown} from './Markdown'
import {MarkdownReader} from './MarkdownReader'
import {HtmlReader} from './HtmlReader'
import {EpubReader} from './EpubReader'
import {MediaReader} from './MediaReader'
import {PracticeDeckReader,type PracticeDeckMode} from './PracticeDeckReader'
import {CommandPalette,type StudyMode} from './CommandPalette'
import {notifyStudyChanged,studyApi,syncCourseLearning} from './StudyComponents'
import type {CanvasSpec,OpenCanvasMeta,SavedCanvas,StudyRenderEntry} from './study-types'
import {isEpubSource,isHtmlSource,isImageSource,isMarkdownSource,isPdfSource,isSpreadsheetSource} from './source-types'
import {TimelinePanel,type Directory} from './TimelinePanel'
import {ConversationMessages,type Evidence,type ConversationMessage as Message,type MessageAttachment as Attachment} from './ConversationMessages'
import {useEventCallback} from './useEventCallback'
import {waitForStudySubmissions} from './study-submissions'
import {CourseContextPanel} from './CourseContextPanel'
import type {Source} from './CourseContextPanel'
import type {PdfReaderProps,PdfTextSelection,PdfRegionSelection} from './PdfReader'
import {AnimatedSidebar,useAnimatedPresence} from './AnimatedSidebar'
import {CourseAvatar} from './CourseAvatar'
import {SettingsPage,type CatalogModel,type ManagedCourse,type ManagedSource,type SettingsSection} from './SettingsPage'
import {EffortToggle} from './EffortSlider'
import {
 MODEL_ID,thinkingPreset,normalizePresetConfigs,normalizeFastMode,restoreThinkingPreset,
 PRESET_STORAGE_KEY,PRESET_CONFIGS_STORAGE_KEY,FAST_MODE_STORAGE_KEY,LEGACY_EFFORT_STORAGE_KEY,
 type ThinkingPreset,type ThinkingPresetConfigs,type ThinkingPresetOverride
} from '../shared/model-presets.mjs'
import {ThinkingIndicator} from './ThinkingIndicator'
import {useComposerLayout} from './useComposerLayout'
import {useConversationScroll} from './useConversationScroll'
import {normalizeRenderSpec,restoreTurnMessages} from '../shared/inline-render.mjs'
import {isContinuationMessage} from '../shared/continuation.mjs'
import {createFinalStream,applyFinalStream,finishFinalStream,finalStreamMessages} from '../shared/final-stream.mjs'
import {I18nProvider,tCurrent,useI18n} from './i18n'
import './streaming.css'
import './style.css'
import './study.css'
import './conversation.css'
import './studio-layout.css'
import './claude-theme.css'
import './scrollbars.css'
import './native-window.css'
import './composer-overlay.css'
import './liquid-glass.css'
import './study-upgrades.css'
import './reader-chrome.css'
import './effort-slider.css'
import {session as canvasSession} from './canvas-session'
import type {CanvasRef} from './study-types'
import {visualPages} from '../shared/visual-pages.mjs'
import {Analytics} from './Analytics'
import {ReadingTabs,ReadingStage,useReadingTabs} from './ReadingTabs'
import {readDraft,composerKey,loadComposer,writeDraft,type OutboxItem} from './drafts'

const IME_CONFIRM_WINDOW_MS=50

type Course={id:string;name:string}
type ContextTab='sources'|'courseware'|'schedule'|'learning'
type UploadTarget='conversation'|'sources'|'courseware'
export type Reading=
 |{kind:'pdf';source:Source;page:number;pages?:number}
 |{kind:'markdown';source:Source}
 |{kind:'html';source:Source}
 |{kind:'epub';source:Source;section:number}
 |{kind:'image';source:Source}
 |{kind:'spreadsheet';source:Source}
 |{kind:'practice';mode:PracticeDeckMode;unit?:string;questionIds?:string[]}
 |{kind:'analytics'}
 |{kind:'canvas';canvas:CanvasSpec;savedCanvas?:SavedCanvas;threadId?:string;itemId?:string}
type HistoryHit={id:string;page:number;preview?:string}
type PdfSelection=PdfTextSelection|PdfRegionSelection
type PdfAnnotationUpdate={courseId:string;sourceId:string;page:number;revision:number}
type PdfOutlineUpdate={courseId:string;sourceId:string;revision:number}
const LegacyPdfReader=lazy(()=>import('./PdfReader').then(module=>({default:module.PdfReader})))
const EmbeddedPdfReader=lazy(()=>import('./EmbedPdfReader').then(module=>({default:module.EmbedPdfReader}),()=>({default:LegacyFallbackReader})))
function LegacyFallbackReader(props:PdfReaderProps){
 return <LegacyPdfReader {...props} annotationReadOnly/>
}
const CoursePdfReader=memo(function CoursePdfReader({annotationUpdates,outlineUpdates,onFocusQuestion,onNoteSaved,...props}:PdfReaderProps&{annotationUpdates?:PdfAnnotationUpdate;outlineUpdates?:PdfOutlineUpdate;onFocusQuestion?:()=>void;onNoteSaved?:()=>void}){
 const [fallback,setFallback]=useState(false)
 const handleViewerError=useCallback(()=>setFallback(true),[])
 return <Suspense fallback={null}>{fallback?<LegacyFallbackReader {...props} annotationUpdates={annotationUpdates} outlineUpdates={outlineUpdates} onFocusQuestion={onFocusQuestion}/>:<EmbeddedPdfReader {...props} annotationUpdates={annotationUpdates} outlineUpdates={outlineUpdates} onFocusQuestion={onFocusQuestion} onNoteSaved={onNoteSaved} onViewerError={handleViewerError}/>}</Suspense>
})
function pdfSelectionPreview(text:string){
 const characters=Array.from(text.replace(/\s+/g,' ').trim())
 return characters.length>12?characters.slice(0,12).join('')+'…':characters.join('')
}
async function api(path:string,body?:unknown,signal?:AbortSignal){const res=await fetch('/api'+path,body===undefined?{signal}:{keepalive:path.endsWith('/reader'),method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const value=await res.json();if(!res.ok)throw new Error(value.error||tCurrent('app.requestFailed'));return value}
const visualPrefix=/^\s*@(可视化|visualize) ?/i
function restoreMessages(thread:any):Message[]{
 return thread.messages??restoreTurnMessages(thread,{isContinuationMessage})
}
function App(){
 const {locale,t,syncLocaleFromServer,courseDisplayName}=useI18n()
 const [courses,setCourses]=useState<Course[]>([]),[courseId,setCourseId]=useState('general')
 const [status,setStatus]=useState<{connected:boolean;authenticated:boolean}|null>(null),[model,setModel]=useState(''),[catalogModels,setCatalogModels]=useState<CatalogModel[]>([])
 const [preset,setPreset]=useState<ThinkingPreset>(()=>restoreThinkingPreset(localStorage.getItem(PRESET_STORAGE_KEY),localStorage.getItem(LEGACY_EFFORT_STORAGE_KEY)))
 const [presetConfigs,setPresetConfigs]=useState<ThinkingPresetConfigs>(()=>{try{return normalizePresetConfigs(JSON.parse(localStorage.getItem(PRESET_CONFIGS_STORAGE_KEY)||'null'))}catch{return normalizePresetConfigs(null)}})
 const [savingFastMode,setSavingFastMode]=useState(false)
 const [fastMode,setFastMode]=useState<boolean>(()=>localStorage.getItem(FAST_MODE_STORAGE_KEY)==='true')
 const [threadId,setThreadId]=useState<string|null>(null),[messages,setMessages]=useState<Message[]>([]),[loadingCourse,setLoadingCourse]=useState(true)
 const [studyMode,setStudyMode]=useState<StudyMode>('explain')
 const [courseSources,setCourseSources]=useState<Source[]>([])
 const [paletteOpen,setPaletteOpen]=useState(false)
 const [historyPage,setHistoryPage]=useState(0),[pageCount,setPageCount]=useState(1)
 const [historyHits,setHistoryHits]=useState<HistoryHit[]|null>(null),[references,setReferences]=useState<HistoryHit[]|null>(null)
 const historyTurns=useRef(0),resyncNeeded=useRef(false),reconnectDelay=useRef(800)
 const retryDraft=useRef<OutboxItem|null>(null)
 const historySeq=useRef(0),turnEpoch=useRef(0),posting=useRef(false)
 const [chatSearchOpen,setChatSearchOpen]=useState(false),[chatSearchQuery,setChatSearchQuery]=useState(''),[chatSearchIndex,setChatSearchIndex]=useState(0)
 const chatSearchInput=useRef<HTMLInputElement>(null)
 const chatSearchPresence=useAnimatedPresence(chatSearchOpen,210)
 const [leftTab,setLeftTab]=useState<ContextTab>('courseware'),[leftOpen,setLeftOpen]=useState(()=>localStorage.getItem('study-studio:left-open')!=='false'),[focusSource,setFocusSource]=useState<{id:string;page?:number}|undefined>()
 const leftScrimPresence=useAnimatedPresence(leftOpen,220)
 const [reading,setReading]=useState<Reading|null>(null),[readerVisible,setReaderVisible]=useState(false),[openingPdf,setOpeningPdf]=useState(false)
 const [pdfAnnotationUpdate,setPdfAnnotationUpdate]=useState<PdfAnnotationUpdate>()
 const [pdfOutlineUpdate,setPdfOutlineUpdate]=useState<PdfOutlineUpdate>()
 const [pdfSelection,setPdfSelection]=useState<PdfSelection|null>(null)
 const [textSelectionReset,setTextSelectionReset]=useState(0)
 const pdfSelectionRef=useRef<PdfSelection|null>(null)
 const [leftWidth,setLeftWidth]=useState(()=>Number(localStorage.getItem('study-studio:left-width'))||280),[pdfWidth,setPdfWidth]=useState(()=>Number(localStorage.getItem('study-studio:pdf-width'))||600),[screenWidth,setScreenWidth]=useState(innerWidth)
 const readingRef=useRef<Reading|null>(null),readerSequence=useRef(0),readerWrites=useRef(new Map<string,Promise<any>>()),resizeRef=useRef<{side:'left'|'right';x:number;width:number;currentWidth:number}|null>(null),resizeRaf=useRef<number|null>(null)
 const leftFrameRef=useRef<HTMLDivElement|null>(null),rightFrameRef=useRef<HTMLDivElement|null>(null),leftPaneRef=useRef<HTMLElement|null>(null),rightPaneRef=useRef<HTMLElement|null>(null)
 const [input,setInput]=useState(''),[busy,setBusy]=useState(false),[turnId,setTurnId]=useState<string|null>(null),[error,setError]=useState(''),[progress,setProgress]=useState('')
 const [adding,setAdding]=useState(false),[courseName,setCourseName]=useState(''),[revision,setRevision]=useState(0)
 const courseAddRef=useRef<HTMLFormElement>(null)
 const [connectionGraceDone,setConnectionGraceDone]=useState(false)
 const [settingsOpen,setSettingsOpen]=useState(false),[settingsSection,setSettingsSection]=useState<SettingsSection>('materials'),[managedCourses,setManagedCourses]=useState<ManagedCourse[]|null>(null),[settingsLoading,setSettingsLoading]=useState(false),[settingsError,setSettingsError]=useState('')
 const settingsLoad=useRef(0)
 const [skippedCourseware,setSkippedCourseware]=useState<string[]>([])
 const [draftOwner,setDraftOwner]=useState(''),[outbox,setOutbox]=useState<OutboxItem[]>([]),[draftError,setDraftError]=useState(false)
 const [pendingFiles,setPendingFiles]=useState<Attachment[]>([]),[uploading,setUploading]=useState(false),[draggingFiles,setDraggingFiles]=useState(false),[activeDropZone,setActiveDropZone]=useState<DropZone|null>(null),[previewAttachment,setPreviewAttachment]=useState<Attachment|null>(null)
 const turnOutputs=useRef(new Map<string,any>())
 const turnRenders=useRef(new Map<string,StudyRenderEntry>()),turnRendersSnapshot=useRef<StudyRenderEntry[]>([])
 const finalStream=useRef(createFinalStream()),streamFrame=useRef<number|null>(null),lastStreamPaint=useRef(0),[hasFinalOutput,setHasFinalOutput]=useState(false)
 const events=useRef<EventSource|null>(null),activeThread=useRef<string|null>(null),activeCourse=useRef('general'),busyRef=useRef(false),activation=useRef(0),fileInput=useRef<HTMLInputElement>(null),uploadTarget=useRef<UploadTarget>('conversation'),composerInput=useRef<HTMLTextAreaElement>(null)
 const composerComposition=useRef({active:false,endedAt:-Infinity})
 const coursePickerPointer=useRef(false),[coursePickerFocusVisible,setCoursePickerFocusVisible]=useState(false)
 const conversationFrame=useRef<HTMLElement>(null),conversationScroller=useRef<HTMLElement>(null),composerOverlay=useRef<HTMLDivElement>(null)
 React.useLayoutEffect(()=>{
  if(!courseId||draftOwner!==courseId)return
  setDraftError(!writeDraft(composerKey(courseId),input||pendingFiles.length||outbox.length?{text:input,files:pendingFiles,failed:outbox}:null))
 },[input,pendingFiles,outbox,draftOwner,courseId])
 function restoreDraft(item:OutboxItem){
  const extra=item.files.filter(file=>!pendingFiles.some(existing=>existing.id===file.id))
  if(pendingFiles.length+extra.length>10){setError(t('draft.tooMany'));return}
  retryDraft.current=!input&&!pendingFiles.length?item:null
  setInput(current=>[current,item.text].filter(Boolean).join('\n\n'))
  setPendingFiles(current=>[...current,...extra])
  setOutbox(items=>items.filter(d=>d.id!==item.id))
  composerInput.current?.focus()
 }
 useComposerLayout({input:composerInput,frame:conversationFrame,area:composerOverlay,scroller:conversationScroller,value:input,auxiliaryKey:error+outbox.length+draftError+'\0'+pendingFiles.map(file=>file.id).join(',')+'\0'+uploading+'\0'+Boolean(pdfSelection)})
 const {showScrollToBottom,scrollToBottom,resetScroll,pauseFollowing}=useConversationScroll({scroller:conversationScroller,content:messages,progress,resetKey:courseId+':'+(threadId||''),enabled:!loadingCourse&&messages.length>0})
 const course=courses.find(c=>c.id===courseId)
 const {model:turnModel,effort,label:presetLabel}=thinkingPreset(preset,presetConfigs)
 const matchedTurnModel=catalogModels.find(m=>m.model===turnModel||m.id===turnModel)
 const turnModelAvailable=Boolean(matchedTurnModel&&(matchedTurnModel.supportedReasoningEfforts.length===0?!effort:Boolean(effort&&matchedTurnModel.supportedReasoningEfforts.some(e=>e.reasoningEffort===effort))))
 const [learningRevision,setLearningRevision]=useState(0)
 const refreshLearning=useCallback(()=>setLearningRevision(n=>n+1),[])
 const sourceTimer=useRef<number|undefined>(undefined)
 const refresh=useCallback(()=>{
  window.clearTimeout(sourceTimer.current)
  sourceTimer.current=window.setTimeout(()=>setRevision(n=>n+1),100)
 },[])
 const setCurrentPdfSelection=useCallback((selection:PdfSelection|null)=>{
  pdfSelectionRef.current=selection
  setPdfSelection(selection)
 },[])
 const capturePdfSelection=useCallback((selection:PdfTextSelection|null)=>{
  const current=readingRef.current,previous=pdfSelectionRef.current
  if(activeCourse.current!==courseId)return
  if(!selection){
   if(previous&&'text' in previous)setCurrentPdfSelection(null)
   return
  }
  if(!current||current.kind!=='pdf'||selection.sourceId!==current.source.id||selection.page!==current.page)return
  const text=boundPdfSelection(selection.text)
  if(!text)return
  if(previous&&'text' in previous&&previous.sourceId===selection.sourceId&&previous.page===selection.page&&previous.text===text)return
  setCurrentPdfSelection({...selection,text})
 },[courseId,setCurrentPdfSelection])
 const capturePdfRegion=useCallback((selection:PdfRegionSelection|null)=>{
  const current=readingRef.current,previous=pdfSelectionRef.current
  if(activeCourse.current!==courseId)return
  if(!selection){
   if(previous&&'region' in previous)setCurrentPdfSelection(null)
   return
  }
  if(!current||current.kind!=='pdf'||selection.sourceId!==current.source.id||selection.page!==current.page)return
  const region=boundPdfRegion(selection.region)
  if(!region)return
  if(previous&&'text' in previous)setTextSelectionReset(value=>value+1)
  setCurrentPdfSelection({...selection,region})
 },[courseId,setCurrentPdfSelection])
 function clearPdfSelection(){
  if(!pdfSelectionRef.current)return
  setCurrentPdfSelection(null)
  setTextSelectionReset(value=>value+1)
 }
 function askAboutPdfSelection(){
  if(innerWidth<900)setReaderVisible(false)
  composerInput.current?.focus({preventScroll:true})
 }
 async function loadSettingsCourses(){
  const seq=++settingsLoad.current;setSettingsLoading(true);setSettingsError('')
  try{const value=await api('/courses?includeArchived=true&stats=true');if(seq===settingsLoad.current){setManagedCourses(value.courses);setCourses(value.courses.filter((c:ManagedCourse)=>!c.archivedAt))}}catch(e:any){if(seq===settingsLoad.current)setSettingsError(e.message)}finally{if(seq===settingsLoad.current)setSettingsLoading(false)}
 }
 function showSettings(section:SettingsSection='materials'){setAdding(false);setSettingsSection(section);setSettingsOpen(true);void loadSettingsCourses()}
 async function applyStatus(value:any){
  setStatus(value)
  if(value?.locale)syncLocaleFromServer(value.locale)
  const models:CatalogModel[]=Array.isArray(value.models)?value.models:[]
  setCatalogModels(models)
  const nextPresets=value.presets?normalizePresetConfigs(value.presets):presetConfigs
  if(value.presets){setPresetConfigs(nextPresets);localStorage.setItem(PRESET_CONFIGS_STORAGE_KEY,JSON.stringify(nextPresets))}
  if(typeof value.fastMode==='boolean'){const normalizedFast=normalizeFastMode(value.fastMode);setFastMode(normalizedFast);localStorage.setItem(FAST_MODE_STORAGE_KEY,String(normalizedFast))}
  const preferred=nextPresets.default.model
  const picked=models.find(m=>m.model===preferred)||models.find(m=>m.model===MODEL_ID)||models.find(m=>m.isDefault)||models[0]
  setModel(picked?picked.model:'')
  if(value.authenticated&&!picked)throw new Error(tCurrent('app.codexNoModels'))
 }
 async function refreshModels(){
  const value=await api('/status?refresh=1')
  await applyStatus(value)
 }
 async function savePresetConfigs(next:ThinkingPresetOverride){
  const value=await api('/settings/presets',{presets:next})
  const normalized=normalizePresetConfigs(value.presets)
  setPresetConfigs(normalized)
  localStorage.setItem(PRESET_CONFIGS_STORAGE_KEY,JSON.stringify(normalized))
  setError('')
 }
 async function resetPresetConfigs(){
  const value=await api('/settings/presets',{reset:true})
  const normalized=normalizePresetConfigs(value.presets)
  setPresetConfigs(normalized)
  localStorage.setItem(PRESET_CONFIGS_STORAGE_KEY,JSON.stringify(normalized))
  setError('')
 }
 async function saveFastMode(next:boolean){
  if(savingFastMode)return
  setSavingFastMode(true)
  try{
   const value=await api('/settings/fast-mode',{fastMode:next})
   const normalized=normalizeFastMode(value.fastMode)
   setFastMode(normalized)
   localStorage.setItem(FAST_MODE_STORAGE_KEY,String(normalized))
  }catch(err:any){setError(err.message||t('sg.fastModeSaveFailed'))}
  finally{setSavingFastMode(false)}
 }
 async function openSourceFromSettings(id:string,sourceId:string,page?:number){
  if(activeCourse.current===id){
   setSettingsOpen(false)
   await openSource(sourceId,page)
   return
  }
  await openManagedCourse(id)
  setFocusSource({id:sourceId,page})
  setLeftTab('sources')
  setLeftOpen(true)
 }
 const zh=locale==='zh-CN'
 const tabs=useReadingTabs(next=>{
  setVisual(null);setCitation(null);flushPage();clearPdfSelection();++readerSequence.current
  readingRef.current=next;setReading(next);setReaderVisible(!!next);setOpeningPdf(false)
 },()=>setError(zh?'工作区存储空间不足，当前状态仅在本次运行中保留':'Workspace storage full. Changes kept in memory only.'))
 useEffect(()=>{
  if(!loadingCourse&&threadId)writeDraft('study-studio:layout:'+courseId,{leftTab,leftOpen,leftWidth,pdfWidth,readerVisible})
 },[courseId,threadId,loadingCourse,leftTab,leftOpen,leftWidth,pdfWidth,readerVisible])
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if((e.metaKey||e.ctrlKey)&&e.shiftKey&&e.key.toLowerCase()==='t'){e.preventDefault();tabs.reopen()}
  }
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
 },[tabs.recent])
 function handleSourcesDeleted(deletedCourseId:string,deletedSourceIds:string[],deletedAttachmentIds:string[]){
  if(deletedCourseId===activeCourse.current){
   tabs.deleted(deletedSourceIds)
   if(deletedAttachmentIds.length)setPendingFiles(old=>old.filter(file=>!deletedAttachmentIds.includes(file.id)))
   if(focusSource&&deletedSourceIds.includes(focusSource.id))setFocusSource(undefined)
  }
  refresh();refreshLearning();void loadSettingsCourses()
 }
 function handleSourceRenamed(renamedCourseId:string,updatedSource:ManagedSource){
  const current=readingRef.current
  if(renamedCourseId===activeCourse.current)tabs.renamed(updatedSource.id,updatedSource.name,updatedSource.relativePath)
  if(renamedCourseId===activeCourse.current&&current&&'source' in current&&current.source.id===updatedSource.id){
   const nextSource={...current.source,name:updatedSource.name,relativePath:updatedSource.relativePath,folder:updatedSource.folder,category:updatedSource.category,kind:updatedSource.kind,mime:updatedSource.mime}
   let next:Reading|null=null
   if(current.kind==='pdf')next={...current,source:nextSource}
   else if(current.kind==='epub'&&isEpubSource(nextSource))next={...current,source:nextSource}
   else if(isHtmlSource(nextSource))next={kind:'html',source:nextSource}
   else if(isMarkdownSource(nextSource))next={kind:'markdown',source:nextSource}
   else if(isEpubSource(nextSource))next={kind:'epub',source:nextSource,section:1}
   else if(isImageSource(nextSource))next={kind:'image',source:nextSource}
   else if(isSpreadsheetSource(nextSource))next={kind:'spreadsheet',source:nextSource}
   readingRef.current=next;setReading(next);tabs.update(next)
   if(!next)setReaderVisible(false)
  }
  refresh();refreshLearning();void loadSettingsCourses()
 }
 function resetLayoutWidths(){
  setLeftWidth(280);setPdfWidth(600)
  localStorage.setItem('study-studio:left-width','280')
  localStorage.setItem('study-studio:pdf-width','600')
 }
 useEffect(()=>{
  const target=window as Window&{__studyOpenSettingsRequested?:boolean}
  const open=()=>{target.__studyOpenSettingsRequested=false;showSettings()}
  const shortcut=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key===','&&!document.documentElement.classList.contains('study-native-window')){event.preventDefault();open()}}
  window.addEventListener('study:open-settings',open);window.addEventListener('keydown',shortcut)
  if(target.__studyOpenSettingsRequested)open()
  return()=>{window.removeEventListener('study:open-settings',open);window.removeEventListener('keydown',shortcut)}
 },[])
 useEffect(()=>{syncCourseLearning(courseId,learningRevision)},[courseId,learningRevision])
 useEffect(()=>{
  const update=()=>{if(document.visibilityState==='visible')refresh()}
  window.addEventListener('focus',update);document.addEventListener('visibilitychange',update)
  return()=>{window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)}
 },[])
 async function createManagedCourse(name:string){
  const value=await api('/courses',{name:name.trim()});setCourses(old=>[...old,value.course]);setManagedCourses(old=>old?[...old,value.course]:old);return value.course as Course
 }
 async function archiveManagedCourse(id:string,archived:boolean){
  if(id===activeCourse.current&&(busyRef.current||uploading))throw Error(tCurrent('app.waitForBusy'))
  if(id===activeCourse.current){flushPage();await readerWrites.current.get(id)}
  const response=await fetch('/api/courses/'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({archived})}),value=await response.json()
  if(!response.ok)throw Error(value.error||tCurrent('course.updateFailed'))
  ++settingsLoad.current;setSettingsLoading(false);setSettingsError('')
  const updated=value.course as ManagedCourse
  setManagedCourses(old=>(old||courses).map(item=>item.id===id?updated:item))
  setCourses(old=>archived?old.filter(item=>item.id!==id):old.some(item=>item.id===id)?old.map(item=>item.id===id?updated:item):[...old,updated])
  if(archived&&activeCourse.current===id)await activateCourse('general')
 }
 async function openManagedCourse(id:string){
  if(activeCourse.current===id){setSettingsOpen(false);return}
  if(busyRef.current||uploading)throw Error(tCurrent('app.waitForBusy'))
  setSettingsOpen(false);await activateCourse(id)
 }
 function clearTurnRenders(){turnRenders.current.clear();turnRendersSnapshot.current=[]}
 function resetFinalOutput(update=true){if(streamFrame.current!==null)cancelAnimationFrame(streamFrame.current);streamFrame.current=null;lastStreamPaint.current=0;finalStream.current=createFinalStream();if(update)setHasFinalOutput(false)}
 function paintFinalOutput(){
  const state=finalStream.current,renders=turnRendersSnapshot.current
  const visible:Message[]=finalStreamMessages(state).map(item=>renders.length?{...item,renders}:item)
  const owned=new Set(state.items.keys()),visibleIds=new Set(visible.map(item=>item.id))
  setHasFinalOutput(visible.length>0)
  setMessages(old=>{
   let changed=false
   const next=old.filter(item=>{const keep=!owned.has(item.id)||visibleIds.has(item.id);if(!keep)changed=true;return keep})
   for(const message of visible){const index=next.findIndex(item=>item.id===message.id);if(index<0){next.push(message);changed=true}else{const previous=next[index];if(previous.text!==message.text||previous.streaming!==message.streaming||previous.incomplete!==message.incomplete||previous.renders!==message.renders){next[index]=message;changed=true}}}
   return changed?next:old
  })
 }
 function queueFinalOutput(stream:EventSource){
  if(streamFrame.current!==null)return
  const render=(now:number)=>{if(events.current!==stream){streamFrame.current=null;return}if(now-lastStreamPaint.current<32){streamFrame.current=requestAnimationFrame(render);return}streamFrame.current=null;lastStreamPaint.current=now;paintFinalOutput()}
  streamFrame.current=requestAnimationFrame(render)
 }
 function finishFinalOutput(success=false,items:any[]=[]){if(streamFrame.current!==null)cancelAnimationFrame(streamFrame.current);streamFrame.current=null;if(!finalStream.current.finished)finishFinalStream(finalStream.current,{success,items});paintFinalOutput()}

 useEffect(()=>{
  let alive=true
  api('/status').then(value=>{if(!alive)return;return applyStatus(value)}).catch(e=>{if(alive)setError(e.message)})
  api('/courses').then(value=>{if(!alive)return;setCourses(value.courses);const saved=localStorage.getItem('study-studio:active-course');void activateCourse(value.courses.some((c:Course)=>c.id===saved)?saved!:value.courses[0]?.id||'general')}).catch(e=>{if(alive){setError(e.message);setLoadingCourse(false)}})
  return ()=>{alive=false;activation.current++;events.current?.close();resetFinalOutput(false)}
 },[])
 function applyThread(value:any){
  historyTurns.current=value.thread.turnCount||0
  setMessages(restoreMessages(value.thread))
  setHistoryPage(value.thread.page||0);setPageCount(value.thread.pages||1)
  if(value.accepted?.length)setOutbox(items=>items.filter(d=>!value.accepted.includes(d.id)))
 }
 const pendingTarget=useRef<{seq:number;id:string}|null>(null)
 // Page rendering can outlast an animation frame. Wait for React to commit the
 // new messages, then release bottom-following before the next resize callback.
 React.useLayoutEffect(()=>{
  const target=pendingTarget.current
  if(!target||target.seq!==historySeq.current)return
  pendingTarget.current=null
  scrollToMessage(target.id,true)
 },[messages])
 async function loadPage(page:number,target?:string){
  if(!threadId||busyRef.current)return
  const seq=++historySeq.current
  try{
   const value=await api('/threads/'+encodeURIComponent(threadId)+'?page='+page)
   if(seq!==historySeq.current||busyRef.current)return
   if(!page&&!target)resetScroll()
   pendingTarget.current=target?{seq,id:target}:null
   applyThread(value)
  }catch(e:any){if(seq===historySeq.current)setError(e.message)}
 }
 function scrollToMessage(target:string,jump=false){
  const element=conversationScroller.current?.querySelector<HTMLElement>('[data-message-id="'+CSS.escape(target)+'"]')
  const group=element?.closest('details');if(group)group.open=true
  if(element)pauseFollowing()
  element?.scrollIntoView({behavior:jump?'instant':'smooth',block:'center'})
  if(jump&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
   element?.animate([{backgroundColor:'#fff2d6'},{backgroundColor:'transparent'}],{duration:1400})
 }
 useEffect(()=>{
  setHistoryHits(null)
  if(!threadId||!chatSearchOpen||!chatSearchQuery.trim()||busy)return
  const controller=new AbortController()
  ++historySeq.current
  const timer=setTimeout(()=>void api('/threads/'+encodeURIComponent(threadId)+'?q='+encodeURIComponent(chatSearchQuery.trim()),undefined,controller.signal)
   .then(v=>{if(!controller.signal.aborted)setHistoryHits(v.thread.matches||null)})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message)}),220)
  return ()=>{clearTimeout(timer);controller.abort()}
 },[threadId,chatSearchOpen,chatSearchQuery,busy])
 const chatSearchMatches=useMemo(()=>{
  const q=chatSearchQuery.trim().toLowerCase()
  if(!chatSearchOpen||!q)return []
  if(historyHits)return historyHits.map(hit=>hit.id)
  return messages.filter(m=>m.text.toLowerCase().includes(q)).map(m=>m.id)
 },[chatSearchOpen,chatSearchQuery,messages,historyHits])
 const chatSearchMatchSet=useMemo(()=>new Set(chatSearchMatches),[chatSearchMatches])
 const activeChatSearchId=chatSearchOpen&&chatSearchMatches.length?chatSearchMatches[Math.min(chatSearchIndex,chatSearchMatches.length-1)]:null
 useEffect(()=>{setChatSearchIndex(0)},[chatSearchQuery,courseId])
 useEffect(()=>{
  if(!activeChatSearchId||!conversationScroller.current||busy)return
  const hit=historyHits?.[chatSearchIndex]
  if(hit&&hit.page!==historyPage){void loadPage(hit.page,hit.id);return}
  scrollToMessage(activeChatSearchId)
 },[activeChatSearchId,historyHits,chatSearchIndex,busy])
 function openChatSearch(){
  dismissHistory()
  setChatSearchOpen(true)
  requestAnimationFrame(()=>requestAnimationFrame(()=>{chatSearchInput.current?.focus();chatSearchInput.current?.select()}))
 }
 function stepChatSearch(delta:number){
  if(!chatSearchMatches.length)return
  setChatSearchIndex(i=>(i+delta+chatSearchMatches.length)%chatSearchMatches.length)
 }
 async function changeStudyMode(next:StudyMode){
  if(next===studyMode)return
  setStudyMode(next)
  const targetCourse=activeCourse.current
  try{await api('/courses/'+encodeURIComponent(targetCourse)+'/mode',{mode:next})}
  catch(e:any){if(activeCourse.current===targetCourse)setError(e.message)}
 }
 async function revealCourseFolder(){
  try{await api('/courses/'+encodeURIComponent(activeCourse.current)+'/reveal-folder',{})}
  catch(e:any){setError(e.message)}
 }

 const handleNativeCommand=useEventCallback((command:string)=>{
  if(command==='new-course'){if(!busyRef.current&&!uploading&&!loadingCourse){setSettingsOpen(false);setPaletteOpen(false);setAdding(true)}return}
  if(command==='upload-sources'){if(!uploading){setSettingsOpen(false);setPaletteOpen(false);chooseFiles('sources')}return}
  if(command==='upload-courseware'){if(!uploading){setSettingsOpen(false);setPaletteOpen(false);chooseFiles('courseware')}return}
  if(command==='settings:materials'){setPaletteOpen(false);showSettings('materials');return}
  if(command==='settings:practice'){setPaletteOpen(false);showSettings('practice');return}
  if(command==='settings:courses'){setPaletteOpen(false);showSettings('courses');return}
  if(command==='settings:daily'){setPaletteOpen(false);showSettings('daily');return}
  if(command==='settings:general'){setPaletteOpen(false);showSettings('general');return}
  if(command==='command-palette'){setPaletteOpen(v=>!v);return}
  if(command==='search-chat'){setPaletteOpen(false);openChatSearch();return}
  if(command==='toggle-sidebar'){setLeftOpen(v=>!v);return}
  if(command==='toggle-reader'){if(readingRef.current)setReaderVisible(v=>!v);return}
  if(command==='reset-layout'){resetLayoutWidths();return}
  if(command==='practice-due'){setSettingsOpen(false);setPaletteOpen(false);openPracticeDeck('due');return}
  if(command==='practice-mistakes'){setSettingsOpen(false);setPaletteOpen(false);openPracticeDeck('mistakes');return}
  if(command==='open-schedule'){setSettingsOpen(false);setPaletteOpen(false);setLeftTab('schedule');setLeftOpen(true);return}
  if(command==='mode:explain'){void changeStudyMode('explain');return}
  if(command==='mode:review'||command==='mode:practice'){void changeStudyMode('review');return}
  if(command==='reveal-folder'){void revealCourseFolder()}
 })
 useEffect(()=>{
  const timer=window.setTimeout(()=>setConnectionGraceDone(true),900)
  return()=>window.clearTimeout(timer)
 },[])
 useEffect(()=>{
  if(!adding)return
  const onPointerDown=(event:PointerEvent)=>{
   const target=event.target as HTMLElement|null
   if(!target||courseAddRef.current?.contains(target)||target.closest?.('.studio-add-course-btn'))return
   setAdding(false)
  }
  document.addEventListener('pointerdown',onPointerDown)
  return()=>document.removeEventListener('pointerdown',onPointerDown)
 },[adding])
 useEffect(()=>{
  const target=window as Window&{__studyPendingCommand?:string|null}
  const onCommand=(event:Event)=>{
   const detail=(event as CustomEvent<string>).detail
   target.__studyPendingCommand=null
   if(typeof detail==='string'&&detail)handleNativeCommand(detail)
  }
  window.addEventListener('study:command',onCommand)
  if(typeof target.__studyPendingCommand==='string'&&target.__studyPendingCommand){
   const pending=target.__studyPendingCommand
   target.__studyPendingCommand=null
   handleNativeCommand(pending)
  }
  return()=>window.removeEventListener('study:command',onCommand)
 },[])

 useEffect(()=>{
  const resize=()=>setScreenWidth(innerWidth)
  const onKey=(e:KeyboardEvent)=>{
   const mod=e.metaKey||e.ctrlKey
   const nativeWindow=document.documentElement.classList.contains('study-native-window')
   if(!nativeWindow&&mod&&!e.altKey&&e.key.toLowerCase()==='k'){
    e.preventDefault();setPaletteOpen(v=>!v);return
   }
   if(!nativeWindow&&mod&&!e.altKey&&e.key==='\\'){
    e.preventDefault();setLeftOpen(v=>!v);return
   }
   if(!nativeWindow&&mod&&!e.altKey&&e.key.toLowerCase()==='f'){
    if(document.querySelector('[aria-modal="true"]'))return
    e.preventDefault();openChatSearch();return
   }
   if(e.key==='Escape'){
    if(paletteOpen){setPaletteOpen(false);return}
    if(chatSearchOpen){setChatSearchOpen(false);setChatSearchQuery('');return}
    if(previewAttachment){setPreviewAttachment(null);return}
    if(!document.querySelector('[aria-modal="true"]')){if(innerWidth<900)setReaderVisible(false);if(innerWidth<1000)setLeftOpen(false);setAdding(false)}
   }
  }
  window.addEventListener('resize',resize);window.addEventListener('keydown',onKey)
  return()=>{window.removeEventListener('resize',resize);window.removeEventListener('keydown',onKey)}
 },[previewAttachment,paletteOpen,chatSearchOpen])
 useEffect(()=>{
  if(!draggingFiles)return
  const clear=()=>{setDraggingFiles(false);setActiveDropZone(null)}
  window.addEventListener('dragend',clear);window.addEventListener('drop',clear);window.addEventListener('blur',clear)
  return()=>{window.removeEventListener('dragend',clear);window.removeEventListener('drop',clear);window.removeEventListener('blur',clear)}
 },[draggingFiles])
 useEffect(()=>{localStorage.setItem('study-studio:left-open',String(leftOpen))},[leftOpen])
 useEffect(()=>{localStorage.setItem(PRESET_STORAGE_KEY,preset);localStorage.removeItem(LEGACY_EFFORT_STORAGE_KEY)},[preset])
 useEffect(()=>{if(catalogModels.length&&!turnModelAvailable)setError(tCurrent('composer.presetUnavailable',{preset:presetLabel,model:turnModel,effort:effort?' ('+effort+')':''}))},[preset,presetLabel,turnModel,effort,catalogModels,turnModelAvailable,loadingCourse])
 async function reconcile(id:string,stream:EventSource){
  if(posting.current){resyncNeeded.current=true;return}
  const epoch=turnEpoch.current
  try{
   const value=await api('/threads/'+encodeURIComponent(id))
   if(events.current!==stream||epoch!==turnEpoch.current||posting.current)return
   if(value.activeTurnId){
    resyncNeeded.current=true
    setTurnId(value.activeTurnId);setBusy(true);busyRef.current=true;setProgress(tCurrent('progress.thinking'))
    return
   }
   ++historySeq.current;resyncNeeded.current=false;resetFinalOutput();clearTurnRenders();turnOutputs.current.clear()
   applyThread(value);setBusy(false);busyRef.current=false;setProgress('');setTurnId(null)
   if(value.lastStatus==='failed')setError(tCurrent('app.replyFailed'))
   refresh();refreshLearning()
  }catch(e:any){
   if(events.current===stream&&epoch===turnEpoch.current){
    setError(e.message)
    if(busyRef.current)setTimeout(()=>{if(events.current===stream&&epoch===turnEpoch.current)void reconcile(id,stream)},2500)
   }
  }
 }
 async function connect(id:string,recover=false){
  events.current?.close();activeThread.current=id
  const stream=new EventSource('/api/events?threadId='+encodeURIComponent(id));events.current=stream
  stream.onmessage=event=>{
   if(events.current!==stream)return
   const {method,params:p}=JSON.parse(event.data)
   if(method==='item/agentMessage/delta'||method==='item/started'&&p.item?.type==='agentMessage'){
    if(applyFinalStream(finalStream.current,method,p))queueFinalOutput(stream)
   }else if(method==='item/completed'&&p.item?.type==='agentMessage'){
    turnOutputs.current.set(p.item.id,p.item);if(applyFinalStream(finalStream.current,method,p))queueFinalOutput(stream)
   }else if(method==='study/render'){
    const itemId=p.itemId||p.set?.id||crypto.randomUUID(),spec=p.spec||p.set
    if(spec){
     const current=readingRef.current
     if(current?.kind==='canvas'&&current.itemId&&Array.isArray(spec.blocks)){
      const revised=spec.blocks.find((b:CanvasSpec&{type:string})=>b.type==='canvas'&&b.previous===current.itemId&&b.id===current.canvas.id)
      if(revised){
       const next:Reading={kind:'canvas',canvas:revised,threadId:id,itemId}
       readingRef.current=next;setReading(next);tabs.update(next)
      }
     }
     turnRenders.current.set(itemId,{itemId,spec:normalizeRenderSpec(spec)})
     turnRendersSnapshot.current=[...turnRenders.current.values()]
     if(finalStream.current.items.size>0)paintFinalOutput()
    }
    notifyStudyChanged(activeCourse.current)
   }else if(method==='pdf/annotations-updated'&&p.courseId===activeCourse.current&&typeof p.sourceId==='string'&&Number.isSafeInteger(p.page)){
    setPdfAnnotationUpdate(previous=>({courseId:p.courseId,sourceId:p.sourceId,page:p.page,revision:(previous?.revision||0)+1}))
   }else if(method==='pdf/outline-updated'&&p.courseId===activeCourse.current&&typeof p.sourceId==='string'){
    setPdfOutlineUpdate(previous=>({courseId:p.courseId,sourceId:p.sourceId,revision:(previous?.revision||0)+1}))
   }else if(method==='study/updated')notifyStudyChanged(activeCourse.current)
   else if(['workspace/updated','memory/updated','sources/updated'].includes(method))refresh()
   else if(method==='study/error')setError(p.message||p.error?.message||tCurrent('app.learningSaveFailed'))
   else if(method==='turn/started'){if(finalStream.current.finished||finalStream.current.turnId&&finalStream.current.turnId!==p.turn?.id){resetFinalOutput();clearTurnRenders()}finalStream.current.turnId=p.turn?.id||null;setTurnId(p.turn?.id||null)}
   else if(method==='item/started'&&p.item?.type==='contextCompaction')setProgress(tCurrent('progress.compacting'))
   else if(method==='item/completed'&&p.item?.type==='contextCompaction'){if(busyRef.current)setProgress(tCurrent('progress.continueThinking'))}
   else if(method==='item/started'&&p.item?.type==='dynamicToolCall')setProgress(p.item.tool==='study_current_slide'?tCurrent('progress.viewingSlide'):p.item.tool==='study_pdf_annotate'?tCurrent('progress.annotatingPdf'):p.item.tool==='study_pdf_outline'?tCurrent('progress.updatingOutline'):p.item.tool==='study_workspace_write'?tCurrent('progress.writingFile'):p.item.tool==='study_workspace_list'?tCurrent('progress.browsingFiles'):p.item.tool==='study_chem_check'?tCurrent('md.drawing'):p.item.tool?.includes('read')?tCurrent('progress.readingFiles'):p.item.tool?.includes('render')?tCurrent('progress.preparingPractice'):p.item.tool?.includes('memory')?tCurrent('progress.updatingMemory'):tCurrent('progress.updatingRecords'))
   else if(method==='turn/completed'){
    ++turnEpoch.current
    historyTurns.current++
    setPageCount(Math.max(1,Math.ceil(historyTurns.current/40)))
    // Refresh canonical message IDs, read evidence and branch metadata after streaming.
    {
      const epoch=turnEpoch.current
      const seq=historySeq.current
      window.setTimeout(()=>{if(epoch===turnEpoch.current&&historySeq.current===seq&&events.current===stream)void reconcile(activeThread.current||id,stream)},180)
    }
    const completedOk=p.turn?.status==='completed'
    const pendingRenders=completedOk?turnRendersSnapshot.current:[]
    if(!completedOk)clearTurnRenders()
    finishFinalOutput(completedOk,p.turn?.items||[])
    if(completedOk&&finalStreamMessages(finalStream.current).length===0&&pendingRenders.length>0){
     const fallbackId=pendingRenders[0].itemId
     setMessages(old=>old.some(existing=>existing.id===fallbackId)?old:[...old,{id:fallbackId,role:'assistant',text:'',renders:pendingRenders}])
    }
    turnOutputs.current.clear();clearTurnRenders();setBusy(false);busyRef.current=false;setProgress('');setTurnId(null);if(p.turn?.status==='failed')setError(p.turn?.error?.message||tCurrent('app.replyFailed'))
   }
   else if(method==='error'){setError(p.error?.message||p.message||tCurrent('app.conversationError'));if(!p.willRetry){clearTurnRenders();finishFinalOutput();setBusy(false);busyRef.current=false;setProgress('');setTurnId(null)}}
   else if(method==='connection/error'){setError(p.message||tCurrent('app.connectionClosed'));clearTurnRenders();finishFinalOutput();setBusy(false);busyRef.current=false;setProgress('');setTurnId(null)}
  }
  let needsSync=recover
  stream.onerror=()=>{
   if(events.current!==stream)return
   needsSync=true
   if(stream.readyState===2){
    const delay=reconnectDelay.current
    reconnectDelay.current=Math.min(15000,delay*2)
    setTimeout(()=>{
     if(events.current===stream&&activeThread.current)void connect(activeThread.current,true).catch(e=>setError(e.message))
    },delay)
   }
   if(busyRef.current)setProgress(tCurrent('app.reconnecting'))}
  return new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(tCurrent('app.connectionTimeout'))),12000);stream.onopen=()=>{clearTimeout(timer);reconnectDelay.current=800;resolve();if(needsSync){needsSync=false;void reconcile(id,stream)}};stream.addEventListener('error',()=>{if(stream.readyState===EventSource.CLOSED){clearTimeout(timer);reject(new Error(tCurrent('app.connectionClosedRetry')))}},{once:true})})
 }
 async function activateCourse(id:string){
  if(busyRef.current||uploading)return
  resetScroll()
  ++historySeq.current;++turnEpoch.current;setHistoryPage(0);setPageCount(1)
  setBranch(null);setIncluded([]);setDirectory(null);setCitation(null)
  flushPage();setShowRefs(false);resyncNeeded.current=false;retryDraft.current=null
  const draft=loadComposer(id)
  setDraftOwner(id);setOutbox(draft.failed)
  const seq=++activation.current;events.current?.close();events.current=null;activeThread.current=null;resetFinalOutput()
  if(activeCourse.current!==id){setFocusSource(undefined)}
  clearPdfSelection()
  tabs.reset()
  const readerSeq=++readerSequence.current;readingRef.current=null;setReading(null);setReaderVisible(false);setOpeningPdf(false)
  turnOutputs.current.clear();clearTurnRenders();activeCourse.current=id;setCourseId(id);localStorage.setItem('study-studio:active-course',id);setThreadId(null);setMessages([]);setCourseSources([]);setChatSearchOpen(false);setChatSearchQuery('');setPendingFiles(draft.files);setPreviewAttachment(null);setSkippedCourseware([]);setError('');setProgress('');setInput(draft.text);setLoadingCourse(true)
  try{
   const value=await api('/courses/'+encodeURIComponent(id)+'/conversation',model?{model}:{})
   if(seq!==activation.current)return
   const bookmark=readDraft<{page:number,id:string}>('study-studio:anchor:'+id)
   const [threadResult,readerResult]=await Promise.allSettled([api('/threads/'+encodeURIComponent(value.threadId)+(bookmark?'?anchor='+encodeURIComponent(bookmark.id)+'&page='+bookmark.page:'?local=1')),(async()=>{await readerWrites.current.get(id)?.catch(()=>{});return api('/courses/'+encodeURIComponent(id)+'/reader')})()])
   if(seq!==activation.current)return
   if(threadResult.status==='rejected')throw threadResult.reason
   if(bookmark&&!threadResult.value.activeTurnId)pendingTarget.current={seq:historySeq.current,id:bookmark.id}
   setThreadId(value.threadId);applyThread(threadResult.value)
   if(threadResult.value.activeTurnId){setBusy(true);busyRef.current=true;setTurnId(threadResult.value.activeTurnId)}
   const serverMode=threadResult.value.thread?.mode
   setStudyMode(serverMode==='review'||serverMode==='practice'?'review':'explain')
   if(readerSeq===readerSequence.current){
    const layout=readDraft<{leftTab:ContextTab,leftOpen:boolean,leftWidth:number,pdfWidth:number,readerVisible:boolean}>('study-studio:layout:'+id)
    if(layout){setLeftTab(layout.leftTab);setLeftOpen(layout.leftOpen);setLeftWidth(layout.leftWidth);setPdfWidth(layout.pdfWidth)}
    if(tabs.restore(id)){if(layout)setReaderVisible(layout.readerVisible)}
    else if(readerResult.status==='fulfilled'&&readerResult.value.reader){const r=readerResult.value.reader;if(r.source){const next:Reading={kind:'pdf',source:r.source,page:r.page,pages:r.pages};tabs.open(next);if(innerWidth<1100)setLeftOpen(false)}}
    else if(readerResult.status==='rejected')setError(tCurrent('course.lastPdfUnavailable'))
   }
   await connect(value.threadId,!!threadResult.value.activeTurnId);refresh()
  }catch(e:any){if(seq===activation.current)setError(e.message)}finally{if(seq===activation.current)setLoadingCourse(false)}
 }
 async function sendText(text:string,attached:Attachment[]=[],action?:'continue',fromComposer=false,analysis?:object,ref?:CanvasRef){
  const continuing=action==='continue'
  if(savingFastMode||(continuing?!messages.some(message=>message.role==='assistant'&&Boolean(message.text.trim()||message.renders?.length)):!text.trim()&&!attached.length)||busyRef.current||busy||uploading||loadingCourse||!status?.authenticated||!threadId||!model)return
  if(!turnModelAvailable){setError(tCurrent('composer.modelUnavailable'));return}
  const readingAtSend=readingRef.current
  const pdfReading=readingAtSend?.kind==='pdf'?readingAtSend:null
  const selection=pdfSelectionRef.current
  const selected=pdfReading&&selection&&selection.sourceId===pdfReading.source.id&&selection.page===pdfReading.page?selection:null
  if(fromComposer&&pdfReading&&visual!==null){
   try{visualPages(visual,pdfReading.pages||pdfReading.page)}
   catch{setError(zh?'请输入有效页码，例如 2, 4-6，每次最多 6 页。':'Enter up to six valid pages, e.g. 2, 4-6.');return}
  }
  const reader=pdfReading?{
   ...(fromComposer&&visual!==null?{visualPages:visual}:{}),
   sourceId:pdfReading.source.id,
   page:pdfReading.page,
   ...(selected&&'text' in selected?{selectedText:selected.text}:{}),
   ...(selected&&'region' in selected?{selectedRegion:selected.region}:{})
  }:null
  const activeDocument=readingAtSend&&readingAtSend.kind!=='pdf'&&readingAtSend.kind!=='practice'&&readingAtSend.kind!=='analytics'
   ?(readingAtSend.kind==='canvas'
     ?{kind:'canvas',title:readingAtSend.canvas.title}
     :readingAtSend.kind==='epub'
      ?{kind:'epub',sourceId:readingAtSend.source.id,section:readingAtSend.section}
      :{kind:readingAtSend.kind,sourceId:readingAtSend.source.id})
   :undefined
  const draftBeforeSave=input
  busyRef.current=true;setBusy(true);setError('');setProgress(tCurrent('progress.savingAnswers'))
  ++historySeq.current;++turnEpoch.current
  try{
   await waitForStudySubmissions(courseId)
   if(historyPage>0){setChatSearchOpen(false);applyThread(await api('/threads/'+encodeURIComponent(threadId)))}
  }catch(e:any){busyRef.current=false;setBusy(false);setProgress('');setError(e.message);return}
  resetScroll()
  turnOutputs.current.clear();clearTurnRenders();resetFinalOutput();setError('');setBusy(true);busyRef.current=true;setProgress(tCurrent('progress.thinking'))
  const previous=fromComposer?retryDraft.current:null
  const same=previous&&previous.text===text&&JSON.stringify(previous.files.map(f=>f.id))===JSON.stringify(attached.map(f=>f.id))
  const optimisticId=continuing?null:same?previous.id:crypto.randomUUID()
  if(fromComposer)retryDraft.current=null
  if(optimisticId){
   if(fromComposer){
    setInput(current=>current===draftBeforeSave?'':current)
    setPendingFiles(current=>current.filter(file=>!attached.some(sent=>sent.id===file.id)))
   }
   setOutbox(items=>[...items,{id:optimisticId,text,files:attached}])
   const context=pdfReading?{sourceId:pdfReading.source.id,name:pdfReading.source.name,page:pdfReading.page}:readingAtSend&&'source' in readingAtSend?{sourceId:readingAtSend.source.id,name:readingAtSend.source.name,section:readingAtSend.kind==='epub'?readingAtSend.section:undefined}:undefined
   setMessages(old=>[...old,{id:optimisticId,role:'user',text:text.trim(),attachments:attached,reader:context}])
  }
  posting.current=true
  try{
   if(activeThread.current!==threadId||!events.current||events.current.readyState===2)await connect(threadId)
   const value=await api('/turn',{threadId,canvasRef:ref||(readingAtSend?.kind==='canvas'&&(readerVisible||text.includes(readingAtSend.canvas.title))?canvasSession(courseId,readingAtSend.threadId,readingAtSend.itemId,readingAtSend.canvas).ref():undefined),visualStyle:localStorage.getItem('study-studio:visuals'),analysis,branch:branch?.id,references:fromComposer?included:[],requestId:optimisticId||undefined,text:text.trim(),attachmentIds:attached.map(a=>a.id),...(action?{action}:{}),mode:studyMode,model:turnModel,effort,fastMode,reader,...(activeDocument?{activeDocument}:{})})
   if(activeCourse.current!==courseId)return
   if(fromComposer){setIncluded([]);setVisual(null)}
   setDirectory(null)
   if(value.duplicate)resyncNeeded.current=true
   setOutbox(items=>items.filter(item=>item.id!==optimisticId))
   if(value.threadId&&value.threadId!==threadId){setThreadId(value.threadId);if(activeThread.current===threadId)activeThread.current=value.threadId}
   if(selected&&pdfSelectionRef.current===selected)clearPdfSelection()
   if(busyRef.current)setTurnId(value.turnId)
  }catch(e:any){
   if(activeCourse.current!==courseId)return
   finishFinalOutput();setBusy(false);busyRef.current=false;setProgress('');setError(e.message)
   if(optimisticId)setMessages(old=>old.filter(item=>item.id!==optimisticId))
   resyncNeeded.current=true
  }
  finally{
   posting.current=false
   if(activeCourse.current===courseId&&resyncNeeded.current&&events.current)void reconcile(activeThread.current||threadId,events.current)
  }
 }
 function send(event?:React.FormEvent){event?.preventDefault();return sendText(input,pendingFiles,undefined,true)}
 function handleComposerKeyDown(event:React.KeyboardEvent<HTMLTextAreaElement>){
  if(event.key!=='Enter'||event.shiftKey||event.defaultPrevented)return
  const composition=composerComposition.current
  if(composition.active||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return
  event.preventDefault()
  // WebKit can deliver the confirmation Enter just after compositionend.
  if(event.repeat||performance.now()-composition.endedAt<IME_CONFIRM_WINDOW_MS)return
  void send()
 }
 async function stop(){if(!threadId||!turnId)return;try{await api('/interrupt',{threadId,turnId})}catch(e:any){setError(e.message)}}
 async function addCourse(event:React.FormEvent){event.preventDefault();if(!courseName.trim())return;try{const created=await createManagedCourse(courseName);setAdding(false);setCourseName('');await activateCourse(created.id)}catch(e:any){setError(e.message)}}
 async function upload(files:FileList|File[]|null,target=uploadTarget.current){
  const attach=target==='conversation',courseware=target==='courseware',list=files?Array.from(files):[]
  if(!list.length||uploading)return
  if(attach&&(busy||loadingCourse)){setError(tCurrent('app.waitForBusy'));return}
  let toUpload=list
  if(attach){
   const remaining=Math.max(0,10-pendingFiles.length)
   if(remaining===0){setError(tCurrent('composer.attachLimit'));return}
   if(list.length>remaining){setError(tCurrent('composer.attachLimit'));toUpload=list.slice(0,remaining)}
  }
  setUploading(true)
  if(!attach||list.length<=Math.max(0,10-pendingFiles.length))setError('')
  if(courseware)setSkippedCourseware([])
  const base='/api/courses/'+encodeURIComponent(courseId),added:string[]=[],skipped:string[]=[]
  try{
   for(const file of toUpload){
    try{
     if(courseware&&(!/\.pdf$/i.test(file.name)||!/^%PDF-[0-9]\.[0-9][\t\n\f\r ]/.test(await file.slice(0,9).text()))){
      skipped.push(file.name);continue
     }
     if(file.size>MAX_MATERIAL_BYTES)throw new Error(tCurrent('composer.fileTooLarge',{name:file.name,limit:MATERIAL_SIZE_LABEL}))
     const folder=['待整理',file.webkitRelativePath?.split('/').slice(0,-1).join('/')].filter(Boolean).join('/')
     const headers:Record<string,string>={
      'Content-Type':file.type||'application/octet-stream','x-file-name':encodeURIComponent(file.name),
     }
     if(attach)headers['x-upload-intent']='chat'
     else if(courseware)headers['x-upload-intent']='courseware'
     else headers['x-folder']=encodeURIComponent(folder)
     const response=await fetch(base+'/attachments',{method:'POST',headers,body:file})
     const value=await response.json()
     if(!response.ok)throw new Error(value.error||tCurrent('composer.uploadFailed'))
     added.push(value.attachment.id)
     if(attach){
      setPendingFiles(old=>[...old,value.attachment])
     }else{
      setLeftTab(courseware?'courseware':'sources');setLeftOpen(true);refresh()
     }
    }catch(error:any){setError(error.message)}
   }
   if(added.length&&attach){
    composerInput.current?.focus({preventScroll:true})
   }
   if(added.length&&!courseware&&!attach){
    try{for(let offset=0;offset<added.length;offset+=100)await api('/courses/'+encodeURIComponent(courseId)+'/imports',{attachmentIds:added.slice(offset,offset+100)});refresh()}
    catch(error:any){setError(tCurrent('composer.autoOrgNotStarted',{reason:error.message}))}
   }
  }finally{
   if(skipped.length&&activeCourse.current===courseId){setSkippedCourseware(skipped);setLeftTab('courseware');setLeftOpen(true)}
   setUploading(false);if(fileInput.current)fileInput.current.value=''
  }
 }
 function removePendingFile(file:Attachment){
  setPendingFiles(old=>old.filter(item=>item.id!==file.id))
  if(file.scope==='chat'){
   void fetch('/api/courses/'+encodeURIComponent(courseId)+'/attachments/'+encodeURIComponent(file.id),{method:'DELETE'}).catch(()=>{})
  }
 }
 function handleComposerPaste(event:React.ClipboardEvent<HTMLTextAreaElement>){
  const files=event.clipboardData?.files
  const plainText=event.clipboardData?.getData('text/plain')
  if(!files?.length||plainText)return
  event.preventDefault()
  void upload(files,'conversation')
 }
 function chooseFiles(target:UploadTarget='conversation'){uploadTarget.current=target;fileInput.current?.click()}
 const askAgent=useEventCallback((text:string,ref?:CanvasRef)=>{if(innerWidth<1000)setLeftOpen(false);if(innerWidth<900)setReaderVisible(false);void sendText(text,[],undefined,false,undefined,ref)})
 const pendingPage=useRef<{timer:number;save:()=>void}|null>(null)
 function flushPage(){
  const pending=pendingPage.current
  if(!pending)return
  pendingPage.current=null;clearTimeout(pending.timer);pending.save()
 }
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState==='hidden')flushPage()}
  window.addEventListener('pagehide',flushPage);document.addEventListener('visibilitychange',hide)
  return ()=>{window.removeEventListener('pagehide',flushPage);document.removeEventListener('visibilitychange',hide);flushPage()}
 },[])
 function persistReader(course:string,value:{sourceId:string|null;page?:number}){flushPage();const previous=readerWrites.current.get(course)||Promise.resolve();const pending=previous.catch(()=>{}).then(()=>api('/courses/'+encodeURIComponent(course)+'/reader',value));readerWrites.current.set(course,pending);const clear=()=>{if(readerWrites.current.get(course)===pending)readerWrites.current.delete(course)};void pending.then(clear,clear);return pending}
 async function openCourseware(source:Source,page?:number,options?:{collapseLeft?:boolean}){
  if(!isPdfSource(source)){setError(tCurrent('composer.convertCoursewareToPdf'));return}
  const seq=++readerSequence.current,course=courseId;setOpeningPdf(true);setError('')
  try{
   const value=await persistReader(course,{sourceId:source.id,...(page===undefined?{}:{page})})
   if(seq!==readerSequence.current||activeCourse.current!==course)return
   const r=value.reader,next:Reading={kind:'pdf',source:r.source||{...source,selected:true},page:r.page,pages:r.pages}
   const current=readingRef.current
   if(!current||current.kind!=='pdf'||current.source.id!==next.source.id||current.page!==next.page)clearPdfSelection()
   tabs.open(next,false,page!==undefined);setFocusSource(undefined);if(options?.collapseLeft&&innerWidth<1360||innerWidth<1100)setLeftOpen(false);refresh()
  }catch(e:any){if(seq===readerSequence.current)setError(e.message)}finally{if(seq===readerSequence.current)setOpeningPdf(false)}
 }
 function openDocument(source:Source,page?:number,options?:{collapseLeft?:boolean}){
  let next:Reading|null=null
  if(isHtmlSource(source))next={kind:'html',source}
  else if(isMarkdownSource(source))next={kind:'markdown',source}
  else if(isEpubSource(source))next={kind:'epub',source,section:page&&page>=1?page:1}
  else if(isImageSource(source))next={kind:'image',source}
  else if(isSpreadsheetSource(source))next={kind:'spreadsheet',source}
  if(!next)return
  ++readerSequence.current;setOpeningPdf(false);setError('');clearPdfSelection()
  tabs.open(next,false,page!==undefined);setFocusSource(undefined)
  if(options?.collapseLeft&&innerWidth<1360||innerWidth<1100)setLeftOpen(false)
 }
 function openPracticeDeck(mode:PracticeDeckMode='due',unit?:string){
  ++readerSequence.current;setOpeningPdf(false);setError('');clearPdfSelection()
  const next:Reading={kind:'practice',mode,unit}
  tabs.open(next);setFocusSource(undefined)
  if(innerWidth<1100)setLeftOpen(false)
 }
 async function openCourseEvent(targetCourseId:string,sourceId?:string,page?:number){
  if(targetCourseId===activeCourse.current){
   if(sourceId)await openSource(sourceId,page)
   return
  }
  if(busyRef.current||uploading){setError(tCurrent('app.waitForBusy'));return}
  await activateCourse(targetCourseId)
  if(sourceId){
   setFocusSource({id:sourceId,page})
   setLeftTab('sources')
   setLeftOpen(true)
  }
 }
 function quoteDocumentSelection(source:Source,excerpt:string){
  const quoteBlock=tCurrent('composer.quoteDocExcerpt',{name:source.name,excerpt})
  setInput(prev=>prev.trim()?`${prev.trimEnd()}\n\n${quoteBlock}`:quoteBlock)
  if(innerWidth<900)setReaderVisible(false)
  composerInput.current?.focus({preventScroll:true})
 }
 function askAboutEpub(source:Source,section?:number,title?:string){
  setInput(prev=>prev.trim()?prev:tCurrent('composer.askEpubPrefix',{name:source.name,section:section||1,title:title||''}))
  if(innerWidth<900)setReaderVisible(false)
  composerInput.current?.focus({preventScroll:true})
 }
 function openCanvasInReader(canvas:CanvasSpec,meta?:OpenCanvasMeta){
  ++readerSequence.current;setOpeningPdf(false);setError('');clearPdfSelection()
  const next:Reading={kind:'canvas',canvas,savedCanvas:meta?.savedCanvas,threadId:meta?.threadId,itemId:meta?.itemId}
  tabs.open(next);setFocusSource(undefined)
  if(innerWidth<1100)setLeftOpen(false)
  if(meta?.savedCanvas){
   const course=activeCourse.current
   void studyApi('/courses/'+encodeURIComponent(course)+'/canvas/activity',{canvasId:meta.savedCanvas.id,kind:'opened'}).then(()=>{notifyStudyChanged(course)}).catch(()=>{})
  }
 }
 const onOpenCanvas=useEventCallback(openCanvasInReader)
 async function saveActiveCanvas(){
  const current=readingRef.current
  if(!current||current.kind!=='canvas'||!current.threadId||!current.itemId)return
  const course=activeCourse.current
  const result=await studyApi('/courses/'+encodeURIComponent(course)+'/canvas/save',{threadId:current.threadId,itemId:current.itemId,canvas:current.canvas})
  if(readingRef.current===current){
   const next:Reading={...current,savedCanvas:result.canvas}
   readingRef.current=next;setReading(next);tabs.update(next)
  }
  notifyStudyChanged(course)
 }
 function reportActiveCanvas(report:{label:string;value?:string}){
  const current=readingRef.current
  if(!current||current.kind!=='canvas'||!current.savedCanvas)return
  const course=activeCourse.current
  void studyApi('/courses/'+encodeURIComponent(course)+'/canvas/activity',{canvasId:current.savedCanvas.id,kind:'reported_interaction',...report}).catch(()=>{})
 }
 function askAboutDocument(source:Source){
  setInput(prev=>prev.trim()?prev:tCurrent('composer.askDocumentPrefix',{name:source.name}))
  if(innerWidth<900)setReaderVisible(false)
  composerInput.current?.focus({preventScroll:true})
 }
 function askAboutCanvas(canvas:CanvasSpec){
  setInput(prev=>prev.trim()?prev:tCurrent('composer.askCanvasPrefix',{title:canvas.title}))
  if(innerWidth<900)setReaderVisible(false)
  composerInput.current?.focus({preventScroll:true})
 }
 function changePage(page:number){
  const current=readingRef.current;if(!current||current.kind!=='pdf')return
  if(current.page!==page)clearPdfSelection()
  const next:Reading={...current,page};readingRef.current=next;setReading(next);tabs.update(next)
  const seq=++readerSequence.current,course=courseId
  if(pendingPage.current)clearTimeout(pendingPage.current.timer)
  const save=()=>void persistReader(course,{sourceId:current.source.id,page}).catch(e=>{if(seq===readerSequence.current&&activeCourse.current===course)setError(tCurrent('composer.pageSyncFailed',{reason:e.message}))})
  pendingPage.current={timer:window.setTimeout(flushPage,180),save}
 }
 function closeReader(){
  const wasPdf=readingRef.current?.kind==='pdf'
  const course=courseId;tabs.close()
  if(wasPdf&&!readingRef.current)void persistReader(course,{sourceId:null}).catch(e=>{if(activeCourse.current===course)setError(e.message)})
 }
 async function openSource(id:string,page?:number){
  const course=courseId,seq=activation.current
  try{
   const value=await api('/courses/'+encodeURIComponent(course)+'/sources')
   if(seq!==activation.current||activeCourse.current!==course)return
   const source=value.sources.find((s:Source)=>s.id===id)
   if(!source)throw Error(tCurrent('composer.sourceUnavailable'))
   if(isPdfSource(source))await openCourseware(source,page)
   else if(isMarkdownSource(source)||isHtmlSource(source)||isEpubSource(source)||isImageSource(source)||isSpreadsheetSource(source))openDocument(source,page)
   else{setFocusSource({id,page});setLeftTab('sources');setLeftOpen(true);if(innerWidth<1000)setReaderVisible(false)}
  }catch(e:any){if(seq===activation.current&&activeCourse.current===course)setError(e.message)}
 }
 const onAnalytics=useEventCallback(()=>{tabs.open({kind:'analytics'});if(innerWidth<1100)setLeftOpen(false)})
 async function showOriginal(item:string){
  if(busy||!threadId)return
  const seq=activation.current
  try{
   const result=await api('/threads/'+threadId+'?anchor='+encodeURIComponent(item))
   if(seq!==activation.current||busyRef.current)return
   const m=result.thread.messages?.find((m:Message)=>m.id===item||m.renders?.some(r=>r.itemId===item))
   if(!m)throw Error(zh?'未找到原对话':'Discussion not found')
   if(innerWidth<900)setReaderVisible(false)
   pendingTarget.current={seq:++historySeq.current,id:m.id};applyThread(result)
  }catch(e:any){setError(e.message)}
 }
 const onMessageSource=useEventCallback(openSource)
 const renderMarkdown=useCallback((text:string)=><Markdown text={text} allowStudy={false} onOpenSource={onMessageSource}/>,[onMessageSource])
 function attachmentDownloadUrl(course:string,a:Attachment){return (a.url||'/api/courses/'+encodeURIComponent(course)+'/attachments/'+encodeURIComponent(a.id))}
 function triggerAttachmentDownload(course:string,a:Attachment){
  const link=document.createElement('a')
  link.href=attachmentDownloadUrl(course,a)+'?download=1'
  link.download=a.name
  document.body.appendChild(link)
  link.click()
  link.remove()
 }
 async function openAttachment(a:Attachment){
  const course=courseId,seq=activation.current
  if(a.scope==='chat'){
   if(a.mime?.startsWith('image/')){setPreviewAttachment(a);return}
   triggerAttachmentDownload(course,a);return
  }
  try{
   const value=await api('/courses/'+encodeURIComponent(course)+'/sources')
   if(seq!==activation.current||activeCourse.current!==course)return
   const source=value.sources.find((s:Source)=>s.attachmentId===a.id)
   if(source){void openSource(source.id);return}
   if(a.mime?.startsWith('image/')){setPreviewAttachment(a);return}
   triggerAttachmentDownload(course,a)
  }catch(e:any){if(seq===activation.current&&activeCourse.current===course)setError(e.message)}
 }
 const onMessageAttachment=useEventCallback(openAttachment)
 const onSidebarUpload=useEventCallback((target:'sources'|'courseware')=>chooseFiles(target))
 const onManageMaterials=useEventCallback(()=>showSettings('materials'))
 const onManagePractice=useEventCallback(()=>showSettings('practice'))
 const onSidebarOpenCourseware=useEventCallback((source:Source,page?:number)=>{void openCourseware(source,page,{collapseLeft:true})})
 const onSidebarOpenDocument=useEventCallback((source:Source,page?:number)=>{openDocument(source,page,{collapseLeft:true})})
 const onSidebarOpenPracticeDeck=useEventCallback((mode:PracticeDeckMode,unit?:string)=>{openPracticeDeck(mode,unit)})
 const onSidebarOpenCourseEvent=useEventCallback((targetCourseId:string,sourceId?:string,page?:number)=>{void openCourseEvent(targetCourseId,sourceId,page)})
 const onSidebarDraftMessage=useEventCallback((text:string)=>{setInput(old=>[old,text].filter(Boolean).join('\n\n'));if(innerWidth<1000)setLeftOpen(false);if(innerWidth<900)setReaderVisible(false);composerInput.current?.focus()})
 const onPdfPageChange=useEventCallback(changePage)
 const onCloseReader=useEventCallback(closeReader)
 const onAskPdfSelection=useEventCallback(askAboutPdfSelection)
 const pdfReaderSource=useMemo(()=>reading?.kind==='pdf'?{id:reading.source.id,name:reading.source.name,url:reading.source.url||'/api/courses/'+encodeURIComponent(courseId)+'/sources/'+encodeURIComponent(reading.source.id)+'/file'}:null,[courseId,reading?.kind==='pdf'?reading.source.id:null,reading?.kind==='pdf'?reading.source.name:null,reading?.kind==='pdf'?reading.source.url:null])
 const actualLeftWidth=Math.max(220,Math.min(420,leftWidth))
 const actualPdfWidth=Math.max(360,Math.min(pdfWidth,Math.max(360,screenWidth-(leftOpen&&screenWidth>1100?actualLeftWidth:0)-340)))
 function applyLiveResize(side:'left'|'right',nextWidth:number){
  const frame=side==='left'?leftFrameRef.current:rightFrameRef.current
  const pane=side==='left'?leftPaneRef.current:rightPaneRef.current
  if(frame)frame.style.setProperty('--panel-width',(nextWidth+5)+'px')
  if(pane)pane.style.width=nextWidth+'px'
 }
 function resizeStart(event:React.PointerEvent<HTMLDivElement>,side:'left'|'right'){
  event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId)
  const startWidth=side==='left'?actualLeftWidth:actualPdfWidth
  resizeRef.current={side,x:event.clientX,width:startWidth,currentWidth:startWidth}
  document.documentElement.classList.add('studio-resizing')
 }
 function resizeMove(event:React.PointerEvent<HTMLDivElement>){
  const drag=resizeRef.current;if(!drag)return
  const delta=event.clientX-drag.x
  const nextWidth=drag.side==='left'
   ?Math.max(220,Math.min(420,drag.width+delta))
   :Math.max(360,Math.min(Math.max(360,screenWidth-(leftOpen?actualLeftWidth:0)-340),drag.width-delta))
  if(nextWidth===drag.currentWidth)return
  drag.currentWidth=nextWidth
  if(resizeRaf.current!==null)return
  resizeRaf.current=requestAnimationFrame(()=>{
   resizeRaf.current=null
   const active=resizeRef.current
   if(active)applyLiveResize(active.side,active.currentWidth)
  })
 }
 function resizeEnd(event:React.PointerEvent<HTMLDivElement>){
  if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
  if(resizeRaf.current!==null){cancelAnimationFrame(resizeRaf.current);resizeRaf.current=null}
  const finished=resizeRef.current
  resizeRef.current=null
  document.documentElement.classList.remove('studio-resizing')
  if(finished){
   applyLiveResize(finished.side,finished.currentWidth)
   if(finished.side==='left'){setLeftWidth(finished.currentWidth);localStorage.setItem('study-studio:left-width',String(finished.currentWidth))}
   else{setPdfWidth(finished.currentWidth);localStorage.setItem('study-studio:pdf-width',String(finished.currentWidth))}
  }
 }
 function resizeKey(event:React.KeyboardEvent<HTMLDivElement>,side:'left'|'right'){if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const change=event.key==='ArrowRight'?20:-20;if(side==='left')setLeftWidth(value=>{const next=Math.max(220,Math.min(420,value+change));localStorage.setItem('study-studio:left-width',String(next));return next});else setPdfWidth(value=>{const next=Math.max(360,Math.min(Math.max(360,screenWidth-(leftOpen?actualLeftWidth:0)-340),value-change));localStorage.setItem('study-studio:pdf-width',String(next));return next})}

 const currentReadingSourceId=reading&&'source' in reading?reading.source.id:undefined
 const sourcePosition=reading?.kind==='pdf'?reading.page:reading?.kind==='epub'?reading.section:0
 const [readerTools,setReaderTools]=useState<HTMLDivElement|null>(null)
 const [showRefs,setShowRefs]=useState(false)
 const [directory,setDirectory]=useState<Directory|null>(null)
 const [branch,setBranch]=useState<{id:string,title:string}|null>(null)
 const [visual,setVisual]=useState<string|null>(null)
 const [included,setIncluded]=useState<string[]>([])
 const [citation,setCitation]=useState<(Evidence&{changed?:boolean})|null>(null)
 const onEvidence=useEventCallback(async(e:Evidence)=>{
  const seq=activation.current
  try{
   const response=await api('/courses/'+courseId+'/timeline',{sourceId:e.sourceId,hash:e.hash})
   if(seq!==activation.current)return
   await openSource(e.sourceId,e.page)
   if(seq===activation.current)setCitation({...e,changed:response.changed})
  }catch(err:any){if(seq===activation.current)setError(err.message)}
 })
 const directoryRequest=useRef(0)
 const topicLabel=zh?'目录与收藏':'Topics & stars'
 const searchLabel=zh?'搜索对话':'Search conversation'
 function dismissHistory(){
  directoryRequest.current++
  setDirectory(null);setShowRefs(false)
 }
 function dismissSearch(){setChatSearchOpen(false);setChatSearchQuery('')}
 async function showTopics(){
  dismissSearch()
  if(directory){dismissHistory();return}
  const request=++directoryRequest.current,seq=activation.current
  setShowRefs(false)
  try{
   const d=await api('/threads/'+threadId+'?directory=1')
   if(seq===activation.current&&request===directoryRequest.current)setDirectory(d)
  }catch(e:any){if(seq===activation.current&&request===directoryRequest.current)setError(e.message)}
 }
 useEffect(()=>{
  if(busy||!currentReadingSourceId&&showRefs)dismissHistory()
 },[busy,currentReadingSourceId,showRefs])
 useEffect(()=>{
  function outside(e:PointerEvent){
   if(!(e.target as Element).closest('.chat-tools,.chat-panel'))dismissHistory()
  }
  function escape(e:KeyboardEvent){
   if(e.key==='Escape'&&document.querySelector('.chat-panel')){
    e.stopPropagation()
    document.querySelector<HTMLButtonElement>('.chat-tools [aria-expanded=true]')?.focus()
    dismissHistory()
   }
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('keydown',escape,true)
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true)}
 },[])
 function jumpHistory(page:number,target?:string){
  dismissHistory();dismissSearch();void loadPage(page,target)
 }
 async function changeTimeline(patch:{id:string,title?:string,favorite?:boolean}){
  const seq=activation.current
  try{
   const d=await api('/courses/'+courseId+'/timeline',patch)
   if(seq!==activation.current)return
   setDirectory(old=>old?d:null)
   if(patch.favorite!==undefined)setMessages(list=>list.map(m=>m.id===patch.id?{...m,favorite:patch.favorite}:m))
  }catch(e:any){setError(e.message)}
 }
 const onStar=useEventCallback((m:Message)=>void changeTimeline({id:m.id,favorite:!m.favorite}))
 const onBranch=useEventCallback((m:Message)=>{
  setBranch({id:m.id,title:m.text.replace(/\[([^\]]+)\]\(study-source:[^)]+\)/g,'$1').slice(0,80)})
  composerInput.current?.focus({preventScroll:true})
 })

 useEffect(()=>{
  setReferences(null)
  if(!showRefs||!currentReadingSourceId||!threadId||busy)return
  const controller=new AbortController()
  void api('/threads/'+encodeURIComponent(threadId)+'?sourceId='+encodeURIComponent(currentReadingSourceId)+'&position='+sourcePosition,undefined,controller.signal)
   .then(v=>{if(!controller.signal.aborted)setReferences((v.thread.matches||[]).reverse())})
   .catch(e=>{if(!controller.signal.aborted){setShowRefs(false);setError(e.message)}})
  return ()=>controller.abort()
 },[threadId,currentReadingSourceId,sourcePosition,showRefs,busy])
 const readerToggleLabel=reading?.kind==='analytics'?(zh?'学习分析':'Analytics'):reading?.kind==='pdf'?t('topbar.readerKind.pdf'):reading?.kind==='markdown'?t('topbar.readerKind.markdown'):reading?.kind==='html'?t('topbar.readerKind.html'):reading?.kind==='epub'?t('topbar.readerKind.epub'):reading?.kind==='image'?t('topbar.readerKind.image'):reading?.kind==='spreadsheet'?t('topbar.readerKind.spreadsheet'):reading?.kind==='practice'?t('topbar.readerKind.practice'):t('topbar.readerKind.canvas')
 const composerPlaceholder=reading?.kind==='pdf'
  ?t('composer.placeholder.pdf')
  :reading?.kind==='markdown'
   ?t('composer.placeholder.markdown')
   :reading?.kind==='epub'
    ?t('composer.placeholder.epub')
    :reading?.kind==='image'||reading?.kind==='spreadsheet'
     ?t('composer.placeholder.media')
     :reading?.kind==='practice'
      ?t('composer.placeholder.practice')
      :reading?.kind==='html'||reading?.kind==='canvas'
       ?t('composer.placeholder.interactive')
       :t('composer.placeholder.default')
 const currentCourseName=courseDisplayName(course)
 const sidebarPrimaryZone:DropZone=leftTab==='courseware'?'courseware':'sources'
 const sidebarSecondaryZone:DropZone=sidebarPrimaryZone==='courseware'?'sources':'courseware'
 const clearDragState=()=>{setDraggingFiles(false);setActiveDropZone(null)}

 return <div className={'studio-shell'+(draggingFiles?' is-dragging-files':'')} onDragOverCapture={e=>{if((e.target as HTMLElement).closest?.('[data-study-answer-input],.settings-backdrop'))clearDragState()}} onDropCapture={e=>{if((e.target as HTMLElement).closest?.('[data-study-answer-input],.settings-backdrop'))clearDragState()}} onDragOver={e=>{if(settingsOpen||paletteOpen||(e.target as HTMLElement).closest?.('.settings-backdrop,[data-study-answer-input]'))return;if(Array.from(e.dataTransfer.types||[]).includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';if(!draggingFiles)setDraggingFiles(true);const nextZone=resolveDropZone(e.target,{leftOpen,leftTab});setActiveDropZone(prev=>prev===nextZone?prev:nextZone)}}} onDragLeave={e=>{if(!e.relatedTarget||!e.currentTarget.contains(e.relatedTarget as Node))clearDragState()}} onDrop={e=>{if(settingsOpen||paletteOpen||(e.target as HTMLElement).closest?.('.settings-backdrop,[data-study-answer-input]'))return;e.preventDefault();const zone=resolveDropZone(e.target,{leftOpen,leftTab});clearDragState();void upload(e.dataTransfer.files,zone)}}>
  <input ref={fileInput} type="file" multiple className="sr-only" aria-label={t('topbar.uploadFilesAria')} onChange={e=>upload(e.target.files)}/>
  <div className="studio-primary">
   <header className="studio-topbar"><div className="studio-toolbar"><div className="studio-header-left"><button className="icon-button studio-sidebar-toggle" aria-label={leftOpen?t('topbar.collapseSidebar'):t('topbar.expandSidebar')} aria-expanded={leftOpen} onClick={()=>{setLeftOpen(!leftOpen);if(!leftOpen&&innerWidth<1000)setReaderVisible(false)}}><PanelLeft size={17}/></button><a className="studio-brand" href="/" onClick={e=>e.preventDefault()}><span>Study Studio</span></a><span className="studio-header-divider"/><span className="studio-pill-sep" aria-hidden="true"/><label className={'studio-course-picker'+(!busy&&!uploading&&coursePickerFocusVisible?' is-focus-visible':'')} onPointerDown={e=>{if(!(e.target as HTMLElement).closest?.('.course-avatar')){coursePickerPointer.current=true;setCoursePickerFocusVisible(false)}}} onMouseDown={e=>{if(!(e.target as HTMLElement).closest?.('.course-avatar')){coursePickerPointer.current=true;setCoursePickerFocusVisible(false)}}}><span className="sr-only">{t('topbar.course')}</span>{!loadingCourse&&<CourseAvatar courseId={courseId} size={20}/>}<select aria-label={t('topbar.course')} value={courseId} onFocus={()=>{if(!coursePickerPointer.current)setCoursePickerFocusVisible(true)}} onBlur={()=>{coursePickerPointer.current=false;setCoursePickerFocusVisible(false)}} onKeyDown={e=>{if(e.key!=='Tab'&&e.key!=='Escape'){coursePickerPointer.current=false;setCoursePickerFocusVisible(true)}}} onChange={e=>{const next=e.target.value;if(coursePickerPointer.current)e.currentTarget.blur();void activateCourse(next)}} disabled={busy||uploading}>{courses.map(c=><option key={c.id} value={c.id}>{courseDisplayName(c)}</option>)}</select><ChevronDown size={13}/></label><button className="icon-button studio-add-course-btn" aria-label={t('topbar.addCourse')} title={t('topbar.addCourse')} onClick={()=>setAdding(v=>!v)} disabled={busy||uploading||loadingCourse}><Plus size={16}/></button></div><div className="studio-header-right">{openingPdf&&<span className="studio-opening"><span className="spinner"/>{t('topbar.openingCourseware')}</span>}{(status?!status.authenticated:connectionGraceDone)&&<button type="button" className="studio-connection-pill" title={t('app.codexConnecting')} onClick={()=>showSettings('general')}><span className="connection-dot" aria-hidden="true"/><span>{t('app.codexConnecting')}</span></button>}{reading&&!readerVisible&&<button className="reader-toggle" aria-label={readerVisible?t('topbar.collapseReader'):t('topbar.expandReader')} onClick={()=>{setReaderVisible(!readerVisible);if(innerWidth<1000)setLeftOpen(false)}}><PanelRight size={15}/><span>{readerToggleLabel}</span></button>}{!loadingCourse&&threadId&&<nav className="chat-tools" aria-label={zh?'对话工具':'Conversation tools'}>
     {!!historyPage&&<button disabled={busy} className="chat-latest" onClick={()=>jumpHistory(0)} title={t('history.latest')} aria-label={t('history.latest')}><ArrowDown size={15}/></button>}
     <button type="button" title={topicLabel} aria-label={topicLabel} disabled={busy} aria-expanded={!!directory} onClick={showTopics}><History size={16}/></button>
     <button type="button" title={searchLabel} aria-label={searchLabel} disabled={busy} aria-expanded={chatSearchOpen} onClick={()=>chatSearchOpen?dismissSearch():openChatSearch()}><Search size={15}/></button>
     {currentReadingSourceId&&<button type="button" disabled={busy} aria-expanded={showRefs} title={t('history.refs')} aria-label={t('history.refs')} onClick={()=>{dismissSearch();dismissHistory();setShowRefs(!showRefs)}}><MessagesSquare size={16}/></button>}
    </nav>}
    <button type="button" className="icon-button studio-settings-button" aria-label={t('topbar.settings')} title={t('topbar.settingsTitle')} onClick={()=>showSettings()}><Settings size={16}/></button></div></div></header>
   {!busy&&(directory||showRefs&&currentReadingSourceId)&&<section className="chat-panel" aria-label={directory?topicLabel:t('history.refs')}>
    {directory&&<>
     <TimelinePanel data={directory} change={changeTimeline} jump={jumpHistory}/>
     {pageCount>1&&<nav className="history-pages study-inline-tools">
      <button disabled={historyPage>=pageCount-1} onClick={()=>jumpHistory(historyPage+1)}>{t('history.older')}</button>
      <span>{pageCount-historyPage} / {pageCount}</span>
      <button disabled={!historyPage} onClick={()=>jumpHistory(historyPage-1)}>{t('history.newer')}</button>
      {historyPage>1&&<button onClick={()=>jumpHistory(0)}>{t('history.latest')}</button>}
     </nav>}
    </>}
    {showRefs&&<div className="history-refs">
     <strong>{t('history.refs')}</strong>
     {references?.length?references.map(hit=><button key={hit.id} onClick={()=>jumpHistory(hit.page,hit.id)}>{hit.preview}</button>):<span>{references?t('history.noRefs'):'…'}</span>}
    </div>}
   </section>}
   {adding&&<form ref={courseAddRef} className="studio-course-add" onSubmit={addCourse}><Plus size={14} className="studio-course-add-icon" aria-hidden="true"/><input autoFocus aria-label={t('topbar.newCourseName')} placeholder={t('topbar.courseNamePlaceholder')} value={courseName} onChange={e=>setCourseName(e.target.value)} maxLength={80}/><button type="submit" className="studio-course-add-submit" disabled={!courseName.trim()}>{t('app.add')}</button><button type="button" className="studio-course-add-close" aria-label={t('topbar.cancelAddCourse')} onClick={()=>setAdding(false)}><X size={15}/></button></form>}
   <main className="studio-body">
    {leftScrimPresence.present&&<button className={'studio-left-scrim'+(leftScrimPresence.visible?' is-open':'')} aria-label={t('topbar.closeSidebarScrim')} aria-hidden={!leftOpen||undefined} tabIndex={leftOpen?0:-1} onClick={()=>setLeftOpen(false)}/>}<AnimatedSidebar open={leftOpen} width={actualLeftWidth+5} side="left" keepMounted frameRef={leftFrameRef}><aside ref={leftPaneRef} className="studio-left" style={{width:actualLeftWidth}} data-drop-zone={leftOpen?sidebarPrimaryZone:undefined}><CourseContextPanel key={courseId} courseId={courseId} revision={revision} learningRevision={learningRevision} tab={leftTab} onTabChange={setLeftTab} onUpload={onSidebarUpload} onManageMaterials={onManageMaterials} onManagePractice={onManagePractice} uploadInProgress={uploading} skippedCourseware={skippedCourseware} onOpenCourseware={onSidebarOpenCourseware} onOpenDocument={onSidebarOpenDocument} onOpenCanvas={onOpenCanvas} onAnalytics={onAnalytics} onOpenPracticeDeck={onSidebarOpenPracticeDeck} onOpenCourseEvent={onSidebarOpenCourseEvent} onSourcesLoaded={setCourseSources} currentSourceId={currentReadingSourceId} onAskAgent={askAgent} onDraftMessage={onSidebarDraftMessage} onChanged={refresh} renderMarkdown={renderMarkdown} focusSourceId={focusSource?.id} focusSourcePage={focusSource?.page}/>{draggingFiles&&leftOpen&&<div className={'zone-drop-overlay is-sidebar'+(activeDropZone===sidebarPrimaryZone?' is-active':'')} aria-hidden="true"><div className="zone-drop-card">{sidebarPrimaryZone==='courseware'?<Presentation size={24}/>:<FolderOpen size={24}/>}<strong>{sidebarPrimaryZone==='courseware'?t('drop.coursewareTitle',{course:currentCourseName}):t('drop.sourcesTitle',{course:currentCourseName})}</strong><span>{sidebarPrimaryZone==='courseware'?t('drop.coursewareDesc'):t('drop.sourcesDesc')}</span></div><div className={'drop-zone-pill'+(activeDropZone===sidebarSecondaryZone?' is-active':'')} data-drop-zone={sidebarSecondaryZone}>{sidebarSecondaryZone==='courseware'?<Presentation size={15}/>:<FolderOpen size={15}/>}<span>{sidebarSecondaryZone==='courseware'?t('drop.switchToCourseware'):t('drop.switchToSources')}</span></div></div>}</aside><div className="studio-resizer left" role="separator" aria-label={t('topbar.resizeLeft')} aria-orientation="vertical" aria-valuemin={220} aria-valuemax={420} aria-valuenow={actualLeftWidth} tabIndex={0} onPointerDown={e=>resizeStart(e,'left')} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd} onKeyDown={e=>resizeKey(e,'left')} onDoubleClick={()=>setLeftWidth(280)}/></AnimatedSidebar>
    <section ref={conversationFrame} className={'conversation'+(!loadingCourse&&!messages.length?' is-empty':'')} data-drop-zone="conversation">
     <h1 className="sr-only">{currentCourseName}</h1>
     {chatSearchPresence.present&&<div className={'chat-search-bar'+(chatSearchPresence.visible?' is-open':'')} role="search" aria-label={t('chatSearch.openAria')} aria-hidden={!chatSearchOpen||undefined} inert={!chatSearchOpen}>
      <Search size={14}/>
      <input
       ref={chatSearchInput}
       type="search"
       value={chatSearchQuery}
       placeholder={t('chatSearch.placeholder')}
       aria-label={t('chatSearch.placeholder')}
       onChange={e=>setChatSearchQuery(e.target.value)}
       onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();stepChatSearch(e.shiftKey?-1:1)}else if(e.key==='Escape'){e.preventDefault();setChatSearchOpen(false);setChatSearchQuery('')}}}
      />
      <span className="chat-search-count">{chatSearchQuery.trim()?(chatSearchMatches.length?`${Math.min(chatSearchIndex,chatSearchMatches.length-1)+1}/${chatSearchMatches.length}`:'0/0'):''}</span>
      <button type="button" aria-label={t('chatSearch.prev')} disabled={!chatSearchMatches.length} onClick={()=>stepChatSearch(-1)}><ChevronUp size={14}/></button>
      <button type="button" aria-label={t('chatSearch.next')} disabled={!chatSearchMatches.length} onClick={()=>stepChatSearch(1)}><ChevronDown size={14}/></button>
      <button type="button" aria-label={t('app.close')} onClick={()=>{setChatSearchOpen(false);setChatSearchQuery('')}}><X size={14}/></button>
     </div>}
     <section ref={conversationScroller} onScroll={e=>{
      if(!threadId||loadingCourse||busy||pendingTarget.current)return
      const el=e.currentTarget,k='study-studio:anchor:'+courseId
      if(!historyPage&&el.scrollHeight-el.clientHeight-el.scrollTop<50){writeDraft(k,null);return}
      const edge=el.getBoundingClientRect().top+35
      const id=Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]')).find(n=>n.getBoundingClientRect().bottom>edge)?.dataset.messageId
      if(id)writeDraft(k,{id,page:historyPage})
     }} className="reading-pane" aria-label={t('course.conversationAria')}><div className="reading-column messages">
      {loadingCourse?<div className="course-loading"><span className="spinner"/>{t('course.opening')}</div>:!messages.length?<div className="welcome"><div className="welcome-title"><CourseAvatar courseId={courseId} size={48}/><h2>{t('course.welcome')}</h2></div></div>:<ConversationMessages onStar={busy?undefined:onStar} onBranch={busy?undefined:onBranch} onEvidence={onEvidence} messages={messages} courseId={courseId} threadId={threadId} onLearningChange={refreshLearning} onAskAgent={askAgent} onOpenSource={onMessageSource} onOpenAttachment={onMessageAttachment} onOpenCanvas={onOpenCanvas} onNoteSaved={refresh} searchMatchIds={chatSearchMatchSet} activeSearchMessageId={activeChatSearchId} renderMarkdown={renderMarkdown}/>}
      {busy&&!hasFinalOutput&&<ThinkingIndicator courseId={courseId} preset={preset}/>}<div className="message-end"/>
     </div></section>
     {draggingFiles&&<div className={'zone-drop-overlay is-chat'+(activeDropZone==='conversation'?' is-active':'')} aria-hidden="true">
      {!leftOpen&&<div className="drop-zone-dock">
       <div className={'drop-zone-dock-item'+(activeDropZone==='sources'?' is-active':'')} data-drop-zone="sources"><FolderOpen size={18}/><div><strong>{t('drop.dockSources')}</strong><span>{t('drop.dockSourcesHint')}</span></div></div>
       <div className={'drop-zone-dock-item'+(activeDropZone==='courseware'?' is-active':'')} data-drop-zone="courseware"><Presentation size={18}/><div><strong>{t('drop.dockCourseware')}</strong><span>{t('drop.dockCoursewareHint')}</span></div></div>
      </div>}
      <div className="zone-drop-card"><MessageSquarePlus size={26}/><strong>{t('drop.chatTitle')}</strong><span>{t('drop.chatDesc')}</span></div>
     </div>}
     <div className="composer-area" ref={composerOverlay}><div className="composer-column">{showScrollToBottom&&<button type="button" className="conversation-bottom-button" aria-label={t('composer.scrollBottom')} title={t('composer.scrollBottom')} onPointerDown={event=>event.preventDefault()} onClick={scrollToBottom}><ArrowDown size={17}/></button>}{error&&<div className="app-error" role="alert"><span>{error}</span>{!threadId&&<button onClick={()=>void activateCourse(courseId)}>{t('app.retry')}</button>}<button aria-label={t('app.closeError')} onClick={()=>setError('')}>×</button></div>}
      {branch&&<div className="branch-bar study-inline-tools"><span>↳ {branch.title}</span><button disabled={busy} onClick={()=>{setBranch(null);void showOriginal(branch.id)}}>{zh?'回到主线':'Return'}</button></div>}
      {!!included.length&&<div className="source-chips">{included.map(id=><button key={id} onClick={()=>setIncluded(old=>old.filter(v=>v!==id))}>{courseSources.find(s=>s.id===id)?.name} ×</button>)}</div>}
      {draftError&&<div role="alert">{t('draft.storage')}</div>}
      {!busy&&outbox.map(item=><div className="study-inline-tools failed-draft" key={item.id}><span>{t('draft.failed')} · {item.text.slice(0,60)||item.files[0]?.name}</span><button type="button" onClick={()=>restoreDraft(item)}>{t('draft.restore')}</button></div>)}
      {!!pendingFiles.length&&<div className="pending-attachments">{pendingFiles.map(a=><span key={a.id}><FileText size={13}/>{a.name}<button type="button" aria-label={t('composer.removeAttachment',{name:a.name})} onClick={()=>removePendingFile(a)}><X size={12}/></button></span>)}</div>}
      {visual!==null&&reading?.kind==='pdf'&&<div className="visual-controls study-inline-tools">
       <label>{zh?'随问题附上 PDF 页图':'Attach PDF pages'} <input maxLength={120} value={visual} placeholder="2, 4-6" onChange={e=>setVisual(e.target.value)}/></label>
       <small>{zh?'最多 6 页':'Up to 6 pages'}</small>
       <button type="button" onClick={()=>{setVisual(String(reading.page));setInput(s=>s.trim()|| (zh?'@可视化 请在当前 PDF 原图上添加交互热点，逐步讲解重点，并让我自测。':'@Visualize Annotate the current PDF image with interactive hotspots for a guided self-test.'));composerInput.current?.focus()}}>{zh?'热点讲解':'Hotspots'}</button>
       <button type="button" onClick={()=>setVisual(String(reading.page))}>{zh?'当前页':'Current'}</button>
       <button title={zh?'取消识图':'Cancel'} onClick={()=>setVisual(null)}>×</button>
      </div>}
      {pdfSelection&&<div className="pending-attachments">
       <span className="pdf-selection-chip">
        <FileText size={13}/>
        <span className="pdf-selection-page">{'text' in pdfSelection?t('composer.pdfTextQuote',{page:pdfSelection.page}):t('composer.pdfRegionQuote',{page:pdfSelection.page})}</span>
        {'text' in pdfSelection&&<span className="pdf-selection-excerpt" title={pdfSelection.text.slice(0,320)}>{pdfSelectionPreview(pdfSelection.text)}</span>}
        <button type="button" aria-label={'text' in pdfSelection?t('composer.removePdfText'):t('composer.removePdfRegion')} onClick={clearPdfSelection}><X size={12}/></button>
       </span>
      </div>}
      <form className={'composer'+(draggingFiles&&activeDropZone==='conversation'?' is-drop-target':'')} onSubmit={send}>
       <textarea
        ref={composerInput}
        aria-label={t('composer.aria')}
        placeholder={composerPlaceholder}
        value={input}
        rows={1}
        onChange={event=>setInput(event.target.value)}
        onPaste={handleComposerPaste}
        onCompositionStart={()=>{composerComposition.current.active=true}}
        onCompositionEnd={()=>{composerComposition.current={active:false,endedAt:performance.now()}}}
        onBlur={()=>{composerComposition.current.active=false}}
        onKeyDown={handleComposerKeyDown}
       />
       <div className="composer-footer"><div className="composer-options">
        <label className="reference-picker"><AtSign size={17}/><select title={zh?'指定参考资料':'Reference materials'} aria-label={zh?'指定参考资料':'Reference materials'} value="" onChange={e=>{
          const id=e.target.value
          if(id)setIncluded(old=>[...new Set([...old,id])])
        }}><option value="">{zh?'指定参考资料':'Reference materials'}</option>{courseSources.map(s=><option key={s.id} value={s.id} disabled={included.length>=8||included.includes(s.id)}>{s.name}</option>)}</select></label>
        <button type="button" className="attach-button icon-button" aria-label={t('composer.attach')} title={t('composer.attach')} onClick={()=>chooseFiles('conversation')} disabled={busy||uploading||loadingCourse}><Paperclip size={17}/></button>
        <div className="study-mode-switcher" role="radiogroup" aria-label={t('mode.aria')}>{(['explain','review'] as const).map(m=><button key={m} type="button" role="radio" aria-checked={studyMode===m} aria-label={t(`mode.${m}`)} title={t(`mode.${m}Desc`)} onClick={()=>void changeStudyMode(m)} disabled={busy||loadingCourse}>{m==='explain'?<BookOpen size={14}/>:<Layers size={14}/>}<span>{t(`mode.${m}`)}</span></button>)}</div>
        <EffortToggle value={preset} configs={presetConfigs} modelName={matchedTurnModel?.displayName}
          fastMode={fastMode} fastDescription={matchedTurnModel?.fastServiceTier?.description} saving={savingFastMode}
          onFastMode={saveFastMode} onConfigure={()=>showSettings('general')}
          onChange={value=>{setPreset(value);setError('')}} disabled={busy||loadingCourse}
          visualize={visualPrefix.test(input)} onVisualize={()=>{
            setInput(s=>visualPrefix.test(s)?s.replace(visualPrefix,''):(zh?'@可视化 ':'@Visualize ')+s)
            composerInput.current?.focus()
          }}/>
        {uploading&&<span className="uploading-label">{t('app.adding')}</span>}</div><button type="button" className="continue-button" aria-label={t('composer.continue')} title={t('composer.continue')} onClick={()=>void sendText('',[],'continue')} disabled={savingFastMode||busy||!messages.some(message=>message.role==='assistant'&&message.text.trim())||!status?.authenticated||uploading||loadingCourse||!threadId||!model||!turnModelAvailable}><StepForward size={16}/><span>{t('composer.continue')}</span></button>{busy?<button type="button" className="send-button stop" aria-label={t('composer.stop')} onClick={stop} disabled={!turnId}><Square size={16}/></button>:<button className="send-button" type="submit" aria-label={t('composer.send')} disabled={savingFastMode||(!input.trim()&&!pendingFiles.length)||!status?.authenticated||uploading||loadingCourse||!threadId||!model||!turnModelAvailable}><ArrowUp size={19}/></button>}</div></form>
     </div></div>
    </section>
   </main>
  </div>
  <AnimatedSidebar open={Boolean(reading&&readerVisible)} width={actualPdfWidth+5} side="right" keepMounted={Boolean(reading)} frameRef={rightFrameRef}>{reading&&<><div className="studio-resizer right" role="separator" aria-label={t('topbar.resizeRight')} aria-orientation="vertical" aria-valuemin={360} aria-valuemax={Math.max(360,screenWidth-340)} aria-valuenow={actualPdfWidth} tabIndex={0} onPointerDown={e=>resizeStart(e,'right')} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd} onKeyDown={e=>resizeKey(e,'right')} onDoubleClick={()=>setPdfWidth(600)}/><aside ref={rightPaneRef} className="studio-pdf" style={{width:actualPdfWidth}} data-drop-zone="conversation">
    <ReadingTabs tabs={tabs}>
     {(reading.kind==='pdf'||reading.kind==='canvas')&&<div className="reader-tools" ref={setReaderTools}/>}
     {reading.kind==='pdf'&&<>
      <button type="button" aria-pressed={visual!==null} className="page-visual" title={zh?'识图':'Vision'} aria-label={zh?'识图':'Vision'} onClick={()=>setVisual(visual===null?String(reading.page):null)}><ScanEye size={16}/><span>{zh?'识图':'Vision'}</span></button>
     </>}
    </ReadingTabs>
    {citation&&citation.sourceId===currentReadingSourceId&&(!citation.page||citation.page===sourcePosition)&&<div className="citation-preview"><button aria-label={t('app.close')} onClick={()=>setCitation(null)}>×</button>{citation.changed?(zh?'文件已更新，以下为历史引用。':'File changed since this citation. '):''}{citation.quote||citation.name}</div>}
    <ReadingStage quote={citation?.sourceId===currentReadingSourceId&&!citation?.changed?citation?.quote:undefined} key={tabs.active} id={tabs.active}>
    {reading.kind==='pdf'?(pdfReaderSource&&<CoursePdfReader toolsHost={readerTools} quote={citation?.sourceId===reading.source.id&&citation.page===reading.page&&!citation.changed?citation.quote:undefined} workspaceKey={tabs.active} key={courseId+':'+reading.source.id} annotationUpdates={pdfAnnotationUpdate?.courseId===courseId&&pdfAnnotationUpdate.sourceId===reading.source.id?pdfAnnotationUpdate:undefined} outlineUpdates={pdfOutlineUpdate?.courseId===courseId&&pdfOutlineUpdate.sourceId===reading.source.id?pdfOutlineUpdate:undefined} keyboardEnabled={readerVisible} courseId={courseId} source={pdfReaderSource} page={reading.page} onPageChange={onPdfPageChange} onClose={onCloseReader} onTextSelectionChange={capturePdfSelection} textSelectionReset={textSelectionReset} regionSelection={pdfSelection&&'region' in pdfSelection?pdfSelection:null} onRegionSelectionChange={capturePdfRegion} onFocusQuestion={onAskPdfSelection} onNoteSaved={refresh} onAskSelection={screenWidth<900&&pdfSelection?onAskPdfSelection:undefined}/>)
    :reading.kind==='markdown'?<MarkdownReader key={courseId+':md:'+reading.source.id} courseId={courseId} source={reading.source} revision={revision} onClose={onCloseReader} onOpenSource={onMessageSource} onAskAboutDocument={askAboutDocument} onQuoteSelection={quoteDocumentSelection} onChanged={refresh}/>
    :reading.kind==='html'?<HtmlReader key={courseId+':html:'+reading.source.id} kind="file" courseId={courseId} source={reading.source} revision={revision} visible={readerVisible} onClose={onCloseReader} onAskAboutDocument={askAboutDocument}/>
    :reading.kind==='epub'?<EpubReader key={courseId+':epub:'+reading.source.id} courseId={courseId} source={reading.source} section={reading.section} onSectionChange={sec=>{const cur=readingRef.current;if(cur&&cur.kind==='epub'&&cur.source.id===reading.source.id){const next:Reading={...cur,section:sec};readingRef.current=next;setReading(next);tabs.update(next)}}} onClose={onCloseReader} onAskAboutDocument={askAboutEpub} onQuoteSelection={quoteDocumentSelection}/>
    :reading.kind==='image'||reading.kind==='spreadsheet'?<MediaReader key={courseId+':'+reading.kind+':'+reading.source.id} kind={reading.kind} courseId={courseId} source={reading.source} onClose={onCloseReader} onAskAboutDocument={askAboutDocument}/>
    :reading.kind==='analytics'?<Analytics courseId={courseId} revision={learningRevision} onClose={onCloseReader} onPractice={questionIds=>tabs.open({kind:'practice',mode:'all',questionIds})} ready={!!status?.authenticated&&!busy&&!!threadId&&turnModelAvailable} onAsk={(prompt,facts)=>{if(innerWidth<900)setReaderVisible(false);void sendText(prompt,[],undefined,false,facts)}} onOriginal={showOriginal} render={renderMarkdown}/>
    :reading.kind==='practice'?<PracticeDeckReader questionIds={reading.questionIds} workspaceKey={tabs.active} key={courseId+':deck:'+reading.mode+':'+(reading.unit||'')} courseId={courseId} courseName={currentCourseName} threadId={threadId} initialMode={reading.mode} initialUnit={reading.unit} revision={learningRevision} onAskAgent={askAgent} onClose={onCloseReader} onLearningChange={refreshLearning} renderMarkdown={renderMarkdown}/>
    :<HtmlReader key={courseId+':canvas:'+reading.canvas.id+':'+(reading.itemId||'')} kind="canvas" toolsHost={readerTools} courseId={courseId} threadId={reading.threadId} itemId={reading.itemId} onAsk={askAgent} onVersion={(canvas,threadId,itemId)=>openCanvasInReader(canvas,{threadId,itemId})} canvas={reading.canvas} saved={Boolean(reading.savedCanvas)} onSave={reading.threadId&&reading.itemId?saveActiveCanvas:undefined} onReport={reading.savedCanvas?reportActiveCanvas:undefined} visible={readerVisible} onClose={onCloseReader} onAskAboutCanvas={askAboutCanvas}/>}
    </ReadingStage>
    {draggingFiles&&<div className={'zone-drop-overlay is-reader'+(activeDropZone==='conversation'?' is-active':'')} aria-hidden="true"><div className="zone-drop-card"><MessageSquarePlus size={24}/><strong>{t('drop.chatTitle')}</strong><span>{t('drop.chatDesc')}</span></div></div>}
   </aside></>}</AnimatedSidebar>
  {previewAttachment&&<div className="attachment-lightbox" role="dialog" aria-modal="true" aria-label={t('composer.previewAttachmentAria',{name:previewAttachment.name})} onClick={e=>{if(e.target===e.currentTarget)setPreviewAttachment(null)}}>
   <div className="attachment-lightbox-card">
    <div className="attachment-lightbox-head">
     <strong title={previewAttachment.name}>{previewAttachment.name}</strong>
     <div className="attachment-lightbox-actions">
      <a href={attachmentDownloadUrl(courseId,previewAttachment)+'?download=1'} download={previewAttachment.name} aria-label={t('composer.downloadAttachment')} title={t('composer.downloadAttachment')}><Download size={16}/></a>
      <button type="button" aria-label={t('app.close')} onClick={()=>setPreviewAttachment(null)}><X size={17}/></button>
     </div>
    </div>
    <div className="attachment-lightbox-body"><img src={attachmentDownloadUrl(courseId,previewAttachment)} alt={previewAttachment.name}/></div>
   </div>
  </div>}
  <CommandPalette
   open={paletteOpen}
   onClose={()=>setPaletteOpen(false)}
   courses={courses}
   activeCourseId={courseId}
   sources={courseSources}
   studyMode={studyMode}
   busy={busy||uploading}
   onSelectCourse={id=>{void activateCourse(id)}}
   onOpenSource={source=>{void openSource(source.id)}}
   onOpenPracticeDeck={mode=>openPracticeDeck(mode)}
   onOpenSchedule={()=>{setLeftTab('schedule');setLeftOpen(true)}}
   onSearchChat={openChatSearch}
   onChangeStudyMode={m=>{void changeStudyMode(m)}}
   onRevealFolder={()=>{void revealCourseFolder()}}
   onNewCourse={()=>{if(!busy&&!uploading&&!loadingCourse)setAdding(true)}}
   onOpenSettings={()=>showSettings()}
  />
  {settingsOpen&&<SettingsPage revision={revision} initialSection={settingsSection} courses={managedCourses||courses} activeCourseId={courseId} currentSourceId={currentReadingSourceId} conversationBusy={busy||uploading} loading={settingsLoading} loadError={settingsError} preset={preset} onPresetChange={value=>{setPreset(value);setError('')}} presetConfigs={presetConfigs} onSavePresetConfigs={savePresetConfigs} onResetPresetConfigs={resetPresetConfigs} catalogModels={catalogModels} onRefreshModels={refreshModels} status={status} leftOpen={leftOpen} onToggleLeftOpen={()=>setLeftOpen(v=>!v)} onResetLayout={resetLayoutWidths} onCreate={async name=>{await createManagedCourse(name);void loadSettingsCourses()}} onArchive={async(id,archived)=>{await archiveManagedCourse(id,archived);void loadSettingsCourses()}} onOpen={openManagedCourse} onChanged={()=>{refresh();refreshLearning();void loadSettingsCourses()}} onOpenSource={openSourceFromSettings} onSourcesDeleted={handleSourcesDeleted} onSourceRenamed={handleSourceRenamed} onClose={()=>setSettingsOpen(false)}/>}
 </div>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><I18nProvider><App/></I18nProvider></React.StrictMode>)
