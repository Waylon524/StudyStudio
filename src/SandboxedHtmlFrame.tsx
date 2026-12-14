import {useEffect,useMemo,useRef,useState} from 'react'
import sessionScript from './viz-session.js?raw'
import libraryScript from './viz-library.js?raw'
import {saveState} from './canvas-session'
import {readDraft} from './drafts'
import katex from 'katex'
import 'katex/contrib/mhchem'
import {getCurrentLocale,tCurrent,useI18n} from './i18n'
import {chemistryRenderQueue} from './chemistry-client'
import {sanitizeChemistrySvg} from './ChemistrySvg'
import {STUDY_VIZ_BASE_STYLE,buildStudyVizRuntimeScript} from './study-viz-runtime'

export type CanvasReport={label:string;value?:string}
export type CanvasAskRequest={prompt:string;title?:string}

export const HTML_SANDBOX_POLICY="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'"
export const HTML_SANDBOX_ATTR='allow-scripts'
export const HTML_SANDBOX_ALLOW="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'; payment 'none'; usb 'none'"

const safeJSON=(value:unknown)=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
const escapeTitle=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')

const CHEM_HELPER_STYLE="chem-figure,[data-chem]{display:inline-flex;align-items:center;justify-content:center;max-width:100%;vertical-align:middle;color:#000;line-height:normal}chem-figure[block],[data-chem-block]{display:flex;margin:.4em auto}.study-chem-svg{display:block;height:auto;max-width:100%;overflow:visible;fill:currentColor}.study-chem-loading{font-size:12px;color:#7c8c88}.study-chem-error{font-size:12px;color:#976339}"
const FRAGMENT_BASE_STYLE=STUDY_VIZ_BASE_STYLE+CHEM_HELPER_STYLE
const PAUSE_ONLY_STYLE='.study-canvas-paused *, .study-canvas-paused *::before,.study-canvas-paused *::after{animation-play-state:paused!important}'+CHEM_HELPER_STYLE

const ALLOWED_CANVAS_CHEM_KINDS=new Set(['molecule','reaction','mechanism','equation','formula'])

