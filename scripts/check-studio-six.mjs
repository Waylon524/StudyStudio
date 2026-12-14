import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {LearningStore} from '../server/learning.mjs'
import {timeline} from '../server/timeline.mjs'
import {checkedRender,canvasHistory} from '../server/visual-render.mjs'
import {visualPolicy} from '../server/visual-policy.mjs'
import {restoreTurnMessages} from '../shared/inline-render.mjs'

assert.match(visualPolicy(' @可视化 斜率','simple'),/Explicit/)
assert.match(visualPolicy('对比','auto'),/format: comparison/)
assert.match(visualPolicy('hello','simple'),/plain text/)
assert.match(visualPolicy('m','rich'),/interactive demonstration/)

const spec=(...blocks)=>({id:'demo',blocks})
const base={type:'canvas',id:'plot',title:'曲线',html:'<div>first</div>'}
const canvas=html=>checkedRender(spec({...base,html})).canvases[0]
assert.equal(canvas('```html\n<b>demo</b>\n```').html,'<b>demo</b>')
assert.match(canvas('<script>document.getElementById("x").value=2</script><input id="x">').html,/^<input/)
assert.throws(()=>canvas('<script>let x=;</script>'))
assert.throws(()=>canvas('<script src="https://example.com/example.js"></script>'))
assert.throws(()=>canvas('<script>1'))
assert.equal(canvas('<script>throw Error("must not execute")</script>').title,'曲线')
const messages=restoreTurnMessages({turns:[{status:'completed',items:[{type:'dynamicToolCall',status:'failed',tool:'study_render',arguments:{spec:spec(base)}}]}]})
assert(!messages.some(m=>m.renders?.length))
const item={title:'A',text:'Compare'}
for(const type of ['comparison','diagram','timeline','interactive_steps','explorer','form']){
 const {spec:s}=checkedRender(spec({type,items:[item]}))
 assert.equal(s.blocks[0].type,type)
 assert.throws(()=>checkedRender(spec({type,items:[{}]})))
}
const sourceId='b'.repeat(24)
const figure={type:'annotated_figure',page:2,sourceId,items:[{...item,x:.1,y:.6}]}
const active={readEvidence:new Map([[sourceId+':2',{imageAvailable:true,hash:'verified'}]])}
assert.equal(checkedRender(spec(figure),active).spec.blocks[0].hash,'verified')
assert.throws(()=>checkedRender(spec(figure),{}))
assert.throws(()=>checkedRender(spec({...figure,page:3}),active))
assert.throws(()=>checkedRender(spec({...figure,items:[{...item,x:1.3,y:0}]}),active))
const js=await fs.readFile(new URL('../src/viz-library.js',import.meta.url),'utf8')
const {labControls,labFormula}=vm.runInNewContext(js+';({labControls,labFormula})')
for(const kind of ['kinetics','wave','normal','quadratic','surface','network','stereo','genetics','titration','linear']){
 const lab=checkedRender(spec({...base,type:'parameter_lab',kind}))
 assert.match(lab.canvases[0].html,new RegExp('data-study-lab="'+kind+'"'))
 const controls=labControls(kind)
 if(!controls.length)continue
 for(const index of [1,2,3]){
  const {fn,domain:[lo,hi]}=labFormula(kind,controls.map(c=>c[index]))
  for(const x of [lo,(lo+hi)/2,hi])assert(Number.isFinite(fn(x)))
 }
}
assert.equal(labFormula('kinetics',[8,120]).fn(8),60)
assert.equal(labFormula('genetics',[.5]).fn(.5),.5)
assert.equal(labFormula('titration',[4.76]).fn(0),4.76)
assert(Math.abs(labFormula('normal',[0,1]).fn(0)-.39894228)<1e-7)
const root=await fs.mkdtemp(path.join(os.tmpdir(),'study-six-'))
try{
 const store=new LearningStore({root}),course={id:'general',name:'Test'}
 await store.initCourse(course)
 const note={title:'图形',content:'<html>lab</html>'}
 const first=await store.saveUserNote(course,note,{interactive:true})
 const other=await store.saveUserNote(course,note,{interactive:true})
 assert.equal(first.name,'图形.html')
 assert.notEqual(first.sourceId,other.sourceId)
 await assert.rejects(store.writeWorkspaceFile(course,{path:first.relativePath,content:'test',overwrite:true}))
 const question={id:'q',type:'true_false',prompt:'Does y always increase?',answer:false,explanation:'Consider x < 0.'}
 const {questionSpec}=checkedRender(spec({type:'prediction',question}))
 const {items:[q]}=await store.registerSet(course,{threadId:'t',itemId:'i',spec:questionSpec})
 assert.equal((await store.learning(course)).attempts.length,0)
 await store.submitAttempt(course,{questionId:q.id,answer:false})
 const data=await store.learning(course)
 assert(data.items[0].tags.includes('prediction'))
 assert.equal(data.attempts.length,1)
 assert.equal(data.attempts[0].grade.correct,true)
 const ref={threadId:'t',itemId:'origin',id:'plot'}
 const second=checkedRender(spec({...base,html:'<p>Second</p>'}),{canvasBase:{...ref,canvas:base}}).spec
 assert.equal(second.blocks[0].previous,'origin')
 await timeline(store,course,d=>{
  d.turns=['origin','unrelated','revision'].map((itemId,i)=>({id:String(i),threadId:'t',messages:[{renders:[{itemId,spec:i===2?second:spec(base)}]}]}))
  return true
 })
 assert.deepEqual((await canvasHistory(store,course,ref)).map(v=>v.itemId),['origin','revision'])
 assert.equal((await canvasHistory(store,course,{...ref,threadId:'other'})).length,0)
}finally{await fs.rm(root,{recursive:true,force:true})}
console.log('Study Studio 6: visual policy, structured blocks, script checks, PDF evidence, lab calculations, prediction grading, version isolation passed.')
