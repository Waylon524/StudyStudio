import {useState} from 'react'
import {History,Check} from 'lucide-react'
import {useI18n} from './i18n'
import type {CanvasSpec,CanvasRef} from './study-types'

type Entry={canvas?:CanvasSpec;threadId:string;itemId:string;title:string}
type Props={courseId:string;target:CanvasRef;open:(c:CanvasSpec,thread:string,item:string)=>void}
export function CanvasVersions({courseId,target,open}:Props){
 const [items,set]=useState<Entry[]>([]),[error,fail]=useState('')
 const zh=useI18n().locale==='zh-CN'
 async function load(select?:string){
  fail('')
  try{
   const r=await fetch('/api/courses/'+encodeURIComponent(courseId)+'/canvas/versions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...target,state:undefined,select})})
   const v=await r.json()
   if(!r.ok||!v.versions?.length)throw Error(v.error||(zh?'未找到历史版本':'No revisions found'))
   set(v.versions)
   if(select){
    const entry=v.versions.find((x:Entry)=>x.itemId===select)
    if(entry?.canvas)open(entry.canvas,entry.threadId,entry.itemId)
   }
  }catch(e){fail(String(e))}
 }
 return <details className="viz-versions" onToggle={e=>{if(e.currentTarget.open)void load()}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}>
  <summary title={zh?'历史版本':'Version history'} aria-label={zh?'历史版本':'Version history'}><History size={15}/></summary>
  <div>{error||(!items.length?'…':items.map((v,i)=><button key={v.itemId} disabled={target.itemId===v.itemId} onClick={e=>{e.currentTarget.closest('details')!.open=false;void load(v.itemId)}}>
   <b>v{i+1}</b><span>{v.title}</span>{target.itemId===v.itemId&&<Check size={14}/>}
  </button>))}</div>
 </details>
}
