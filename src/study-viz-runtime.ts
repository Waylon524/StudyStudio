// Self-contained, 100% offline visualization design system and runtime
// injected into Study Studio's sandboxed interactive canvases and standalone exports.

export const STUDY_VIZ_BASE_STYLE = `
:root{
  color-scheme:light;
  --bg:#ffffff;
  --surface:#faf9f6;
  --surface-2:#f3f1ec;
  --fg:#2c2a27;
  --fg-muted:#76716a;
  --border:#e6e2da;
  --border-strong:#cfc9be;
  --accent:#c8795c;
  --accent-hover:#b5684c;
  --accent-soft:#fbf1ec;
  --viz-1:#2c6e63;
  --viz-2:#c8795c;
  --viz-3:#3d68a8;
  --viz-4:#b88228;
  --viz-5:#7c5ba6;
  --viz-6:#4b8a5c;
  --viz-positive:#2e7d57;
  --viz-negative:#c24b3a;
  --viz-warning:#b87924;
  --font-sans:-apple-system,BlinkMacSystemFont,"Helvetica Neue","PingFang SC","Segoe UI",sans-serif;
  --font-serif:Georgia,"Songti SC","STSong",serif;
  --font-mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  --radius-sm:6px;
  --radius-md:10px;
  --radius-lg:12px;
}
html{height:auto;background:var(--bg);color:var(--fg);font-family:var(--font-sans);font-size:14px;line-height:1.55;-webkit-font-smoothing:antialiased}
body{margin:0;padding:14px 16px 16px;box-sizing:border-box;min-height:0;background:var(--bg);color:var(--fg)}
html[data-viz-mode="document"] body{min-height:100vh;padding:18px 20px}
*,*::before,*::after{box-sizing:border-box}
canvas,svg,img{max-width:100%}
svg{overflow:visible}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
h1,h2,h3,h4,p{margin-top:0}
h1{font-size:17px;font-weight:600;line-height:1.35;margin-bottom:6px;color:var(--fg)}
h2{font-size:15px;font-weight:600;line-height:1.4;margin-bottom:6px;color:var(--fg)}
h3{font-size:13.5px;font-weight:600;line-height:1.4;margin-bottom:4px;color:var(--fg)}
p{margin-bottom:8px;color:var(--fg)}
p:last-child{margin-bottom:0}
.viz-root{display:flow-root;min-width:0}
.viz-title{font-size:15px;font-weight:600;color:var(--fg);margin:0 0 2px;line-height:1.35}
.viz-subtitle,.viz-caption,.viz-muted{font-size:12px;color:var(--fg-muted);line-height:1.5}
.viz-caption{margin-top:6px}
.tabular-nums{font-variant-numeric:tabular-nums}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

/* Layout helpers */
.viz-stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.viz-stack-sm{display:flex;flex-direction:column;gap:8px;min-width:0}
.viz-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;min-width:0}
.viz-between{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;min-width:0}
.viz-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr));gap:10px;min-width:0}
.viz-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;min-width:0}
.viz-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;min-width:0}
.viz-split{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(200px,1fr);gap:14px;align-items:start;min-width:0}

/* Surfaces */
.viz-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:11px 13px;min-width:0}
.viz-stage{position:relative;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:10px 12px;min-width:0;overflow:hidden}
.viz-stage.is-plain{background:transparent;border:0;padding:0;overflow:visible}
.viz-stat{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:9px 12px;min-width:0}
.viz-stat-label{font-size:11.5px;color:var(--fg-muted);line-height:1.35;margin-bottom:3px}
.viz-stat-value{font-size:19px;font-weight:600;color:var(--fg);line-height:1.25;font-variant-numeric:tabular-nums}
.viz-stat-delta{font-size:11.5px;color:var(--fg-muted);margin-top:3px;font-variant-numeric:tabular-nums}
.viz-callout{background:var(--surface);border-left:3px solid var(--accent);border-radius:0 var(--radius-sm) var(--radius-sm) 0;padding:9px 12px;font-size:12.5px;color:var(--fg);line-height:1.55}
.viz-divider{border:0;border-top:1px solid var(--border);margin:8px 0}
.viz-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:500;line-height:1.45;background:var(--surface-2);color:var(--fg);white-space:nowrap}
.viz-badge.is-accent{background:var(--accent-soft);color:var(--accent-hover)}
.viz-badge.is-positive{background:#ebf6f0;color:var(--viz-positive)}
.viz-badge.is-negative{background:#fdeee9;color:var(--viz-negative)}
.viz-badge.is-warning{background:#fdf4e4;color:var(--viz-warning)}

/* Controls */
.viz-controls{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 14px;padding:10px 12px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md)}
.viz-field{display:flex;flex-direction:column;gap:4px;min-width:130px;flex:1 1 150px}
.viz-field-header{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;color:var(--fg-muted)}
.viz-field-header strong,.viz-field-header output{color:var(--fg);font-weight:600;font-variant-numeric:tabular-nums}
.viz-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:6px 11px;min-height:32px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:#fff;color:var(--fg);font-size:12.5px;font-weight:500;line-height:1.3;transition:background .12s,border-color .12s,color .12s}
.viz-btn:hover:not(:disabled){background:var(--surface-2);border-color:#beb7aa}
.viz-btn:disabled{opacity:.45;cursor:default}
.viz-btn-primary,.viz-btn.is-active,.viz-btn[aria-pressed="true"]{background:var(--fg);border-color:var(--fg);color:#fff}
.viz-btn-primary:hover:not(:disabled),.viz-btn.is-active:hover:not(:disabled),.viz-btn[aria-pressed="true"]:hover:not(:disabled){background:#413e39;border-color:#413e39}
.viz-btn-accent{background:var(--accent);border-color:var(--accent);color:#fff}
.viz-btn-accent:hover:not(:disabled){background:var(--accent-hover);border-color:var(--accent-hover)}
.viz-btn-ghost{border-color:transparent;background:transparent;color:var(--fg-muted)}
button[data-study-followup]{display:inline-flex;align-items:center;gap:5px;width:auto!important;min-height:26px;padding:4px 8px!important;border:0!important;border-radius:7px!important;background:transparent!important;box-shadow:none!important;color:var(--fg-muted)!important;font:500 12px/1.4 system-ui!important}
button[data-study-followup]:hover:not(:disabled){color:var(--fg)!important;background:var(--surface-2)!important}
.viz-btn-ghost:hover:not(:disabled){background:var(--surface-2);color:var(--fg);border-color:transparent}
.viz-seg{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);flex-wrap:wrap}
.viz-seg>button{border:0;border-radius:6px;background:transparent;color:var(--fg-muted);padding:4px 10px;min-height:27px;font-size:12px;font-weight:500;line-height:1.35;transition:background .12s,color .12s}
.viz-seg>button:hover:not(:disabled){color:var(--fg)}
.viz-seg>button.is-active,.viz-seg>button[aria-pressed="true"],.viz-seg>button[aria-selected="true"]{background:#fff;color:var(--fg);box-shadow:0 1px 2px rgba(28,24,18,.08)}
.viz-range{appearance:none;width:100%;height:20px;margin:0;accent-color:var(--accent);cursor:pointer;background:transparent}
.viz-range::-webkit-slider-runnable-track{height:4px;background:#e8e5df;border-radius:3px}
.viz-range::-webkit-slider-thumb{appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:var(--viz-1);border:2px solid white;box-shadow:0 0 0 1px #296e6340,0 1px 3px #0002}
[data-study-lab] .viz-grid{margin:10px 0 4px;gap:16px}
[data-study-lab] .viz-subtitle{text-align:center;font-variant-numeric:tabular-nums;color:var(--viz-1)}
[data-study-lab] .viz-field{min-width:0}
[data-study-lab] .viz-field-header output{font-weight:550}
[data-study-lab] .viz-btn[aria-pressed=true]{background:#e7f0ec;color:#225f50}
.viz-select,.viz-input{width:100%;min-height:32px;padding:5px 9px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:#fff;color:var(--fg);font-size:12.5px}
.viz-select:focus,.viz-input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.viz-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--fg);cursor:pointer;user-select:none}
.viz-check input{accent-color:var(--accent);width:15px;height:15px;margin:0;cursor:pointer}

/* Tabs */
.viz-tabs{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--border);margin-bottom:10px;overflow-x:auto}
.viz-tab{border:0;border-bottom:2px solid transparent;background:transparent;color:var(--fg-muted);padding:7px 11px;font-size:12.5px;font-weight:500;white-space:nowrap;margin-bottom:-1px;transition:color .12s,border-color .12s}
.viz-tab:hover:not(:disabled){color:var(--fg)}
.viz-tab.is-active,.viz-tab[aria-selected="true"]{color:var(--fg);border-bottom-color:var(--accent)}
[role="tabpanel"][hidden]{display:none!important}

/* Tables & Progress */
.viz-table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius-md);background:#fff}
.viz-table{width:100%;border-collapse:collapse;font-size:12.5px}
.viz-table th{text-align:left;font-weight:600;color:var(--fg-muted);background:var(--surface);padding:7px 10px;border-bottom:1px solid var(--border);white-space:nowrap}
.viz-table td{padding:7px 10px;border-bottom:1px solid #efede7;vertical-align:top}
.viz-table tr:last-child td{border-bottom:0}
.viz-table .is-num{text-align:right;font-variant-numeric:tabular-nums}
.viz-progress{width:100%;height:7px;border-radius:999px;background:var(--surface-2);overflow:hidden}
.viz-progress-bar{height:100%;border-radius:999px;background:var(--viz-1);transition:width .18s ease}

/* Charts & Legend */
.viz-chart-shell{position:relative;width:100%;min-width:0}
.viz-chart-header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 12px;margin-bottom:6px}
.viz-chart-svg{display:block;width:100%;height:auto;user-select:none;-webkit-user-select:none}
.viz-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:11.5px;color:var(--fg-muted);margin-top:6px}
.viz-legend-item{display:inline-flex;align-items:center;gap:5px;padding:2px 6px;border:0;border-radius:5px;background:transparent;color:var(--fg-muted);font-size:11.5px;line-height:1.4}
.viz-legend-item:hover{background:var(--surface-2);color:var(--fg)}
.viz-legend-item.is-dim{opacity:.38;text-decoration:line-through}
.viz-legend-swatch{width:10px;height:10px;border-radius:3px;flex-shrink:0}
.viz-legend-line{width:14px;height:2.5px;border-radius:2px;flex-shrink:0}
.viz-tooltip{position:fixed;left:0;top:0;z-index:9999;pointer-events:none;max-width:260px;padding:6px 9px;border-radius:7px;background:rgba(34,32,29,.94);color:#faf9f6;font-size:11.5px;line-height:1.45;box-shadow:0 6px 20px rgba(24,20,16,.18);opacity:0;transform:translate3d(0,0,0);transition:opacity .1s ease;font-variant-numeric:tabular-nums;white-space:pre-line}
.viz-tooltip.is-visible{opacity:1}
.viz-tooltip strong{display:block;font-weight:600;color:#fff;margin-bottom:2px}
.viz-tooltip-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.viz-tooltip-key{display:inline-flex;align-items:center;gap:5px;color:#dedad2}
.viz-tooltip-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0}
.viz-icon{display:inline-block;vertical-align:-0.15em;flex-shrink:0}
tex-math,.viz-math{display:inline-flex;align-items:center;vertical-align:baseline;max-width:100%}
tex-math[display],.viz-math[data-display="true"]{display:flex;justify-content:center;margin:6px 0}
tex-math math,.viz-math math{font-size:1.04em}

.study-canvas-paused *,.study-canvas-paused *::before,.study-canvas-paused *::after{animation-play-state:paused!important}
@media(max-width:560px){
  body{padding:12px}
  .viz-grid-2,.viz-grid-3,.viz-split{grid-template-columns:1fr}
}
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
}
`;

