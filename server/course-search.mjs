import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const INDEX_VERSION = 1;
const MAX_CACHE_BYTES = 12 * 1024 * 1024;
const MAX_FILE_TEXT = 160000;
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
  if (matches.length) {
    const out = [];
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

export class CourseSearch {
  constructor({ store }) {
    this.store = store;
    this.locks = new Map();
  }

  async _loadIndex(course) {
    const indexPath = await this.store.safePath(course, '.study-studio/search-index.json');
    try {
      const handle = await fs.open(indexPath, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const st = await handle.stat();
        if (!st.isFile() || st.size > MAX_CACHE_BYTES) return { version: INDEX_VERSION, files: {} };
        const parsed = JSON.parse(await handle.readFile('utf8'));
        if (parsed?.version === INDEX_VERSION && parsed.files && typeof parsed.files === 'object') return parsed;
      } finally {
        await handle.close();
      }
    } catch {}
    return { version: INDEX_VERSION, files: {} };
  }

  async _saveIndex(course, index) {
    const serialized = JSON.stringify(index);
    if (Buffer.byteLength(serialized) > MAX_CACHE_BYTES) return;
    const indexPath = await this.store.safePath(course, '.study-studio/search-index.json');
    const tmpPath = await this.store.safePath(course, `.study-studio/search-index-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(tmpPath, serialized, { flag: 'wx', mode: 0o600 });
      await fs.rename(tmpPath, indexPath);
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  async search(course, query, { limit = 30 } = {}) {
    const normalized = String(query || '').trim();
    if (!normalized) return { query: '', results: [], indexedFiles: 0 };
    if (normalized.length > 200) throw Object.assign(Error('搜索关键词过长。'), { status: 400 });
    const terms = normalized.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const maxResults = Math.max(1, Math.min(80, Number(limit) || 30));

    const sources = await this.store.listSources(course);
    const index = await this._loadIndex(course);
    const activePaths = new Set();
    let dirty = false;

    for (const source of sources) {
      activePaths.add(source.relativePath);
      const ext = path.extname(source.relativePath).toLowerCase();
      if (SKIP_EXTS.has(ext)) continue;
      let st;
      try {
        const target = await this.store.safePath(course, source.relativePath);
        st = await fs.stat(target);
        if (!st.isFile() || st.size > 40 * 1024 * 1024) continue;
      } catch {
        continue;
      }
      const cached = index.files[source.relativePath];
      if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs && Array.isArray(cached.segments)) {
        continue;
      }
      try {
        const read = await this.store.readFile(course, source.relativePath, { limit: MAX_FILE_TEXT });
        const segments = splitSegments(read?.text || '', ext);
        index.files[source.relativePath] = { size: st.size, mtimeMs: st.mtimeMs, segments };
        dirty = true;
      } catch {
        index.files[source.relativePath] = { size: st.size, mtimeMs: st.mtimeMs, segments: [] };
        dirty = true;
      }
    }

    for (const key of Object.keys(index.files)) {
      if (!activePaths.has(key)) {
        delete index.files[key];
        dirty = true;
      }
    }
    if (dirty) await this._saveIndex(course, index);

    const results = [];
    for (const source of sources) {
      const entry = index.files[source.relativePath];
      const segments = entry?.segments || [];
      let fileMatches = 0;
      for (const seg of segments) {
        const hay = seg.text.toLowerCase();
        if (!terms.every(term => hay.includes(term))) continue;
        fileMatches += 1;
        results.push({
          sourceId: source.id,
          name: source.name,
          relativePath: source.relativePath,
          folder: source.folder,
          kind: source.kind,
          mime: source.mime,
          ...(seg.page ? { page: seg.page } : {}),
          snippet: buildSnippet(seg.text, terms),
        });
        if (fileMatches >= 3 || results.length >= maxResults) break;
      }
      if (results.length >= maxResults) break;
    }

    return {
      query: normalized,
      results,
      indexedFiles: Object.keys(index.files).length,
    };
  }
}
