import {validateStudySpec} from './study-schema.mjs';
import {validateCanvasSpec} from './canvas-schema.mjs';

const panels=['comparison','interactive_steps','timeline','explorer','diagram','form','annotated_figure'];
const labs=new Set(['kinetics','wave','normal','quadratic','surface','network','stereo','genetics','titration','linear']);
const types=new Set([...panels,'calculator','parameter_lab','prediction','markdown','text','callout','table','steps','tabs','chart','question','canvas']);
const idPattern=/^[A-Za-z0-9_-]{1,100}$/;
export function prepareTeachingSpec(spec){
  if(!spec||typeof spec!=='object'||Array.isArray(spec)||JSON.stringify(spec).length>512000)throw Error('教学组件无效或内容过大。');
  const questions=[],canvases=[],ids=new Set();let count=0;
  function walk(blocks,depth=0){
    if(!Array.isArray(blocks)||!blocks.length||blocks.length>100||depth>5)throw Error('教学组件层级或数量无效。');
    return blocks.map(block=>{
      if(!block||!types.has(block.type)||++count>200)throw Error('教学组件类型或数量无效。');
      if(block.type==='prediction'){
        const q=block.question;
        if(!q?.id||!['choice','true_false'].includes(q.type)||!q.explanation?.trim())throw Error('预测题需要题号、选项或判断及提交后解析。');
        if(block.revealKind&&!labs.has(block.revealKind))throw Error('无效的预测模型。')
        block={type:'question',id:block.id,question:{...q,revealKind:block.revealKind,knowledgePoint:q.knowledgePoint||block.title||'预测练习',tags:[...new Set([...(Array.isArray(q.tags)?q.tags:[]),'prediction'])]},prediction:true};
      }
      if(['calculator','parameter_lab'].includes(block.type)){
        if(!labs.has(block.kind))throw Error('未知交互模型，请改用 canvas。');
        if(block.type==='calculator'&&['surface','network','stereo'].includes(block.kind))throw Error('三维或网络模型请使用 parameter_lab。')
        const labels=Array.isArray(block.labels)?block.labels.slice(0,16).map(x=>String(x).slice(0,60)):[];
        const data=encodeURIComponent(JSON.stringify(labels));
        block={type:'canvas',id:block.id,title:block.title,html:'<div data-study-lab="'+block.kind+'" data-labels="'+data+'" data-evaluate="'+(block.type==='calculator')+'"></div>'};
      }
      if(panels.includes(block.type)){
        if(!Array.isArray(block.items)||!block.items.length||block.items.length>24||
           block.title!=null&&typeof block.title!=='string')throw Error('组件需要 1–24 个条目。');
        const figure=block.type==='annotated_figure';
        if(figure&&(!/^[0-9a-f]{24}$/.test(block.sourceId)||!Number.isInteger(block.page)||block.page<1))throw Error('热点需要有效的课件和页码。');
        for(const item of block.items){
          if(typeof item?.title!=='string'||!item.title.trim()||item.title.length>160||
             (block.type!=='form'||item.text!=null)&&typeof item.text!=='string')throw Error('条目标题或正文无效。');
          if(figure&&![item.x,item.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('热点坐标需在 0–1 之间。');
        }
      }
      if(block.type==='canvas'){
        const canvas=validateCanvasSpec(block);if(ids.has(canvas.id))throw Error('画布 ID 重复。');ids.add(canvas.id);canvases.push(canvas);
        return {type:'canvas',...canvas};
      }
      if(block.id!==undefined&&(typeof block.id!=='string'||!idPattern.test(block.id)))throw Error('教学组件块 ID 无效。');
      if(block.type==='question'){questions.push(block.question);return block;}
      if(block.type==='tabs'){
        if(!Array.isArray(block.tabs)||!block.tabs.length||block.tabs.length>10)throw Error('教学标签页无效。');
        return {...block,tabs:block.tabs.map(tab=>({...tab,blocks:walk(tab.blocks,depth+1)}))};
      }
      return block;
    });
  }
  let normalized;
  if(Array.isArray(spec.blocks))normalized={...(spec.id?{id:spec.id}:{}),title:spec.title||'',blocks:walk(spec.blocks)};
  else if(Array.isArray(spec.items)){questions.push(...spec.items);normalized=spec;}
  else throw Error('教学组件需要 items 或 blocks。');
  const questionSpec=questions.length?validateStudySpec({...(spec.id?{id:spec.id}:{}),title:spec.title||'',items:questions}):null;
  if(!questionSpec&&!normalized.blocks?.length)throw Error('教学组件内容为空。');
  return {spec:normalized,questionSpec,canvases};
}
