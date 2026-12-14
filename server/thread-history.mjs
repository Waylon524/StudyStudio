import {restoreTurnMessages} from '../shared/inline-render.mjs';
import {isContinuationMessage} from '../shared/continuation.mjs';

export const PAGE_SIZE=40;

// A turn has one action row, even for imported histories with multiple starred messages.
export function turnAnchor(messages){
  return messages.findLast(m=>m.role==='assistant')??messages.at(-1);
}

// Pages count backwards from the newest turn. Never split a tool render from its reply.
export function historyPage(thread,row,params=new URLSearchParams()){
  const turns=thread.turns||[],pages=Math.max(1,Math.ceil(turns.length/PAGE_SIZE));
  const anchor=params.get('anchor')
  const target=anchor?turns.findIndex(t=>t.messages?.some(m=>m.id===anchor||m.renders?.some(r=>r.itemId===anchor))):-1
  const page=target>=0?Math.floor((turns.length-1-target)/PAGE_SIZE):Math.max(0,Math.min(pages-1,Math.trunc(Number(params.get('page'))||0)));
  const messages=[],matches=[],q=params.get('q')?.trim().toLowerCase(),source=params.get('sourceId');
  const position=Number(params.get('position'));
  const end=turns.length-page*PAGE_SIZE;
  const searching=!!(q||source);
  for(let i=searching?0:Math.max(0,end-PAGE_SIZE);i<(searching?turns.length:end);i++){
    const turn=turns[i],context=row.readerContexts?.[turn.id];
    const visible=turn.messages??restoreTurnMessages({turns:[turn],attachments:row.attachments,studyRenders:row.studyRenders,turnActions:row.turnActions},{isContinuationMessage});
    const anchor=turnAnchor(visible);
    const favorite=visible.some(m=>m.favorite);
    for(const m of visible){
      if(!turn.messages&&context&&m.role==='user')m.reader=context;
      if(!turn.messages&&m.role==='assistant'&&Object.hasOwn(row.notes||{},m.id))m.savedNote=row.notes[m.id];
      if(!searching){
        messages.push(m===anchor?{...m,favorite,turnEnd:true}:{...m,favorite:false,turnEnd:false});
        continue;
      }
      const text=[m.text,...(m.attachments||[]).map(a=>a.name),m.reader?.name,...(m.evidence||[]).map(e=>e.quote||e.name),...(m.renders||[]).map(r=>r.spec?.title)].filter(Boolean).join(' ');
      if(q&&!text.toLowerCase().includes(q))continue;
      if(source){
        const match=(id,loc)=>id===source&&(!position||Number(loc)===position);
        if(!m.evidence?.some(e=>match(e.sourceId,e.page))&&!match(m.savedNote?.sourceId)&&!match(m.reader?.sourceId,m.reader?.page||m.reader?.section)&&
           !Array.from(text.matchAll(/\]\(study-source:([\w-]+)(?:#page=(\d+))?\)/g)).some(([,id,p])=>match(id,p)))continue;
      }
      matches.push({id:m.id,page:Math.floor((turns.length-1-i)/PAGE_SIZE),...(source?{preview:text.slice(0,100)||m.reader?.name}:{} )});
    }
  }
  return {id:row.id,courseId:row.courseId,mode:row.mode,page,pages,turnCount:turns.length,...(searching?{matches}:{messages})};
}
