import fs from 'node:fs/promises'
import {createReadStream,createWriteStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import os from 'node:os'

const run=promisify(execFile)
const helper=fileURLToPath(new URL('./course_archive.py',import.meta.url))
const jobs=new Map()
const clean=dir=>fs.rm(dir,{force:true,recursive:true})
async function archive(...args){
 try{
  const {stdout}=await run('/usr/bin/python3',['-I','-B',helper,...args],{timeout:3600000,maxBuffer:2**22})
  return stdout
 }catch(error){throw Error(error.stderr?.trim().slice(-220)||'备份操作未完成。')}
}
function keep(job){
 const token=randomUUID()
 job.timer=setTimeout(()=>{jobs.delete(token);clean(job.dir).catch(()=>{})},30*60*1000)
 job.timer.unref()
 jobs.set(token,job)
 return token
}
function take(token,kind){
 const job=jobs.get(token)
 if(!job||job.kind!==kind)throw Error('备份预览已过期，请重新选择文件。')
 clearTimeout(job.timer);jobs.delete(token)
 return job
}
export async function pack(store,courses){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'study-export-'))
 try{
  const catalog=path.join(dir,'catalog.json'),file=path.join(dir,'backup.studycourse')
  const rows=[]
  for(const c of courses)rows.push({id:c.id,name:c.name,mode:c.mode,attemptSequence:c.attemptSequence,archived:!!c.archivedAt,base:await store.safePath(c)})
  await fs.writeFile(catalog,JSON.stringify(rows),{mode:0o600})
  await archive('pack',file,catalog)
  return {token:keep({kind:'export',file,dir}),size:(await fs.stat(file)).size}
 }catch(error){await clean(dir);throw error}
}
export async function download(res,token){
 const {dir,file}=take(token,'export')
 try{
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="StudyStudio-'+new Date().toISOString().slice(0,10)+'.studycourse"','Cache-Control':'no-store','Content-Length':(await fs.stat(file)).size})
  await pipeline(createReadStream(file),res)
 }finally{await clean(dir)}
}
export async function preview(store,req){
 await fs.mkdir(store.root,{recursive:true})
 const dir=await fs.mkdtemp(path.join(store.root,'.study-import-'))
 try{
  const file=path.join(dir,'upload')
  await pipeline(req,async function*(chunks){
   let size=0
   for await(const chunk of chunks){
    size+=chunk.length
    if(size>34*1024**3)throw Error('备份文件过大。')
    yield chunk
   }
  },createWriteStream(file,{flags:'wx',mode:0o600}))
  const rows=JSON.parse(await archive('unpack',file,dir))
  await fs.unlink(file)
  for(const row of rows){
   if(row.name.startsWith('.')||row.name.length>80)throw Error('课程名称无效。')
   store.coursePath(row)
  }
  return {rows,token:keep({kind:'import',dir,rows})}
 }catch(e){await clean(dir);throw e}
}
export async function cancel(token){await clean(take(token,'import').dir)}
async function rebind(base,old,course){
 const meta=path.join(base,'.study-studio')
 async function visit(dir){
  for(const entry of await fs.readdir(dir,{withFileTypes:true})){
   const file=path.join(dir,entry.name)
   if(entry.isDirectory()&&(dir!==meta||entry.name.startsWith('pdf-')))await visit(file)
   if(!entry.isFile()||!entry.name.endsWith('.json'))continue
   const value=JSON.parse(await fs.readFile(file,'utf8'),(k,v)=>{
    if(k==='courseId'&&v===old)return course.id
    if(k==='url'&&typeof v==='string')return v.replace('/api/courses/'+old+'/','/api/courses/'+course.id+'/')
    return v
   })
   if(entry.name==='state.json'){
    for(const set of value.sets)set.originCourseId??=old
    for(const canvas of value.canvases||[])canvas.originCourseId??=old
    for(const record of value.sourceIndex||[]){
     const rel=record.relativePath
     if(typeof rel!=='string'||path.isAbsolute(rel)||rel.split(/[\\/]/).some(p=>!p||p==='..'||p.startsWith('.')))throw Error('资料路径无效。')
     const stat=await fs.lstat(path.join(base,rel)).catch(()=>null)
     record.identity=stat?.isFile()?stat.dev+':'+stat.ino:'missing:'+record.id
    }
   }
   if(entry.name==='timeline.json')for(const t of value.turns)for(const m of t.messages){
    for(const a of m.attachments||[])a.url='/api/courses/'+course.id+'/attachments/'+encodeURIComponent(a.id)
   }
   await fs.writeFile(file,JSON.stringify(value),{mode:0o600})
  }
 }
 await visit(meta)
}
export async function restore(store,token,updateCourses){
 const {dir,rows}=take(token,'import'),made=[],added=[]
 try{
  await updateCourses(async next=>{
   for(const [i,row] of rows.entries()){
    const course={id:randomUUID(),name:row.name,mode:row.mode==='review'?'review':'explain',...(row.archived?{archivedAt:new Date().toISOString()}:{})}
    const base=path.join(dir,String(i))
    await rebind(base,row.id,course)
    for(let n=0;;n++){
     const suffix=n?' (导入 '+n+')':''
     course.name=row.name.slice(0,80-suffix.length)+suffix
     if(next.some(c=>c.name.normalize('NFC').toLowerCase()===course.name.normalize('NFC').toLowerCase()))continue
     const dest=store.coursePath(course)
     try{await fs.mkdir(dest,{mode:0o700})}catch(error){if(error.code==='EEXIST')continue;throw error}
     made.push(dest)
     for(const entry of await fs.readdir(base))await fs.rename(path.join(base,entry),path.join(dest,entry))
     break
    }
    const state=await store._load(course)
    course.attemptSequence=Number.isSafeInteger(row.attemptSequence)?Math.max(0,Math.min(state.attemptSequence,row.attemptSequence)):0
    next.push(course);added.push(course)
   }
  })
  return {courses:added}
 }catch(e){
  for(const dest of made)await clean(dest)
  throw e
 }finally{await clean(dir)}
}
