import {useCallback,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode,type RefObject} from 'react'

export function useReducedMotion(){
 const [reduced,setReduced]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)
 useEffect(()=>{
  if(typeof window==='undefined')return
  const media=window.matchMedia('(prefers-reduced-motion: reduce)')
  const update=()=>setReduced(media.matches)
  media.addEventListener('change',update)
  return()=>media.removeEventListener('change',update)
 },[])
 return reduced
}

export function useAnimatedPresence(open:boolean,durationMs=220){
 const reduced=useReducedMotion()
 const [present,setPresent]=useState(open)
 const [visible,setVisible]=useState(open)
 useLayoutEffect(()=>{
  if(open){
   if(!present){
    setPresent(true)
    return
   }
   if(reduced){
    setVisible(true)
    return
   }
   let frame2=0
   const frame1=requestAnimationFrame(()=>{
    frame2=requestAnimationFrame(()=>setVisible(true))
   })
   return()=>{cancelAnimationFrame(frame1);if(frame2)cancelAnimationFrame(frame2)}
  }
  setVisible(false)
  if(!present)return
  if(reduced){
   setPresent(false)
   return
  }
  const timer=window.setTimeout(()=>setPresent(false),durationMs)
  return()=>window.clearTimeout(timer)
 },[open,present,reduced,durationMs])
 return {present,visible,reduced}
}

export function AnimatedSidebar({open,width,side,keepMounted=false,frameRef,children}:{open:boolean;width:number;side:'left'|'right';keepMounted?:boolean;frameRef?:RefObject<HTMLDivElement|null>;children:ReactNode}){
 const reduced=useReducedMotion()
 const [present,setPresent]=useState(open)
 const [visible,setVisible]=useState(open)
 const [settledClosed,setSettledClosed]=useState(!open)
 const localRef=useRef<HTMLDivElement|null>(null)
 const content=useRef<ReactNode>(children)
 if(open||keepMounted)content.current=children
 else if(!present)content.current=null

 const bindRef=useCallback((node:HTMLDivElement|null)=>{
  localRef.current=node
  if(frameRef)(frameRef as {current:HTMLDivElement|null}).current=node
 },[frameRef])

 useLayoutEffect(()=>{
  if(open){
   if(!present)setPresent(true)
   if(settledClosed)setSettledClosed(false)
   if(reduced){
    setVisible(true)
    return
   }
   if(!present||settledClosed)return
   if(localRef.current?.classList.contains('is-open'))return
   // Force WebKit to commit the un-collapsed width:0 starting frame before toggling .is-open.
   if(localRef.current)void localRef.current.offsetWidth
   let frame2=0
   const frame1=requestAnimationFrame(()=>{
    frame2=requestAnimationFrame(()=>setVisible(true))
   })
   return()=>{cancelAnimationFrame(frame1);if(frame2)cancelAnimationFrame(frame2)}
  }
  setVisible(false)
  if(reduced){
   setSettledClosed(true)
   if(!keepMounted)setPresent(false)
   return
  }
  const timer=window.setTimeout(()=>{
   setSettledClosed(true)
   if(!keepMounted)setPresent(false)
  },240)
  return()=>window.clearTimeout(timer)
 },[open,present,settledClosed,keepMounted,reduced])

 if(!present)return null
 return <div ref={bindRef} className={'studio-panel-frame '+side+(visible?' is-open':'')+(settledClosed&&!open?' is-collapsed':'')} style={{'--panel-width':width+'px'} as CSSProperties} inert={!open} aria-hidden={!open||undefined}>
  <div className="studio-panel-content">{content.current}</div>
 </div>
}

export function AnimatedCollapsible({open,className='',keepMounted=false,durationMs=210,children}:{open:boolean;className?:string;keepMounted?:boolean;durationMs?:number;children:ReactNode}){
 const {present,visible}=useAnimatedPresence(open,durationMs)
 const content=useRef<ReactNode>(children)
 if(open||keepMounted)content.current=children
 else if(!present)content.current=null
 if(!present&&!keepMounted)return null
 return <div className={'ui-collapsible'+(visible?' is-open':'')+(className?' '+className:'')} inert={!open} aria-hidden={!open||undefined}>
  <div className="ui-collapsible-inner">{content.current}</div>
 </div>
}