function buildBootstrap(token:string,mode:'canvas'|'document'='canvas',layout:'regular'|'wide'='regular',fullDoc=false,initial?:unknown){
  const fallbackErr=safeJSON(tCurrent('study.frameDocError'))
  const chemLoadingText=safeJSON(tCurrent('md.drawing'))
  const chemFailedText=safeJSON(tCurrent('md.renderRequestFailed'))
  const vizRuntime=buildStudyVizRuntimeScript({standalone:false})
  return `(()=>{
    const token=${safeJSON(token)};
    document.documentElement.setAttribute('data-viz-mode',${safeJSON(mode)});
    document.documentElement.setAttribute('data-viz-layout',${safeJSON(layout)});
    ${fullDoc?"document.documentElement.setAttribute('data-viz-full-doc','true');":''}
    for(const key of ['RTCPeerConnection','webkitRTCPeerConnection']){try{Object.defineProperty(window,key,{value:undefined,writable:false,configurable:false})}catch{}}
    const send=(type,detail={})=>parent.postMessage({source:'study-canvas',token,type,...detail},'*');
    addEventListener('error',event=>send('error',{message:String(event.message||${fallbackErr}).slice(0,1000)}));
    addEventListener('unhandledrejection',event=>send('error',{message:String(event.reason?.message||event.reason||${fallbackErr}).slice(0,1000)}));
    addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();send('close')}});
    let reportTimer;
    function report(event){
      if(!event.isTrusted||!(event.target instanceof Element))return;
      const el=event.target.closest('input,select,textarea,button,[data-study-label],canvas,svg');
      if(!el)return;
      const label=el.getAttribute('data-study-label')||el.getAttribute('aria-label')||el.labels?.[0]?.textContent||el.name||el.id||el.textContent||el.tagName.toLowerCase();
      let value;
      if(el instanceof HTMLInputElement)value=el.type==='checkbox'||el.type==='radio'?String(el.checked):el.value;
      else if(el instanceof HTMLSelectElement||el instanceof HTMLTextAreaElement)value=el.value;
      else if(event.type==='pointerup'&&(el.tagName.toLowerCase()==='canvas'||el.tagName.toLowerCase()==='svg')){const rect=el.getBoundingClientRect();value='x='+Math.round(event.clientX-rect.left)+', y='+Math.round(event.clientY-rect.top)}
      clearTimeout(reportTimer);reportTimer=setTimeout(()=>send('report',{label:String(label).trim().slice(0,120),...(value===undefined?{}:{value:String(value).slice(0,1000)})}),600);
    }
    for(const name of ['input','change','click','pointerup'])document.addEventListener(name,report,true);
    const nativeRAF=requestAnimationFrame.bind(window),nativeCancel=cancelAnimationFrame.bind(window),pending=new Map();
    let active=true,nextFrame=1;
    function schedule(id,entry){entry.native=nativeRAF(time=>{entry.native=null;if(!active)return;pending.delete(id);entry.callback(time)})}
    window.requestAnimationFrame=callback=>{const id=nextFrame++,entry={callback,native:null};pending.set(id,entry);if(active)schedule(id,entry);return id};
    window.cancelAnimationFrame=id=>{const entry=pending.get(id);if(entry&&entry.native!==null)nativeCancel(entry.native);pending.delete(id)};
    ${sessionScript}
    ${libraryScript}
    const session=createSession(${safeJSON(initial??null)},data=>send('snapshot',{data}));
    const vizExtras={state:session.state,...vizLibrary()};
    addEventListener('message',e=>{
      if(e.source===parent&&e.data?.token===token&&e.data.type==='restore')session.restore(e.data.state)
    });
    ${vizRuntime}
    const chemPending=new Map(),chemCache=new Map();
    let chemReqSeq=0,chemMountSeq=0;
    const normKind=value=>{const k=String(value||'molecule').trim().toLowerCase();return k==='smiles'?'molecule':k};
    const normSource=value=>value&&typeof value==='object'?JSON.stringify(value):String(value??'').trim();
    function chemRender(kind,source){
      const k=normKind(kind),src=normSource(source);
      if(!src)return Promise.reject(new Error(${chemFailedText}));
      const key=k+':'+src,cached=chemCache.get(key);
      if(cached)return cached;
      const promise=new Promise((resolve,reject)=>{
        const requestId='c'+(++chemReqSeq);
        const timer=setTimeout(()=>{chemPending.delete(requestId);if(chemCache.get(key)===promise)chemCache.delete(key);reject(new Error(${chemFailedText}))},25000);
        chemPending.set(requestId,{resolve:val=>{clearTimeout(timer);resolve(val)},reject:err=>{clearTimeout(timer);if(chemCache.get(key)===promise)chemCache.delete(key);reject(err)}});
        send('chem-render',{requestId,kind:k,chemSource:src});
      });
      chemCache.set(key,promise);
      return promise;
    }
    async function chemMount(el,kindOrSpec,maybeSource){
      if(!(el instanceof Element))throw new Error('Invalid target element');
      let kind='molecule',source='',scale=1,maxWidth='',maxHeight='';
      if(kindOrSpec&&typeof kindOrSpec==='object'){
        kind=kindOrSpec.kind||'molecule';source=kindOrSpec.source;
        if(kindOrSpec.scale!==undefined)scale=Number(kindOrSpec.scale)||1;
        if(kindOrSpec.maxWidth!==undefined)maxWidth=String(kindOrSpec.maxWidth);
        if(kindOrSpec.maxHeight!==undefined)maxHeight=String(kindOrSpec.maxHeight);
      }else{
        kind=kindOrSpec||'molecule';source=maybeSource;
        const attrScale=el.getAttribute('scale')||el.getAttribute('data-scale');
        if(attrScale)scale=Number(attrScale)||1;
      }
      scale=Math.max(0.4,Math.min(3.5,Number.isFinite(scale)&&scale>0?scale:1));
      const k=normKind(kind),src=normSource(source),key=k+':'+src+':'+scale;
      const seq=++chemMountSeq;el.__studyChemSeq=seq;el.__studyChemKey=key;
      if(!chemCache.has(k+':'+src)){
        const status=document.createElement('span');status.className='study-chem-loading';status.textContent=${chemLoadingText};
        el.replaceChildren(status);
      }
      try{
        const res=await chemRender(k,src);
        if(el.__studyChemSeq!==seq)return res;
        const doc=new DOMParser().parseFromString(res.svg,'image/svg+xml'),root=doc.documentElement;
        if(!root||root.localName!=='svg')throw new Error(${chemFailedText});
        const svg=document.importNode(root,true);
        svg.classList.add('study-chem-svg');
        svg.style.width='min('+(res.width*scale)+'px, 100%)';
        svg.style.aspectRatio=res.width+' / '+res.height;
        if(maxWidth)svg.style.maxWidth=maxWidth;
        if(maxHeight)svg.style.maxHeight=maxHeight;
        el.replaceChildren(svg);
        scheduleResize();
        return res;
      }catch(err){
        if(el.__studyChemSeq===seq){
          const box=document.createElement('span');box.className='study-chem-error';box.textContent=err&&err.message?err.message:${chemFailedText};
          el.replaceChildren(box);
          scheduleResize();
        }
        throw err;
      }
    }
    function hydrateOne(el){
      if(!(el instanceof Element))return Promise.resolve();
      const kind=el.getAttribute('kind')||el.getAttribute('data-kind')||el.getAttribute('data-chem')||'molecule';
      let src=el.getAttribute('data-source')??el.getAttribute('source')??el.getAttribute('data-chem-raw');
      if(src===null){src=(el.textContent||'').trim();if(src)el.setAttribute('data-chem-raw',src)}
      if(!src||!src.trim())return Promise.resolve();
      const scaleAttr=el.getAttribute('scale')||el.getAttribute('data-scale');
      const scale=Math.max(0.4,Math.min(3.5,Number(scaleAttr)||1));
      const key=normKind(kind)+':'+src.trim()+':'+scale;
      if(el.__studyChemKey===key)return Promise.resolve();
      return chemMount(el,kind,src).catch(()=>{});
    }
    function chemHydrate(root=document){
      const targets=[];
      if(root instanceof Element&&(root.matches('chem-figure,[data-chem]')))targets.push(root);
      if(root&&root.querySelectorAll)targets.push(...root.querySelectorAll('chem-figure,[data-chem]'));
      return Promise.all(targets.map(hydrateOne));
    }
    window.StudyChem=Object.freeze({
      render:chemRender,
      mount:chemMount,
      hydrate:chemHydrate,
      molecule:source=>chemRender('molecule',source),
      reaction:source=>chemRender('reaction',source),
      equation:source=>chemRender('equation',source),
      formula:source=>chemRender('formula',source),
      mechanism:source=>chemRender('mechanism',source),
    });
    addEventListener('message',event=>{
      if(event.source!==parent||event.data?.source!=='study-canvas-host'||event.data?.token!==token)return;
      if(event.data.type==='chem-result'){
        const slot=chemPending.get(event.data.requestId);
        if(!slot)return;
        chemPending.delete(event.data.requestId);
        if(event.data.ok)slot.resolve({svg:event.data.svg,viewBox:event.data.viewBox,width:event.data.width,height:event.data.height});
        else slot.reject(new Error(event.data.error||${chemFailedText}));
        return;
      }
      if(event.data.type==='math-result'){
        const slot=mathPending.get(event.data.requestId);
        if(!slot)return;
        mathPending.delete(event.data.requestId);
        if(event.data.ok)slot.resolve(String(event.data.html||''));
        else slot.reject(new Error(event.data.error||'Math render failed'));
        return;
      }
      if(event.data.type!=='visibility')return;
      const next=event.data.active===true;if(next===active)return;active=next;
      document.documentElement.classList.toggle('study-canvas-paused',!active);
      for(const [id,entry] of pending){if(active)schedule(id,entry);else if(entry.native!==null){nativeCancel(entry.native);entry.native=null}}
    });
    const startChem=()=>{
      void chemHydrate(document);
      if(typeof MutationObserver==='function'&&document.documentElement){
        const observer=new MutationObserver(mutations=>{
          for(const m of mutations){
            if(m.type==='attributes'&&m.target instanceof Element&&m.target.matches('chem-figure,[data-chem]')){void hydrateOne(m.target)}
            else if(m.type==='childList'){for(const node of m.addedNodes){if(node instanceof Element)void chemHydrate(node)}}
          }
        });
        observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['kind','data-kind','data-chem','data-source','source','scale','data-scale']});
      }
    };
    const ready=()=>{startChem();startViz();mountLabs();
      if(${safeJSON(mode)}==='canvas')session.ready();
      send('ready');scheduleResize();
      if(${safeJSON(mode)}==='canvas')nativeRAF(()=>{scheduleResize();
        setTimeout(()=>{const root=document.getElementById('study-viz-root');
          if(root&&active&&!root.innerText.trim()&&!root.querySelector('canvas,svg,img,input,video,math,button'))send('error',{message:'No visible content'})
        },1500)
      });};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
  })();`
}

