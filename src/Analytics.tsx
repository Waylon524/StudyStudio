import {useMemo,useState,useEffect} from 'react'
import {X} from 'lucide-react'
import {evaluateQuestionReview} from '../shared/practice-review.mjs'
import {useCourseLearning} from './StudyComponents'
import {useI18n} from './i18n'
import type {StudyQuestion,StudyAttempt} from './study-types'
import {readDraft,writeDraft} from './drafts'

function day(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function offset(d:Date,n:number){const x=new Date(d);x.setDate(x.getDate()+n);return x}
function correctness(a:StudyAttempt){return a.grade?.correct??(typeof a.feedback==='object'?a.feedback?.correct:null)}
function type(a:StudyAttempt){
 if(a.grade?.status==='self_assessed')return 'self'
 if(typeof correctness(a)!=='boolean')return 'pending'
 if(a.hintUsed||a.revealed)return 'help'
 return correctness(a)?'correct':'wrong'
}
function summary(rows:StudyAttempt[]){
 const s={correct:0,wrong:0,help:0,pending:0,self:0}
 for(const a of rows)s[type(a)]++
 return s
}
function score(s:ReturnType<typeof summary>){
 const n=s.correct+s.wrong
 return n?Math.round(100*s.correct/n)+'% · '+s.correct+'/'+n:'—'
}
function feedback(a:StudyAttempt){return typeof a.feedback==='string'?a.feedback:a.feedback?.text||a.feedback?.feedback}
type Props={courseId:string;revision:number;onClose:()=>void;onPractice:(ids:string[])=>void;onAsk:(text:string,facts:object)=>void;onOriginal:(itemId:string)=>void;ready:boolean;render:(s:string)=>React.ReactNode}
export function Analytics({courseId,revision,onClose,onPractice,onAsk,onOriginal,ready,render}:Props){
 const {locale}=useI18n(),zh=locale==='zh-CN',label=(a:string,b:string)=>zh?a:b
 const {data,loading,error}=useCourseLearning(courseId,revision)
 const key='study-studio:analysis:'+courseId
 const [saved]=useState(()=>readDraft<{range:string,start:string,end:string,topic:string,term?:string}>(key))
 const now=new Date(),today=day(now)
 const [range,setRange]=useState(saved?.range||'30'),[start,setStart]=useState(saved?.start||day(offset(now,-29))),[end,setEnd]=useState(saved?.end||today),[topic,setTopic]=useState(saved?.topic||'')
 const [term,setTerm]=useState(saved?.term||'')
 useEffect(()=>{writeDraft(key,{range,start,end,topic,term})},[range,start,end,topic,term,key])
 const from=range==='all'?'':range==='term'?term:range==='custom'?start:day(offset(now,1-Number(range))),to=range==='custom'?end:today
 const empty=label('未分类','Other')
 const groups=useMemo(()=>{
  const map=new Map<string,StudyQuestion[]>()
  for(const q of data.items){
   const k=[q.unit,q.knowledgePoint].filter(Boolean).join(' / ')||empty
   if(!map.has(k))map.set(k,[])
   map.get(k)!.push(q)
  }
  function group(name:string,items:StudyQuestion[]){
   const attempts=items.flatMap(q=>(q.attempts||[]).filter(a=>{
    const stamp=day(new Date(a.createdAt));return stamp>=from&&stamp<=to
   })).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))
   const stats=summary(attempts)
   const reviews=items.map(q=>({q,r:evaluateQuestionReview(q,[])}))
   const due=reviews.filter(x=>x.r.isDue).map(x=>x.q.id!)
   const weak=[...new Set(attempts.filter(a=>type(a)==='wrong'||type(a)==='help'||type(a)==='self'&&['hard','again'].includes(String(a.answer))).map(a=>a.questionId))]
   const seen=new Set<string>(),relapse=new Set<string>()
   for(const a of attempts){
    if(type(a)==='correct')seen.add(a.questionId)
    if(type(a)==='wrong'&&seen.has(a.questionId))relapse.add(a.questionId)
   }
   return {name,items,attempts,stats,due,weak,relapse,reviews}
  }
  return [group('',data.items),...Array.from(map,([name,items])=>group(name,items)).sort((a,b)=>b.weak.length-a.weak.length||b.due.length-a.due.length)]
 },[data,from,to,empty])
 const selected=groups.find(g=>g.name===topic)||groups[0]
 const {items,attempts,stats,due,weak,relapse,reviews}=selected
 const questions=new Map(items.map(q=>[q.id,q]))
 const predictions=attempts.filter(a=>questions.get(a.questionId)?.tags?.includes('prediction'))
 const types={self:label('自评','Self-rated'),pending:label('待评','Pending'),help:label('有提示或看过答案','Assisted'),correct:label('独立答对','Correct'),wrong:label('独立答错','Incorrect')}
 const series=new Map<string,StudyAttempt[]>()
 const monthly=range==='all'||range==='term'||range==='custom'&&Date.parse(to)-Date.parse(from)>60*86400000
 for(const a of attempts){
  const k=day(new Date(a.createdAt)).slice(0,monthly?7:10)
  if(!series.has(k))series.set(k,[])
  series.get(k)!.push(a)
 }
 const max=Math.max(1,...Array.from(series.values(),v=>v.length))
 const activity=Array.from(series)
 const [limit,setLimit]=useState(20)
 const [tags,setTags]=useState(()=>readDraft<Record<string,string>>(key+':tags')||{})
 const labels=zh?['概念混淆','推理错误','计算错误','审题疏忽','记忆遗漏']:['Concept','Reasoning','Calculation','Misread','Recall']
 function ask(drill:boolean){
  const sample=attempts.filter(a=>type(a)!=='pending').sort((a,b)=>Number(weak.includes(b.questionId))-Number(weak.includes(a.questionId))||Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,8)
  const facts={from:from||null,to,topic:selected.name||null,questions:items.length,independentCorrect:stats.correct,independentWrong:stats.wrong,assisted:stats.help,pending:stats.pending,selfRated:stats.self,dueNow:due.length,correctThenWrong:relapse.size,
   examples:sample.map(a=>({attemptId:a.id,prompt:questions.get(a.questionId)?.prompt.slice(0,320),knowledgePoint:questions.get(a.questionId)?.knowledgePoint,result:type(a),answer:String(a.answer).slice(0,180),feedback:feedback(a)?.slice(0,180),myTag:tags[a.id]}))}
  const scope=(selected.name||label('全课程','Whole course'))+' · '+(from?from+' – '+to:label('全部记录','All records'))+' · '+attempts.length+label(' 次作答',' attempts')
  onAsk(scope+'\n'+(drill?label('请针对薄弱点，用 study_render 出 3 道递进的变式题，保留知识点标签，先让我答题。','Use study_render to make three progressively harder variants for weak skills. Tag skills and wait for answers.'):label('请根据我的作答做学习诊断。引用具体题目和数据，区分观察与可能的错因，给出下一步复习安排。','Diagnose my learning. Cite examples and counts, distinguish hypotheses from observations, and suggest what to review.')),facts)
 }
 return <section className="analytics-panel">
  <header><h2>{label('学习分析','Learning analytics')}</h2><button title={label('关闭','Close')} onClick={onClose}><X size={16}/></button></header>
  <div className="analytic-filters">
   {[['7',label('近 7 天','7 days')],['30',label('近 30 天','30 days')],['term',label('本学期','Term')],['all',label('全部','All')],['custom',label('自定义','Custom')]].map(([id,title])=><button key={id} aria-pressed={range===id} onClick={()=>setRange(id)}>{title}</button>)}
   {range==='term'&&<label>{label('开学日','Term starts')} <input type="date" max={today} value={term} onChange={e=>setTerm(e.target.value)}/></label>}
   {range==='custom'&&<><input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)}/><input type="date" value={end} min={start} max={today} onChange={e=>setEnd(e.target.value)}/></>}
  </div>
  {range==='term'&&!term||!to||from>to||range==='custom'&&!start?<p>{label('请选择有效的日期范围。','Select a valid date range.')}</p>:<>
  <select value={selected.name} onChange={e=>setTopic(e.target.value)}>{groups.map(g=><option key={g.name} value={g.name}>{g.name||label('全课程','Whole course')}</option>)}</select>
  {loading&&<p>…</p>}{error&&<p role="alert">{error}</p>}
  {predictions.length>0&&<details className="prediction-summary"><summary>{label('预测练习','Predictions')} · {score(summary(predictions))}</summary>
    <button onClick={()=>onPractice([...new Set(predictions.map(a=>a.questionId))])}>{label('重新预测','Practise again')}</button></details>}
  <div className="analytic-stats">
   <section>{label('独立正确率','Independent accuracy')}<strong>{score(stats)}</strong></section>
   <section>{label('作答次数','Attempts')}<strong>{attempts.length}</strong></section>
   <section>{label('先对后错的题目','Later missed')}<strong>{relapse.size}</strong></section>
  </div>
  <p>{types.help} {stats.help} · {types.self} {stats.self} · {types.pending} {stats.pending}</p>
  {stats.correct+stats.wrong<3&&<p>{label('独立作答样本较少，暂不判断掌握程度。','Too few independent attempts to assess mastery.')}</p>}
  <div className="analytic-actions">
   <button disabled={!ready||attempts.length===stats.pending} onClick={()=>ask(false)}>{label('AI 学习诊断','AI diagnosis')}</button>
   <button disabled={!ready||!weak.length} onClick={()=>ask(true)}>{label('AI 变式练习','AI practice')}</button>
   <button disabled={!weak.length} onClick={()=>onPractice(weak)}>{label('重练薄弱题','Retry')} · {weak.length}</button>
  </div>
  {!!activity.length&&<><h3>{label('作答趋势 · 当前题目版本','Activity · current versions')}</h3>
   <div className="activity-bars">{activity.map(([k,v])=>{
    const s=summary(v)
    return <div key={k} title={k+' · '+v.length+' · '+score(s)}><div style={{height:100*v.length/max+'%'}}><i style={{height:100*s.correct/v.length+'%'}}/><b style={{height:100*s.wrong/v.length+'%'}}/></div></div>
   })}</div>
   <header><small>{activity[0][0]}</small><small>{label('绿 · 独立答对　橙 · 独立答错　灰 · 其他','Green correct · Orange incorrect · Gray other')}</small><small>{activity.at(-1)![0]}</small></header></>}
  <h3>{label('未来 7 天复习安排','Next 7 days')}</h3>
  <div className="analytic-actions">{Array.from({length:7},(_,i)=>{
   const date=day(offset(now,i)),ids=i?reviews.filter(({r})=>r.nextReviewAt&&!r.isDue&&day(new Date(r.nextReviewAt))===date).map(x=>x.q.id!):[...new Set([...due,...reviews.filter(({r})=>r.nextReviewAt&&day(new Date(r.nextReviewAt))===today).map(x=>x.q.id!)])]
   return <button disabled={!ids.length} key={date} onClick={()=>onPractice(ids)}>{i?date.slice(5):label('今日及逾期','Today & late')} · {ids.length}</button>
  })}</div>
  {!selected.name&&<><h3>{label('知识点 · 按薄弱题数排序','Skills · most missed first')}</h3>
   {groups.slice(1).map(g=><button key={g.name} className="skill-row" onClick={()=>setTopic(g.name)}><span>{g.name}</span><span>{score(g.stats)}</span><small>{label('薄弱','Retry')} {g.weak.length}</small></button>)}</>}
  <h3>{label('作答记录','Attempts')}</h3>
  {attempts.slice(-limit).reverse().map(a=>{
   const q=questions.get(a.questionId)!
   return <details key={a.id}><summary>{types[type(a)]} · {q.prompt.slice(0,60)}</summary>
    {render(q.prompt)}<p>{new Date(a.createdAt).toLocaleString(locale)} · {String(a.answer)}</p>
    {feedback(a)&&render(feedback(a)!)}
    <div className="analytic-actions">
     <button onClick={()=>onPractice([q.id!])}>{label('重做','Retry')}</button>
     {q.itemId&&<button onClick={()=>onOriginal(q.itemId!)}>{label('查看原对话','Open discussion')}</button>}
     {type(a)==='wrong'&&<select value={tags[a.id]||''} onChange={e=>{const next={...tags,[a.id]:e.target.value};setTags(next);writeDraft(key+':tags',next)}}><option value="">{label('标记错因','Tag error')}</option>{labels.map(l=><option key={l}>{l}</option>)}</select>}
    </div>
   </details>
  })}
  {limit<attempts.length&&<button onClick={()=>setLimit(limit+30)}>{label('更多','More')}</button>}
  </>}
 </section>
}
