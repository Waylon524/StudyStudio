import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {validateCanvasSpec} from '../shared/canvas-schema.mjs';
import {prepareTeachingSpec} from '../shared/teaching-ui.mjs';
import {
  collectRenderEmbedIds,
  isPendingInlineRenderLine,
  parseInlineRenderDirective,
  restoreTurnMessages,
  splitInlineRenders,
  stripInlineRenderDirectives,
} from '../shared/inline-render.mjs';

// 1. Canvas schema layout support & backward compatibility
const baseCanvas={id:'sn2-viz',title:'SN2 构型翻转',html:'<div class="viz-card">ok</div>'};
assert.deepEqual(validateCanvasSpec({...baseCanvas,unexpected:'x'}),{...baseCanvas,height:420});
assert.deepEqual(validateCanvasSpec({...baseCanvas,layout:'wide'}),{...baseCanvas,height:420,layout:'wide'});
assert.deepEqual(validateCanvasSpec({...baseCanvas,layout:'regular'}),{...baseCanvas,height:420,layout:'regular'});
assert.throws(()=>validateCanvasSpec({...baseCanvas,layout:'fullscreen'}),/布局/);

// 2. Teaching UI optional block IDs
const multiSpec=prepareTeachingSpec({
  id:'lesson-1',
  title:'构型翻转专题',
  blocks:[
    {type:'callout',id:'key-rule',title:'核心结论',text:'背面进攻导致瓦尔登翻转。'},
    {type:'canvas',id:'sn2-viz',title:'SN2 构型翻转',html:'<div id="a"></div>',layout:'wide'},
    {type:'question',question:{id:'q1',type:'true_false',prompt:'叔卤代烃易于发生 SN2。',answer:false,explanation:'位阻过大。'}},
  ],
});
assert.equal(multiSpec.canvases.length,1);
assert.equal(multiSpec.canvases[0].layout,'wide');
assert.throws(()=>prepareTeachingSpec({blocks:[{type:'callout',id:'../bad',text:'x'}]}),/ID/);

// 3. Directive parsing & streaming prefix detection
assert.deepEqual(parseInlineRenderDirective('::study-render{id="sn2-viz"}'),{id:'sn2-viz'});
assert.deepEqual(parseInlineRenderDirective('::study-render{id="wang_129_impurity_ferric"}::'),{id:'wang_129_impurity_ferric'});
assert.deepEqual(parseInlineRenderDirective(':::study-render{id="wang_129_impurity_ferric"}:::'),{id:'wang_129_impurity_ferric'});
assert.deepEqual(parseInlineRenderDirective('`::study-render{id="wang_129_impurity_ferric"}`'),{id:'wang_129_impurity_ferric'});
assert.deepEqual(parseInlineRenderDirective('`::study-render{id="wang_129_impurity_ferric"}::`'),{id:'wang_129_impurity_ferric'});
assert.deepEqual(parseInlineRenderDirective('  ::study-render{id="sn2-viz" width="wide"}::  '),{id:'sn2-viz',layout:'wide'});
assert.deepEqual(parseInlineRenderDirective("::visualize{id='plot-1', mode='wide'}"),{id:'plot-1',layout:'wide'});
assert.deepEqual(parseInlineRenderDirective('::study-render{id=q1}'),{id:'q1'});
assert.deepEqual(parseInlineRenderDirective('::study-render{"id":"q1"}'),{id:'q1'});
assert.deepEqual(parseInlineRenderDirective('::study-render{id:sn2-viz}'),{id:'sn2-viz'});
assert.equal(parseInlineRenderDirective('::study-render{id="../escape"}'),null);
assert.equal(parseInlineRenderDirective('::study-render{}'),null);
assert.equal(parseInlineRenderDirective('普通文字 ::study-render{id="sn2-viz"}'),null);