const isFullHtmlDocument=(html:string)=>/^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\b|<html\b)/i.test(html)

// Only this isolated document executes authored content. The host renders
// no authored HTML, evaluates no authored scripts, and grants no app origin.
export function buildSandboxedHtmlDocument(
  rawHtml:string,
  token:string,
  options?:{initial?:unknown;mode?:'canvas'|'document';layout?:'regular'|'wide'}
){
  const mode=options?.mode||'canvas'
  const layout=options?.layout||'regular'
  const fullDoc=isFullHtmlDocument(rawHtml)
  const bootstrap=buildBootstrap(token,mode,layout,fullDoc,options?.initial)
  if(fullDoc){
    const headInjection=`<meta http-equiv="Content-Security-Policy" content="${HTML_SANDBOX_POLICY}"><style>${PAUSE_ONLY_STYLE}</style><script>${bootstrap}</script>`
    if(/<head\b[^>]*>/i.test(rawHtml))return rawHtml.replace(/<head\b[^>]*>/i,match=>match+headInjection)
    if(/<html\b[^>]*>/i.test(rawHtml))return rawHtml.replace(/<html\b[^>]*>/i,match=>`${match}<head><meta charset="utf-8">${headInjection}</head>`)
    if(/<body\b[^>]*>/i.test(rawHtml))return rawHtml.replace(/<body\b[^>]*>/i,match=>`<head><meta charset="utf-8">${headInjection}</head>${match}`)
    return rawHtml.replace(/<!doctype[^>]*>/i,match=>`${match}<head><meta charset="utf-8">${headInjection}</head>`)
  }
  const lang=getCurrentLocale()
  const bodyContent=mode==='canvas'?`<div id="study-viz-root" class="viz-root">${rawHtml}</div>`:rawHtml
  return `<!doctype html><html lang="${lang}" data-viz-mode="${mode}" data-viz-layout="${layout}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_SANDBOX_POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${FRAGMENT_BASE_STYLE}</style><script>${bootstrap}</script></head><body>${bodyContent}</body></html>`
}

