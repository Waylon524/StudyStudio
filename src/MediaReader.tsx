import {useEffect,useState} from 'react'
import {Download,FileSpreadsheet,Image as ImageIcon,MessageSquareQuote,RotateCcw,X,ZoomIn,ZoomOut} from 'lucide-react'
import type {Source} from './CourseContextPanel'
import {tCurrent,useI18n} from './i18n'
import './document-reader.css'

type SpreadsheetCell={
  address:string
  type:string
  value:string|number|boolean|null
  formula?:string|null
  cached?:boolean
  truncated?:boolean
}
type SpreadsheetRow={row:number;cells:SpreadsheetCell[]}
type SpreadsheetData={
  sheet?:string
  sheets?:Array<{name:string;state?:string}>
  returnedRange?:string
  rows?:SpreadsheetRow[]
  truncated?:boolean
  warnings?:string[]
}

type Props={
  kind:'image'|'spreadsheet'
  courseId:string
  source:Source
  onClose:()=>void
  onAskAboutDocument?:(source:Source)=>void
}

function columnLetters(index:number){
  let result='',n=index
  while(n>0){
    const rest=(n-1)%26
    result=String.fromCharCode(65+rest)+result
    n=Math.floor((n-1)/26)
  }
  return result
}

import {readDraft,writeDraft} from './drafts'