assert.equal(isPendingInlineRenderLine(':'),true);
assert.equal(isPendingInlineRenderLine('::'),true);
assert.equal(isPendingInlineRenderLine(':::'),true);
assert.equal(isPendingInlineRenderLine('::study-ren'),true);
assert.equal(isPendingInlineRenderLine('`::study-render{id="sn2'),true);
assert.equal(isPendingInlineRenderLine('::study-render{id="sn2'),true);
assert.equal(isPendingInlineRenderLine('::visualize{id="x"'),true);
assert.equal(isPendingInlineRenderLine(':smile:'),false);
assert.equal(isPendingInlineRenderLine('：中文冒号'),false);
assert.equal(isPendingInlineRenderLine('普通段落'),false);

// 4. Unrestricted positioning: top, middle, multiple, bottom, code-fence immunity
const renders=[
  {itemId:'tool-call-1',spec:multiSpec.spec},
  {itemId:'tool-call-2',spec:{id:'extra-spec',blocks:[{type:'canvas',id:'e2-viz',title:'E2 消除对比',html:'<div id="b"></div>'}]}},
];

// 4a. Trailing ::, backtick-wrapped standalone, and inline-in-line directives must never leak raw syntax
const leakyText=[
  '先说明一下，你可以用 `::study-render{id="q1"}` 语法说明示例。',
  '::study-render{id="sn2-viz"}::',
  '下面做题：::study-render{id="q1"}:: 请认真思考。',
  '`::study-render{id="key-rule"}::`',
].join('\n');
const leakySegs=splitInlineRenders(leakyText,[renders[0]],{streaming:false,incomplete:false});
assert.deepEqual(
  leakySegs.map(s=>s.kind==='render'?(s.spec.blocks?.[0]?.id||s.spec.blocks?.[0]?.question?.id):s.kind),
  ['markdown','sn2-viz','markdown','q1','markdown','key-rule'],
  'trailing ::, inline-in-line, and standalone backtick directives resolve cleanly while inline code mention stays literal'
);
assert(leakySegs[0].text.includes('`::study-render{id="q1"}`'),'inline backtick code span preserved');
assert(!leakySegs.filter(s=>s.kind==='markdown').some(s=>s.text.includes('sn2-viz')||s.text.includes('key-rule')),'no raw directive leaks in markdown segments');
const strippedLeaky=stripInlineRenderDirectives(leakyText,[renders[0]],{mode:'plain'});
assert(!strippedLeaky.includes('sn2-viz')&&!strippedLeaky.includes('key-rule')&&!strippedLeaky.includes('::study-render{id="q1"}::'));
const interleavedText=[
  '::study-render{id="sn2-viz"}',
  '',
  '先看上面这个交互演示，再来分析电子云排斥。',
  '',
  '::study-render{id="key-rule"}',
  '',
  '下面对比 E2 消除路径：',
  '',
  '::visualize{id="e2-viz" width="wide"}',
  '',
  '示例语法（代码块内不应被渲染）：',
  '```markdown',
  '::study-render{id="q1"}',
  '```',
  '',
  '最后检验理解：',
  '',
  '::study-render{id="q1"}',
  '::study-render{id="sn2-viz"}',
  '::study-render{id="nonexistent-id"}',
].join('\n');

const segments=splitInlineRenders(interleavedText,renders,{streaming:false,incomplete:false});
assert.deepEqual(
  segments.map(s=>s.kind==='render'?`${s.itemId}:${s.spec.blocks?.[0]?.id||s.spec.blocks?.[0]?.question?.id}:${s.layout||'default'}`:s.kind),
  [
    'tool-call-1:sn2-viz:wide',
    'markdown',
    'tool-call-1:key-rule:default',
    'markdown',
    'tool-call-2:e2-viz:wide',
    'markdown',
    'tool-call-1:q1:default',
  ],
  'components render in exact unrestricted positions, duplicate & hallucinated IDs omitted, code fence preserved'
);
// Verify fullSpec identity is preserved on partial block splits
const qSeg=segments.find(s=>s.kind==='render'&&s.spec.blocks?.[0]?.type==='question');
assert.equal(qSeg.itemId,'tool-call-1');
assert.equal(qSeg.fullSpec.id,'lesson-1');
assert.equal(qSeg.fullSpec.items.length,1);
assert.equal(segments.filter(s=>s.kind==='markdown').some(s=>s.text.includes('::study-render{id="q1"}')),true,'code fence example kept intact');

