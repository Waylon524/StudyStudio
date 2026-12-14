import {Script} from 'node:vm'
import {prepareTeachingSpec} from '../shared/teaching-ui.mjs'
import {timeline} from './timeline.mjs'

function* flatten(blocks){
 for(const block of blocks||[]){
  yield block
  if(block?.type==='tabs')for(const tab of block.tabs||[])yield* flatten(tab.blocks)
 }
}
export function checkedRender(spec,active){
 const prepared=prepareTeachingSpec(spec)
 for(const block of flatten(prepared.spec.blocks)){
  if(block.type==='annotated_figure'){
   const read=active?.readEvidence?.get(block.sourceId+':'+block.page)
   if(!read?.imageAvailable)throw Error('请先读取指定 PDF 页的实际图片，确认后重新标注。')
   block.hash=read.hash
  }
  if(block.type!=='canvas')continue
  const canvas=prepared.canvases.find(c=>c.id===block.id)
  let html=block.html.trim().replace(/^```(?:html)?\s*\n([\s\S]*?)\n```$/i,'$1')
  if(/<(?:iframe|object|embed)\b|<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i.test(html))
   throw Error('请使用本地 StudyViz 或内联脚本替换外部资源。')
  // Compile only. Never run generated scripts in the app server.
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  if(scripts.length!==(html.match(/<script\b/gi)||[]).length)throw Error('script 标签未闭合。')
  for(const [,attrs,body] of scripts){
   if(/type\s*=\s*["']?(?:application\/(?:ld\+)?json|text\/plain)/i.test(attrs))continue
   try{new Script(body,{filename:'canvas.js'})}
   catch(e){throw Error('请修复脚本后重新调用 study_render。'+e.message.slice(0,180))}
  }
  if(!html.replace(/<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style>/gi,'').trim())throw Error('画布为空，请补充可见内容。')
  // A single inline controller sometimes precedes the elements it references.
  // Preserve the order of multi-script/full documents and never run them here.
  if(scripts.length===1&&!scripts[0][1].trim()&&!/<(?:html|head|body)\b/i.test(html)){
   const [code,,body]=scripts[0]
   const tail=html.slice(scripts[0].index+code.length)
   if(/\bdocument\.(?:getElementById|querySelector)\(/.test(body)&&/<[a-z]/i.test(tail)&&!/(?:currentScript|document\.write)/.test(body))
    html=html.slice(0,scripts[0].index)+tail+code
  }
  canvas.html=block.html=html
  delete block.family;delete block.previous;delete canvas.family;delete canvas.previous
  const parent=active?.canvasBase
  if(parent&&parent.canvas.id===block.id){
   block.family=canvas.family=parent.canvas.family||JSON.stringify([parent.threadId,parent.itemId,parent.canvas.id])
   block.previous=canvas.previous=parent.itemId
  }
 }
 return prepared
}

// Reuse the portable history as the source of immutable revisions, including imported courses.
export async function canvasHistory(store,course,ref){
 const entries=[]
 const add=(threadId,itemId,canvas)=>{
  if(!canvas?.html||canvas.id!==ref.id)return
  const family=canvas.family||JSON.stringify([threadId,itemId,canvas.id])
  if(!entries.some(x=>x.threadId===threadId&&x.itemId===itemId))
   entries.push({threadId,itemId,canvas,family})
 }
 for(const t of (await timeline(store,course)).turns)
  for(const m of t.messages)for(const r of m.renders||[])
   for(const block of flatten(r.spec?.blocks))if(block.type==='canvas')add(t.threadId,r.itemId,block)
 const base=entries.find(x=>x.threadId===ref.threadId&&x.itemId===ref.itemId)
 if(!base)return []
 return entries.filter(x=>x.family===base.family)
}
