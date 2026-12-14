import {finalAssistantItems} from './final-messages.mjs';

const COMPAT_OPERATIONS=new Set(['calculate','analyze','spreadsheet','pdf_annotate','pdf_outline','workspace_write','chem_check']);
const DIRECTIVE_RE=/^[ \t]*(`)?(:{2,3})(?:study-render|visualize)\{([^}\n]*)\}(?::{1,3})?\1[ \t]*\r?$/;
const INLINE_DIRECTIVE_RE=/:{2,3}(?:study-render|visualize)\{([^}\n]*)\}(?::{1,3})?/y;
const ATTR_RE=/(?:"([a-zA-Z][a-zA-Z0-9_-]*)"|'([a-zA-Z][a-zA-Z0-9_-]*)'|([a-zA-Z][a-zA-Z0-9_-]*))\s*[=:]\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s,"'}\n]+))/g;
const VALID_ID_RE=/^[A-Za-z0-9_.:-]{1,128}$/;
const DIRECTIVE_PREFIXES=['::study-render{',':::study-render{','::visualize{',':::visualize{'];

export function extractBlockQuestions(blocks){
  const result=[];
  if(!Array.isArray(blocks))return result;
  for(const block of blocks){
    if(!block||typeof block!=='object')continue;
    if(block.type==='question'&&block.question)result.push(block.question);
    if(Array.isArray(block.tabs)){
      for(const tab of block.tabs){
        if(Array.isArray(tab?.blocks))result.push(...extractBlockQuestions(tab.blocks));
      }
    }
  }
  return result;
}

export function normalizeRenderSpec(spec){
  if(!spec||typeof spec!=='object'||Array.isArray(spec))return {items:[]};
  if(Array.isArray(spec.blocks)){
    return {
      ...(spec.id?{id:spec.id}:{}),
      ...(spec.title?{title:spec.title}:{}),
      items:extractBlockQuestions(spec.blocks),
      blocks:spec.blocks,
    };
  }
  if(Array.isArray(spec.items)){
    return {
      ...(spec.id?{id:spec.id}:{}),
      ...(spec.title?{title:spec.title}:{}),
      items:spec.items,
    };
  }
  return {items:[]};
}

function parseDirectiveAttrs(rawBody){
  const body=typeof rawBody==='string'?rawBody.trim():'';
  if(!body)return null;
  const attrs={};
  let consumed=0;
  ATTR_RE.lastIndex=0;
  let m;
  while((m=ATTR_RE.exec(body))){
    const gap=body.slice(consumed,m.index);
    if(gap&&!/^[\s,]+$/.test(gap))return null;
    consumed=m.index+m[0].length;
    const key=(m[1]||m[2]||m[3]||'').toLowerCase();
    const val=m[4]??m[5]??m[6]??'';
    attrs[key]=val;
  }
  const trailing=body.slice(consumed);
  if(trailing&&!/^[\s,]+$/.test(trailing))return null;
  const id=attrs.id;
  if(!id||!VALID_ID_RE.test(id))return null;
  const rawLayout=(attrs.width||attrs.mode||attrs.layout||'').toLowerCase();
  const layout=rawLayout==='wide'||rawLayout==='regular'?rawLayout:undefined;
  return {id,...(layout?{layout}:{})};
}

export function parseInlineRenderDirective(line){
  if(typeof line!=='string')return null;
  const match=DIRECTIVE_RE.exec(line);
  if(!match)return null;
  return parseDirectiveAttrs(match[3]);
}

function splitLineDirectives(line){
  if(typeof line!=='string')return null;
  if(!line.includes('::study-render{')&&!line.includes('::visualize{'))return null;
  const parts=[];
  let textStart=0,found=false,i=0;
  while(i<line.length){
    if(line[i]==='`'){
      let tickLen=1;
      while(i+tickLen<line.length&&line[i+tickLen]==='`')tickLen++;
      let j=i+tickLen,closed=-1;
      while(j<line.length){
        if(line[j]==='`'){
          let run=1;
          while(j+run<line.length&&line[j+run]==='`')run++;
          if(run===tickLen){closed=j+run;break;}
          j+=run;
        }else j++;
      }
      i=closed>=0?closed:i+tickLen;
      continue;
    }
    if(line[i]===':'){
      INLINE_DIRECTIVE_RE.lastIndex=i;
      const m=INLINE_DIRECTIVE_RE.exec(line);
      if(m){
        const directive=parseDirectiveAttrs(m[1]);
        if(directive){
          if(i>textStart)parts.push({kind:'text',text:line.slice(textStart,i)});
          parts.push({kind:'directive',directive});
          found=true;
          i=INLINE_DIRECTIVE_RE.lastIndex;
          textStart=i;
          continue;
        }
      }
    }
    i++;
  }
  if(!found)return null;
  if(textStart<line.length)parts.push({kind:'text',text:line.slice(textStart)});
  return parts;
}

