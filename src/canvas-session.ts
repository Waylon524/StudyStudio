import type {CanvasRef,CanvasSpec} from './study-types'
import {readDraft,writeDraft} from './drafts'

export function canvasKey(course:string|undefined,thread:string|null|undefined,item:string|undefined,id:string){
 return course&&thread&&item?'study-studio:viz:'+JSON.stringify([course,thread,item,id]):''
}
export function session(course:string|undefined,thread:string|null|undefined,item:string|undefined,canvas:CanvasSpec){
 const key=canvasKey(course,thread,item,canvas.id)
 const prior=canvas.previous?canvasKey(course,thread,canvas.previous,canvas.id):''
 const state=()=>key?readDraft(key)??(prior?readDraft(prior):null):null
 const ref=():CanvasRef=>({threadId:thread||undefined,itemId:item,id:canvas.id,state:state()})
 return {key,prior,ref}
}
export function saveState(key:string,state:unknown,origin:string){
 if(!key||!state||typeof state!=='object'||Array.isArray(state))return false
 try{if(JSON.stringify(state).length>8192)return false}catch{return false}
 const ok=writeDraft(key,state)
 window.dispatchEvent(new CustomEvent('study:viz-state',{detail:{key,state,origin}}))
 return ok
}
