import {useEffect,useRef,useState} from 'react'
import {CalendarDays,Download,FileText} from 'lucide-react'
import {calendarDayDiff} from '../shared/schedule-ics.mjs'
import {tCurrent,useI18n} from './i18n'
import './course-schedule.css'

type ScheduleEvent={
  id:string
  title:string
  start?:string
  end?:string
  allDay:boolean
  timeText:string
  timezone?:string
  kind:string
  status:string
  conditions?:string
  revision:number
  updatedAt:string
  courseId?:string
  courseName?:string
  source?:{type?:string;sourceId?:string;page?:number;name?:string;relativePath?:string}
}
type Props={
  courseId:string
  revision?:number
  onChanged?:()=>void
  onOpenSource?:(id:string,page?:number)=>void
  onOpenCourseEvent?:(courseId:string,sourceId?:string,page?:number)=>void
}
const dateOnly=/^\d{4}-\d{2}-\d{2}$/
function localDate(value:string,timezone?:string){
 if(dateOnly.test(value)||!timezone)return value.slice(0,10)
 try{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)),get=(type:string)=>parts.find(part=>part.type===type)?.value||'';return `${get('year')}-${get('month')}-${get('day')}`}catch{return value.slice(0,10)}
}
function clock(value:string,locale:string,timezone?:string){
 if(dateOnly.test(value))return ''
 if(!timezone)return /T(\d{2}:\d{2})/.exec(value)?.[1]||''
 try{return new Intl.DateTimeFormat(locale,{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))}catch{return /T(\d{2}:\d{2})/.exec(value)?.[1]||''}
}

