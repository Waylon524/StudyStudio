import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {Check,ChevronDown,ChevronLeft,ChevronRight,CopyPlus,Pin,RotateCcw,X} from 'lucide-react'
import type {Reading} from './main'
import {useI18n} from './i18n'
import {readDraft,writeDraft} from './drafts'
import './reading-workspace.css'

type Tab={id:string,doc:Reading,pinned:boolean}
type Stop={id:string,page?:number}
type Session={tabs:Tab[],active:string,closed:Tab[],recent:string[],back:Stop[],next:Stop[]}
const blank=():Session=>({tabs:[],active:'',closed:[],recent:[],back:[],next:[]})
const key=(id:string)=>'study-studio:tabs:'+id
const identity=(d:Reading)=>'source' in d?d.source.id:d.kind==='canvas'?d.canvas.id+':'+d.itemId:JSON.stringify(d)
const current=(s:Session)=>s.tabs.find(t=>t.id===s.active)
function location(s:Session):Stop[]{
 const d=current(s)?.doc
 return d?[{id:s.active,page:d.kind==='pdf'?d.page:d.kind==='epub'?d.section:undefined}]:[]
}
export function useReadingTabs(show:(doc:Reading|null)=>void,failed:()=>void){
 const ref=useRef(blank()),owner=useRef('')
 const [state,render]=useState(ref.current)
 function commit(s:Session,activate=true){
  const old=ref.current
  if(activate){
   const ids=new Set(s.tabs.map(t=>t.id))
   s.recent=[s.active,...s.recent.filter(id=>id!==s.active&&ids.has(id))].filter(Boolean)
   s.back=s.back.filter(x=>ids.has(x.id)).slice(-80);s.next=s.next.filter(x=>ids.has(x.id)).slice(-80)
  }
  ref.current=s;render(s)
  if(owner.current&&!writeDraft(key(owner.current),s))failed()
  if(activate&&(old.active!==s.active||current(old)?.doc!==current(s)?.doc||!s.active))show(current(s)?.doc||null)
 }
 function select(id:string,doc?:Reading,base=ref.current){
  if(!base.tabs.some(t=>t.id===id))return
  const tabs=doc?base.tabs.map(t=>t.id===id?{...t,doc}:t):base.tabs
  const target={...base,tabs,active:id}
  if(JSON.stringify(location(target))!==JSON.stringify(location(base))){target.back=base.back.concat(location(base));target.next=[]}
  commit(target)
  if(base.active===id&&!doc)show(current(target)!.doc)
 }
 function open(doc:Reading,duplicate=false,position=false){
  const s=ref.current
  const old=!duplicate&&s.recent.map(id=>s.tabs.find(t=>t.id===id)).find(t=>t&&identity(t.doc)===identity(doc))
  if(old){select(old.id,position?doc:undefined);return}
  const tab={id:crypto.randomUUID(),doc,pinned:false}
  select(tab.id,undefined,{...s,tabs:[...s.tabs,tab]})
 }
 function remove(test:(t:Tab)=>boolean,discard=false){
  const s=ref.current,tabs=s.tabs.filter(t=>!test(t))
  const active=s.recent.find(id=>tabs.some(t=>t.id===id))||''
  const closed=discard?s.closed.filter(t=>!test(t)):[...s.tabs.filter(test),...s.closed].slice(0,8)
  commit({...s,tabs,active,closed})
 }
 function go(dir:'back'|'next'){
  const s=ref.current,stop=s[dir].at(-1),reverse=dir==='back'?'next':'back'
  if(!stop)return
  const tabs=s.tabs.map(t=>t.id!==stop.id||!stop.page?t:t.doc.kind==='pdf'?{...t,doc:{...t.doc,page:stop.page}}:t.doc.kind==='epub'?{...t,doc:{...t.doc,section:stop.page}}:t)
  commit({...s,tabs,active:stop.id,[dir]:s[dir].slice(0,-1),[reverse]:s[reverse].concat(location(s))})
 }
 function reorder(id:string,target?:string){
  const s=ref.current,tab=s.tabs.find(t=>t.id===id)
  if(!tab||id===target)return
  const tabs=s.tabs.filter(t=>t.id!==id)
  if(target)tabs.splice(tabs.findIndex(t=>t.id===target),0,tab)
  else tabs.push({...tab,pinned:!tab.pinned})
  tabs.sort((a,b)=>Number(b.pinned)-Number(a.pinned))
  commit({...s,tabs},false)
 }
 return {...state,open,select,go,reorder,
  close:(id=ref.current.active)=>remove(t=>t.id===id),
  deleted:(ids:string[])=>remove(t=>'source' in t.doc&&ids.includes(t.doc.source.id),true),
  renamed:(id:string,name:string,relativePath:string)=>{
   const s=ref.current,rename=(t:Tab)=>'source' in t.doc&&t.doc.source.id===id?{...t,doc:{...t.doc,source:{...t.doc.source,name,relativePath}}}:t
   commit({...s,tabs:s.tabs.map(rename),closed:s.closed.map(rename)},false)
  },
  update:(doc:Reading|null)=>{const s=ref.current;if(doc)commit({...s,tabs:s.tabs.map(t=>t.id===s.active?{...t,doc}:t)},false);else remove(t=>t.id===s.active)},
  reset:()=>{owner.current='';ref.current=blank();render(ref.current)},
  restore:(course:string)=>{
   owner.current=course
   const saved=readDraft<Session>(key(course))
   if(!saved||!Array.isArray(saved.tabs)||!Array.isArray(saved.recent))return false
   commit(saved);return true
  },
  reopen:()=>{const s=ref.current,[tab,...closed]=s.closed;if(tab)select(tab.id,undefined,{...s,tabs:[...s.tabs,tab].sort((a,b)=>+b.pinned-+a.pinned),closed})}
 }
}
type Tabs=ReturnType<typeof useReadingTabs>
export function ReadingTabs({tabs,children}:{tabs:Tabs;children?:ReactNode}){
 const zh=useI18n().locale==='zh-CN'
 const active=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDetailsElement>(null)
 const list=useRef<HTMLDivElement>(null)
 const tab=current(tabs),doc=tab?.doc
 const title=(d:Reading)=>'source' in d?d.source.name:d.kind==='canvas'?d.canvas.title:d.kind==='practice'?d.unit||(zh?'练习':'Practice'):(zh?'学习分析':'Analytics')
 const pin=tab?.pinned?(zh?'取消固定':'Unpin'):(zh?'固定标签':'Pin tab')
 const close=zh?'关闭标签':'Close tab'
 useLayoutEffect(()=>{
  const strip=list.current
  if(!strip)return
  const reveal=()=>active.current?.scrollIntoView({block:'nearest',inline:'nearest'})
  reveal()
  const observer=new ResizeObserver(reveal)
  observer.observe(strip)
  return()=>observer.disconnect()
 },[tabs.active,tabs.tabs])
 useEffect(()=>{
  function dismiss(e:PointerEvent){
   if(menu.current?.open&&!menu.current.contains(e.target as Node))menu.current.open=false
  }
  function escape(e:KeyboardEvent){
   if(e.key==='Escape'&&menu.current?.open){e.stopPropagation();menu.current.open=false;menu.current.querySelector('summary')?.focus()}
  }
  document.addEventListener('pointerdown',dismiss)
  document.addEventListener('keydown',escape,true)
  return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape,true)}
 },[])
 return <div className="workspace-strip">
  <details ref={menu} className="tab-switcher">
   <summary title={zh?'标签与导航':'Tabs & navigation'} aria-label={zh?'标签与导航':'Tabs & navigation'}><ChevronDown size={15}/></summary>
   <div className="tab-menu" onClick={e=>{if((e.target as Element).closest('button')&&menu.current)menu.current.open=false}}>
    <div className="tab-destinations">{tabs.tabs.map(({id,doc:d})=><button key={id} aria-current={id===tabs.active} onClick={()=>tabs.select(id)}>
     <Check style={{visibility:id===tabs.active?'visible':'hidden'}}/><span>{title(d)}</span>{d.kind==='pdf'&&<small>{d.page}</small>}
    </button>)}</div>
    <button disabled={!tabs.back.length} onClick={()=>tabs.go('back')}><ChevronLeft/>{zh?'后退':'Back'}</button>
    <button disabled={!tabs.next.length} onClick={()=>tabs.go('next')}><ChevronRight/>{zh?'前进':'Forward'}</button>
    {doc?.kind==='pdf'&&<button onClick={()=>tabs.open(doc,true)}><CopyPlus/>{zh?'复制阅读标签':'Duplicate tab'}</button>}
    <button onClick={()=>tabs.reorder(tabs.active)}><Pin/>{pin}</button>
    <button disabled={!tabs.closed.length} onClick={tabs.reopen}><RotateCcw/>{zh?'重新打开关闭的标签':'Reopen closed tab'}</button>
    <button onClick={()=>tabs.close()}><X/>{close}</button>
   </div>
  </details>
  <div className="workspace-list" ref={list} role="tablist" onWheel={e=>{
   if(Math.abs(e.deltaY)>Math.abs(e.deltaX))e.currentTarget.scrollLeft+=e.deltaY
  }}>{tabs.tabs.map(({id,doc:d,pinned})=>{
   const selected=tabs.active===id
   return <div key={id} className={'workspace-tab'+(selected?' active':'')} draggable onDragStart={e=>e.dataTransfer.setData('application/study-tab',id)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();tabs.reorder(e.dataTransfer.getData('application/study-tab'),id)}}>
    <button ref={selected?active:null} role="tab" aria-selected={selected} title={title(d)} onClick={()=>{if(!selected)tabs.select(id)}}><span>{title(d)}</span>{d.kind==='pdf'&&!selected&&<small>{d.page}</small>}</button>
    <button title={pinned?(zh?'取消固定':'Unpin'):close} onClick={()=>pinned?tabs.reorder(id):tabs.close(id)}>{pinned?<Pin/>:<X/>}</button>
   </div>
  })}</div>
  {children}
 </div>
}
export function ReadingStage({id,children,quote}:{id:string,children:ReactNode,quote?:string}){
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  if(!quote||!CSS.highlights)return
  const root=ref.current!
  const highlight=()=>{
   const stage=root.querySelector('.doc-reader-md-stage')
   if(!stage)return
   const it=document.createTreeWalker(stage,NodeFilter.SHOW_TEXT),nodes:Node[]=[]
   let text=''
   while(it.nextNode()){nodes.push(it.currentNode);text+=it.currentNode.textContent}
   const start=text.indexOf(quote)
   if(start<0)return
   const range=new Range()
   let pos=0
   for(const node of nodes){
    const end=pos+(node.textContent?.length||0)
    if(pos<=start&&start<end)range.setStart(node,start-pos)
    if(start+quote.length<=end){range.setEnd(node,start+quote.length-pos);break}
    pos=end
   }
   CSS.highlights.set('studio-quote',new Highlight(range))
   range.startContainer.parentElement?.scrollIntoView({block:'center'});observer.disconnect()
  }
  const observer=new MutationObserver(highlight);observer.observe(root,{childList:true,subtree:true});highlight()
  return()=>{CSS.highlights.delete('studio-quote');observer.disconnect()}
 },[quote])
 const key='study-studio:scroll:'+id
 useLayoutEffect(()=>{
  const root=ref.current!,saved=readDraft<{name:string,top:number,left:number}>(key)
  if(!saved)return
  const restore=()=>{
   const node=Array.from(root.querySelectorAll<HTMLElement>('*')).find(el=>el.className===saved.name)
   if(node&&node.scrollHeight-node.clientHeight>=saved.top){node.scrollTo(saved.left,saved.top);observer.disconnect()}
  }
  const observer=new MutationObserver(restore)
  observer.observe(root,{childList:true,subtree:true});restore()
  const timer=setTimeout(()=>observer.disconnect(),4000)
  return()=>{clearTimeout(timer);observer.disconnect()}
 },[key])
 return <div className="workspace-stage" ref={ref} role="tabpanel" onScrollCapture={e=>{
  const el=e.target
  if(el instanceof HTMLElement&&el.matches('.doc-reader-stage,textarea,.practice-deck-stage,.doc-reader-media-image-stage,.analytics-panel,.doc-reader-table-wrap'))writeDraft(key,{name:el.className,top:el.scrollTop,left:el.scrollLeft})
 }}>{children}</div>
}
