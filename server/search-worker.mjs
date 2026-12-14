import {parentPort,workerData} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {LearningStore} from './learning.mjs';
import {MAX_MATERIAL_BYTES} from '../shared/file-limits.mjs';

const SKIP_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic', '.heif', '.bmp', '.svg', '.mp3', '.mp4', '.mov', '.wav', '.zip', '.tar', '.gz']);
const PAGE_MARKER_RE = /(?:^|\n)\[第\s*(\d+)\s*页(?:幻灯片)?\]\s*/g;

function stripHtml(text) {
  return String(text || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSegments(text, ext) {
  const raw = ext === '.html' || ext === '.htm' ? stripHtml(text) : String(text || '');
  if (!raw.trim()) return [];
  const matches = [...raw.matchAll(PAGE_MARKER_RE)];
  if (matches.length && !(ext==='.pdf'&&raw.includes('\f'))) {
    const out = [];
    const prefix=raw.slice(0,matches[0].index).replace(/\s+/g,' ').trim();
    if(prefix)out.push({text:prefix});
    for (let i = 0; i < matches.length; i++) {
      const page = Number(matches[i][1]);
      const start = (matches[i].index || 0) + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : undefined;
      const body = raw.slice(start, end).replace(/\s+/g, ' ').trim();
      if (body && Number.isSafeInteger(page) && page >= 1) out.push({ page, text: body });
    }
    if (out.length) return out;
  }
  if (ext === '.pdf' && raw.includes('\f')) {
    const parts = raw.split('\f');
    const out = [];
    parts.forEach((part, idx) => {
      const body = part.replace(/\s+/g, ' ').trim();
      if (body) out.push({ page: idx + 1, text: body });
    });
    if (out.length) return out;
  }
  return [{ text: raw.replace(/\s+/g, ' ').trim() }];
}

function buildSnippet(text, terms) {
  const lower = text.toLowerCase();
  let firstIdx = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx >= 0 && (firstIdx < 0 || idx < firstIdx)) firstIdx = idx;
  }
  if (firstIdx < 0) return text.slice(0, 140);
  const start = Math.max(0, firstIdx - 42);
  const end = Math.min(text.length, firstIdx + 108);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}


const {root,course,sources,dbPath}=workerData;
const store=new LearningStore({root});
const handle=await fs.open(dbPath,constants.O_RDWR|constants.O_CREAT|constants.O_NOFOLLOW,0o600);
await handle.close();
const db=new DatabaseSync(dbPath);
const byId=new Map(sources.map(s=>[s.id,s]));
const incomplete=[];
const version=st=>JSON.stringify([st.dev,st.ino,st.size,st.ctimeMs,st.mtimeMs]);
db.exec(`PRAGMA temp_store=MEMORY;
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,stamp TEXT,partial INTEGER);
CREATE TABLE IF NOT EXISTS sections(id TEXT,page INTEGER,body TEXT);
CREATE INDEX IF NOT EXISTS byFile ON sections(id);
CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(folded,tokenize='trigram');`);
const insert=db.prepare('INSERT INTO sections VALUES(?,?,?)');
const index=db.prepare('INSERT INTO terms(rowid,folded) VALUES(?,?)');
const dropTerms=db.prepare('DELETE FROM terms WHERE rowid IN (SELECT rowid FROM sections WHERE id=?)');
const dropText=db.prepare('DELETE FROM sections WHERE id=?');
const dropFile=db.prepare('DELETE FROM files WHERE id=?');
const mark=db.prepare('INSERT INTO files VALUES(?,?,?)');
function replace(id,stamp,segments=[],partial=false){
  db.exec('BEGIN IMMEDIATE');
  try{
    dropTerms.run(id);dropText.run(id);dropFile.run(id);
    for(const segment of segments){
      const row=insert.run(id,segment.page||null,segment.text);
      index.run(row.lastInsertRowid,segment.text.toLowerCase());
    }
    if(stamp)mark.run(id,stamp,Number(partial));
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
}

async function extract(source,target,ext){
  const result=await store.readFile(course,source.relativePath,{forIndex:true});
  if(ext!=='.pdf'||result.text?.trim()||!result.warning)return result;
  // A packaged app may have neither Poppler nor a Python PDF library.
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=pdfjs.getDocument({data:new Uint8Array(await fs.readFile(target)),standardFontDataUrl:fileURLToPath(new URL('../../standard_fonts/',import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))),useSystemFonts:false,isEvalSupported:false});
  try{
    const doc=await task.promise,pages=[];
    let chars=0,truncated=false;
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n),content=await page.getTextContent();
      const text=content.items.map(item=>item.str||'').join(' ');
      page.cleanup();pages.push(text);chars+=text.length;
      if(chars>8*1024*1024){truncated=true;break}
    }
    return {text:pages.join('\f'),truncated,warning:result.warning};
  }finally{await task.destroy()}
}
async function update(){
  const cached=new Map(db.prepare('SELECT * FROM files').all().map(row=>[row.id,row]));
  for(const id of cached.keys())if(!byId.has(id))replace(id);
  for(const source of sources){
    const {id,relativePath}=source,ext=path.extname(relativePath).toLowerCase(),prior=cached.get(id);
    if(SKIP_EXTS.has(ext)){if(prior)replace(id);continue}
    let segments,stamp,partial;
    try{
      const target=await store.safePath(course,relativePath);
      const st=await fs.lstat(target);
      if(!st.isFile()||st.size>MAX_MATERIAL_BYTES)throw Error('size');
      stamp=version(st);
      if(prior?.stamp===stamp){if(prior.partial)incomplete.push(source.name);continue}
      const read=await extract(source,target,ext);
      if(version(await fs.lstat(target))!==stamp)throw Error('changed');
      segments=splitSegments(read.text,ext);
      if(!segments.length&&read.warning)throw Error('unreadable');
      partial=!!read.truncated;
    }catch{
      // A transient extractor failure must never turn into a permanent empty hit.
      if(prior)replace(id);
      incomplete.push(source.name);
      continue;
    }
    if(partial)incomplete.push(source.name);
    replace(id,stamp,segments,partial);
  }
}

function find(request){
  if(!request)return null;
  const {query,limit}=request,words=query.toLowerCase().split(/\s+/).slice(0,8);
  const long=words.filter(word=>[...word].length>=3);
  const match=long.map(word=>'"'+word.replaceAll('"','""')+'"').join(' AND ');
  const where=[...(match?['terms MATCH ?']:[]),...words.map(()=>'instr(folded,?)>0')];
  const sql='SELECT s.id,s.page,s.body FROM terms JOIN sections s ON s.rowid=terms.rowid WHERE '+where.join(' AND ');
  const results=[],counts=new Map();
  for(const row of db.prepare(sql).iterate(...(match?[match]:[]),...words)){
    const source=byId.get(row.id),count=counts.get(row.id)||0;
    if(!source||count>=3)continue;
    counts.set(row.id,count+1);
    const {id:sourceId,name,relativePath,folder,kind,mime}=source;
    results.push({sourceId,name,relativePath,folder,kind,mime,...(row.page?{page:row.page}:{}),snippet:buildSnippet(row.body,words)});
    if(results.length>=limit)break;
  }
  return {query,results,indexedFiles:db.prepare('SELECT count(*) AS n FROM files').get().n,incomplete};
}
try{
  await update();
  parentPort.postMessage({ready:true});
  const requests=await new Promise(resolve=>parentPort.once('message',resolve));
  parentPort.postMessage(requests.map(find));
}finally{db.close()}
