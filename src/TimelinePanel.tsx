import {useState} from 'react'
import {Pencil,Star} from 'lucide-react'
import {useI18n} from './i18n'
type Entry={id:string,title:string,at?:number,page:number,name?:string,count?:number}
export type Directory={topics:Entry[],favorites:Entry[]}
export function TimelinePanel({data,jump,change}:{data:Directory,jump:(page:number,id:string)=>void,change:(patch:{id:string,title?:string,favorite?:boolean})=>void}){
 const {locale}=useI18n(),zh=locale==='zh-CN'
 const [favorites,set]=useState(false),[edit,setEdit]=useState(''),[value,setValue]=useState(''),[filter,setFilter]=useState('')
 const list=(favorites?data.favorites:data.topics).filter(row=>(row.title+' '+(row.name||'')).toLowerCase().includes(filter.toLowerCase()))
 return <section className="timeline-menu study-inline-tools">
  <div><button aria-pressed={!favorites} onClick={()=>set(false)}>{zh?'主题目录':'Topics'}</button>
   <button aria-pressed={favorites} onClick={()=>set(true)}>{zh?'我的收藏':'Favorites'} · {data.favorites.length}</button>
   <input type="search" value={filter} placeholder={zh?'筛选':'Filter'} onChange={e=>setFilter(e.target.value)}/></div>
  {!list.length&&<p>{zh?'暂无记录':'No entries'}</p>}
  {list.map(row=>edit===row.id?<form key={row.id} onSubmit={e=>{e.preventDefault();change({id:edit,title:value});setEdit('')}}>
   <input value={value} onChange={e=>setValue(e.target.value)} maxLength={100} autoFocus/>
   <button>{zh?'保存':'Save'}</button><button type="button" onClick={()=>setEdit('')}>{zh?'取消':'Cancel'}</button>
  </form>:<div key={row.id}>
   <button onClick={()=>jump(row.page,row.id)}><strong>{row.title}</strong>
    <small>{[row.at&&new Date(row.at).toLocaleDateString(locale),row.name,row.count&&(zh?row.count+' 轮':row.count+' turns')].filter(Boolean).join(' · ')}</small>
   </button>
   {favorites?<button title={zh?'取消收藏':'Unstar'} onClick={()=>change({id:row.id,favorite:false})}><Star size={14} fill="currentColor"/></button>:<button title={zh?'编辑标题':'Edit title'} onClick={()=>{setEdit(row.id);setValue(row.title)}}><Pencil size={14}/></button>}
  </div>)}
 </section>
}
