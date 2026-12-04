import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';

const MAX_FILE_BYTES = 256 * 1024;
const MAX_BOOKMARKS = 10000;
const storageError = () => Error('已保存的 PDF 书签无法读取，请保留原文件后重试。');

function normalizeBookmarkPages(rawPages, maxPage) {
  if (!Array.isArray(rawPages)) throw new TypeError('PDF 书签页码列表无效。');
  const set = new Set();
  for (const item of rawPages) {
    if (!Number.isSafeInteger(item) || item < 1) {
      throw new TypeError('PDF 书签页码无效。');
    }
    if (maxPage && item > maxPage) continue;
    set.add(item);
    if (set.size > MAX_BOOKMARKS) {
      throw new TypeError('PDF 书签数量超出上限。');
    }
  }
  return [...set].sort((a, b) => a - b);
}

/** Persistent per-PDF page bookmarks stored alongside course metadata, never mutating the source PDF. */
export class PdfBookmarks {
  constructor({ store }) {
    this.store = store;
    this.locks = new Map();
  }

  _checkSourceId(sourceId) {
    if (typeof sourceId !== 'string' || !/^[0-9a-f]{24}$/.test(sourceId)) {
      throw new TypeError('PDF 资料编号无效。');
    }
    return sourceId;
  }

  _checkPage(page, maxPage) {
    if (!Number.isSafeInteger(page) || page < 1 || (maxPage && page > maxPage)) {
      throw new TypeError('PDF 书签页码无效。');
    }
    return page;
  }

  async _resolved(course, sourceId) {
    let snapshot;
    try {
      snapshot = await this.store.resolveReader(course, { sourceId, page: 1 });
    } catch (error) {
      if (['EACCES', 'EPERM', 'EIO', 'EMFILE', 'ENFILE'].includes(error.code)) throw error;
      throw new TypeError(error.message || 'PDF 资料无效。');
    }
    if (!snapshot || snapshot.sourceId !== sourceId || snapshot.source?.id !== sourceId || snapshot.source?.mime !== 'application/pdf') {
      throw new TypeError('PDF 资料无效。');
    }
    const totalPages = Number.isSafeInteger(snapshot.pages) && snapshot.pages >= 1 ? snapshot.pages : 1;
    return {
      courseId: course.id,
      sourceId,
      totalPages,
    };
  }

  async _serialized(course, sourceId, operation) {
    const key = JSON.stringify([this.store.coursePath(course), sourceId]);
    const previous = this.locks.get(key) || Promise.resolve();
    const task = previous.catch(() => {}).then(operation);
    this.locks.set(key, task);
    try {
      return await task;
    } finally {
      if (this.locks.get(key) === task) this.locks.delete(key);
    }
  }

  _relative(sourceId) {
    return `.study-studio/pdf-bookmarks/${sourceId}.json`;
  }

  async _ensureDirectory(course) {
    for (const rel of ['.study-studio', '.study-studio/pdf-bookmarks']) {
      const target = await this.store.safePath(course, rel);
      try {
        await fs.mkdir(target, { mode: 0o700 });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      const stat = await fs.lstat(target);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('PDF 书签存储路径无效。');
    }
  }

  async _readSidecar(course, scope) {
    let handle;
    try {
      handle = await fs.open(await this.store.safePath(course, this._relative(scope.sourceId)), constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw storageError();
      const parsed = JSON.parse(await handle.readFile('utf8'));
      if (parsed?.version !== 1 || parsed.courseId !== scope.courseId || parsed.sourceId !== scope.sourceId) {
        throw storageError();
      }
      const pages = normalizeBookmarkPages(parsed.pages, scope.totalPages);
      return {
        pages,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch (error) {
      if (error.message?.includes('已保存的 PDF 书签')) throw error;
      throw storageError();
    } finally {
      await handle.close();
    }
  }

  async _writeSidecar(course, scope, pages) {
    await this._ensureDirectory(course);
    const updatedAt = new Date().toISOString();
    const payload = {
      version: 1,
      courseId: scope.courseId,
      sourceId: scope.sourceId,
      pages,
      updatedAt,
    };
    const text = JSON.stringify(payload, null, 2);
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) {
      throw new TypeError('PDF 书签内容过大。');
    }
    const relative = this._relative(scope.sourceId);
    const temporary = `.study-studio/pdf-bookmarks/.${randomUUID()}.tmp`;
    let handle;
    try {
      handle = await fs.open(await this.store.safePath(course, temporary), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      await handle.writeFile(text);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(await this.store.safePath(course, temporary), await this.store.safePath(course, relative));
    } finally {
      await handle?.close().catch(() => {});
      await fs.rm(await this.store.safePath(course, temporary), { force: true });
    }
    return updatedAt;
  }

  async get(course, { sourceId }) {
    const checkedId = this._checkSourceId(sourceId);
    return this._serialized(course, checkedId, async () => {
      const scope = await this._resolved(course, checkedId);
      const saved = await this._readSidecar(course, scope);
      return {
        sourceId: scope.sourceId,
        totalPages: scope.totalPages,
        pages: saved ? saved.pages : [],
        updatedAt: saved?.updatedAt || null,
      };
    });
  }

  async change(course, request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      throw new TypeError('PDF 书签请求无效。');
    }
    const checkedId = this._checkSourceId(request.sourceId);
    const op = request.op;
    if (!['add', 'remove', 'toggle', 'replace'].includes(op)) {
      throw new TypeError('PDF 书签操作无效，仅支持 add、remove、toggle 或 replace。');
    }
    return this._serialized(course, checkedId, async () => {
      const scope = await this._resolved(course, checkedId);
      const existing = (await this._readSidecar(course, scope))?.pages || [];
      const set = new Set(existing);
      let bookmarked;
      if (op === 'replace') {
        const normalized = normalizeBookmarkPages(request.pages, scope.totalPages);
        set.clear();
        for (const p of normalized) set.add(p);
      } else {
        const page = this._checkPage(request.page, scope.totalPages);
        if (op === 'add') {
          set.add(page);
          bookmarked = true;
        } else if (op === 'remove') {
          set.delete(page);
          bookmarked = false;
        } else {
          if (set.has(page)) {
            set.delete(page);
            bookmarked = false;
          } else {
            set.add(page);
            bookmarked = true;
          }
        }
      }
      if (set.size > MAX_BOOKMARKS) {
        throw new TypeError('PDF 书签数量超出上限。');
      }
      const nextPages = [...set].sort((a, b) => a - b);
      const updatedAt = await this._writeSidecar(course, scope, nextPages);
      return {
        ok: true,
        sourceId: scope.sourceId,
        totalPages: scope.totalPages,
        pages: nextPages,
        ...(bookmarked === undefined ? {} : { bookmarked }),
        updatedAt,
      };
    });
  }

  async removeSource(course, sourceId) {
    if (typeof sourceId !== 'string' || !/^[0-9a-f]{24}$/.test(sourceId)) return { removed: false };
    return this._serialized(course, sourceId, async () => {
      const target = await this.store.safePath(course, this._relative(sourceId));
      await fs.rm(target, { force: true });
      return { removed: true };
    });
  }
}