export function buildCanvasDocument(canvas:{html:string;layout?:'regular'|'wide'},token:string){
  return buildSandboxedHtmlDocument(canvas.html,token,{mode:'canvas',layout:canvas.layout||'regular'})
}

export function buildStandaloneHtmlFile(title:string,rawHtml:string,initial?:unknown,note='',assets:Map<string,string>=new Map()){
  const lang=getCurrentLocale()
  const runtime=`(()=>{
    ${sessionScript}
    ${libraryScript}
    const assets=new Map(${safeJSON([...assets])});
    const session=createSession(${safeJSON(initial??null)},null);
    const vizExtras={state:session.state,...vizLibrary()};
    ${buildStudyVizRuntimeScript({standalone:true})}
    const chemLookup=(kind,src)=>assets.get('chem:'+(kind==='smiles'?'molecule':kind)+':'+(typeof src==='string'?src.trim():JSON.stringify(src)));
    async function mount(el,kind,src){
      const svg=chemLookup(kind,src)
      if(svg)el.innerHTML=svg;else el.textContent=String(src||'')
      return {svg}
    }
    window.StudyChem=Object.freeze({mount,render:async(kind,src)=>({svg:chemLookup(kind,src)})})
    document.addEventListener('DOMContentLoaded',()=>{
      startViz();mountLabs();session.ready()
      for(const el of document.querySelectorAll('chem-figure,[data-chem]')){
        const kind=el.getAttribute('kind')||el.dataset.kind||el.dataset.chem||'molecule'
        mount(el,kind,el.dataset.source||el.getAttribute('source')||el.dataset.chemRaw||el.textContent)
      }
    },{once:true});
  })();`
  const header=`<meta http-equiv="Content-Security-Policy" content="${HTML_SANDBOX_POLICY}"><style>${FRAGMENT_BASE_STYLE}</style><script>${runtime}</script>`
  const text=note.trim()?`<aside class="viz-callout" style="white-space:pre-wrap">${escapeTitle(note)}</aside>`:''
  if(isFullHtmlDocument(rawHtml)){
    const withNote=rawHtml.replace(/<body\b[^>]*>/i,tag=>tag+text)
    return /<head\b[^>]*>/i.test(withNote)?withNote.replace(/<head\b[^>]*>/i,tag=>tag+header):header+withNote
  }
  return `<!doctype html><html lang="${lang}" data-viz-mode="canvas"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeTitle(title)}</title>${header}</head><body><div id="study-viz-root" class="viz-root">${text}${rawHtml}</div></body></html>`
}

