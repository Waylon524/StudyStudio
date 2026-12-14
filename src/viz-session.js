// Runs only inside the canvas frame or its standalone export.
function createSession(initial, notify) {
 let values=Object.assign(Object.create(null),initial?.values)
 let applying=false,timer
 const controls=()=>Array.from(document.querySelectorAll('input[type=range], input[type=number], input[type=radio], input[type=checkbox], select')).slice(0,60)
 const key=(el,i)=>el.id||(el.name?el.name+(el.type==='radio'?':'+el.value:''):'control'+i)
 const checked=el=>el.type==='checkbox'||el.type==='radio'
 function snapshot(){
  const fields=Object.create(null),labels=Object.create(null)
  controls().forEach((el,i)=>{
   if(el.closest('[data-private]'))return
   const label=el.getAttribute('aria-label')||el.labels?.[0]?.textContent
   if(label)labels[key(el,i)]=label.trim().slice(0,65)
   fields[key(el,i)]=checked(el)?el.checked:el.value.slice(0,160)
  })
  return {fields,values,labels}
 }
 function publish(event){
  if(applying||!notify||event&&!event.isTrusted)return
  clearTimeout(timer)
  if(event?.type==='change')notify(snapshot())
  else timer=setTimeout(()=>notify(snapshot()),90)
 }
 const state={
  get:k=>values[k],
  set(k,v){
   if(typeof k!=='string'||!k||k.length>80||JSON.stringify(v??null).length>1000)return
   if(values[k]===v)return
   values[k]=v
   publish()
  }
 }
 function restore(data){
  if(!data)return
  clearTimeout(timer)
  applying=true
  try{
   values=Object.assign(Object.create(null),data.values)
   controls().forEach((el,i)=>{
    const name=key(el,i)
    if(!Object.hasOwn(data.fields||{},name)||el.closest('[data-private]'))return
    const value=data.fields[name]
    if(checked(el)){
     if(typeof value!=='boolean'||value===el.checked)return
     el.checked=value
    }else{
     if(typeof value!=='string'||el.value===value)return
     if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===value))return
     el.value=value
    }
    for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}))
   })
   dispatchEvent(new CustomEvent('study:restore',{detail:values}))
  }finally{applying=false}
 }
 for(const type of ['input','change'])document.addEventListener(type,publish,true)
 function ready(){
  restore(initial)
  // Repair common fixed-width drawings without scaling every control.
  const root=document.getElementById('study-viz-root')
  if(!root)return
  for(const svg of root.querySelectorAll('svg[width][height]:not([viewBox])')){
   const w=Number(svg.getAttribute('width')),h=Number(svg.getAttribute('height'))
   if(w>100&&h>0)svg.setAttribute('viewBox','0 0 '+w+' '+h)
  }
  if(root.scrollWidth>root.clientWidth+4){
   for(const el of root.querySelectorAll('canvas,svg,img,table,div,section')){
    if(el.getBoundingClientRect().width<=root.clientWidth)continue
    el.style.maxWidth='100%';el.style.minWidth='0'
    if(el.matches('svg,img,canvas'))el.style.height='auto'
   }
   root.style.overflowX='auto'
  }
 }
 return {state,restore,ready}
}