export function isPendingInlineRenderLine(line){
  if(typeof line!=='string')return false;
  let trimmed=line.trim();
  if(trimmed.startsWith('`'))trimmed=trimmed.slice(1);
  if(!trimmed.startsWith(':'))return false;
  for(const prefix of DIRECTIVE_PREFIXES){
    if(prefix.startsWith(trimmed)||trimmed.startsWith(prefix))return true;
  }
  return false;
}

function inferSpecLayout(spec){
  if(Array.isArray(spec?.blocks)&&spec.blocks.some(b=>b?.type==='canvas'&&b?.layout==='wide'))return 'wide';
  return undefined;
}

export function collectRenderEmbedIds(spec,itemId){
  const seen=new Set(),result=[];
  const push=(id,type,title)=>{
    if(typeof id!=='string'||!id||seen.has(id))return;
    seen.add(id);
    result.push({id,type,...(title?{title}:{})});
  };
  if(Array.isArray(spec?.blocks)){
    for(const block of spec.blocks){
      if(!block||typeof block!=='object')continue;
      if(block.type==='canvas'&&typeof block.id==='string')push(block.id,'canvas',block.title);
      else if(block.type==='question'&&typeof block.question?.id==='string')push(block.question.id,'question');
      else if(typeof block.id==='string')push(block.id,block.type,block.title);
    }
  }else if(Array.isArray(spec?.items)){
    for(const item of spec.items){
      if(typeof item?.id==='string')push(item.id,'question');
    }
  }
  const wholeId=typeof spec?.id==='string'&&spec.id?spec.id:itemId;
  if(wholeId&&!seen.has(wholeId))push(wholeId,'spec',spec?.title);
  return result;
}

