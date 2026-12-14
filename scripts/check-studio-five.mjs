import assert from 'node:assert/strict'
import {Writable,Readable} from 'node:stream'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import {LearningStore} from '../server/learning.mjs'
import {directory,syncHistory,timeline,annotate,recall} from '../server/timeline.mjs'
import {historyPage} from '../server/thread-history.mjs'
import {visualPages} from '../shared/visual-pages.mjs'
import {pack,download,preview,restore,cancel} from '../server/backup.mjs'

const root=await fs.mkdtemp(path.join(os.tmpdir(),'study-round-five-'))
const store=new LearningStore({root})
const a={id:'general',name:'演示课'},b={id:'second',name:'另一门课',archivedAt:'2026-01-01'}
async function archive(list){
 const {token}=await pack(store,list)
 const parts=[]
 const res=new Writable({write(data,_,cb){parts.push(data);cb()}})
 res.writeHead=()=>{}
 await download(res,token)
 return Buffer.concat(parts)
}
try{
 const legacy={turns:[{messages:[{id:'q',role:'user',text:'question',favorite:true},{id:'a',role:'assistant',text:'answer',favorite:true}]}]}
 const page=()=>historyPage(legacy,{}).messages
 assert.deepEqual(directory(legacy).favorites.map(m=>m.id),['a'])
 assert.equal(page()[0].turnEnd,false)
 legacy.turns[0].messages[1].favorite=false
 assert.equal(page()[1].favorite,true)
 annotate(legacy,{id:'a',favorite:false})
 assert.equal(directory(legacy).favorites.length,0)
 annotate(legacy,{id:'q',favorite:true})
 assert.deepEqual(page().map(m=>m.favorite),[false,true])
 assert.deepEqual(visualPages('3, 5–6，6、1',8),[3,5,6,1])
 for(const v of ['1-7','4,3,2,1,8,7,6','999','0','2-1','-1','','1.2',null])assert.throws(()=>visualPages(v,8))
 const base=await store.initCourse(a)
 await store.initCourse(b)
 await fs.writeFile(base+'/note.md','Specific citation')
 const src=await store.sourceForPath(a,'note.md')
 const set={threadId:'abc',itemId:'answer',spec:{items:[{type:'true_false',prompt:'first',answer:true}]}}
 const {items:[question]}=await store.registerSet(a,set)
 await store.submitAttempt(a,{questionId:question.id,answer:false})
 const row={id:'abc',courseId:a.id,readerContexts:{first:{sourceId:src.id,name:'note.md'}}}
 const turns=[{id:'first',status:'completed',items:[
  {type:'userMessage',id:'user',text:'学习引用'},
  {type:'agentMessage',id:'private',phase:'commentary',text:'hidden-operational-text'},
  {type:'agentMessage',id:'answer',phase:'final_answer',text:'[Specific citation](study-source:'+src.id+')'}
 ]}]
 const readEvidence=new Map([['note',{sourceId:src.id,text:'Specific citation',relativePath:'note.md',hash:'hash'}]])
 await syncHistory(store,a,row,turns,{readEvidence})
 await Promise.all([timeline(store,a,d=>annotate(d,{id:'user',title:'复习目录'})),timeline(store,a,d=>annotate(d,{id:'answer',favorite:true}))])
 const history=await syncHistory(store,a,row,turns)
 assert.equal(history.turns.length,1)
 assert(!JSON.stringify(history).includes('hidden-operational-text'))
 assert.equal(history.turns[0].messages[1].evidence[0].quote,'Specific citation')
 assert.equal(directory(history).topics[0].title,'复习目录')
 assert.equal(directory(history).favorites[0].id,'answer')
 assert.equal(recall(history,'继续','answer','other').parent.id,'answer')
 assert.equal(historyPage(history,row,new URLSearchParams({sourceId:src.id})).matches.length,2)
 const branch={id:'second',status:'completed',items:[{type:'userMessage',id:'u2',text:'为什么？'},{type:'agentMessage',id:'a2',phase:'final_answer',text:'[Invented text](study-source:'+src.id+')'}]}
 const next=await syncHistory(store,a,row,[branch],{branch:{id:'answer',title:'citation'},readEvidence})
 assert.equal(next.turns[1].messages[1].evidence[0].quote,undefined)
 assert.equal(directory(next).topics.length,1)
 await fs.writeFile(base+'/auth.json','do not export')
 await fs.symlink(base+'/auth.json',base+'/linked.md')
 await fs.mkdir(base+'/.study-studio/page-cache')
 await fs.writeFile(base+'/.study-studio/page-cache/one','never')
 const annotation='/.study-studio/pdf-annotations/'+src.id+'/2'
 await fs.mkdir(base+annotation,{recursive:true})
 await fs.writeFile(base+annotation+'/ann.json',JSON.stringify({courseId:a.id,sourceId:src.id}))
 const single=await archive([a])
 const temp=await preview(store,Readable.from([single]))
 assert.equal(temp.rows.length,1)
 await cancel(temp.token)
 await assert.rejects(restore(store,temp.token,()=>{}))
 const data=await archive([a,b])
 const {rows,token}=await preview(store,Readable.from([data]))
 assert.equal(rows.length,2)
 assert.equal(rows[0].turns,2)
 assert.equal(rows[0].attempts,1)
 const list=[a,b]
 const {courses:[copy,other]}=await restore(store,token,fn=>fn(list))
 assert(other.archivedAt)
 assert.notEqual(copy.name,a.name)
 assert.notEqual(copy.id,a.id)
 assert.equal((await store.sourceForPath(copy,'note.md')).id,src.id)
 assert.equal((await store.registerSet(copy,set)).items[0].id,question.id)
 assert.equal((await store.listItems(copy)).length,1)
 assert.equal((await store.learning(copy)).attempts.length,1)
 assert.equal(directory(await timeline(store,copy)).favorites[0].id,'answer')
 const dest=store.coursePath(copy)
 for(const name of ['auth.json','linked.md','.study-studio/page-cache'])await assert.rejects(fs.lstat(dest+'/'+name),{code:'ENOENT'})
 assert.equal(JSON.parse(await fs.readFile(dest+annotation+'/ann.json')).courseId,copy.id)
 assert.equal(await fs.readFile(base+'/note.md','utf8'),'Specific citation')
 const tampered=execFileSync('/usr/bin/python3',['-I','-B','-c',[
  'import io,sys,zipfile','src=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))','out=io.BytesIO()',
  'with zipfile.ZipFile(out,"w") as z:',
  ' for key in src.namelist(): z.writestr(key,b"Specific citatioN" if key.endswith("note.md") else src.read(key))',
  'sys.stdout.buffer.write(out.getvalue())'].join('\n')],{input:data})
 await assert.rejects(preview(store,Readable.from([tampered])))
 const rollback=await preview(store,Readable.from([data]))
 await assert.rejects(restore(store,rollback.token,async fn=>{await fn([...list]);throw Error('catalog failure')}))
 assert.deepEqual((await fs.readdir(root)).sort(),list.map(c=>c.name).sort())
 console.log('Passed portable timeline, verified quotes, branches, visual ranges, single/all backups, remapped records, corruption rejection and rollback.')
}finally{await fs.rm(root,{recursive:true,force:true})}
