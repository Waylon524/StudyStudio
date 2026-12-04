import {useEffect,useMemo,useRef,useState} from 'react'
import type {ReactNode} from 'react'
import {BookOpen,CalendarDays,FileText,FolderOpen,GraduationCap,Layers,Plus,Search,Settings,Sparkles,Target,X} from 'lucide-react'
import type {Source} from './CourseContextPanel'
import type {PracticeDeckMode} from './PracticeDeckReader'
import {useI18n} from './i18n'
import './command-palette.css'

export type StudyMode='explain'|'review'

type PaletteItem={
  id:string
  group:'action'|'source'|'course'
  title:string
  subtitle?:string
  keywords:string
  icon:ReactNode
  badge?:string
  run:()=>void
}

type Props={
  open:boolean
  onClose:()=>void
  courses:Array<{id:string;name:string}>
  activeCourseId:string
  sources:Source[]
  studyMode:StudyMode
  busy:boolean
  onSelectCourse:(courseId:string)=>void
  onOpenSource:(source:Source)=>void
  onOpenPracticeDeck:(mode:PracticeDeckMode)=>void
  onOpenSchedule:()=>void
  onSearchChat:()=>void
  onChangeStudyMode:(mode:StudyMode)=>void
  onRevealFolder:()=>void
  onNewCourse?:()=>void
  onOpenSettings:()=>void
}

