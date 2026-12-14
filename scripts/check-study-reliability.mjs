import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {LearningStore} from '../server/learning.mjs';
import {submittedAnswers} from '../server/attempt-context.mjs';
import {ImportOrganizer} from '../server/import-organizer.mjs';
import {CourseSearch} from '../server/course-search.mjs';
import {historyPage} from '../server/thread-history.mjs';
import {evaluateQuestionReview,reviewAnalytics} from '../shared/practice-review.mjs';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'study-reliability-'));
const course={id:'test',name:'Synthetic course'},store=new LearningStore({root});
try{
  const base=await store.initCourse(course);
  const {items:[q,other]}=await store.registerSet(course,{threadId:'thread',itemId:'set',spec:{items:[
    {type:'choice',prompt:'original',options:[{id:'a',text:'old A'},{id:'b',text:'B'}],answer:'a'},
    {type:'true_false',prompt:'second',answer:true}
  ]}});
  const questionId=q.id;
  const first=await store.submitAttempt(course,{questionId,answer:'a',questionVersion:1,clientId:'first'});
  const edit=await store.updateQuestion(course,{questionId,version:1,prompt:'revised',answer:'b',options:[{id:'a',text:'new A'},{id:'b',text:'B'}]});
  assert.equal(edit.item.version,2);
  assert.equal(edit.item.latestAttempt,null);
  assert.equal(evaluateQuestionReview(edit.item,[first.attempt]).mastery,'unanswered');
  assert.equal((await store.updateQuestion(course,{questionId,version:2,unit:'One'})).item.version,2);
  await assert.rejects(store.updateQuestion(course,{questionId,version:1,prompt:'stale'}),{status:409});
  await assert.rejects(store.submitAttempt(course,{questionId,answer:'a',questionVersion:1}),{status:409});
  assert.equal((await store.submitAttempt(course,{questionId,answer:'a',questionVersion:1,clientId:'first'})).attempt.id,first.attempt.id);
  assert.equal((await store.readAttemptImages(course,first.attempt.id)).question.prompt,'original');
  await store.reveal(course,questionId,{questionVersion:2,reviewId:'r1'});
  const assisted=await store.submitAttempt(course,{questionId,questionVersion:2,answer:'b',reviewId:'r1'});
  assert(assisted.attempt.revealed);
  assert(!evaluateQuestionReview(assisted.item).isDue);
  const fresh=await store.submitAttempt(course,{questionId,questionVersion:2,answer:'b',reviewId:'r2'});
  assert(!fresh.attempt.revealed);
  const analytics=reviewAnalytics([fresh.item]);
  assert.deepEqual(analytics.week,{total:2,assisted:1,independent:1,correct:1,pending:0,self:0});
  assert.equal(analytics.upcoming,1);
  const compact=await store.learning(course,{compact:true});
  assert(!('attempts' in compact.items[0])&&!('latestAttempt' in compact.items[0]));
  assert.equal(compact.attempts.length,3);
  const snapshot=await store.contextSnapshot(course);
  const pending=submittedAnswers(snapshot.state);
  assert.deepEqual(pending.questions.map(q=>q.prompt),['original','revised']);
  assert.equal(pending.attempts[0].selected_options[0].text,'old A');
  assert(snapshot.context.includes('original'));
  const anchor=await store.submitAttempt(course,{questionId:other.id,answer:true});
  const tail=await store.submitAttempt(course,{questionId,answer:'a'});
  await store.deleteQuestions(course,[other.id]);
  const after=submittedAnswers(await store._load(course),{afterSequence:anchor.attempt.sequence});
  assert.deepEqual(after.attempts.map(a=>a.attemptId),[tail.attempt.id]);

  const legacy={id:'legacy',name:'Old course'};
  await store.initCourse(legacy);
  await store._mutate(legacy,s=>{
    delete s.legacySequenceMax;delete s.attemptSequence;
    s.items=[{id:'x',prompt:'x'},{id:'y',prompt:'y'}];
    s.attempts=[{id:'before',questionId:'x'},{id:'anchor',questionId:'y'},{id:'after',questionId:'x'}];
  });
  await store.deleteQuestions(legacy,['y']);
  assert.deepEqual(submittedAnswers(await store._load(legacy),{afterAttemptId:'anchor'}).attempts.map(a=>a.attemptId),['after']);

  const file=path.join(base,'note.md');
  await fs.writeFile(file,'\uFEFFinitial');
  const note=await store.readFile(course,'note.md');
  await store.updateUserTextFile(course,{relativePath:'note.md',version:note.version,content:'updated'});
  assert.equal(await fs.readFile(file,'utf8'),'\uFEFFupdated');
  await assert.rejects(store.updateUserTextFile(course,{relativePath:'note.md',version:note.version,content:'stale'}),{status:409});

  const thread={turns:Array.from({length:101},(_,i)=>({id:'t'+i,status:'completed',items:[
    {id:'q'+i,type:'userMessage',text:'Ask '+i},
    {id:'secret'+i,type:'agentMessage',phase:'commentary',text:'hidden'},
    {id:'a'+i,type:'agentMessage',phase:'final_answer',text:i===1?'[read](study-source:paper#page=2)':'Answer '+i}
  ]}))};
  const row={id:'thread',courseId:'test',turnActions:{t0:'continue'},readerContexts:{t2:{sourceId:'paper',page:3}},notes:{a3:{sourceId:'note',name:'Note'}}};
  const page=params=>historyPage(thread,row,new URLSearchParams(params));
  assert.equal(page().pages,3);
  assert.equal(page().messages.length,80);
  assert.equal(page({page:2}).messages[0].id,'a0');
  assert(!JSON.stringify(page()).includes('hidden'));
  assert.equal(page({q:'Ask 2'}).matches[0].page,2);
  assert.deepEqual(page({sourceId:'paper'}).matches.map(x=>x.id),['a1','q2']);
  assert.equal(page({sourceId:'paper',position:3}).matches[0].id,'q2');
  assert.equal(page({sourceId:'note'}).matches[0].id,'a3');
  assert.equal(page({page:2}).messages.find(m=>m.id==='a3').savedNote.name,'Note');

  let busy=true,moved=false;
  const organizer=new ImportOrganizer({store,classify:async()=>({items:[]}),canMove:()=>!busy});
  const moving=organizer._backgroundChange(course,async()=>{moved=true});
  await organizer._withFileChange(course,async()=>assert(!moved));
  busy=false;await moving;assert(moved);
  const search=new CourseSearch({store});
  const deep='a/b/c/d/e/f/g';
  await fs.mkdir(path.join(base,deep),{recursive:true});
  const long=path.join(base,deep,'book.txt');
  await fs.writeFile(long,'start '.repeat(30000)+'中文词组');
  const [full,short]=await Promise.all(['中文词组','词组'].map(q=>search.search(course,q)));
  assert.equal(full.results[0].name,'book.txt');
  assert.equal(short.results.length,1);
  await fs.writeFile(long,Buffer.from([0xff,0xff]));
  const failed=await search.search(course,'中文词组');
  assert.equal(failed.results.length,0);
  assert(failed.incomplete.includes('book.txt'));
  await fs.writeFile(long,'中文词组');
  assert.equal((await search.search(course,'中文词组')).results.length,1);
  await fs.unlink(long);
  assert.equal((await search.search(course,'中文词组')).results.length,0);
  console.log('Passed: versioned submissions, deleted cursors, review isolation, learning analytics, note conflicts, paging, backlinks, deferred moves and incremental search.');
}finally{await fs.rm(root,{recursive:true,force:true})}