export function MediaReader({kind,courseId,source,onClose,onAskAboutDocument}:Props){
  const {t,folderDisplayName}=useI18n()
  const key='study-studio:media:'+courseId+':'+source.id
  const [saved]=useState(()=>readDraft<{zoom:number,activeSheet:string}>(key))
  const [zoom,setZoom]=useState(saved?.zoom||1)
  const [activeSheet,setActiveSheet]=useState<string>(saved?.activeSheet||'')
  const [table,setTable]=useState<SpreadsheetData|null>(null)
  const [loading,setLoading]=useState(kind==='spreadsheet')
  const [error,setError]=useState('')
  const [reloadCount,setReloadCount]=useState(0)

  const fileUrl=source.url||`/api/courses/${encodeURIComponent(courseId)}/sources/${encodeURIComponent(source.id)}/file`
  const downloadUrl=fileUrl+'?download=1'
  const folderLabel=source.folder?folderDisplayName(source.folder):''

  useEffect(()=>{writeDraft(key,{zoom,activeSheet})},[key,zoom,activeSheet])

  useEffect(()=>{
    if(kind!=='spreadsheet')return
    setLoading(true);setError('')
    const controller=new AbortController()
    const params=new URLSearchParams({sourceId:source.id,rowLimit:'120',columnLimit:'30'})
    if(activeSheet)params.set('sheet',activeSheet)
    fetch(`/api/courses/${encodeURIComponent(courseId)}/spreadsheet?${params.toString()}`,{signal:controller.signal})
      .then(async res=>{
        const value=await res.json()
        if(!res.ok)throw new Error(value.error||tCurrent('doc.readSheetFailed'))
        return value as SpreadsheetData
      })
      .then(value=>{
        if(controller.signal.aborted)return
        setTable(value)
        if(!activeSheet&&value.sheet)setActiveSheet(value.sheet)
      })
      .catch(err=>{
        if(err.name==='AbortError')return
        setError(err.message||tCurrent('doc.readSheetFailed'))
      })
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return()=>controller.abort()
  },[kind,courseId,source.id,activeSheet,reloadCount])

  const colCount=table?.rows?.[0]?.cells?.length||0

  return <section className={'doc-reader doc-reader-'+kind} aria-label={kind==='image'?t('doc.readingImageAria',{name:source.name}):t('doc.readingSheetAria',{name:source.name})}>
    <header className="doc-reader-header">
      <span className={'doc-reader-badge '+(kind==='image'?'is-image':'is-sheet')} aria-hidden="true">
        {kind==='image'?<ImageIcon size={15}/>:<FileSpreadsheet size={15}/>}
      </span>
      <div className="doc-reader-heading">
        <strong className="doc-reader-title" title={source.relativePath}>{source.name}</strong>
        {folderLabel&&<span className="doc-reader-folder" title={folderLabel}>{folderLabel}</span>}
      </div>
      <div className="doc-reader-actions">
        {onAskAboutDocument&&<button type="button" className="doc-reader-pill-btn" onClick={()=>onAskAboutDocument(source)} title={t('doc.ask')}><MessageSquareQuote size={14}/><span>{t('doc.ask')}</span></button>}
        {kind==='image'&&<>
          <button type="button" className="doc-reader-icon" aria-label={t('doc.zoomOut')} title={t('doc.zoomOut')} disabled={zoom<=0.5} onClick={()=>setZoom(z=>Math.max(0.5,Number((z-0.25).toFixed(2))))}><ZoomOut size={15}/></button>
          <button type="button" className="doc-reader-pill-btn" onClick={()=>setZoom(1)} title={t('doc.zoomReset')}>{Math.round(zoom*100)}%</button>
          <button type="button" className="doc-reader-icon" aria-label={t('doc.zoomIn')} title={t('doc.zoomIn')} disabled={zoom>=3} onClick={()=>setZoom(z=>Math.min(3,Number((z+0.25).toFixed(2))))}><ZoomIn size={15}/></button>
        </>}
        {kind==='spreadsheet'&&<button type="button" className="doc-reader-icon" aria-label={t('doc.refreshDoc')} title={t('doc.refreshDoc')} disabled={loading} onClick={()=>setReloadCount(v=>v+1)}><RotateCcw size={15} className={loading?'doc-reader-spin':undefined}/></button>}
        <a className="doc-reader-icon" href={downloadUrl} download={source.name} aria-label={t('pdf.downloadNamed',{name:source.name})} title={t('pdf.downloadNamed',{name:source.name})}><Download size={16}/></a>
        <button type="button" className="doc-reader-icon" onClick={onClose} aria-label={t('pdf.closeReader')} title={t('pdf.closeReader')}><X size={18}/></button>
      </div>
    </header>

    {kind==='image'
      ?<div className="doc-reader-media-image-stage">
        <img
          src={fileUrl}
          alt={source.name}
          style={zoom===1?undefined:{maxWidth:'none',maxHeight:'none',width:`${Math.round(zoom*100)}%`}}
        />
      </div>
      :<>
        {table?.sheets&&table.sheets.length>1&&<div className="doc-reader-sheet-tabs" role="tablist" aria-label={t('doc.sheetTabsAria')}>
          {table.sheets.map(sheet=><button
            key={sheet.name}
            type="button"
            role="tab"
            aria-selected={(activeSheet||table.sheet)===sheet.name}
            className={(activeSheet||table.sheet)===sheet.name?'is-active':''}
            onClick={()=>setActiveSheet(sheet.name)}
          >{sheet.name}</button>)}
        </div>}
        <div className="doc-reader-body">
          {loading&&!table?<div className="doc-reader-status" role="status"><span className="spinner"/>{t('doc.openingSheet')}</div>
          :error&&!table?<div className="doc-reader-status is-error" role="alert"><p>{error}</p><button type="button" onClick={()=>setReloadCount(v=>v+1)}>{t('app.reload')}</button></div>
          :<div className="doc-reader-table-wrap">
            {error&&<div className="doc-reader-notice is-error" role="alert">{error}</div>}
            {(table?.truncated||table?.returnedRange)&&<div className="doc-reader-notice is-warn" role="status">
              {table.returnedRange?t('doc.sheetRangeInfo',{range:table.returnedRange}):''}
              {table.truncated?` · ${t('doc.sheetTruncated')}`:''}
            </div>}
            {table?.rows&&table.rows.length>0
              ?<table className="doc-reader-data-table">
                <thead>
                  <tr>
                    <th style={{width:44,textAlign:'center',color:'#948d82'}}>#</th>
                    {Array.from({length:colCount},(_,i)=><th key={i}>{columnLetters(i+1)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map(row=><tr key={row.row}>
                    <td style={{textAlign:'center',color:'#948d82',background:'#faf8f4',fontVariantNumeric:'tabular-nums'}}>{row.row}</td>
                    {row.cells.map(cell=><td key={cell.address} title={cell.formula?`=${cell.formula}`:undefined} style={cell.type==='number'?{textAlign:'right',fontVariantNumeric:'tabular-nums'}:undefined}>
                      {cell.value===null||cell.value===undefined?'':typeof cell.value==='boolean'?(cell.value?'TRUE':'FALSE'):String(cell.value)}
                    </td>)}
                  </tr>)}
                </tbody>
              </table>
              :<div className="doc-reader-empty">{t('doc.sheetEmpty')}</div>}
          </div>}
        </div>
      </>}
  </section>
}