export function CommandPalette({open,onClose,courses,activeCourseId,sources,studyMode,busy,onSelectCourse,onOpenSource,onOpenPracticeDeck,onOpenSchedule,onSearchChat,onChangeStudyMode,onRevealFolder,onNewCourse,onOpenSettings}:Props){
  const {t,courseDisplayName,folderDisplayName}=useI18n()
  const [query,setQuery]=useState('')
  const [activeIndex,setActiveIndex]=useState(0)
  const inputRef=useRef<HTMLInputElement>(null)
  const listRef=useRef<HTMLDivElement>(null)

  useEffect(()=>{
    if(!open)return
    setQuery('')
    setActiveIndex(0)
    const timer=requestAnimationFrame(()=>inputRef.current?.focus())
    return()=>cancelAnimationFrame(timer)
  },[open])

  const allItems=useMemo<PaletteItem[]>(()=>{
    const items:PaletteItem[]=[
      {
        id:'action:deck-due',
        group:'action',
        title:t('cmd.openDueDeck'),
        subtitle:t('cmd.openDueDeckDesc'),
        keywords:'practice review spaced repetition flashcard 复习 练习 闪卡 间隔重复',
        icon:<Layers size={15}/>,
        run:()=>onOpenPracticeDeck('due'),
      },
      {
        id:'action:deck-mistakes',
        group:'action',
        title:t('cmd.openMistakes'),
        subtitle:t('cmd.openMistakesDesc'),
        keywords:'mistakes wrong book errors 错题 错题本',
        icon:<Target size={15}/>,
        run:()=>onOpenPracticeDeck('mistakes'),
      },
      {
        id:'action:search-chat',
        group:'action',
        title:t('cmd.searchChat'),
        subtitle:t('cmd.searchChatDesc'),
        keywords:'search find chat conversation 搜索 对话 查找',
        icon:<Search size={15}/>,
        badge:'⌘F',
        run:onSearchChat,
      },
      {
        id:'action:schedule',
        group:'action',
        title:t('cmd.openSchedule'),
        subtitle:t('cmd.openScheduleDesc'),
        keywords:'schedule calendar ddl deadline ics 日程 截止 日历',
        icon:<CalendarDays size={15}/>,
        run:onOpenSchedule,
      },
      {
        id:'action:mode-explain',
        group:'action',
        title:t('cmd.modeExplain'),
        subtitle:t('mode.explainDesc'),
        keywords:'mode explain 讲解 模式',
        icon:<BookOpen size={15}/>,
        badge:studyMode==='explain'?t('cmd.current'):undefined,
        run:()=>onChangeStudyMode('explain'),
      },
      {
        id:'action:mode-review',
        group:'action',
        title:t('cmd.modeReview'),
        subtitle:t('mode.reviewDesc'),
        keywords:'mode review practice drill exam 复习 练习 刷题 考前 模式',
        icon:<Sparkles size={15}/>,
        badge:studyMode==='review'?t('cmd.current'):undefined,
        run:()=>onChangeStudyMode('review'),
      },
      {
        id:'action:reveal-folder',
        group:'action',
        title:t('cmd.revealFolder'),
        subtitle:t('cmd.revealFolderDesc'),
        keywords:'finder folder reveal directory 访达 目录 文件夹 打开',
        icon:<FolderOpen size={15}/>,
        run:onRevealFolder,
      },
      ...(onNewCourse&&!busy?[{
        id:'action:new-course',
        group:'action' as const,
        title:t('cmd.newCourse'),
        subtitle:t('cmd.newCourseDesc'),
        keywords:'new add create course 新建 添加 创建 课程',
        icon:<Plus size={15}/>,
        badge:'⌘N',
        run:onNewCourse,
      }]:[]),
      {
        id:'action:settings',
        group:'action',
        title:t('topbar.settings'),
        subtitle:t('cmd.openSettingsDesc'),
        keywords:'settings preferences model 设置 模型 管理',
        icon:<Settings size={15}/>,
        badge:'⌘,',
        run:onOpenSettings,
      },
    ]

    for(const source of sources){
      const folderLabel=source.folder?folderDisplayName(source.folder):''
      items.push({
        id:'source:'+source.id,
        group:'source',
        title:source.name,
        subtitle:folderLabel||source.relativePath,
        keywords:`${source.name} ${source.relativePath} ${folderLabel}`,
        icon:<FileText size={15}/>,
        run:()=>onOpenSource(source),
      })
    }

    if(!busy){
      for(const course of courses){
        if(course.id===activeCourseId)continue
        const label=courseDisplayName(course)
        items.push({
          id:'course:'+course.id,
          group:'course',
          title:label,
          subtitle:t('cmd.switchCourseSubtitle'),
          keywords:`${label} ${course.name} switch course 切换 课程`,
          icon:<GraduationCap size={15}/>,
          run:()=>onSelectCourse(course.id),
        })
      }
    }

    return items
  },[courses,activeCourseId,sources,studyMode,busy,t,courseDisplayName,folderDisplayName,onSelectCourse,onOpenSource,onOpenPracticeDeck,onOpenSchedule,onSearchChat,onChangeStudyMode,onRevealFolder,onNewCourse,onOpenSettings])

  const filtered=useMemo(()=>{
    const tokens=query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if(!tokens.length)return allItems.slice(0,28)
    return allItems.filter(item=>{
      const hay=`${item.title} ${item.subtitle||''} ${item.keywords}`.toLowerCase()
      return tokens.every(token=>hay.includes(token))
    }).slice(0,36)
  },[allItems,query])

  useEffect(()=>{setActiveIndex(0)},[query])

  useEffect(()=>{
    const activeNode=listRef.current?.querySelector<HTMLElement>('[data-palette-active="true"]')
    activeNode?.scrollIntoView({block:'nearest'})
  },[activeIndex])

  if(!open)return null

  function execute(item:PaletteItem){
    onClose()
    item.run()
  }

  function onKeyDown(event:React.KeyboardEvent){
    if(event.key==='Escape'){event.preventDefault();onClose();return}
    if(event.key==='ArrowDown'){event.preventDefault();setActiveIndex(i=>filtered.length?(i+1)%filtered.length:0);return}
    if(event.key==='ArrowUp'){event.preventDefault();setActiveIndex(i=>filtered.length?(i-1+filtered.length)%filtered.length:0);return}
    if(event.key==='Enter'&&filtered[activeIndex]){event.preventDefault();execute(filtered[activeIndex])}
  }

  const groupLabels:Record<PaletteItem['group'],string>={
    action:t('cmd.groupActions'),
    source:t('cmd.groupMaterials'),
    course:t('cmd.groupCourses'),
  }
  const orderedGroups:Array<PaletteItem['group']>=['action','source','course']

  let runningIndex=0

  return <div className="cmd-palette-backdrop" role="dialog" aria-modal="true" aria-label={t('cmd.aria')} onClick={e=>{if(e.target===e.currentTarget)onClose()}} onKeyDown={onKeyDown}>
    <div className="cmd-palette-card">
      <div className="cmd-palette-input-row">
        <Search size={16}/>
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={t('cmd.placeholder')}
          aria-label={t('cmd.placeholder')}
          onChange={e=>setQuery(e.target.value)}
        />
        {query&&<button type="button" className="cmd-palette-clear" aria-label={t('app.clearSearch')} onClick={()=>setQuery('')}><X size={14}/></button>}
        <kbd className="cmd-palette-esc">ESC</kbd>
      </div>
      <div className="cmd-palette-list" ref={listRef}>
        {filtered.length===0
          ?<div className="cmd-palette-empty">{t('cmd.empty')}</div>
          :orderedGroups.map(group=>{
            const groupItems=filtered.filter(item=>item.group===group)
            if(!groupItems.length)return null
            return <div key={group} className="cmd-palette-group">
              <div className="cmd-palette-group-label">{groupLabels[group]}</div>
              {groupItems.map(item=>{
                const index=runningIndex++
                const active=index===activeIndex
                return <button
                  key={item.id}
                  type="button"
                  className={'cmd-palette-item'+(active?' is-active':'')}
                  data-palette-active={active?'true':undefined}
                  onMouseEnter={()=>setActiveIndex(index)}
                  onClick={()=>execute(item)}
                >
                  <span className="cmd-palette-item-icon">{item.icon}</span>
                  <span className="cmd-palette-item-text">
                    <strong>{item.title}</strong>
                    {item.subtitle&&<small>{item.subtitle}</small>}
                  </span>
                  {item.badge&&<span className="cmd-palette-badge">{item.badge}</span>}
                </button>
              })}
            </div>
          })}
      </div>
    </div>
  </div>
}