type Props={
  html:string
  title:string
  runKey?:number
  mode?:'canvas'|'document'
  layout?:'regular'|'wide'
  forceActive?:boolean
  paused?:boolean
  className?:string
  loadingLabel?:string
  exportAssets?:Map<string,string>
  sessionKey?:string
  priorKey?:string
  onReport?:(report:CanvasReport)=>void
  onResize?:(height:number)=>void
  onAskRequest?:(request:CanvasAskRequest)=>void
  onEscapeClose?:()=>void
  onRetry?:()=>void
  onViewSource?:()=>void
}

export function SandboxedHtmlFrame({
  exportAssets,sessionKey='',priorKey='',html,title,runKey=0,mode='canvas',layout='regular',forceActive=false,paused=false,className,
  loadingLabel,onReport,onResize,onAskRequest,onEscapeClose,onRetry,onViewSource
}:Props){
  const {t}=useI18n()
  const iframe=useRef<HTMLIFrameElement>(null),stage=useRef<HTMLDivElement>(null)
  const callbacks=useRef({onReport,onResize,onAskRequest,onEscapeClose})
  callbacks.current={onReport,onResize,onAskRequest,onEscapeClose}
  const [internalRun,setInternalRun]=useState(0)
  const [loading,setLoading]=useState(true)
  const [readyOnce,setReadyOnce]=useState(false)
  const [runtimeError,setRuntimeError]=useState('')
  const [bannerDismissed,setBannerDismissed]=useState(false)
  const token=useMemo(()=>crypto.randomUUID(),[html,runKey,internalRun,sessionKey])
  const source=useMemo(()=>buildSandboxedHtmlDocument(html,token,{mode,layout,initial:sessionKey?(readDraft(sessionKey)??(priorKey?readDraft(priorKey):null)):null}),[html,token,mode,layout])
  const [diagnostic,setDiagnostic]=useState(''),[localOnly,setLocalOnly]=useState(false)
  useEffect(()=>{
    if(!sessionKey)return
    const restore=(event:Event)=>{
      const {key,state,origin}=(event as CustomEvent).detail
      if(key===sessionKey&&origin!==token)iframe.current?.contentWindow?.postMessage({token,type:'restore',state},'*')
    }
    window.addEventListener('study:viz-state',restore)
    return ()=>window.removeEventListener('study:viz-state',restore)
  },[sessionKey,token])
  const visibility=useRef(true),lastReportAt=useRef(0),lastAskAt=useRef(0)

  const sendVisibility=()=>{
    const active=!paused&&!document.hidden&&(forceActive||visibility.current)
    iframe.current?.contentWindow?.postMessage({source:'study-canvas-host',token,type:'visibility',active},'*')
  }

  useEffect(()=>{
    setLoading(true);setReadyOnce(false);setRuntimeError('');setBannerDismissed(false);setDiagnostic('')
    if(sessionKey&&priorKey&&!readDraft(sessionKey)){
      const prior=readDraft(priorKey)
      if(prior)saveState(sessionKey,prior,token)
    }
    let ready=false,disposed=false,chemRequestCount=0,chemScopeSeq=0,mathRequestCount=0
    const timeout=window.setTimeout(()=>{
      setLoading(false)
      setRuntimeError(mode==='document'?tCurrent('study.frameTimeoutDoc'):tCurrent('study.frameTimeoutCanvas'))
    },12000)
    const replyChem=(requestId:string,payload:Record<string,unknown>)=>{
      if(disposed)return
      iframe.current?.contentWindow?.postMessage({source:'study-canvas-host',token,type:'chem-result',requestId,...payload},'*')
    }
    const replyMath=(requestId:string,payload:Record<string,unknown>)=>{
      if(disposed)return
      iframe.current?.contentWindow?.postMessage({source:'study-canvas-host',token,type:'math-result',requestId,...payload},'*')
    }
    const receive=(event:MessageEvent)=>{
      if(event.source!==iframe.current?.contentWindow||event.data?.source!=='study-canvas'||event.data?.token!==token)return
      const data=event.data
      if(data.type==='ready'){
        ready=true;clearTimeout(timeout);setLoading(false);setReadyOnce(true);sendVisibility()
      }else if(data.type==='resize'&&mode==='canvas'){
        const h=Number(data.height)
        if(Number.isFinite(h)&&h>=100&&h<=1400){
          callbacks.current.onResize?.(Math.max(140,Math.min(1200,Math.round(h))))
        }
      }else if(data.type==='ask'&&mode==='canvas'){
        const prompt=typeof data.prompt==='string'?data.prompt.trim():''
        if(!prompt||prompt.length>800)return
        const now=Date.now()
        if(now-lastAskAt.current<450)return
        lastAskAt.current=now
        const askTitle=typeof data.title==='string'&&data.title.trim()?data.title.trim().slice(0,160):undefined
        callbacks.current.onAskRequest?.({prompt,...(askTitle?{title:askTitle}:{})})
      }else if(data.type==='math-render'){
        const requestId=typeof data.requestId==='string'&&data.requestId.length<=64?data.requestId:''
        if(!requestId)return
        const tex=typeof data.tex==='string'?data.tex.trim():''
        if(!tex||tex.length>8000||++mathRequestCount>200){
          replyMath(requestId,{ok:false,error:'Invalid math input'})
          return
        }
        try{
          const rendered=katex.renderToString(tex,{displayMode:Boolean(data.display),output:'mathml',throwOnError:false,strict:'ignore',trust:false})
          exportAssets?.set((data.display?'D:':'I:')+tex,rendered)
          replyMath(requestId,{ok:true,html:rendered})
        }catch(err){
          replyMath(requestId,{ok:false,error:err instanceof Error?err.message:'Math render failed'})
        }
      }else if(data.type==='chem-render'){
        const requestId=typeof data.requestId==='string'&&data.requestId.length<=64?data.requestId:''
        if(!requestId)return
        const rawKind=String(data.kind||'').trim().toLowerCase()
        const kind=rawKind==='smiles'?'molecule':rawKind
        const chemSource=typeof data.chemSource==='string'?data.chemSource.trim():''
        if(!ALLOWED_CANVAS_CHEM_KINDS.has(kind)||!chemSource||chemSource.length>60_000){
          replyChem(requestId,{ok:false,error:tCurrent('md.renderRequestFailed')})
          return
        }
        if(!chemistryRenderQueue.peek(kind,chemSource)&&++chemRequestCount>100){
          replyChem(requestId,{ok:false,error:tCurrent('md.renderRequestFailed')})
          return
        }
        void chemistryRenderQueue.render(kind,chemSource).then(result=>{
          const blocked=result?.status==='blocked_for_publication'||result?.status==='error'||result?.status==='blocked'
          if(blocked||!result?.svg){
            replyChem(requestId,{ok:false,error:result?.warnings?.join('; ')||tCurrent('md.noStructureReturned')})
            return
          }
          const sanitized=sanitizeChemistrySvg(result.svg,`canvas-chem-${++chemScopeSeq}`)
          if(!sanitized){
            replyChem(requestId,{ok:false,error:tCurrent('chem.svgError')})
            return
          }
          exportAssets?.set('chem:'+kind+':'+chemSource,sanitized.svg)
          replyChem(requestId,{ok:true,svg:sanitized.svg,viewBox:sanitized.viewBox,width:sanitized.width,height:sanitized.height})
        }).catch(err=>{
          replyChem(requestId,{ok:false,error:err instanceof Error?err.message:tCurrent('md.renderRequestFailed')})
        })
      }else if(data.type==='snapshot'&&sessionKey&&mode==='canvas'){
        if(data.data?.fields&&data.data?.values)setLocalOnly(!saveState(sessionKey,data.data,token))
      }else if(data.type==='error'){
        setDiagnostic(String(data.message||'').slice(0,220))
        clearTimeout(timeout);setLoading(false)
        setBannerDismissed(false)
        setRuntimeError(mode==='document'&&ready
          ?tCurrent('study.frameScriptError',{message:String(data.message||tCurrent('app.reload'))})
          :mode==='document'?tCurrent('study.frameDocError'):tCurrent('study.frameCanvasError'))
      }else if(data.type==='close'){
        callbacks.current.onEscapeClose?.()
      }else if(data.type==='report'&&typeof data.label==='string'&&data.label.trim()&&data.label.length<=120&&(data.value===undefined||typeof data.value==='string'&&data.value.length<=1000)){
        const now=Date.now()
        if(now-lastReportAt.current<600)return
        lastReportAt.current=now
        callbacks.current.onReport?.({label:data.label,...(data.value===undefined?{}:{value:data.value})})
      }
    }
    window.addEventListener('message',receive)
    return()=>{disposed=true;clearTimeout(timeout);window.removeEventListener('message',receive)}
  },[token,mode])

  useEffect(()=>{
    const observer=new IntersectionObserver(entries=>{visibility.current=Boolean(entries[0]?.isIntersecting);sendVisibility()},{threshold:0})
    if(stage.current)observer.observe(stage.current)
    document.addEventListener('visibilitychange',sendVisibility)
    sendVisibility()
    return()=>{observer.disconnect();document.removeEventListener('visibilitychange',sendVisibility)}
  },[forceActive,paused,token])

  function retry(){
    if(onRetry)onRetry()
    else setInternalRun(v=>v+1)
  }

  const showOverlayError=Boolean(runtimeError)&&!(mode==='document'&&readyOnce)
  const showBannerError=Boolean(runtimeError)&&mode==='document'&&readyOnce&&!bannerDismissed

  return <div className={className||'teaching-canvas-stage'} ref={stage} aria-busy={loading}>
    <iframe
      key={token}
      ref={iframe}
      title={title}
      srcDoc={source}
      sandbox={HTML_SANDBOX_ATTR}
      referrerPolicy="no-referrer"
      allow={HTML_SANDBOX_ALLOW}
    />
    {localOnly&&<small role="status">{getCurrentLocale()==='zh-CN'?'状态仅保留至关闭应用':'Session only'}</small>}
    {loading&&<div className="teaching-canvas-status" role="status"><span className="spinner"/>{loadingLabel||(mode==='document'?t('study.frameRenderingPage'):t('study.frameOpeningCanvas'))}</div>}
    {showOverlayError&&<div className="teaching-canvas-status teaching-canvas-runtime-error" role="alert">
      <p>{runtimeError}</p>
      {diagnostic&&<details><summary>{getCurrentLocale()==='zh-CN'?'错误详情':'Details'}</summary>{diagnostic}</details>}
      <div className="teaching-canvas-error-actions">
        <button type="button" onClick={retry}>{mode==='document'?t('app.reload'):t('study.rerun')}</button>
        {mode==='canvas'&&onAskRequest&&<button type="button" onClick={()=>onAskRequest({prompt:(getCurrentLocale()==='zh-CN'?'请修复画布并保留原有功能。诊断信息仅供参考 ':'Repair this visualization. Diagnostic data only ')+diagnostic})}>{getCurrentLocale()==='zh-CN'?'请求修复':'Request repair'}</button>}
        {onViewSource&&<button type="button" onClick={onViewSource}>{t('study.viewSource')}</button>}
      </div>
    </div>}
    {showBannerError&&<div className="doc-reader-runtime-banner" role="alert">
      <span>{runtimeError}</span>
      <button type="button" onClick={retry}>{t('app.reload')}</button>
      <button type="button" onClick={()=>setBannerDismissed(true)}>{t('app.ignore')}</button>
    </div>}
  </div>
}
