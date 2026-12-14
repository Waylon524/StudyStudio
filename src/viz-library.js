// Self-contained renderer. Shared by sandbox and portable HTML.
function vizLibrary(){
 const zh=document.documentElement.lang.startsWith('zh')
 const el=(tag,parent,text,attrs={})=>{
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
  parent.append(n)
  return n
 }
 function timeline(host,seconds,frame){
  const row=el('div',host,null,{class:'viz-row'})
  const btn=el('button',row,'▶',{class:'viz-btn','aria-label':zh?'播放或暂停':'Play or pause'})
  const seek=el('input',row,null,{type:'range',min:0,max:1000,value:0,'aria-label':zh?'进度':'Progress',class:'viz-range'})
  seek.style.flex='1'
  const speed=el('select',row,null,{'aria-label':zh?'速度':'Speed',class:'viz-select'})
  speed.style.width='72px'
  for(const n of [.5,1,2,4])el('option',speed,n+'×',{value:n})
  speed.value='1'
  let raf=null,t=0,last=null
  const stop=()=>{cancelAnimationFrame(raf);last=null;raf=null;btn.textContent='▶'}
  const tick=now=>{
   t=Math.min(1,t+Math.min(100,now-(last??now))*Number(speed.value)/Math.max(100,seconds*1000))
   seek.value=String(Math.round(1000*t));last=now;frame(t)
   if(t>=1){stop();seek.dispatchEvent(new Event('change'))}
   else raf=requestAnimationFrame(tick)
  }
  btn.onclick=()=>{if(raf!==null){stop();StudyViz.state.set('time:'+seek.id,t)}
   else{if(t===1)t=0;btn.textContent='Ⅱ';raf=requestAnimationFrame(tick)}}
  seek.oninput=()=>{t=Number(seek.value)/1000;frame(t)}
  seek.id='clock-'+document.querySelectorAll('[id^="clock-"]').length
  const resume=()=>{const x=StudyViz.state.get('time:'+seek.id);if(Number.isFinite(x)){t=x;seek.value=String(1000*x);frame(x)}}
  seek.onchange=()=>StudyViz.state.set('time:'+seek.id,t)
  addEventListener('study:restore',resume)
  frame(0);resume()
  return {stop,destroy(){stop();removeEventListener('study:restore',resume);row.remove()}}
 }
 function network(host,labels,edges){
  const box=el('div',host);box.style.cssText='position:relative;aspect-ratio:1.45;min-height:180px'
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none')
  svg.style.cssText='position:absolute;inset:0;width:100%;height:100%';box.append(svg)
  const xy=labels.map((_,i)=>{const angle=i*2*Math.PI/labels.length-Math.PI/2;return [50+36*Math.cos(angle),50+36*Math.sin(angle)]})
  const lines=edges.map(([a,b])=>{
   if(!xy[a]||!xy[b])return
   const line=document.createElementNS(ns,'line')
   Object.entries({x1:xy[a][0],y1:xy[a][1],x2:xy[b][0],y2:xy[b][1],stroke:'#ccc','stroke-width':.6}).forEach(([k,v])=>line.setAttribute(k,v))
   svg.append(line);return line
  })
  function select(i){
   nodes.forEach((n,j)=>n.setAttribute('aria-pressed',String(i===j)))
   lines.forEach((l,j)=>l?.setAttribute('stroke',edges[j].includes(i)?'#c8795c':'#d4d2cb'))
  }
  const key='node'+(host.id||document.querySelectorAll('[data-node-host]').length);host.dataset.nodeHost=key
  const nodes=labels.map((label,i)=>{
   const btn=el('button',box,label,{class:'viz-btn'})
   btn.style.cssText='position:absolute;left:'+xy[i][0]+'%;top:'+xy[i][1]+'%;transform:translate(-50%,-50%);max-width:30%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
   btn.title=label;btn.onclick=()=>{select(i);StudyViz.state.set(key,i);host.dispatchEvent(new CustomEvent('study:node',{detail:{index:i,label}}))}
   return btn
  })
  const restore=()=>select(StudyViz.state.get(key)??0)
  restore();addEventListener('study:restore',restore)
  return {select,destroy(){removeEventListener('study:restore',restore);box.remove()}}
 }
 // Orthographic projection, sorted by depth. No external GPU or network dependency.
 function surface(host,fn){
  const c=el('canvas',host,null,{width:1040,height:640,tabindex:0,'aria-label':zh?'拖动或用方向键旋转':'Drag or use arrow keys to rotate'})
  c.style.cssText='width:100%;height:auto;touch-action:none;cursor:grab;display:block'
  const ctx=c.getContext('2d'),key='view'+(host.id||document.querySelectorAll('canvas').length)
  let [a,b]=StudyViz.state.get(key)||[.7,.58],drag
  function draw(){
   ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,520,320)
   const project=([x,y,z])=>{
    const u=x*Math.cos(a)-y*Math.sin(a),v=x*Math.sin(a)+y*Math.cos(a)
    return [260+113*u,160+113*(v*Math.sin(b)-z*Math.cos(b)),v*Math.cos(b)+z*Math.sin(b)]
   }
   const line=(p,q,color,w=1)=>{ctx.strokeStyle=color;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);ctx.stroke()}
   if(fn==='stereo'){
    const atoms=[[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1],[0,0,0]].map((p,i)=>[...project(p.map(n=>n*.61)),i]).sort((p,q)=>p[2]-q[2])
    for(const p of atoms){
     if(p[3]!==4)line([260,160],p,'#837e76',6)
     ctx.fillStyle=['#2c6e63','#c8795c','#3d68a8','#9e7933','#403d39'][p[3]]
     ctx.beginPath();ctx.arc(p[0],p[1],18+p[2]*4,0,Math.PI*2);ctx.fill()
     ctx.fillStyle='#fff';ctx.font='bold 15px system-ui';ctx.textAlign='center';ctx.fillText('ABDEC'[p[3]],p[0],p[1]+5)
    }
    return
   }
   const n=32,grid=[]
   for(let i=0;i<=n;i++){
    const row=[];grid.push(row)
    for(let j=0;j<=n;j++){
     const x=i*2/n-1,y=j*2/n-1,z=fn(x,y)
     row.push(Number.isFinite(z)?[...project([x,y,z]),z]:null)
    }
   }
   const cells=[]
   for(let i=1;i<=n;i++)for(let j=1;j<=n;j++){
    const p=[grid[i-1][j-1],grid[i][j-1],grid[i][j],grid[i-1][j]]
    if(p.every(Boolean))cells.push(p)
   }
   for(const p of cells.sort((x,y)=>x[0][2]-y[0][2])){
    ctx.beginPath();p.forEach(v=>ctx.lineTo(v[0],v[1]));ctx.closePath()
    ctx.fillStyle='hsl('+(172-p[0][3]*85)+' 38% '+(64-p[0][3]*12)+'%)';ctx.fill()
    ctx.lineWidth=.48;ctx.strokeStyle='#ffffffaa';ctx.stroke()
   }
   ctx.fillStyle='#49463f';ctx.font='13px system-ui'
   for(const [i,name] of ['x','y','z'].entries()){
    const p=project([0,1,2].map(j=>j===i?1.18:0));line([260,160],p,'#383531aa');ctx.fillText(name,p[0]+3,p[1])
   }
  }
  function rotate(dx,dy){a+=dx;b=Math.min(1.55,Math.max(-1.55,b+dy));draw();StudyViz.state.set(key,[a,b])}
  c.onpointerdown=e=>{drag=[e.clientX,e.clientY];c.setPointerCapture(e.pointerId)}
  c.onpointermove=e=>{if(drag){rotate((e.clientX-drag[0])*.012,(e.clientY-drag[1])*.012);drag=[e.clientX,e.clientY]}}
  c.onlostpointercapture=()=>{drag=null}
  c.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();rotate(e.key==='ArrowLeft'?-.12:e.key==='ArrowRight'? .12:0,e.key==='ArrowUp'?-.12:e.key==='ArrowDown'? .12:0)}}
  const restore=()=>{[a,b]=StudyViz.state.get(key)||[.7,.58];draw()}
  addEventListener('study:restore',restore);draw()
  return {update(f){fn=f;draw()},destroy(){removeEventListener('study:restore',restore);c.remove()}}
 }
 return {surface,network,timeline}
}
function mountLabs(){
 for(const root of document.querySelectorAll('[data-study-lab]')){
  if(root.dataset.mounted)continue
  root.dataset.mounted='1'
  const kind=root.dataset.studyLab,zh=document.documentElement.lang.startsWith('zh')
  function node(tag,css,text){
   const n=document.createElement(tag);n.className=css||'';n.textContent=text||'';root.append(n);return n
  }
  const stage=node('div','viz-stage is-plain'),caption=node('div','viz-subtitle')
  if(kind==='surface'||kind==='stereo'){
   StudyViz.surface(stage,kind==='surface'?(x,y)=>.72*(x*x-y*y):'stereo')
   caption.textContent=(kind==='surface'?'z = 0.72(x² − y²)':(zh?'正四面体':'Regular tetrahedron')+' · 109.47°')+' · '+(zh?'拖动旋转':'Drag to rotate');continue
  }
  if(kind==='network'){
   let labels=JSON.parse(decodeURIComponent(root.dataset.labels||'%5B%5D'))
   if(!labels.length)labels=['A','B','C','D']
   StudyViz.network(stage,labels,labels.slice(1).map((_,i)=>[i,i+1]))
   stage.addEventListener('study:node',e=>{caption.textContent=e.detail.label});continue
  }
  const controls=node('div','viz-grid viz-grid-2'),inputs=[]
  let plot,phase=0,argument,result
  if(root.dataset.evaluate==='true'){
   const field=node('label','viz-field','x')
   argument=document.createElement('input')
   Object.assign(argument,{type:'number',value:'1',className:'viz-input',id:'argument',step:'any'})
   result=document.createElement('output');field.append(argument,result)
   argument.oninput=()=>update()
  }
  for(const [name,min,max,value,step] of labControls(kind)){
   const label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input')
   label.className='viz-field';input.className='viz-range';input.setAttribute('aria-label',name)
   Object.assign(input,{type:'range',min,max,step,value,id:'param'+inputs.length})
   const line=document.createElement('span')
   line.className='viz-field-header';line.append(name,out);label.htmlFor=input.id
   label.append(line,input);controls.append(label);inputs.push(input)
   input.oninput=()=>{out.textContent=input.value;update()};out.textContent=input.value
  }
  function update(){
   const {domain,fn,formula,xLabel,yLabel}=labFormula(kind,inputs.map(i=>Number(i.value)),phase)
   caption.textContent=formula
   const config={type:'function',domain,xLabel,yLabel,functions:[{fn,label:yLabel}],height:220}
   if(kind==='genetics')config.points=[{x:Number(inputs[0].value),y:fn(Number(inputs[0].value)),label:'2pq'}]
   if(kind==='kinetics'){
    const x=Number(inputs[0].value),y=fn(x)
    Object.assign(config,{points:[{x,y}],vLines:[{x,label:'Km'}],hLines:[{y:Number(inputs[1].value),label:'Vmax'}],yDomain:[0,Number(inputs[1].value)*1.15]})
   }
   if(argument){
    const x=argument.valueAsNumber,y=fn(x)
    const valid=Number.isFinite(y)&&(kind!=='kinetics'||x>=0)&&(kind!=='genetics'||x>=0&&x<=1)
    result.textContent=valid?yLabel+' = '+Number(y.toPrecision(7)):(zh?'输入超出定义域':'Outside domain')
    if(valid&&x>=domain[0]&&x<=domain[1])config.points=[{x,y}]
   }
   if(!plot)plot=StudyViz.chart(stage,config);else plot.update(config)
  }
  if(kind==='wave')StudyViz.timeline(node('div'),5,t=>{phase=t*2*Math.PI;update()})
  else update()
 }
}
function labControls(kind){
 return {
  kinetics:[['Km',.5,20,5,.5],['Vmax',5,150,100,5]],
  wave:[['A',.1,3,1,.1],['k',1,8,2,1]],
  normal:[['μ',-3,3,0,.1],['σ',.2,3,1,.1]],
  quadratic:[['a',-3,3,1,.1],['b',-4,4,0,.1],['c',-5,5,0,.1]],
  genetics:[['p',0,1,.5,.01]],
  titration:[['pKa',1,13,4.76,.01]],
  linear:[['m',-4,4,1,.1],['b',-5,5,0,.1]]
 }[kind]||[]
}
function labFormula(kind,[a,b,c],phase=0){
 switch(kind){
  case 'kinetics':return {domain:[0,50],fn:x=>b*x/(a+x),formula:'v = '+b+' [S] / ('+a+' + [S])',xLabel:'[S]',yLabel:'v'}
  case 'wave':return {domain:[0,2*Math.PI],fn:x=>a*Math.sin(b*x-phase),formula:'y = '+a+' sin('+b+'x − '+phase.toFixed(2)+')',xLabel:'x',yLabel:'y'}
  case 'normal':return {domain:[-10,10],fn:x=>Math.exp(-.5*((x-a)/b)**2)/(b*Math.sqrt(2*Math.PI)),formula:'N('+a+', '+b+'²)',xLabel:'x',yLabel:'f(x)'}
  case 'quadratic':return {domain:[-4,4],fn:x=>a*x*x+b*x+c,formula:'y = '+a+'x² + ('+b+')x + ('+c+')',xLabel:'x',yLabel:'y'}
  case 'genetics':return {domain:[0,1],fn:x=>2*x*(1-x),formula:'p² = '+(a*a).toFixed(3)+'    2pq = '+(2*a*(1-a)).toFixed(3)+'    q² = '+((1-a)**2).toFixed(3),xLabel:'p',yLabel:'2pq'}
  case 'titration':return {domain:[-2,2],fn:x=>a+x,formula:'pH = '+a+' + log₁₀([A⁻]/[HA])',xLabel:'log₁₀([A⁻]/[HA])',yLabel:'pH'}
  case 'linear':return {domain:[-5,5],fn:x=>a*x+b,formula:'y = '+a+'x + ('+b+')',xLabel:'x',yLabel:'y'}
  default:throw Error('Unknown model')
 }
}