// 5. Streaming behavior: immediate mount on completed line, pending line hidden, unplaced held until complete
const partialStream='开头解释。\n\n::study-render{id="sn2-viz"}\n\n后续分析中\n::study-render{id="e2';
const streamSegs=splitInlineRenders(partialStream,renders,{streaming:true,incomplete:false});
assert.deepEqual(
  streamSegs.map(s=>s.kind==='render'?s.spec.blocks[0].id:s.kind),
  ['markdown','sn2-viz','markdown','pending'],
  'placed canvas mounts live while streaming, partial directive hidden, unplaced items not prematurely dumped'
);

// 6. Backward compatibility: unplaced renders append at the end only when complete
const legacySegs=splitInlineRenders('这里只有文字解释，没有内联标记。',renders,{streaming:false,incomplete:false});
assert.deepEqual(legacySegs.map(s=>s.kind),['markdown','render','render']);
assert.equal(legacySegs[1].itemId,'tool-call-1');
assert.equal(legacySegs[2].itemId,'tool-call-2');

const abortedSegs=splitInlineRenders('生成被中断…',renders,{streaming:false,incomplete:true});
assert.deepEqual(abortedSegs.map(s=>s.kind),['markdown'],'incomplete turns must not dump unplaced renders');

// 7. Clean copy & save-as-note stripping
const plainClean=stripInlineRenderDirectives(interleavedText,renders,{mode:'plain'});
assert(!plainClean.includes('::study-render{id="sn2-viz"}'));
assert(plainClean.includes('```markdown\n::study-render{id="q1"}\n```'),'code fence preserved in plain strip');
const noteClean=stripInlineRenderDirectives(interleavedText,renders,{mode:'note'});
assert(noteClean.includes('> [交互可视化：SN2 构型翻转]'));
assert(noteClean.includes('> [交互可视化：E2 消除对比]'));

// 8. Embed IDs collection
const embedIds=collectRenderEmbedIds(multiSpec.spec,'tool-call-1');
assert.deepEqual(embedIds.map(e=>e.id),['key-rule','sn2-viz','q1','lesson-1']);

// 9. Turn restoration live-vs-reload parity
const restored=restoreTurnMessages({
  turns:[
    {
      id:'t1',
      status:'completed',
      items:[
        {id:'u1',type:'userMessage',content:[{type:'text',text:'画个 SN2 动画'}]},
        {id:'call-compat',type:'dynamicToolCall',tool:'study_render',arguments:JSON.stringify({spec:{operation:'calculate',arguments:{expression:'2+2'}}})},
        {id:'call-chem-check',type:'dynamicToolCall',tool:'study_render',arguments:JSON.stringify({spec:{operation:'chem_check',arguments:{kind:'mechanism',source:{spec_version:'2.1'}}}})},
        {id:'call-1',type:'dynamicToolCall',tool:'study_render',arguments:JSON.stringify({spec:multiSpec.spec})},
        {id:'a1',type:'agentMessage',phase:'final_answer',text:'前文\n\n::study-render{id="sn2-viz"}\n\n后文'},
      ],
    },
    {
      id:'t2',
      status:'completed',
      items:[
        {id:'u2',type:'userMessage',content:[{type:'text',text:'只画图'}]},
        {id:'call-2',type:'dynamicToolCall',tool:'study_render',arguments:JSON.stringify({spec:renders[1].spec})},
      ],
    },
  ],
  studyRenders:{'call-1':{itemId:'tool-call-1',spec:multiSpec.spec}},
});
assert.equal(restored.length,4);
assert.equal(restored[1].id,'a1');
assert.equal(restored[1].renders.length,1);
assert.equal(restored[1].renders[0].itemId,'tool-call-1');
assert.equal(restored[3].id,'tool-call-2','tool-only turn still restores cleanly');
const restoredSegs=splitInlineRenders(restored[1].text,restored[1].renders,{streaming:false});
assert.deepEqual(restoredSegs.map(s=>s.kind),['markdown','render','markdown','render'],'inline canvas + remaining unplaced blocks keep exact order');

