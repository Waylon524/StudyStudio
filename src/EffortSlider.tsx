import {Zap} from 'lucide-react'
import {THINKING_PRESETS,thinkingPreset,type ThinkingPreset,type ThinkingPresetConfigs} from '../shared/model-presets.mjs'
import {useI18n} from './i18n'
import './effort-slider.css'
export type {ThinkingPreset} from '../shared/model-presets.mjs'

type Props={value:ThinkingPreset;configs?:ThinkingPresetConfigs;fastMode?:boolean;onChange:(value:ThinkingPreset)=>void;disabled?:boolean}
export function EffortToggle({value,configs,fastMode=false,onChange,disabled=false}:Props){
  const {t}=useI18n()
  const index=Math.max(0,THINKING_PRESETS.indexOf(value)),next=THINKING_PRESETS[(index+1)%THINKING_PRESETS.length]
  const current=thinkingPreset(value,configs),nextSlot=thinkingPreset(next,configs)
  const baseDetail=current.effort?`${current.model} · ${current.effort}`:current.model
  const detail=fastMode?`${baseDetail} · Fast Mode`:baseDetail
  return <button type="button" className={'effort-toggle'+(fastMode?' is-fast-mode':'')} data-preset={value} data-effort={current.effort||''} data-fast-mode={fastMode?'true':'false'}
    aria-label={t('effort.aria',{label:current.label})} title={t('effort.title',{label:current.label,detail,next:nextSlot.label})}
    disabled={disabled} onClick={()=>onChange(next)}>{fastMode&&<Zap size={11} className="effort-toggle-fast-icon" aria-hidden="true"/>}<span>{current.label}</span></button>
}
