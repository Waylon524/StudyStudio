import {useEffect,useId,useRef,useState} from 'react'
import {ChartNoAxesCombined,ChevronRight,ChevronUp,Zap} from 'lucide-react'
import {THINKING_PRESETS,thinkingPreset,type ThinkingPreset,type ThinkingPresetConfigs} from '../shared/model-presets.mjs'
import {useI18n} from './i18n'
export type {ThinkingPreset} from '../shared/model-presets.mjs'

type Props={
  value:ThinkingPreset
  configs:ThinkingPresetConfigs
  modelName?:string
  fastMode:boolean
  fastDescription?:string
  saving:boolean
  visualize:boolean
  onChange:(value:ThinkingPreset)=>void
  onFastMode:(value:boolean)=>void
  onVisualize:()=>void
  onConfigure:()=>void
  disabled:boolean
}
export function EffortToggle({value,configs,modelName,fastMode,fastDescription,saving,visualize,onChange,onFastMode,onVisualize,onConfigure,disabled}:Props){
  const {t,locale}=useI18n(),zh=locale==='zh-CN'
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),slider=useRef<HTMLInputElement>(null)
  const panelId=useId()
  const index=THINKING_PRESETS.indexOf(value)
  const current=thinkingPreset(value,configs)
  const detail=[current.model,current.effort,fastMode&&'Fast Mode'].filter(Boolean).join(' · ')
  const visualLabel=zh?'可视化':'Visualize'
  const fastHint=[t('sg.fastModeDesc'),fastDescription].filter(Boolean).join(' ')
  useEffect(()=>{
    if(!open)return
    if(disabled){setOpen(false);return}
    slider.current?.focus({preventScroll:true})
    function dismiss(e:Event){if(!root.current?.contains(e.target as Node))setOpen(false)}
    document.addEventListener('pointerdown',dismiss,true)
    document.addEventListener('focusin',dismiss,true)
    return ()=>{
      document.removeEventListener('pointerdown',dismiss,true)
      document.removeEventListener('focusin',dismiss,true)
    }
  },[open,disabled])
  return <div className="effort-picker" ref={root} onKeyDown={e=>{
    if(open&&e.key==='Escape'){e.stopPropagation();e.preventDefault();setOpen(false);trigger.current?.focus()}
    if(open&&e.key==='Enter'&&e.target===slider.current){e.preventDefault();setOpen(false);trigger.current?.focus()}
  }}>
    <button type="button" ref={trigger} className="effort-toggle" data-preset={value} data-fast-mode={fastMode}
      aria-expanded={open} aria-controls={open?panelId:undefined} aria-haspopup="dialog"
      aria-label={t('effort.aria',{label:current.label})} title={t('effort.title',{label:current.label,detail})}
      disabled={disabled} onClick={()=>setOpen(o=>!o)}>
      {fastMode&&<Zap size={12} fill="currentColor"/>}{current.label}<ChevronUp size={12}/>
    </button>
    {open&&<div role="dialog" id={panelId} className="effort-panel" aria-label={zh?'模型与回答':'Model and response'}>
      <strong>{current.label}</strong>
      <button type="button" className="effort-model" title={detail} onClick={()=>{setOpen(false);onConfigure()}}>
        <span>{modelName||current.model}</span><ChevronRight size={13}/>
      </button>
      <div className="effort-track" style={{'--progress':index*50+'%'} as React.CSSProperties}>
        <div aria-hidden="true"><i/><i/><i/></div>
        <input type="range" min="0" max="2" step="1" ref={slider} value={index}
          aria-label={zh?'思考档位':'Thinking preset'} aria-valuetext={current.label}
          onChange={e=>onChange(THINKING_PRESETS[e.currentTarget.valueAsNumber])}/>
      </div>
      <div className="effort-labels">{THINKING_PRESETS.map(key=>
        <button key={key} type="button" aria-pressed={value===key} onClick={()=>onChange(key)}>{thinkingPreset(key,configs).label}</button>
      )}</div>
      <div className="effort-options">
        <button type="button" role="switch" aria-checked={fastMode} aria-description={fastHint} aria-busy={saving} disabled={saving} title={fastHint}
          onClick={()=>onFastMode(!fastMode)}><Zap size={15}/>Fast Mode</button>
        <button type="button" aria-pressed={visualize} title={zh?'为本次提问启用可视化':'Visualize this question'}
          onClick={()=>{setOpen(false);onVisualize()}}><ChartNoAxesCombined size={15}/>{visualLabel}</button>
      </div>
    </div>}
  </div>
}