// 10. Validate generated StudyViz runtime JS compiles AND executes cleanly across all chart types, tabs, icons, ask gating, and KaTeX MathML
import katex from 'katex';
import 'katex/contrib/mhchem';

const mathml=katex.renderToString('\\ce{H2O} + \\int_0^1 x^2\\,dx',{displayMode:false,output:'mathml',throwOnError:false,strict:'ignore',trust:false});
assert(mathml.includes('<math')&&mathml.includes('</math>'),'KaTeX MathML output works offline with mhchem');

const runtimeTs=await fs.readFile(new URL('../src/study-viz-runtime.ts',import.meta.url),'utf8');
assert(!runtimeTs.includes('</script>'),'runtime must never contain literal closing script tag');
const jsModuleSrc=runtimeTs
  .replace(/:\s*string\b/g,'')
  .replace(/export const /g,'const ')
  .replace(/export function /g,'function ');
const builder=new Function(jsModuleSrc+'\nreturn buildStudyVizRuntimeScript;')();

// Minimal DOM harness to execute StudyViz.chart, tabs, icons, tooltips, and ask gating
class MockNode{
  constructor(tag,ns='html'){
    this.tagName=tag;this.localName=tag.toLowerCase();this.ns=ns;this.attrs=new Map();this.children=[];this.parentNode=null;this.listeners=new Map();this.style={};this._text='';this.hidden=false;this.disabled=false;this.isConnected=true;
    this.classList={
      set:new Set(),
      add:(...c)=>c.forEach(x=>this.classList.set.add(x)),
      remove:(...c)=>c.forEach(x=>this.classList.set.delete(x)),
      toggle:(c,force)=>force===undefined?(this.classList.set.has(c)?this.classList.set.delete(c):this.classList.set.add(c)):(force?this.classList.set.add(c):this.classList.set.delete(c)),
      contains:(c)=>this.classList.set.has(c),
    };
  }
  set className(v){this.attrs.set('class',String(v));this.classList.set=new Set(String(v).split(/\s+/).filter(Boolean));}
  get className(){return [...this.classList.set].join(' ');}
  set id(v){this.attrs.set('id',String(v));}
  get id(){return this.attrs.get('id')||'';}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text||this.children.map(c=>c.textContent||'').join('');}
  setAttribute(k,v){this.attrs.set(k,String(v));if(k==='class')this.className=v;}
  getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
  hasAttribute(k){return this.attrs.has(k);}
  removeAttribute(k){this.attrs.delete(k);}
  appendChild(c){if(c){c.parentNode=this;this.children.push(c);}return c;}
  append(...list){for(const c of list)this.appendChild(c);}
  replaceChildren(...list){this.children=[];for(const c of list)this.appendChild(c);}
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(fn);}
  dispatchEvent(ev){for(const fn of this.listeners.get(ev.type)||[])fn(ev);}
  getBoundingClientRect(){return {left:0,top:0,width:560,height:260};}
  matches(sel){return sel.split(',').some(s=>s.trim()==='[data-icon]'&&this.hasAttribute('data-icon'));}
  closest(sel){let cur=this;while(cur){if(sel.includes('[role="tablist"]')&&cur.getAttribute('role')==='tablist')return cur;if(sel.includes('[role="tab"]')&&cur.getAttribute('role')==='tab')return cur;cur=cur.parentNode;}return null;}
  querySelectorAll(sel){
    const out=[];
    const walk=n=>{for(const c of n.children||[]){if((sel.includes('[data-icon]')&&c.hasAttribute?.('data-icon'))||(sel.includes('[role="tab"]')&&c.getAttribute?.('role')==='tab'))out.push(c);walk(c);}};
    walk(this);return out;
  }
  focus(){}
}
function collectAll(node,pred,out=[]){
  if(pred(node))out.push(node);
  for(const c of node.children||[])collectAll(c,pred,out);
  return out;
}

