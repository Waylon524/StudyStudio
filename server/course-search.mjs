import { Worker } from 'node:worker_threads';

export class CourseSearch {
  constructor({ store }) {
    this.store=store;
    this.jobs=new Map();
    this.timers=new Map();
  }

  schedule(course){
    clearTimeout(this.timers.get(course.id));
    const timer=setTimeout(()=>{
      this.timers.delete(course.id);
      this.run(course,null).catch(()=>{}); // Foreground searches retry and surface errors.
    },1500);
    this.timers.set(course.id,timer.unref());
  }

  async search(course,query,{limit=30}={}){
    const q=String(query||'').trim();
    if(!q)return {query:'',results:[],indexedFiles:0};
    if(q.length>200||q.includes('\0'))throw Object.assign(Error('搜索关键词无效。'),{status:400});
    return this.run(course,{query:q,limit:Math.max(1,Math.min(80,Number(limit)||30))});
  }

  // Concurrent queries share the scan and extraction, never an unfinished index.
  run(course,request){
    const key=JSON.stringify([course.id,this.store.coursePath(course)]);
    return new Promise((resolve,reject)=>{
      const job=this.jobs.get(key);
      if(job){(job.next||job.waiting).push({request,resolve,reject});return}
      const current={waiting:[{request,resolve,reject}]};
      this.jobs.set(key,current);
      void this.process(course,current).catch(error=>{
        for(const item of current.waiting)item.reject(error);
      }).finally(()=>{
        this.jobs.delete(key);
        for(const item of current.next||[])this.run(course,item.request).then(item.resolve,item.reject);
      });
    });
  }

  async process(course,job){
    const sources=await this.store.listSources(course);
    const dbPath=await this.store.safePath(course,'.study-studio/fulltext-v2.sqlite');
    for(const suffix of ['-journal','-wal','-shm'])await this.store.safePath(course,'.study-studio/fulltext-v2.sqlite'+suffix);
    const worker=new Worker(new URL('./search-worker.mjs',import.meta.url),{
      workerData:{root:this.store.root,course,sources,dbPath},execArgv:[]
    });
    await new Promise((resolve,reject)=>{
      let answered=false;
      worker.once('error',reject);
      worker.once('exit',code=>{if(code||!answered)reject(Error('检索进程意外退出。'));else resolve()});
      worker.on('message',value=>{
        if(value.ready){
          worker.postMessage(job.waiting.map(item=>item.request));
          job.next=[];
        }else{
          answered=true;
          value.forEach((result,i)=>job.waiting[i].resolve(result));
        }
      });
    });
  }
}