export function splitInlineRenders(text,renders=[],{streaming=false,incomplete=false}={}){
  const source=typeof text==='string'?text:'';
  const entries=(Array.isArray(renders)?renders:[])
    .filter(entry=>entry&&typeof entry.itemId==='string'&&entry.spec&&typeof entry.spec==='object')
    .map(entry=>({
      itemId:entry.itemId,
      fullSpec:normalizeRenderSpec(entry.spec),
      placedBlocks:new Set(),
      placedItems:new Set(),
      wholePlaced:false,
    }));

  const segments=[];
  let markdownLines=[];
  const flushMarkdown=()=>{
    if(!markdownLines.length)return;
    const chunk=markdownLines.join('\n');
    markdownLines=[];
    if(chunk.trim())segments.push({kind:'markdown',text:chunk});
  };

  const resolveDirective=(directive)=>{
    const targetId=directive.id;
    // 1. Match individual block inside spec.blocks
    for(const entry of entries){
      const blocks=entry.fullSpec.blocks;
      if(!Array.isArray(blocks))continue;
      const idx=blocks.findIndex(block=>
        block&&(block.id===targetId||(block.type==='question'&&block.question?.id===targetId))
      );
      if(idx<0)continue;
      if(entry.wholePlaced||entry.placedBlocks.has(idx))return {matched:true,duplicate:true};
      entry.placedBlocks.add(idx);
      if(entry.placedBlocks.size>=blocks.length)entry.wholePlaced=true;
      const block=blocks[idx];
      const displaySpec={
        ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
        ...(blocks.length===1&&block.type!=='canvas'&&entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
        items:extractBlockQuestions([block]),
        blocks:[block],
      };
      const layout=directive.layout||(block.type==='canvas'?block.layout:undefined);
      return {
        matched:true,
        duplicate:false,
        segment:{
          kind:'render',
          key:`${entry.itemId}:b:${idx}:${targetId}`,
          itemId:entry.itemId,
          spec:displaySpec,
          fullSpec:entry.fullSpec,
          ...(layout?{layout}:{}),
        },
      };
    }
    // 2. Match individual item inside spec.items (non-blocks spec)
    for(const entry of entries){
      if(Array.isArray(entry.fullSpec.blocks))continue;
      const items=entry.fullSpec.items;
      if(!Array.isArray(items))continue;
      const idx=items.findIndex(item=>item?.id===targetId);
      if(idx<0)continue;
      if(entry.wholePlaced||entry.placedItems.has(idx))return {matched:true,duplicate:true};
      entry.placedItems.add(idx);
      if(entry.placedItems.size>=items.length)entry.wholePlaced=true;
      const item=items[idx];
      const displaySpec={
        ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
        ...(items.length===1&&entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
        items:[item],
      };
      return {
        matched:true,
        duplicate:false,
        segment:{
          kind:'render',
          key:`${entry.itemId}:i:${idx}:${targetId}`,
          itemId:entry.itemId,
          spec:displaySpec,
          fullSpec:entry.fullSpec,
          ...(directive.layout?{layout:directive.layout}:{}),
        },
      };
    }
    // 3. Match whole spec by spec.id or itemId
    for(const entry of entries){
      if(entry.fullSpec.id!==targetId&&entry.itemId!==targetId)continue;
      if(entry.wholePlaced)return {matched:true,duplicate:true};
      entry.wholePlaced=true;
      let displaySpec;
      if(Array.isArray(entry.fullSpec.blocks)){
        const remaining=entry.fullSpec.blocks.filter((_,i)=>!entry.placedBlocks.has(i));
        for(let i=0;i<entry.fullSpec.blocks.length;i++)entry.placedBlocks.add(i);
        if(!remaining.length)return {matched:true,duplicate:true};
        displaySpec={
          ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
          ...(entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
          items:extractBlockQuestions(remaining),
          blocks:remaining,
        };
      }else{
        const remaining=(entry.fullSpec.items||[]).filter((_,i)=>!entry.placedItems.has(i));
        for(let i=0;i<(entry.fullSpec.items||[]).length;i++)entry.placedItems.add(i);
        if(!remaining.length)return {matched:true,duplicate:true};
        displaySpec={
          ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
          ...(entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
          items:remaining,
        };
      }
      const layout=directive.layout||inferSpecLayout(displaySpec);
      return {
        matched:true,
        duplicate:false,
        segment:{
          kind:'render',
          key:`${entry.itemId}:spec`,
          itemId:entry.itemId,
          spec:displaySpec,
          fullSpec:entry.fullSpec,
          ...(layout?{layout}:{}),
        },
      };
    }
    return {matched:false,duplicate:false};
  };

  if(source){
    const lines=source.split('\n');
    let fenceChar='',fenceLen=0;
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      const isLastLine=i===lines.length-1;
      if(!fenceChar){
        const open=/^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
        if(open&&!(open[1][0]==='`'&&open[2].includes('`'))){
          fenceChar=open[1][0];
          fenceLen=open[1].length;
          markdownLines.push(line);
          continue;
        }
        if(streaming&&isLastLine&&isPendingInlineRenderLine(line)){
          flushMarkdown();
          segments.push({kind:'pending',key:'inline-render-pending'});
          continue;
        }
        const directive=parseInlineRenderDirective(line);
        if(directive){
          if(streaming&&isLastLine){
            flushMarkdown();
            segments.push({kind:'pending',key:'inline-render-pending'});
            continue;
          }
          const resolved=resolveDirective(directive);
          if(resolved.matched&&!resolved.duplicate&&resolved.segment){
            flushMarkdown();
            segments.push(resolved.segment);
          }
          continue;
        }
        const inlineParts=splitLineDirectives(line);
        if(inlineParts){
          for(const part of inlineParts){
            if(part.kind==='text'){
              if(part.text.trim())markdownLines.push(part.text.trimEnd());
            }else{
              const resolved=resolveDirective(part.directive);
              if(resolved.matched&&!resolved.duplicate&&resolved.segment){
                flushMarkdown();
                segments.push(resolved.segment);
              }
            }
          }
          continue;
        }
        markdownLines.push(line);
      }else{
        markdownLines.push(line);
        const close=/^[ ]{0,3}(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
        if(close&&close[1][0]===fenceChar&&close[1].length>=fenceLen){
          fenceChar='';
          fenceLen=0;
        }
      }
    }
    flushMarkdown();
  }

  // Append any unplaced renders at the end once streaming completes cleanly.
  if(!streaming&&!incomplete){
    for(const entry of entries){
      if(entry.wholePlaced)continue;
      if(Array.isArray(entry.fullSpec.blocks)){
        const remaining=entry.fullSpec.blocks.filter((_,i)=>!entry.placedBlocks.has(i));
        if(!remaining.length)continue;
        const displaySpec={
          ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
          ...(entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
          items:extractBlockQuestions(remaining),
          blocks:remaining,
        };
        const layout=inferSpecLayout(displaySpec);
        segments.push({
          kind:'render',
          key:`${entry.itemId}:tail`,
          itemId:entry.itemId,
          spec:displaySpec,
          fullSpec:entry.fullSpec,
          ...(layout?{layout}:{}),
        });
      }else{
        const remaining=(entry.fullSpec.items||[]).filter((_,i)=>!entry.placedItems.has(i));
        if(!remaining.length)continue;
        const displaySpec={
          ...(entry.fullSpec.id?{id:entry.fullSpec.id}:{}),
          ...(entry.fullSpec.title?{title:entry.fullSpec.title}:{}),
          items:remaining,
        };
        segments.push({
          kind:'render',
          key:`${entry.itemId}:tail`,
          itemId:entry.itemId,
          spec:displaySpec,
          fullSpec:entry.fullSpec,
        });
      }
    }
  }

  return segments;
}

export function stripInlineRenderDirectives(text,renders=[],{mode='plain'}={}){
  if(typeof text!=='string'||!text)return '';
  const titleById=new Map();
  for(const entry of Array.isArray(renders)?renders:[]){
    const spec=entry?.spec;
    if(!spec||typeof spec!=='object')continue;
    if(typeof spec.id==='string'&&spec.title)titleById.set(spec.id,spec.title);
    if(typeof entry.itemId==='string'&&spec.title)titleById.set(entry.itemId,spec.title);
    if(Array.isArray(spec.blocks)){
      for(const block of spec.blocks){
        if(block?.type==='canvas'&&typeof block.id==='string'&&block.title)titleById.set(block.id,block.title);
        else if(typeof block?.id==='string'&&block.title)titleById.set(block.id,block.title);
      }
    }
  }
  const lines=text.split('\n'),out=[];
  let fenceChar='',fenceLen=0;
  for(const line of lines){
    if(!fenceChar){
      const open=/^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
      if(open&&!(open[1][0]==='`'&&open[2].includes('`'))){
        fenceChar=open[1][0];fenceLen=open[1].length;out.push(line);continue;
      }
      const directive=parseInlineRenderDirective(line);
      if(directive){
        if(mode==='note'){
          const title=titleById.get(directive.id);
          if(title)out.push(`> [交互可视化：${title}]`);
        }
        continue;
      }
      const inlineParts=splitLineDirectives(line);
      if(inlineParts){
        let buf='';
        for(const part of inlineParts){
          if(part.kind==='text'){buf+=part.text;}
          else if(mode==='note'){
            const title=titleById.get(part.directive.id);
            if(title){
              if(buf.trim()){out.push(buf.trimEnd());buf='';}
              out.push(`> [交互可视化：${title}]`);
            }
          }
        }
        if(buf.trim())out.push(buf.trimEnd());
        continue;
      }
      out.push(line);
    }else{
      out.push(line);
      const close=/^[ ]{0,3}(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
      if(close&&close[1][0]===fenceChar&&close[1].length>=fenceLen){fenceChar='';fenceLen=0;}
    }
  }
  return out.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}

export function restoreTurnMessages(thread,{isContinuationMessage}={}){
  const restored=[];
  for(const turn of thread?.turns||[]){
    const items=Array.isArray(turn?.items)?turn.items:[];
    const complete=turn?.status==='completed';
    const finalItems=complete
      ?finalAssistantItems(items)
      :items.filter(item=>item?.type==='agentMessage'&&item.phase==='final_answer').slice(-1);
    const finalIds=new Set(finalItems.map(item=>item.id));
    const turnRenders=[];
    if(complete){
      for(const item of items){
        if(item?.type!=='dynamicToolCall'||item.tool!=='study_render'||item.success===false||item.status==='failed')continue;
        try{
          const saved=thread.studyRenders?.[item.id];
          const args=typeof item.arguments==='string'?JSON.parse(item.arguments):item.arguments;
          if(COMPAT_OPERATIONS.has(args?.spec?.operation))continue;
          const spec=saved?.spec||args?.spec||args;
          if(spec&&typeof spec==='object'){
            turnRenders.push({itemId:saved?.itemId||('tool-'+item.id),spec:normalizeRenderSpec(spec)});
          }
        }catch{}
      }
    }
    let attachedToAssistant=false;
    for(let itemIndex=0;itemIndex<items.length;itemIndex++){
      const item=items[itemIndex];
      if(item?.type==='userMessage'&&!(typeof isContinuationMessage==='function'&&isContinuationMessage(item,thread.turnActions?.[turn.id]))){
        const textParts=Array.isArray(item.content)
          ?item.content.filter(c=>c&&(c.type==='text'||c.type==='input_text')&&typeof c.text==='string').map(c=>c.text)
          :(typeof item.text==='string'?[item.text]:[]);
        restored.push({
          id:item.id||`${turn.id||'turn'}:user:${itemIndex}`,
          role:'user',
          text:textParts.join('\n'),
          attachments:thread.attachments?.[turn.id]||item.attachments||[],
        });
      }
      if(item?.type==='agentMessage'&&finalIds.has(item.id)){
        attachedToAssistant=true;
        restored.push({
          id:item.id,
          role:'assistant',
          text:item.text||'',
          incomplete:!complete,
          ...(turnRenders.length?{renders:turnRenders}:{}),
        });
      }
    }
    if(!attachedToAssistant&&turnRenders.length){
      restored.push({
        id:turnRenders[0].itemId,
        role:'assistant',
        text:'',
        renders:turnRenders,
      });
    }
  }
  return restored;
}