for(const standalone of [false,true]){
  const code=builder({standalone});
  assert(!code.includes('</script>'),`standalone=${standalone} must not include </script>`);
  const sent=[],docListeners=new Map(),byId=new Map();
  const rootEl=new MockNode('div');rootEl.id='study-viz-root';
  const bodyEl=new MockNode('body');bodyEl.appendChild(rootEl);
  const htmlEl=new MockNode('html');htmlEl.setAttribute('data-viz-mode','canvas');htmlEl.appendChild(bodyEl);
  const mockDoc={
    documentElement:htmlEl,
    body:bodyEl,
    createElement:tag=>new MockNode(tag),
    createElementNS:(_ns,tag)=>new MockNode(tag,'svg'),
    createTextNode:t=>{const n=new MockNode('#text');n._text=String(t);return n;},
    importNode:n=>n,
    getElementById:id=>id==='study-viz-root'?rootEl:(byId.get(id)||null),
    querySelector:()=>null,
    querySelectorAll:sel=>bodyEl.querySelectorAll(sel),
    addEventListener:(type,fn)=>{if(!docListeners.has(type))docListeners.set(type,[]);docListeners.get(type).push(fn);},
  };
  const mockWin={innerWidth:700,innerHeight:500,addEventListener:()=>{}};
  class MockDOMParser{parseFromString(str){const svg=new MockNode('svg','svg');svg._text=str;return {documentElement:svg,querySelector:()=>svg};}}
  const fn=new Function('send','nativeRAF','document','window','Element','DOMParser','getComputedStyle','ResizeObserver','MutationObserver','CustomEvent',code+'\nreturn {StudyViz:window.StudyViz,startViz};');
  const {StudyViz}=fn(
    (type,detail)=>sent.push({type,...detail}),
    cb=>cb(),
    mockDoc,mockWin,MockNode,MockDOMParser,
    ()=>({paddingTop:'14px',paddingBottom:'16px',height:'auto'}),
    undefined,undefined,
    class CustomEvent{constructor(t,o){this.type=t;this.detail=o?.detail;}}
  );

  // Test all 8 chart modes + update() + zero NaN in SVG attributes
  const chartCases=[
    {type:'function',domain:[-4,4],functions:[{label:'tan',fn:x=>Math.tan(x)},{label:'quad',fn:x=>x*x-2,fill:true}],points:[{x:0,y:-2,label:'min'}],vLines:[{x:0,label:'x=0'}],hLines:[{y:0,label:'y=0'}]},
    {type:'line',labels:['A','B','C','D'],smooth:true,series:[{label:'S1',values:[10,25,18,32]},{label:'S2',values:[8,14,22,29],dashed:true}]},
    {type:'area',labels:['T1','T2','T3'],values:[5,15,9]},
    {type:'bar',labels:['X','Y','Z'],series:[{label:'A',values:[12,24,18]},{label:'B',values:[9,16,21]}]},
    {type:'bar',stacked:true,labels:['X','Y'],series:[{label:'A',values:[10,20]},{label:'B',values:[5,8]}]},
    {type:'bar',horizontal:true,labels:['Alpha','Beta','Gamma'],values:[42,27,63]},
    {type:'scatter',series:[{label:'Exp',points:[{x:1,y:2.1,label:'P1'},{x:2,y:3.9},{x:3,y:6.2}]}]},
    {type:'histogram',values:[1,2,2,3,3,3,4,5,5,6,7,9],bins:6},
    {type:'donut',segments:[{label:'SN2',value:78},{label:'E2',value:22}],centerLabel:'比例'},
    {type:'pie',labels:['A','B'],values:[60,40]},
  ];
  for(const cfg of chartCases){
    const host=new MockNode('div');
    const handle=StudyViz.chart(host,cfg);
    const svgs=collectAll(host,n=>n.localName==='svg');
    assert.equal(svgs.length,1,`chart type=${cfg.type} (standalone=${standalone}) rendered an SVG`);
    const allNodes=collectAll(svgs[0],()=>true);
    for(const n of allNodes){
      for(const [k,v] of n.attrs){
        assert(!String(v).includes('NaN'),`chart type=${cfg.type} attribute ${k} must not contain NaN: ${v}`);
      }
    }
    handle.update(cfg);
    handle.destroy();
  }

  // Test icon hydration
  const iconHost=new MockNode('i');iconHost.setAttribute('data-icon','sparkles');
  StudyViz.hydrateIcons(iconHost);
  assert.equal(iconHost.children[0]?.localName,'svg','icon hydrated into inline SVG');

  // Test trusted-gesture gating on StudyViz.ask BEFORE any trusted click
  if(!standalone){
    assert.equal(StudyViz.ask('untrusted auto-send'),false,'must block StudyViz.ask without trusted gesture');
    for(const h of docListeners.get('click')||[])h({target:iconHost,isTrusted:false});
    assert.equal(StudyViz.ask('synthetic click auto-send'),false,'must block StudyViz.ask after untrusted synthetic click');
  }

  // Test auto-wired tabs
  const tablist=new MockNode('div');tablist.setAttribute('role','tablist');
  const t1=new MockNode('button');t1.setAttribute('role','tab');t1.setAttribute('aria-controls','panel-1');t1.setAttribute('aria-selected','true');
  const t2=new MockNode('button');t2.setAttribute('role','tab');t2.setAttribute('aria-controls','panel-2');t2.setAttribute('aria-selected','false');
  tablist.append(t1,t2);
  const p1=new MockNode('div');p1.id='panel-1';p1.hidden=false;byId.set('panel-1',p1);
  const p2=new MockNode('div');p2.id='panel-2';p2.hidden=true;byId.set('panel-2',p2);
  for(const h of docListeners.get('click')||[])h({target:t2,isTrusted:true});
  assert.equal(t2.getAttribute('aria-selected'),'true','tab 2 activated');
  assert.equal(p1.hidden,true,'panel 1 hidden');
  assert.equal(p2.hidden,false,'panel 2 visible');

  // Now trusted gesture permits StudyViz.ask
  if(!standalone){
    assert.equal(StudyViz.ask('深入解释这个峰值的物理意义','追问峰值'),true,'trusted gesture permits StudyViz.ask');
    assert(sent.some(m=>m.type==='ask'&&m.prompt==='深入解释这个峰值的物理意义'&&m.title==='追问峰值'),'host receives ask message');
  }
}