export function CourseSchedule({courseId,revision,onOpenSource,onOpenCourseEvent}:Props){
 const {locale,t,formatCalendarDate,courseDisplayName}=useI18n()
 const [scope,setScope]=useState<'course'|'all'>('course')
 const [events,setEvents]=useState<ScheduleEvent[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
 const activeKey=useRef('')
 const loadKey=`${scope}:${scope==='all'?'*':courseId}`
 useEffect(()=>{
  activeKey.current=loadKey
  setEvents([])
  return()=>{if(activeKey.current===loadKey)activeKey.current=''}
 },[loadKey])
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('')
  const endpoint=scope==='all'?'/api/schedule':'/api/courses/'+encodeURIComponent(courseId)+'/schedule'
  fetch(endpoint,{signal:controller.signal}).then(async response=>{
   const value=await response.json()
   if(!response.ok)throw Error(value.error||tCurrent('schedule.readError'))
   if(!Array.isArray(value.events))throw Error(tCurrent('schedule.readError'))
   if(!controller.signal.aborted&&activeKey.current===loadKey)setEvents(value.events)
  }).catch(error=>{
   if(error.name!=='AbortError'&&activeKey.current===loadKey)setError(error.message)
  }).finally(()=>{
   if(!controller.signal.aborted&&activeKey.current===loadKey)setLoading(false)
  })
  return()=>controller.abort()
 },[courseId,scope,revision,loadKey])
 function timeLabel(event:ScheduleEvent){
  if(!event.start)return event.timeText
  const start=clock(event.start,locale,event.timezone)
  if(!event.end)return start
  const end=clock(event.end,locale,event.timezone),endDate=localDate(event.end,event.timezone)
  if(endDate!==localDate(event.start,event.timezone))return `${start?start+' ':''}${t('schedule.toDate',{date:formatCalendarDate(endDate)})}${end?' '+end:''}`
  return start&&end?`${start}–${end}`:start
 }
 function countdownInfo(date:string){
  if(!date)return null
  const diff=calendarDayDiff(date)
  if(diff===null)return null
  if(diff===0)return {label:t('schedule.countdownToday'),tone:'is-urgent'}
  if(diff===1)return {label:t('schedule.countdownTomorrow'),tone:'is-urgent'}
  if(diff>1&&diff<=7)return {label:t('schedule.countdownInDays',{days:diff}),tone:'is-soon'}
  if(diff>7)return {label:t('schedule.countdownInDays',{days:diff}),tone:'is-upcoming'}
  return {label:t('schedule.countdownPast',{days:Math.abs(diff)}),tone:'is-past'}
 }
 const exportableCount=events.filter(event=>typeof event.start==='string'&&event.start.trim()).length
 const icsHref=scope==='all'?'/api/schedule.ics':'/api/courses/'+encodeURIComponent(courseId)+'/schedule.ics'
 let lastDate=''
 return <section className="course-schedule" aria-label={t('schedule.aria')}>
  <div className="course-schedule-toolbar">
   <h2>{t('schedule.title')}</h2>
   {events.length>0&&<small>{events.length}</small>}
   <div className="schedule-toolbar-right">
    <div className="schedule-scope-switch" role="group" aria-label={t('schedule.scopeAria')}>
     <button type="button" className={scope==='course'?'is-active':undefined} aria-pressed={scope==='course'} onClick={()=>setScope('course')}>{t('schedule.scopeCourse')}</button>
     <button type="button" className={scope==='all'?'is-active':undefined} aria-pressed={scope==='all'} onClick={()=>setScope('all')}>{t('schedule.scopeAll')}</button>
    </div>
    {exportableCount>0&&<a className="schedule-ics-link" href={icsHref} download aria-label={t('schedule.exportIcs')} title={t('schedule.exportIcsTitle')}><Download size={13}/></a>}
   </div>
  </div>
  {error&&<p className="schedule-error" role="alert">{error}</p>}
  {loading&&!events.length?<div className="schedule-loading"><span className="spinner"/>{t('app.loading')}</div>:!events.length?<div className="schedule-empty"><div className="schedule-empty-icon"><CalendarDays size={22}/></div><p>{scope==='all'?t('schedule.emptyAll'):t('schedule.empty')}</p></div>:<ol className="schedule-list">{events.map(event=>{
   const date=event.start?localDate(event.start,event.timezone):'',showDate=date!==lastDate||!date;lastDate=date
   const time=timeLabel(event)
   const countdown=countdownInfo(date)
   const isPast=countdown?.tone==='is-past'
   const eventKey=(event.courseId||courseId)+':'+event.id
   const courseBadge=scope==='all'&&event.courseId?courseDisplayName({id:event.courseId,name:event.courseName||''}):''
   return <li key={eventKey} className={'schedule-event status-'+event.status+(!event.start?' unresolved':'')+(isPast?' is-past':'')}>
    {showDate&&<div className="schedule-date"><span>{date?<time dateTime={date}>{formatCalendarDate(date)}</time>:<span>{t('schedule.tbdTime')}</span>}</span>{countdown&&<span className={'schedule-countdown '+countdown.tone}>{countdown.label}</span>}</div>}
    <div className="schedule-event-line"><span className="schedule-point" aria-hidden="true"/><div className="schedule-event-content">
     {(time||courseBadge)&&<div className="schedule-event-head">
      {time&&<p className="schedule-event-time">{time}</p>}
      {courseBadge&&event.courseId&&(onOpenCourseEvent?<button type="button" className="schedule-course-chip" onClick={()=>onOpenCourseEvent(event.courseId!,event.source?.sourceId,event.source?.page)}>{courseBadge}</button>:<span className="schedule-course-chip">{courseBadge}</span>)}
     </div>}
     <p className="schedule-event-title">{event.title}</p>
     {event.conditions&&<p className="schedule-event-condition">{event.conditions}</p>}
     <div className="schedule-event-foot">
      {(event.status==='unverified'||event.status==='conflicted')&&<span className={'schedule-event-status '+event.status}>{event.status==='conflicted'?t('req.status.conflicted'):t('req.status.unverified')}</span>}
      {event.source?.sourceId&&(scope==='course'&&onOpenSource?<button type="button" className="schedule-source-link" onClick={()=>onOpenSource(event.source!.sourceId!,event.source!.page)}><FileText size={11}/><span>{event.source.name||t('req.sourceMaterial')}{event.source.page?' · P'+event.source.page:''}</span></button>:scope==='all'&&event.courseId&&onOpenCourseEvent?<button type="button" className="schedule-source-link" onClick={()=>onOpenCourseEvent(event.courseId!,event.source!.sourceId,event.source!.page)}><FileText size={11}/><span>{event.source.name||t('req.sourceMaterial')}{event.source.page?' · P'+event.source.page:''}</span></button>:null)}
     </div>
    </div></div>
   </li>
  })}</ol>}
 </section>
}