// Injected inside the sandboxed iframe bootstrap AND in standalone HTML exports.
// Never contains literal closing script tags.
export function buildStudyVizRuntimeScript({ standalone = false } = {}): string {
  return `
  const VIZ_PALETTE=['#2c6e63','#c8795c','#3d68a8','#b88228','#7c5ba6','#4b8a5c'];
  const VIZ_ICONS={
    play:'<polygon points="6 4 20 12 6 20 6 4"/>',
    pause:'<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    'rotate-ccw':'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    minus:'<path d="M5 12h14"/>',
    sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    alert:'<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    check:'<path d="M20 6 9 17l-5-5"/>',
    x:'<path d="M18 6 6 18M6 6l12 12"/>',
    'arrow-right':'<path d="M5 12h14M13 5l7 7-7 7"/>',
    'arrow-left':'<path d="M19 12H5M11 19l-7-7 7-7"/>',
    'arrow-up':'<path d="M12 19V5M5 12l7-7 7 7"/>',
    'arrow-down':'<path d="M12 5v14M19 12l-7 7-7-7"/>',
    'chevron-right':'<path d="m9 18 6-6-6-6"/>',
    'chevron-down':'<path d="m6 9 6 6 6-6"/>',
    eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    layers:'<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    sparkles:'<path d="m12 3 1.8 4.8L19 9.5l-4.5 2.4L13 17l-2.3-4.6L6 10.5l4.4-2.3L12 3Z"/><path d="M5 3v4M3 5h4M19 17v4M17 19h4"/>',
    compass:'<circle cx="12" cy="12" r="9"/><polygon points="16 8 14 14 8 16 10 10 16 8"/>',
    zap:'<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    flame:'<path d="M12 3q1 4 4 6.5t3 5.5a7 7 0 1 1-14 0q0-3 2-5.5 1 2 2.5 2.5Q9 8 12 3Z"/>',
    flask:'<path d="M9 3h6M10 3v5.2L4.6 17.5A2 2 0 0 0 6.3 20.5h11.4a2 2 0 0 0 1.7-3L14 8.2V3"/><path d="M7.5 14h9"/>',
    atom:'<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(30 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-30 12 12)"/>',
    chart:'<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
    grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    filter:'<polygon points="22 3 2 3 10 12.5 10 19 14 21 14 12.5 22 3"/>',
    help:'<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><path d="M12 17h.01"/>',
    book:'<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    award:'<circle cx="12" cy="8" r="5"/><path d="m8.5 13-1.5 8 5-2.5 5 2.5-1.5-8"/>',
    send:'<path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/>'
  };
  function makeIconSvg(name,size){
    const body=VIZ_ICONS[String(name||'').trim().toLowerCase()];
    if(!body)return null;
    const px=Math.max(10,Math.min(48,Number(size)||15));
    const doc=new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" width="'+px+'" height="'+px+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="viz-icon" aria-hidden="true">'+body+'</svg>','image/svg+xml');
    return doc.documentElement&&doc.documentElement.localName==='svg'?document.importNode(doc.documentElement,true):null;
  }
  function hydrateIcons(root=document){
    if(!root||!root.querySelectorAll)return;
    const els=root instanceof Element&&root.matches('[data-icon]')?[root,...root.querySelectorAll('[data-icon]')]:[...root.querySelectorAll('[data-icon]')];
    for(const el of els){
      const name=el.getAttribute('data-icon');
      const size=el.getAttribute('data-size')||el.getAttribute('size')||15;
      const key=name+':'+size;
      if(el.__vizIconKey===key)continue;
      const svg=makeIconSvg(name,size);
      if(!svg)continue;
      el.__vizIconKey=key;
      el.replaceChildren(svg);
    }
  }

  // Smart floating tooltip for [data-tooltip] and StudyViz charts
  let tooltipEl=null,tooltipTarget=null;
  function ensureTooltip(){
    if(tooltipEl&&tooltipEl.isConnected)return tooltipEl;
    tooltipEl=document.createElement('div');
    tooltipEl.className='viz-tooltip';
    tooltipEl.setAttribute('role','tooltip');
    (document.body||document.documentElement).appendChild(tooltipEl);
    return tooltipEl;
  }
  function positionTooltipAt(x,y){
    const tip=ensureTooltip();
    const pad=8,vw=window.innerWidth||600,vh=window.innerHeight||400;
    const rect=tip.getBoundingClientRect();
    let left=x-rect.width/2,top=y-rect.height-10;
    if(top<pad)top=y+14;
    if(top+rect.height>vh-pad)top=Math.max(pad,vh-rect.height-pad);
    if(left<pad)left=pad;
    if(left+rect.width>vw-pad)left=Math.max(pad,vw-rect.width-pad);
    tip.style.transform='translate3d('+Math.round(left)+'px,'+Math.round(top)+'px,0)';
  }
  function showTooltipContent(contentNodeOrText,x,y){
    const tip=ensureTooltip();
    if(typeof contentNodeOrText==='string')tip.textContent=contentNodeOrText;
    else tip.replaceChildren(contentNodeOrText);
    tip.classList.add('is-visible');
    positionTooltipAt(x,y);
  }
  function hideTooltip(){
    tooltipTarget=null;
    if(tooltipEl)tooltipEl.classList.remove('is-visible');
  }
  document.addEventListener('pointerover',e=>{
    const el=e.target instanceof Element?e.target.closest('[data-tooltip]'):null;
    if(!el)return;
    const text=el.getAttribute('data-tooltip');
    if(!text)return;
    tooltipTarget=el;
    const r=el.getBoundingClientRect();
    showTooltipContent(text,r.left+r.width/2,r.top);
  },true);
  document.addEventListener('pointerout',e=>{
    if(!tooltipTarget)return;
    const next=e.relatedTarget instanceof Element?e.relatedTarget.closest('[data-tooltip]'):null;
    if(next!==tooltipTarget)hideTooltip();
  },true);
  document.addEventListener('focusin',e=>{
    const el=e.target instanceof Element?e.target.closest('[data-tooltip]'):null;
    if(!el)return;
    const text=el.getAttribute('data-tooltip');
    if(!text)return;
    tooltipTarget=el;
    const r=el.getBoundingClientRect();
    showTooltipContent(text,r.left+r.width/2,r.top);
  },true);
  document.addEventListener('focusout',()=>{if(tooltipTarget)hideTooltip()},true);

  // Auto-wired accessible tabs (.viz-tabs[role="tablist"] or [role="tablist"])
  function activateTab(tab){
    const list=tab.closest('[role="tablist"]');
    if(!list)return;
    const tabs=[...list.querySelectorAll('[role="tab"]')];
    for(const item of tabs){
      const active=item===tab;
      item.setAttribute('aria-selected',active?'true':'false');
      item.classList.toggle('is-active',active);
      item.classList.toggle('active',active);
      const panelId=item.getAttribute('aria-controls');
      if(panelId){
        const panel=document.getElementById(panelId);
        if(panel)panel.hidden=!active;
      }
    }
    tab.dispatchEvent(new CustomEvent('viz:tabchange',{bubbles:true,detail:{id:tab.id,controls:tab.getAttribute('aria-controls')}}));
    scheduleResize();
  }
  document.addEventListener('click',e=>{
    const tab=e.target instanceof Element?e.target.closest('[role="tablist"] [role="tab"]'):null;
    if(tab&&!tab.disabled&&tab.getAttribute('aria-disabled')!=='true')activateTab(tab);
  });
  document.addEventListener('keydown',e=>{
    const tab=e.target instanceof Element?e.target.closest('[role="tablist"] [role="tab"]'):null;
    if(!tab)return;
    const list=tab.closest('[role="tablist"]');
    const tabs=[...list.querySelectorAll('[role="tab"]:not(:disabled)')];
    const idx=tabs.indexOf(tab);
    if(idx<0)return;
    let next=-1;
    if(e.key==='ArrowRight')next=(idx+1)%tabs.length;
    else if(e.key==='ArrowLeft')next=(idx-1+tabs.length)%tabs.length;
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=tabs.length-1;
    if(next>=0){e.preventDefault();tabs[next].focus();activateTab(tabs[next]);}
  });

  // Responsive offline SVG Charting Engine (StudyViz.chart)
  const SVG_NS='http://www.w3.org/2000/svg';
  function svgEl(tag,attrs,text){
    const el=document.createElementNS(SVG_NS,tag);
    if(attrs)for(const k in attrs)if(attrs[k]!==undefined&&attrs[k]!==null)el.setAttribute(k,String(attrs[k]));
    if(text!==undefined&&text!==null)el.textContent=String(text);
    return el;
  }
  function niceNum(range,round){
    if(!Number.isFinite(range)||range<=0)return 1;
    const exp=Math.floor(Math.log10(range)),f=range/Math.pow(10,exp);
    let nf;
    if(round){nf=f<1.5?1:f<3?2:f<7?5:10;}
    else{nf=f<=1?1:f<=2?2:f<=5?5:10;}
    return nf*Math.pow(10,exp);
  }
  function niceScale(minVal,maxVal,maxTicks=5){
    if(!Number.isFinite(minVal)||!Number.isFinite(maxVal))return {min:0,max:1,ticks:[0,0.5,1]};
    if(minVal===maxVal){
      const pad=minVal===0?1:Math.abs(minVal)*0.2;
      minVal-=pad;maxVal+=pad;
    }
    const range=niceNum(maxVal-minVal,false);
    const step=niceNum(range/Math.max(2,maxTicks-1),true);
    const niceMin=Math.floor(minVal/step)*step;
    const niceMax=Math.ceil(maxVal/step)*step;
    const ticks=[];
    const count=Math.min(20,Math.round((niceMax-niceMin)/step));
    for(let i=0;i<=count;i++){
      const v=niceMin+i*step;
      ticks.push(Math.abs(v)<step*1e-9?0:Number(v.toPrecision(10)));
    }
    return {min:niceMin,max:niceMax,ticks};
  }
  function fmtNum(v,unit){
    if(!Number.isFinite(v))return '—';
    const abs=Math.abs(v);
    let s;
    if(abs===0)s='0';
    else if(abs>=1e6||(abs>0&&abs<1e-3))s=v.toExponential(2);
    else if(Number.isInteger(v))s=String(v);
    else if(abs>=100)s=v.toFixed(1).replace(/\\.0$/,'');
    else if(abs>=10)s=v.toFixed(2).replace(/\\.?0+$/,'');
    else s=v.toFixed(3).replace(/\\.?0+$/,'');
    return unit?s+' '+unit:s;
  }
  function smoothPath(pts){
    if(pts.length<2)return '';
    if(pts.length===2)return 'M'+pts[0][0].toFixed(1)+','+pts[0][1].toFixed(1)+'L'+pts[1][0].toFixed(1)+','+pts[1][1].toFixed(1);
    let d='M'+pts[0][0].toFixed(1)+','+pts[0][1].toFixed(1);
    for(let i=0;i<pts.length-1;i++){
      const p0=pts[Math.max(0,i-1)],p1=pts[i],p2=pts[i+1],p3=pts[Math.min(pts.length-1,i+2)];
      const cp1x=p1[0]+(p2[0]-p0[0])/6,cp1y=p1[1]+(p2[1]-p0[1])/6;
      const cp2x=p2[0]-(p3[0]-p1[0])/6,cp2y=p2[1]-(p3[1]-p1[1])/6;
      d+='C'+cp1x.toFixed(1)+','+cp1y.toFixed(1)+' '+cp2x.toFixed(1)+','+cp2y.toFixed(1)+' '+p2[0].toFixed(1)+','+p2[1].toFixed(1);
    }
    return d;
  }
  function buildTipNode(title,rows){
    const box=document.createElement('div');
    if(title){const st=document.createElement('strong');st.textContent=title;box.appendChild(st);}
    for(const r of rows){
      const line=document.createElement('div');line.className='viz-tooltip-row';
      const k=document.createElement('span');k.className='viz-tooltip-key';
      if(r.color){const dot=document.createElement('span');dot.className='viz-tooltip-dot';dot.style.background=r.color;k.appendChild(dot);}
      k.appendChild(document.createTextNode(r.label));
      const v=document.createElement('span');v.textContent=r.value;
      line.append(k,v);box.appendChild(line);
    }
    return box;
  }

  function createChart(target,initialSpec){
    const host=typeof target==='string'?document.querySelector(target):target;
    if(!(host instanceof Element))throw new Error('StudyViz.chart: invalid container');
    let spec=initialSpec||{};
    const hiddenSeries=new Set();
    let ro=null,alive=true,rafId=null;

    function draw(){
      if(!alive)return;
      const type=String(spec.type||spec.kind||'line').toLowerCase();
      const width=Math.max(260,Math.floor(host.getBoundingClientRect().width||560));
      const height=Math.max(150,Math.min(540,Number(spec.height)||(type==='donut'||type==='pie'?230:260)));
      const unit=spec.unit||'';
      const shell=document.createElement('div');
      shell.className='viz-chart-shell';
      if(spec.title||spec.subtitle){
        const hdr=document.createElement('div');hdr.className='viz-chart-header';
        if(spec.title){const t=document.createElement('div');t.className='viz-title';t.textContent=String(spec.title);hdr.appendChild(t);}
        if(spec.subtitle){const s=document.createElement('div');s.className='viz-subtitle';s.textContent=String(spec.subtitle);hdr.appendChild(s);}
        shell.appendChild(hdr);
      }

      const svg=svgEl('svg',{class:'viz-chart-svg',viewBox:'0 0 '+width+' '+height,width:width,height:height,role:'img','aria-label':spec.title||spec.ariaLabel||'Interactive chart'});
      const legendItems=[];

      if(type==='donut'||type==='pie'){
        const rawSegs=Array.isArray(spec.segments)?spec.segments:(Array.isArray(spec.values)?spec.values.map((v,i)=>({label:spec.labels?.[i]||String(i+1),value:v})):[]);
        const segs=rawSegs.map((s,i)=>({label:String(s.label??(i+1)),value:Math.max(0,Number(s.value)||0),color:s.color||VIZ_PALETTE[i%VIZ_PALETTE.length],index:i})).filter(s=>s.value>0);
        const active=segs.filter(s=>!hiddenSeries.has(s.index));
        const total=active.reduce((a,b)=>a+b.value,0)||1;
        const cx=width/2,cy=height/2,R=Math.max(36,Math.min(width,height)/2-18),r=type==='pie'?0:R*(Number.isFinite(spec.innerRadius)?spec.innerRadius:0.58);
        let angle=-Math.PI/2;
        const centerLabel=svgEl('text',{x:cx,y:cy-4,'text-anchor':'middle',fill:'#2c2a27','font-size':'18','font-weight':'600',class:'tabular-nums'},fmtNum(total,unit));
        const centerSub=svgEl('text',{x:cx,y:cy+15,'text-anchor':'middle',fill:'#76716a','font-size':'11'},spec.centerLabel||'总计');
        for(const seg of active){
          const frac=seg.value/total,sweep=frac*Math.PI*2;
          const a0=angle,a1=angle+sweep,mid=(a0+a1)/2;
          angle=a1;
          let pathEl;
          if(frac>=0.9999){
            pathEl=svgEl('circle',{cx,cy,r:(R+r)/2,fill:'none',stroke:seg.color,'stroke-width':R-r});
          }else{
            const large=sweep>Math.PI?1:0;
            const x0=cx+R*Math.cos(a0),y0=cy+R*Math.sin(a0),x1=cx+R*Math.cos(a1),y1=cy+R*Math.sin(a1);
            let d;
            if(r>0){
              const ix1=cx+r*Math.cos(a1),iy1=cy+r*Math.sin(a1),ix0=cx+r*Math.cos(a0),iy0=cy+r*Math.sin(a0);
              d='M'+x0.toFixed(2)+','+y0.toFixed(2)+'A'+R+','+R+' 0 '+large+' 1 '+x1.toFixed(2)+','+y1.toFixed(2)+'L'+ix1.toFixed(2)+','+iy1.toFixed(2)+'A'+r+','+r+' 0 '+large+' 0 '+ix0.toFixed(2)+','+iy0.toFixed(2)+'Z';
            }else{
              d='M'+cx+','+cy+'L'+x0.toFixed(2)+','+y0.toFixed(2)+'A'+R+','+R+' 0 '+large+' 1 '+x1.toFixed(2)+','+y1.toFixed(2)+'Z';
            }
            pathEl=svgEl('path',{d,fill:seg.color,stroke:'#fff','stroke-width':'1.5',style:'cursor:pointer;transition:transform .14s ease'});
          }
          pathEl.addEventListener('pointerenter',e=>{
            if(frac<0.9999)pathEl.setAttribute('transform','translate('+(Math.cos(mid)*5).toFixed(1)+','+(Math.sin(mid)*5).toFixed(1)+')');
            if(r>0){centerLabel.textContent=fmtNum(seg.value,unit);centerSub.textContent=seg.label+' ('+(frac*100).toFixed(1)+'%)';}
            showTooltipContent(buildTipNode(seg.label,[{label:'数值',value:fmtNum(seg.value,unit),color:seg.color},{label:'占比',value:(frac*100).toFixed(1)+'%'}]),e.clientX,e.clientY);
          });
          pathEl.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
          pathEl.addEventListener('pointerleave',()=>{
            pathEl.removeAttribute('transform');
            if(r>0){centerLabel.textContent=fmtNum(total,unit);centerSub.textContent=spec.centerLabel||'总计';}
            hideTooltip();
          });
          svg.appendChild(pathEl);
        }
        if(r>0)svg.append(centerLabel,centerSub);
        for(const s of segs)legendItems.push({index:s.index,label:s.label,color:s.color,line:false});
      }else{
        // Cartesian charts: function, line, area, bar, groupedBar, scatter, histogram
        const padL=spec.yLabel?54:46,padR=16,padT=14,padB=spec.xLabel?40:28;
        const plotW=Math.max(80,width-padL-padR),plotH=Math.max(80,height-padT-padB);
        const plotX1=padL,plotX2=padL+plotW,plotY1=padT,plotY2=padT+plotH;

        const drawGridY=(yScale)=>{
          for(const t of yScale.ticks){
            const py=plotY2-((t-yScale.min)/(yScale.max-yScale.min||1))*plotH;
            svg.appendChild(svgEl('line',{x1:plotX1,x2:plotX2,y1:py.toFixed(1),y2:py.toFixed(1),stroke:t===0&&spec.zeroAxes!==false?'#cfc9be':'#efede7','stroke-width':t===0&&spec.zeroAxes!==false?'1.2':'1'}));
            svg.appendChild(svgEl('text',{x:plotX1-7,y:(py+3.5).toFixed(1),'text-anchor':'end',fill:'#76716a','font-size':'10.5',class:'tabular-nums'},fmtNum(t)));
          }
        };
        const drawAxisLabels=()=>{
          if(spec.xLabel)svg.appendChild(svgEl('text',{x:plotX1+plotW/2,y:height-6,'text-anchor':'middle',fill:'#76716a','font-size':'11'},spec.xLabel));
          if(spec.yLabel)svg.appendChild(svgEl('text',{x:13,y:plotY1+plotH/2,'text-anchor':'middle',fill:'#76716a','font-size':'11',transform:'rotate(-90 13 '+(plotY1+plotH/2)+')'},spec.yLabel));
        };
        const drawRefLines=(xMap,yMap,xDomain,yScale)=>{
          for(const h of spec.hLines||[]){
            const v=Number(h.y);if(!Number.isFinite(v)||v<yScale.min||v>yScale.max)continue;
            const py=yMap(v);
            svg.appendChild(svgEl('line',{x1:plotX1,x2:plotX2,y1:py.toFixed(1),y2:py.toFixed(1),stroke:h.color||'#9c958b','stroke-width':'1.2','stroke-dasharray':h.dashed===false?undefined:'4 4'}));
            if(h.label)svg.appendChild(svgEl('text',{x:plotX2-4,y:(py-4).toFixed(1),'text-anchor':'end',fill:h.color||'#76716a','font-size':'10.5'},h.label));
          }
          for(const vl of spec.vLines||[]){
            const v=Number(vl.x);if(!Number.isFinite(v)||!xDomain||v<xDomain[0]||v>xDomain[1])continue;
            const px=xMap(v);
            svg.appendChild(svgEl('line',{x1:px.toFixed(1),x2:px.toFixed(1),y1:plotY1,y2:plotY2,stroke:vl.color||'#9c958b','stroke-width':'1.2','stroke-dasharray':vl.dashed===false?undefined:'4 4'}));
            if(vl.label)svg.appendChild(svgEl('text',{x:(px+4).toFixed(1),y:(plotY1+11).toFixed(1),'text-anchor':'start',fill:vl.color||'#76716a','font-size':'10.5'},vl.label));
          }
        };

        if(type==='function'){
          const domain=Array.isArray(spec.domain)&&spec.domain.length===2?[Number(spec.domain[0]),Number(spec.domain[1])]:[-5,5];
          const xMin=Math.min(domain[0],domain[1]),xMax=Math.max(domain[0],domain[1])===xMin?xMin+1:Math.max(domain[0],domain[1]);
          const rawFns=Array.isArray(spec.functions)?spec.functions:(Array.isArray(spec.series)?spec.series:[]);
          const fns=rawFns.map((f,i)=>({label:String(f.label||('f'+(i+1)+'(x)')),fn:f.fn,color:f.color||VIZ_PALETTE[i%VIZ_PALETTE.length],dashed:Boolean(f.dashed),fill:Boolean(f.fill),strokeWidth:Number(f.strokeWidth)||2.2,index:i})).filter(f=>typeof f.fn==='function');
          const samples=Math.max(60,Math.min(480,Number(spec.samples)||240));
          const sampled=[];
          let yLo=Infinity,yHi=-Infinity;
          for(const f of fns){
            legendItems.push({index:f.index,label:f.label,color:f.color,line:true});
            if(hiddenSeries.has(f.index))continue;
            const pts=[];
            for(let i=0;i<=samples;i++){
              const xv=xMin+(xMax-xMin)*(i/samples);
              let yv=NaN;try{yv=Number(f.fn(xv))}catch{yv=NaN}
              if(Number.isFinite(yv)){
                pts.push([xv,yv]);
                if(yv<yLo)yLo=yv;if(yv>yHi)yHi=yv;
              }else pts.push(null);
            }
            sampled.push({f,pts});
          }
          for(const pt of spec.points||[]){
            if(Number.isFinite(pt?.y)){if(pt.y<yLo)yLo=pt.y;if(pt.y>yHi)yHi=pt.y;}
          }
          if(Array.isArray(spec.yDomain)&&spec.yDomain.length===2&&Number.isFinite(spec.yDomain[0])&&Number.isFinite(spec.yDomain[1])){yLo=spec.yDomain[0];yHi=spec.yDomain[1];}
          else if(!Number.isFinite(yLo)){yLo=-1;yHi=1;}
          const xScale=niceScale(xMin,xMax,Math.min(7,Math.max(4,Math.floor(plotW/75))));
          const yScale=niceScale(yLo,yHi,5);
          const xMap=x=>plotX1+((x-xMin)/(xMax-xMin))*plotW;
          const yMap=y=>plotY2-((y-yScale.min)/(yScale.max-yScale.min||1))*plotH;
          const ySpan=yScale.max-yScale.min||1;

          drawGridY(yScale);
          for(const xt of xScale.ticks){
            if(xt<xMin-1e-9||xt>xMax+1e-9)continue;
            const px=xMap(xt);
            svg.appendChild(svgEl('line',{x1:px.toFixed(1),x2:px.toFixed(1),y1:plotY1,y2:plotY2,stroke:xt===0&&spec.zeroAxes!==false?'#cfc9be':'#f3f1ec','stroke-width':xt===0&&spec.zeroAxes!==false?'1.2':'1'}));
            svg.appendChild(svgEl('text',{x:px.toFixed(1),y:(plotY2+15).toFixed(1),'text-anchor':'middle',fill:'#76716a','font-size':'10.5',class:'tabular-nums'},fmtNum(xt)));
          }
          const clipId='viz-clip-'+Math.random().toString(36).slice(2,9);
          const defs=svgEl('defs'),cp=svgEl('clipPath',{id:clipId});
          cp.appendChild(svgEl('rect',{x:plotX1,y:plotY1,width:plotW,height:plotH}));
          defs.appendChild(cp);svg.appendChild(defs);
          const curvesGroup=svgEl('g',{'clip-path':'url(#'+clipId+')'});
          for(const {f,pts} of sampled){
            let d='',areaD='',prev=null,segStart=null;
            const baseY=Math.min(plotY2,Math.max(plotY1,yMap(0)));
            const closeArea=()=>{if(f.fill&&segStart&&prev){areaD+='L'+xMap(prev[0]).toFixed(1)+','+baseY.toFixed(1)+'L'+xMap(segStart[0]).toFixed(1)+','+baseY.toFixed(1)+'Z';}segStart=null;};
            for(const p of pts){
              if(!p||Math.abs(p[1])>Math.max(Math.abs(yScale.min),Math.abs(yScale.max))+ySpan*4){closeArea();prev=null;continue;}
              const px=xMap(p[0]),py=yMap(p[1]);
              if(prev&&Math.abs(p[1]-prev[1])>ySpan*2.5){closeArea();prev=null;}
              if(!prev){d+='M'+px.toFixed(1)+','+py.toFixed(1);if(f.fill){areaD+='M'+px.toFixed(1)+','+py.toFixed(1);segStart=p;}}
              else{d+='L'+px.toFixed(1)+','+py.toFixed(1);if(f.fill)areaD+='L'+px.toFixed(1)+','+py.toFixed(1);}
              prev=p;
            }
            closeArea();
            if(f.fill&&areaD)curvesGroup.appendChild(svgEl('path',{d:areaD,fill:f.color,'fill-opacity':'0.13'}));
            if(d)curvesGroup.appendChild(svgEl('path',{d,fill:'none',stroke:f.color,'stroke-width':f.strokeWidth,'stroke-dasharray':f.dashed?'5 4':undefined,'stroke-linejoin':'round','stroke-linecap':'round'}));
          }
          svg.appendChild(curvesGroup);
          drawRefLines(xMap,yMap,[xMin,xMax],yScale);
          for(const pt of spec.points||[]){
            if(!Number.isFinite(pt?.x)||!Number.isFinite(pt?.y))continue;
            const px=xMap(pt.x),py=yMap(pt.y);
            if(px<plotX1-2||px>plotX2+2||py<plotY1-2||py>plotY2+2)continue;
            const col=pt.color||'#c8795c';
            svg.appendChild(svgEl('circle',{cx:px.toFixed(1),cy:py.toFixed(1),r:pt.r||4.2,fill:col,stroke:'#fff','stroke-width':'1.6'}));
            if(pt.label)svg.appendChild(svgEl('text',{x:(px+7).toFixed(1),y:(py-6).toFixed(1),fill:'#2c2a27','font-size':'11','font-weight':'500'},pt.label));
          }
          // Interactive hover crosshair
          const guide=svgEl('line',{y1:plotY1,y2:plotY2,stroke:'#a8a298','stroke-width':'1','stroke-dasharray':'3 3',visibility:'hidden'});
          const dotsGroup=svgEl('g',{visibility:'hidden'});
          const hit=svgEl('rect',{x:plotX1,y:plotY1,width:plotW,height:plotH,fill:'transparent',style:'cursor:crosshair'});
          svg.append(guide,dotsGroup,hit);
          hit.addEventListener('pointermove',e=>{
            const rect=svg.getBoundingClientRect();
            const sx=((e.clientX-rect.left)/Math.max(1,rect.width))*width;
            const xv=Math.min(xMax,Math.max(xMin,xMin+((sx-plotX1)/plotW)*(xMax-xMin)));
            const px=xMap(xv);
            guide.setAttribute('x1',px.toFixed(1));guide.setAttribute('x2',px.toFixed(1));guide.setAttribute('visibility','visible');
            dotsGroup.replaceChildren();dotsGroup.setAttribute('visibility','visible');
            const rows=[];
            for(const {f} of sampled){
              let yv=NaN;try{yv=Number(f.fn(xv))}catch{yv=NaN}
              if(Number.isFinite(yv)){
                const py=yMap(yv);
                if(py>=plotY1&&py<=plotY2)dotsGroup.appendChild(svgEl('circle',{cx:px.toFixed(1),cy:py.toFixed(1),r:4,fill:f.color,stroke:'#fff','stroke-width':'1.5'}));
                rows.push({label:f.label,value:fmtNum(yv,unit),color:f.color});
              }
            }
            if(rows.length)showTooltipContent(buildTipNode((spec.xLabel||'x')+' = '+fmtNum(xv),rows),e.clientX,e.clientY);
          });
          hit.addEventListener('pointerleave',()=>{guide.setAttribute('visibility','hidden');dotsGroup.setAttribute('visibility','hidden');hideTooltip();});
          drawAxisLabels();
        }else if(type==='histogram'){
          const vals=(Array.isArray(spec.values)?spec.values:[]).map(Number).filter(Number.isFinite);
          if(vals.length){
            let lo=Math.min(...vals),hi=Math.max(...vals);
            if(lo===hi){lo-=1;hi+=1;}
            const binCount=Math.max(3,Math.min(30,Number(spec.bins)||Math.min(18,Math.max(6,Math.ceil(Math.log2(vals.length)+1)))));
            const step=(hi-lo)/binCount;
            const counts=new Array(binCount).fill(0);
            for(const v of vals){const idx=Math.min(binCount-1,Math.max(0,Math.floor((v-lo)/step)));counts[idx]++;}
            const yScale=niceScale(0,Math.max(...counts,1),5);
            const xScale=niceScale(lo,hi,Math.min(7,Math.max(4,Math.floor(plotW/75))));
            const xMap=x=>plotX1+((x-lo)/(hi-lo))*plotW;
            const yMap=y=>plotY2-((y-yScale.min)/(yScale.max-yScale.min||1))*plotH;
            drawGridY(yScale);
            for(const xt of xScale.ticks){
              if(xt<lo-1e-9||xt>hi+1e-9)continue;
              svg.appendChild(svgEl('text',{x:xMap(xt).toFixed(1),y:(plotY2+15).toFixed(1),'text-anchor':'middle',fill:'#76716a','font-size':'10.5',class:'tabular-nums'},fmtNum(xt)));
            }
            const col=spec.color||VIZ_PALETTE[0];
            for(let i=0;i<binCount;i++){
              const a=lo+i*step,b=a+step,x0=xMap(a),x1=xMap(b),w=Math.max(2,x1-x0-2),py=yMap(counts[i]),h=Math.max(0,plotY2-py);
              const rect=svgEl('rect',{x:(x0+1).toFixed(1),y:py.toFixed(1),width:w.toFixed(1),height:h.toFixed(1),rx:'2.5',fill:col,'fill-opacity':'0.82',style:'cursor:pointer;transition:fill-opacity .1s'});
              rect.addEventListener('pointerenter',e=>{
                rect.setAttribute('fill-opacity','1');
                showTooltipContent(buildTipNode('['+fmtNum(a)+', '+fmtNum(b)+')',[{label:'频数',value:String(counts[i]),color:col},{label:'占比',value:((counts[i]/vals.length)*100).toFixed(1)+'%'}]),e.clientX,e.clientY);
              });
              rect.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
              rect.addEventListener('pointerleave',()=>{rect.setAttribute('fill-opacity','0.82');hideTooltip();});
              svg.appendChild(rect);
            }
            drawRefLines(xMap,yMap,[lo,hi],yScale);
            drawAxisLabels();
          }
        }else if(type==='scatter'){
          const rawSeries=Array.isArray(spec.series)?spec.series:[{label:spec.label||'数据',points:Array.isArray(spec.points)?spec.points:[],color:spec.color||VIZ_PALETTE[0]}];
          const series=rawSeries.map((s,i)=>({label:String(s.label||('系列 '+(i+1))),points:(Array.isArray(s.points)?s.points:[]).filter(p=>Number.isFinite(Number(p?.x))&&Number.isFinite(Number(p?.y))),color:s.color||VIZ_PALETTE[i%VIZ_PALETTE.length],index:i}));
          let xLo=Infinity,xHi=-Infinity,yLo=Infinity,yHi=-Infinity;
          for(const s of series){
            legendItems.push({index:s.index,label:s.label,color:s.color,line:false});
            if(hiddenSeries.has(s.index))continue;
            for(const p of s.points){const x=Number(p.x),y=Number(p.y);if(x<xLo)xLo=x;if(x>xHi)xHi=x;if(y<yLo)yLo=y;if(y>yHi)yHi=y;}
          }
          if(!Number.isFinite(xLo)){xLo=0;xHi=1;yLo=0;yHi=1;}
          const xScale=niceScale(spec.xMin??xLo,spec.xMax??xHi,Math.min(7,Math.max(4,Math.floor(plotW/75))));
          const yScale=niceScale(spec.yMin??yLo,spec.yMax??yHi,5);
          const xMap=x=>plotX1+((x-xScale.min)/(xScale.max-xScale.min||1))*plotW;
          const yMap=y=>plotY2-((y-yScale.min)/(yScale.max-yScale.min||1))*plotH;
          drawGridY(yScale);
          for(const xt of xScale.ticks){
            const px=xMap(xt);
            svg.appendChild(svgEl('line',{x1:px.toFixed(1),x2:px.toFixed(1),y1:plotY1,y2:plotY2,stroke:'#f3f1ec','stroke-width':'1'}));
            svg.appendChild(svgEl('text',{x:px.toFixed(1),y:(plotY2+15).toFixed(1),'text-anchor':'middle',fill:'#76716a','font-size':'10.5',class:'tabular-nums'},fmtNum(xt)));
          }
          drawRefLines(xMap,yMap,[xScale.min,xScale.max],yScale);
          for(const s of series){
            if(hiddenSeries.has(s.index))continue;
            for(const p of s.points){
              const px=xMap(Number(p.x)),py=yMap(Number(p.y)),rad=Math.max(3,Math.min(18,Number(p.r)||4.5));
              const dot=svgEl('circle',{cx:px.toFixed(1),cy:py.toFixed(1),r:rad,fill:s.color,'fill-opacity':'0.8',stroke:'#fff','stroke-width':'1.2',style:'cursor:pointer'});
              dot.addEventListener('pointerenter',e=>{
                dot.setAttribute('r',String(rad+2));dot.setAttribute('fill-opacity','1');
                showTooltipContent(buildTipNode(p.label||s.label,[{label:spec.xLabel||'x',value:fmtNum(Number(p.x)),color:s.color},{label:spec.yLabel||'y',value:fmtNum(Number(p.y),unit)}]),e.clientX,e.clientY);
              });
              dot.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
              dot.addEventListener('pointerleave',()=>{dot.setAttribute('r',String(rad));dot.setAttribute('fill-opacity','0.8');hideTooltip();});
              svg.appendChild(dot);
            }
          }
          drawAxisLabels();
        }else if((type==='bar'||type==='groupedbar')&&spec.horizontal){
          const rawSeries=Array.isArray(spec.series)?spec.series:[{label:spec.label||spec.xLabel||'数值',values:Array.isArray(spec.values)?spec.values:[],color:spec.color||VIZ_PALETTE[0]}];
          const series=rawSeries.map((s,i)=>({label:String(s.label||('系列 '+(i+1))),values:Array.isArray(s.values)?s.values.map(v=>v===null||v===undefined?null:Number(v)):[],color:s.color||VIZ_PALETTE[i%VIZ_PALETTE.length],index:i}));
          const count=Math.max(1,...series.map(s=>s.values.length),Array.isArray(spec.labels)?spec.labels.length:0);
          const labels=Array.from({length:count},(_,i)=>String(spec.labels?.[i]??(i+1)));
          const active=series.filter(s=>!hiddenSeries.has(s.index));
          for(const s of series)legendItems.push({index:s.index,label:s.label,color:s.color,line:false});
          let xLo=0,xHi=0;
          for(const s of active)for(const v of s.values)if(Number.isFinite(v)){if(v<xLo)xLo=v;if(v>xHi)xHi=v;}
          if(xLo===xHi)xHi=xLo+1;
          const hPadL=Math.min(130,Math.max(64,Math.max(...labels.map(l=>l.length))*7+14));
          const hPlotX1=hPadL,hPlotW=Math.max(80,width-hPadL-22);
          const xScale=niceScale(spec.xMin??xLo,spec.xMax??xHi,Math.min(6,Math.max(3,Math.floor(hPlotW/75))));
          const xMap=v=>hPlotX1+((v-xScale.min)/(xScale.max-xScale.min||1))*hPlotW;
          const zeroX=Math.min(hPlotX1+hPlotW,Math.max(hPlotX1,xMap(0)));
          for(const xt of xScale.ticks){
            const px=xMap(xt);
            svg.appendChild(svgEl('line',{x1:px.toFixed(1),x2:px.toFixed(1),y1:plotY1,y2:plotY2,stroke:xt===0?'#cfc9be':'#efede7','stroke-width':'1'}));
            svg.appendChild(svgEl('text',{x:px.toFixed(1),y:(plotY2+15).toFixed(1),'text-anchor':'middle',fill:'#76716a','font-size':'10.5',class:'tabular-nums'},fmtNum(xt)));
          }
          const rowH=plotH/count,groupH=Math.min(34,rowH*0.72),nS=Math.max(1,active.length),bh=Math.max(4,(groupH-(nS-1)*2)/nS);
          for(let i=0;i<count;i++){
            const cy=plotY1+(i+0.5)*rowH;
            const lbl=labels[i].length>16?labels[i].slice(0,15)+'…':labels[i];
            svg.appendChild(svgEl('text',{x:(hPlotX1-8).toFixed(1),y:(cy+3.5).toFixed(1),'text-anchor':'end',fill:'#5c5852','font-size':'11'},lbl));
            active.forEach((s,si)=>{
              const v=s.values[i];if(!Number.isFinite(v))return;
              const by=cy-groupH/2+si*(bh+2),px=xMap(v),left=Math.min(px,zeroX),bw=Math.max(1,Math.abs(px-zeroX));
              const rect=svgEl('rect',{x:left.toFixed(1),y:by.toFixed(1),width:bw.toFixed(1),height:bh.toFixed(1),rx:'3',fill:s.color,'fill-opacity':'0.88',style:'cursor:pointer;transition:fill-opacity .1s'});
              rect.addEventListener('pointerenter',e=>{
                rect.setAttribute('fill-opacity','1');
                showTooltipContent(buildTipNode(labels[i],[{label:s.label,value:fmtNum(v,unit),color:s.color}]),e.clientX,e.clientY);
              });
              rect.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
              rect.addEventListener('pointerleave',()=>{rect.setAttribute('fill-opacity','0.88');hideTooltip();});
              svg.appendChild(rect);
            });
          }
          if(spec.xLabel)svg.appendChild(svgEl('text',{x:hPlotX1+hPlotW/2,y:height-6,'text-anchor':'middle',fill:'#76716a','font-size':'11'},spec.xLabel));
        }else{
          // Categorical line, area, bar, groupedBar
          const rawSeries=Array.isArray(spec.series)?spec.series:[{label:spec.label||spec.yLabel||'数值',values:Array.isArray(spec.values)?spec.values:[],color:spec.color||VIZ_PALETTE[0],area:type==='area'}];
          const series=rawSeries.map((s,i)=>({label:String(s.label||('系列 '+(i+1))),values:Array.isArray(s.values)?s.values.map(v=>v===null||v===undefined?null:Number(v)):[],color:s.color||VIZ_PALETTE[i%VIZ_PALETTE.length],dashed:Boolean(s.dashed),area:s.area??(type==='area'),index:i}));
          const count=Math.max(1,...series.map(s=>s.values.length),Array.isArray(spec.labels)?spec.labels.length:0);
          const labels=Array.from({length:count},(_,i)=>String(spec.labels?.[i]??(i+1)));
          const active=series.filter(s=>!hiddenSeries.has(s.index));
          for(const s of series)legendItems.push({index:s.index,label:s.label,color:s.color,line:type==='line'||type==='area'});
          let yLo=type==='bar'||type==='groupedbar'?0:Infinity,yHi=type==='bar'||type==='groupedbar'?0:-Infinity;
          if(spec.stacked&&(type==='bar'||type==='groupedbar')){
            for(let i=0;i<count;i++){
              let pos=0,neg=0;
              for(const s of active){const v=s.values[i];if(Number.isFinite(v)){if(v>=0)pos+=v;else neg+=v;}}
              if(pos>yHi)yHi=pos;if(neg<yLo)yLo=neg;
            }
          }else{
            for(const s of active)for(const v of s.values)if(Number.isFinite(v)){if(v<yLo)yLo=v;if(v>yHi)yHi=v;}
          }
          if(!Number.isFinite(yLo)){yLo=0;yHi=1;}
          const yScale=niceScale(spec.yMin??yLo,spec.yMax??yHi,5);
          const yMap=y=>plotY2-((y-yScale.min)/(yScale.max-yScale.min||1))*plotH;
          const xAt=i=>count===1?plotX1+plotW/2:(type==='bar'||type==='groupedbar'?plotX1+(i+0.5)*(plotW/count):plotX1+(i/(count-1))*plotW);
          drawGridY(yScale);
          const maxLabels=Math.max(2,Math.floor(plotW/56));
          const labelStep=Math.max(1,Math.ceil(count/maxLabels));
          for(let i=0;i<count;i++){
            if(i%labelStep!==0&&i!==count-1)continue;
            const txt=labels[i].length>14?labels[i].slice(0,13)+'…':labels[i];
            svg.appendChild(svgEl('text',{x:xAt(i).toFixed(1),y:(plotY2+15).toFixed(1),'text-anchor':'middle',fill:'#76716a','font-size':'10.5'},txt));
          }
          drawRefLines(null,yMap,null,yScale);
          const zeroY=Math.min(plotY2,Math.max(plotY1,yMap(0)));

          if(type==='bar'||type==='groupedbar'){
            const groupW=Math.min(64,(plotW/count)*0.72);
            const nS=Math.max(1,active.length);
            for(let i=0;i<count;i++){
              const cx=xAt(i);
              if(spec.stacked){
                let accPos=0,accNeg=0;
                for(const s of active){
                  const v=s.values[i];if(!Number.isFinite(v))continue;
                  const y0=v>=0?yMap(accPos):yMap(accNeg),y1=v>=0?yMap(accPos+v):yMap(accNeg+v);
                  if(v>=0)accPos+=v;else accNeg+=v;
                  const top=Math.min(y0,y1),bh=Math.max(1,Math.abs(y1-y0));
                  const rect=svgEl('rect',{x:(cx-groupW/2).toFixed(1),y:top.toFixed(1),width:groupW.toFixed(1),height:bh.toFixed(1),rx:'2',fill:s.color,style:'cursor:pointer'});
                  rect.addEventListener('pointerenter',e=>showTooltipContent(buildTipNode(labels[i],active.map(sr=>({label:sr.label,value:fmtNum(sr.values[i],unit),color:sr.color}))),e.clientX,e.clientY));
                  rect.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
                  rect.addEventListener('pointerleave',hideTooltip);
                  svg.appendChild(rect);
                }
              }else{
                const bw=Math.max(4,(groupW-(nS-1)*3)/nS);
                active.forEach((s,si)=>{
                  const v=s.values[i];if(!Number.isFinite(v))return;
                  const bx=cx-groupW/2+si*(bw+3),py=yMap(v),top=Math.min(py,zeroY),bh=Math.max(1,Math.abs(py-zeroY));
                  const rect=svgEl('rect',{x:bx.toFixed(1),y:top.toFixed(1),width:bw.toFixed(1),height:bh.toFixed(1),rx:'3',fill:s.color,'fill-opacity':'0.88',style:'cursor:pointer;transition:fill-opacity .1s'});
                  rect.addEventListener('pointerenter',e=>{
                    rect.setAttribute('fill-opacity','1');
                    showTooltipContent(buildTipNode(labels[i],[{label:s.label,value:fmtNum(v,unit),color:s.color}]),e.clientX,e.clientY);
                  });
                  rect.addEventListener('pointermove',e=>positionTooltipAt(e.clientX,e.clientY));
                  rect.addEventListener('pointerleave',()=>{rect.setAttribute('fill-opacity','0.88');hideTooltip();});
                  svg.appendChild(rect);
                });
              }
            }
          }else{
            for(const s of active){
              const pts=[];
              for(let i=0;i<count;i++){const v=s.values[i];if(Number.isFinite(v))pts.push([xAt(i),yMap(v),i,v]);}
              if(!pts.length)continue;
              const d=spec.smooth?smoothPath(pts):pts.map((p,idx)=>(idx===0?'M':'L')+p[0].toFixed(1)+','+p[1].toFixed(1)).join('');
              if(s.area&&pts.length>=2){
                const areaD=d+'L'+pts[pts.length-1][0].toFixed(1)+','+zeroY.toFixed(1)+'L'+pts[0][0].toFixed(1)+','+zeroY.toFixed(1)+'Z';
                svg.appendChild(svgEl('path',{d:areaD,fill:s.color,'fill-opacity':'0.13'}));
              }
              svg.appendChild(svgEl('path',{d,fill:'none',stroke:s.color,'stroke-width':'2.2','stroke-dasharray':s.dashed?'5 4':undefined,'stroke-linejoin':'round','stroke-linecap':'round'}));
              if(spec.points!==false&&count<=28){
                for(const p of pts)svg.appendChild(svgEl('circle',{cx:p[0].toFixed(1),cy:p[1].toFixed(1),r:'3.2',fill:s.color,stroke:'#fff','stroke-width':'1.2'}));
              }
            }
            const guide=svgEl('line',{y1:plotY1,y2:plotY2,stroke:'#a8a298','stroke-width':'1','stroke-dasharray':'3 3',visibility:'hidden'});
            const dotsGroup=svgEl('g',{visibility:'hidden'});
            const hit=svgEl('rect',{x:plotX1,y:plotY1,width:plotW,height:plotH,fill:'transparent',style:'cursor:crosshair'});
            svg.append(guide,dotsGroup,hit);
            hit.addEventListener('pointermove',e=>{
              const rect=svg.getBoundingClientRect();
              const sx=((e.clientX-rect.left)/Math.max(1,rect.width))*width;
              const idx=count<=1?0:Math.max(0,Math.min(count-1,Math.round(((sx-plotX1)/plotW)*(count-1))));
              const px=xAt(idx);
              guide.setAttribute('x1',px.toFixed(1));guide.setAttribute('x2',px.toFixed(1));guide.setAttribute('visibility','visible');
              dotsGroup.replaceChildren();dotsGroup.setAttribute('visibility','visible');
              const rows=[];
              for(const s of active){
                const v=s.values[idx];
                if(Number.isFinite(v)){
                  dotsGroup.appendChild(svgEl('circle',{cx:px.toFixed(1),cy:yMap(v).toFixed(1),r:'4.5',fill:s.color,stroke:'#fff','stroke-width':'1.6'}));
                  rows.push({label:s.label,value:fmtNum(v,unit),color:s.color});
                }
              }
              if(rows.length)showTooltipContent(buildTipNode(labels[idx],rows),e.clientX,e.clientY);
            });
            hit.addEventListener('pointerleave',()=>{guide.setAttribute('visibility','hidden');dotsGroup.setAttribute('visibility','hidden');hideTooltip();});
          }
          drawAxisLabels();
        }
      }

      shell.appendChild(svg);
      if(legendItems.length>1&&spec.legend!==false){
        const leg=document.createElement('div');leg.className='viz-legend';
        for(const item of legendItems){
          const btn=document.createElement('button');
          btn.type='button';
          btn.className='viz-legend-item'+(hiddenSeries.has(item.index)?' is-dim':'');
          const sw=document.createElement('span');
          sw.className=item.line?'viz-legend-line':'viz-legend-swatch';
          sw.style.background=item.color;
          btn.append(sw,document.createTextNode(item.label));
          btn.addEventListener('click',()=>{
            if(hiddenSeries.has(item.index))hiddenSeries.delete(item.index);
            else if(hiddenSeries.size<legendItems.length-1)hiddenSeries.add(item.index);
            draw();
          });
          leg.appendChild(btn);
        }
        shell.appendChild(leg);
      }
      host.replaceChildren(shell);
      scheduleResize();
    }

    draw();
    if(typeof ResizeObserver==='function'){
      let lastW=Math.floor(host.getBoundingClientRect().width||0);
      ro=new ResizeObserver(()=>{
        const w=Math.floor(host.getBoundingClientRect().width||0);
        if(Math.abs(w-lastW)>=8){
          lastW=w;
          if(rafId)cancelAnimationFrame(rafId);
          rafId=requestAnimationFrame(draw);
        }
      });
      ro.observe(host);
    }
    return {
      update(nextSpec){spec=nextSpec||{};draw();},
      destroy(){alive=false;if(rafId)cancelAnimationFrame(rafId);ro?.disconnect();host.replaceChildren();}
    };
  }

  ${standalone ? `
  function scheduleResize(){}
  const renderMath=async(el,tex,opts)=>{
    const src=String(tex||'').trim()
    const display=opts?.display||el.hasAttribute('display')||el.dataset.display==='true'
    const cached=typeof assets!=='undefined'&&assets.get((display?'D:':'I:')+src)
    if(cached)el.innerHTML=cached;else el.textContent=src
    return cached||''
  }
  const hydrateMath=(root=document)=>{
    for(const el of root.querySelectorAll('tex-math,[data-tex]'))void renderMath(el,el.dataset.tex||el.getAttribute('tex')||el.textContent)
  };
  const askFollowUp=()=>{};
  const reportState=()=>{};
  ` : `
  // Host-bridged KaTeX MathML rendering (<tex-math> / StudyViz.math)
  const mathPending=new Map(),mathCache=new Map();
  let mathReqSeq=0,mathMountSeq=0;
  function renderMathRaw(tex,display){
    const src=String(tex??'').trim();
    if(!src)return Promise.resolve('');
    const key=(display?'D:':'I:')+src,cached=mathCache.get(key);
    if(cached)return cached;
    const promise=new Promise((resolve,reject)=>{
      const requestId='m'+(++mathReqSeq);
      const timer=setTimeout(()=>{mathPending.delete(requestId);if(mathCache.get(key)===promise)mathCache.delete(key);reject(new Error('Math render timeout'))},12000);
      mathPending.set(requestId,{resolve:val=>{clearTimeout(timer);resolve(val)},reject:err=>{clearTimeout(timer);if(mathCache.get(key)===promise)mathCache.delete(key);reject(err)}});
      send('math-render',{requestId,tex:src,display:Boolean(display)});
    });
    mathCache.set(key,promise);
    return promise;
  }
  async function renderMath(el,tex,opts){
    if(!(el instanceof Element))return '';
    const display=Boolean(opts?.display||el.hasAttribute('display')||el.getAttribute('data-display')==='true');
    const src=String(tex??'').trim();
    const seq=++mathMountSeq;el.__vizMathSeq=seq;
    if(!src){el.replaceChildren();return '';}
    try{
      const html=await renderMathRaw(src,display);
      if(el.__vizMathSeq!==seq)return html;
      const doc=new DOMParser().parseFromString('<div xmlns="http://www.w3.org/1999/xhtml">'+html+'</div>','application/xhtml+xml');
      const mathNode=doc.querySelector('math');
      if(mathNode){el.replaceChildren(document.importNode(mathNode,true));scheduleResize();return html;}
      el.textContent=src;
      return html;
    }catch{
      if(el.__vizMathSeq===seq)el.textContent=src;
      return '';
    }
  }
  function hydrateMath(root=document){
    if(!root||!root.querySelectorAll)return Promise.resolve();
    const targets=[];
    if(root instanceof Element&&root.matches('tex-math,[data-tex]'))targets.push(root);
    targets.push(...root.querySelectorAll('tex-math,[data-tex]'));
    return Promise.all(targets.map(el=>{
      let tex=el.getAttribute('data-tex')??el.getAttribute('tex');
      if(tex===null){tex=(el.textContent||'').trim();if(tex)el.setAttribute('data-tex',tex);}
      const display=el.hasAttribute('display')||el.getAttribute('data-display')==='true';
      const key=(display?'D:':'I:')+String(tex||'').trim();
      if(!tex||el.__vizMathKey===key)return Promise.resolve();
      el.__vizMathKey=key;
      return renderMath(el,tex,{display});
    }));
  }

  // Trusted user gesture tracking for StudyViz.ask
  let lastTrustedGestureAt=0;
  for(const ev of ['click','pointerup','keydown'])document.addEventListener(ev,e=>{if(e.isTrusted)lastTrustedGestureAt=Date.now();},true);
  function askFollowUp(prompt,title){
    const text=typeof prompt==='string'?prompt.trim():'';
    if(!text||text.length>800)return false;
    if(Date.now()-lastTrustedGestureAt>2000)return false;
    send('ask',{prompt:text,...(typeof title==='string'&&title.trim()?{title:title.trim().slice(0,160)}:{})});
    return true;
  }
  function reportState(label,value){
    const lbl=typeof label==='string'?label.trim().slice(0,120):'';
    if(!lbl)return;
    send('report',{label:lbl,...(value===undefined?{}:{value:String(value).slice(0,1000)})});
  }

  // Smart auto-height reporting for mode="canvas"
  let lastReportedHeight=0,resizeTimer=null,resizeCount=0,resizeWindowStart=0;
  function measureHeight(){
    const root=document.getElementById('study-viz-root');
    if(root){
      const cs=getComputedStyle(document.body);
      const pad=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0);
      const rectH=Math.ceil(root.getBoundingClientRect().height+pad);
      const scrollH=Math.ceil(root.scrollHeight+pad);
      return Math.max(rectH,scrollH);
    }
    const body=document.body;
    if(!body)return 0;
    const cs=getComputedStyle(body);
    const hVal=cs.height;
    // Legacy full-viewport docs with explicit 100vh/100% shouldn't oscillate
    const rawStyle=document.documentElement.getAttribute('data-viz-full-doc')==='true';
    if(rawStyle&&body.scrollHeight<=window.innerHeight+2&&body.scrollHeight>=window.innerHeight-2)return 0;
    const rect=Math.ceil(body.getBoundingClientRect().height);
    const scroll=Math.ceil(body.scrollHeight);
    if(hVal==='0px'&&scroll<120)return 0;
    return Math.max(rect,scroll);
  }
  function emitResize(){
    if(document.documentElement.getAttribute('data-viz-mode')!=='canvas')return;
    const now=Date.now();
    if(now-resizeWindowStart>1500){resizeWindowStart=now;resizeCount=0;}
    if(++resizeCount>12)return;
    const h=measureHeight();
    if(!Number.isFinite(h)||h<80)return;
    const clamped=Math.max(140,Math.min(1200,Math.ceil(h)+2));
    if(Math.abs(clamped-lastReportedHeight)<4)return;
    lastReportedHeight=clamped;
    send('resize',{height:clamped});
  }
  function scheduleResize(){
    if(document.documentElement.getAttribute('data-viz-mode')!=='canvas')return;
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>nativeRAF(emitResize),40);
  }
  `}

  window.StudyViz=Object.freeze({
    ...(typeof vizExtras==='undefined'?{}:vizExtras),
    chart:createChart,
    icon:makeIconSvg,
    hydrateIcons,
    math:renderMath,
    hydrateMath,
    ask:askFollowUp,
    report:reportState,
    measureHeight:${standalone ? '()=>document.body?.scrollHeight||0' : 'measureHeight'},
    palette:Object.freeze([...VIZ_PALETTE]),
  });

  const startViz=()=>{
    // Older canvases used the generic drill-down label without a shared class.
    for(const button of document.querySelectorAll('button')){
      if(/^(深入理解|深入讨论|Dive deeper|Explore further)$/i.test(button.textContent.trim()))button.setAttribute('data-study-followup','');
    }
    hydrateIcons(document);
    void hydrateMath(document);
    ${standalone ? '' : `
    if(typeof ResizeObserver==='function'&&document.documentElement.getAttribute('data-viz-mode')==='canvas'){
      const target=document.getElementById('study-viz-root')||document.body;
      if(target){const ro=new ResizeObserver(()=>scheduleResize());ro.observe(target);}
    }
    if(typeof MutationObserver==='function'&&document.documentElement){
      const obs=new MutationObserver(mutations=>{
        let changed=false;
        for(const m of mutations){
          if(m.type==='childList'){
            for(const n of m.addedNodes){if(n instanceof Element){hydrateIcons(n);void hydrateMath(n);changed=true;}}
          }else if(m.type==='attributes'&&m.target instanceof Element){
            if(m.attributeName==='data-icon'||m.attributeName==='data-size')hydrateIcons(m.target);
            if(m.attributeName==='data-tex'||m.attributeName==='tex'||m.attributeName==='display')void hydrateMath(m.target);
          }
        }
        if(changed)scheduleResize();
      });
      obs.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-icon','data-size','data-tex','tex','display']});
    }
    window.addEventListener('load',()=>scheduleResize(),{once:true});
    setTimeout(scheduleResize,120);
    setTimeout(scheduleResize,450);
    `}
  };
`;
}