const studioLayoutCss=await fs.readFile(new URL('../src/studio-layout.css',import.meta.url),'utf8');
assert(!/\.message[^{]*\{[^}]*content-visibility\s*:\s*auto/i.test(studioLayoutCss),'messages must not use content-visibility:auto (WebKit skipped-paint bug hides scrolled-off user prompts)');

const {studyInstructions,resumedThreadRuntimePolicy}=await import('../server/study-prompt.mjs');
assert(studyInstructions.includes('StudyViz is NOT a standalone tool'),'studyInstructions clarifies StudyViz is built into canvas');
assert(studyInstructions.includes('free-text box'),'studyInstructions clarifies PDF text-box annotation capability');
for(const token of ['StudyViz','window.StudyViz.chart','::study-render','pdf_annotate','pdf_outline','workspace_write','chem_check']){
  assert(resumedThreadRuntimePolicy.includes(token),`resumedThreadRuntimePolicy must include ${token}`);
}

console.log('Inline visualization & StudyViz checks passed: schema layout, block IDs, unrestricted inline positioning, directive leak prevention, live streaming, reload parity, WebKit message visibility guard, resumed-thread runtime policy sync, copy/note stripping, KaTeX MathML, all 10 chart configs, icons, auto-wired tabs, and trusted-gesture ask gating verified.');
