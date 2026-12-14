import {useRef,useState} from 'react'
import {useI18n} from './i18n'
import {formatBytes,type ManagedCourse} from './settings-types'
type Preview={token:string,rows:{id:string,name:string,size:number,turns:number,attempts:number}[]}
export function CourseBackup({courses,current,busy,onChanged}:{courses:ManagedCourse[],current:string,busy:boolean,onChanged:()=>void}){
 const zh=useI18n().locale==='zh-CN'
 const [pending,setPending]=useState(false),[preview,setPreview]=useState<Preview|null>(null),[message,setMessage]=useState(''),[id,setId]=useState(current)
 const input=useRef<HTMLInputElement>(null)
 async function run(action:string,body:object){
  if(pending)return
  setPending(true);setMessage('')
  try{
   const res=await fetch('/api/backup/'+action,{method:'POST',body:body instanceof File?body:JSON.stringify(body)})
   const data=await res.json()
   if(!res.ok)throw Error(data.error)
   if(action==='export'){
    const link=document.createElement('a')
    link.href='/api/backup/download?token='+encodeURIComponent(data.token)
    link.download='StudyStudio.studycourse'
    document.body.append(link);link.click();link.remove()
    setMessage((zh?'备份包已生成 · ':'Backup prepared · ')+formatBytes(data.size))
   }else if(action==='preview')setPreview(data)
   else if(data.courses){onChanged();setMessage((zh?'已导入 ':'Imported ')+data.courses.map((c:ManagedCourse)=>c.name).join(' · '))}
  }catch(e:any){setMessage(e.message)}
  finally{if(action==='import')setPreview(null);setPending(false)}
 }
 return <details className="course-backup">
  <summary>{zh?'课程备份与迁移':'Backup & migration'}</summary>
  <div className="analytic-actions">
   <select value={id} onChange={e=>setId(e.target.value)}>
    <option value="all">{zh?'全部课程（含归档）':'All courses including archived'}</option>
    {courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
   </select>
   <button className="settings-btn-ghost" disabled={pending||busy} onClick={()=>run('export',{id})}>{zh?'导出备份':'Export'}</button>
   <button className="settings-btn-ghost" disabled={pending||busy||!!preview} onClick={()=>input.current?.click()}>{zh?'导入备份':'Import'}</button>
   <input type="file" hidden accept=".studycourse" ref={input} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run('preview',file)}}/>
  </div>
  {preview&&<>
   {preview.rows.map(r=><p key={r.id}>{r.name} · {formatBytes(r.size)} · {r.turns} {zh?'轮对话':'turns'} · {r.attempts} {zh?'次作答':'attempts'}</p>)}
   <p>{zh?'校验通过。将导入为新课程，请只导入可信备份。':'Verified. Only import trusted backups. Creates new courses.'}</p>
   <button className="settings-btn-accent" disabled={busy||pending} onClick={()=>run('import',{token:preview.token,confirm:true})}>{zh?'确认导入':'Confirm import'}</button>
   <button className="settings-btn-ghost" disabled={pending} onClick={()=>run('import',{token:preview.token,confirm:false})}>{zh?'取消':'Cancel'}</button>
  </>}
  <div role="status">{pending?(zh?'处理中…':'Working…'):message}</div>
 </details>
}
