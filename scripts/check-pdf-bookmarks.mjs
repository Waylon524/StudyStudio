import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LearningStore } from '../server/learning.mjs';
import { PdfBookmarks } from '../server/pdf-bookmarks.mjs';

function buildMinimalPdf(pageCount = 4) {
  const objects = [];
  const addObj = body => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (let i = 1; i <= pageCount; i++) {
    const stream = `BT /F1 18 Tf 72 720 Td (Page ${i}) Tj ET`;
    const contentId = addObj(`<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'study-pdf-bookmarks-'));
try {
  const store = new LearningStore({ root: tempRoot });
  const bookmarks = new PdfBookmarks({ store });
  const course = { id: 'course-bookmarks-1', name: 'Bookmarks Test', folder: 'Bookmarks Test' };
  await store.initCourse(course);

  const pdfBytes = buildMinimalPdf(5);
  await store.upload(course, {
    name: 'lecture.pdf',
    mime: 'application/pdf',
    data: pdfBytes,
    folder: '课件',
  });
  const sources = await store.listSources(course);
  const uploaded = sources.find(s => s.name === 'lecture.pdf');
  assert(uploaded, 'uploaded PDF source should exist');
  const sourceId = uploaded.id;

  // 1. Initial read returns empty bookmarks
  const empty = await bookmarks.get(course, { sourceId });
  assert.equal(empty.sourceId, sourceId);
  assert.equal(empty.totalPages, 5);
  assert.deepEqual(empty.pages, []);

  // 2. Add pages out of order -> stored sorted & unique
  const added3 = await bookmarks.change(course, { sourceId, op: 'add', page: 3 });
  assert.equal(added3.bookmarked, true);
  assert.deepEqual(added3.pages, [3]);

  const added1 = await bookmarks.change(course, { sourceId, op: 'add', page: 1 });
  assert.equal(added1.bookmarked, true);
  assert.deepEqual(added1.pages, [1, 3]);

  // Idempotent add
  const added1Again = await bookmarks.change(course, { sourceId, op: 'add', page: 1 });
  assert.deepEqual(added1Again.pages, [1, 3]);

  // 3. Toggle add & remove
  const toggled5 = await bookmarks.change(course, { sourceId, op: 'toggle', page: 5 });
  assert.equal(toggled5.bookmarked, true);
  assert.deepEqual(toggled5.pages, [1, 3, 5]);

  const toggled3 = await bookmarks.change(course, { sourceId, op: 'toggle', page: 3 });
  assert.equal(toggled3.bookmarked, false);
  assert.deepEqual(toggled3.pages, [1, 5]);

  // 4. Concurrent writes serialize cleanly
  await Promise.all([
    bookmarks.change(course, { sourceId, op: 'add', page: 2 }),
    bookmarks.change(course, { sourceId, op: 'add', page: 4 }),
    bookmarks.change(course, { sourceId, op: 'remove', page: 1 }),
  ]);
  const afterConcurrent = await bookmarks.get(course, { sourceId });
  assert.deepEqual(afterConcurrent.pages, [2, 4, 5]);

  // 5. Replace deduplicates and sorts
  const replaced = await bookmarks.change(course, { sourceId, op: 'replace', pages: [4, 2, 4, 1] });
  assert.deepEqual(replaced.pages, [1, 2, 4]);

  // 6. Validation errors
  await assert.rejects(() => bookmarks.get(course, { sourceId: 'bad-id' }), TypeError);
  await assert.rejects(() => bookmarks.change(course, { sourceId, op: 'add', page: 0 }), TypeError);
  await assert.rejects(() => bookmarks.change(course, { sourceId, op: 'add', page: 6 }), TypeError);
  await assert.rejects(() => bookmarks.change(course, { sourceId, op: 'invalid', page: 1 }), TypeError);

  // 7. Source PDF bytes remain untouched
  const resolved = await store.resolveReader(course, { sourceId, page: 1 });
  const diskBytes = await fs.readFile(await store.safePath(course, resolved.source.relativePath));
  assert.equal(Buffer.compare(diskBytes, pdfBytes), 0);

  // 8. Symlink rejection
  const sidecarPath = await store.safePath(course, `.study-studio/pdf-bookmarks/${sourceId}.json`);
  const decoyPath = path.join(tempRoot, 'decoy.json');
  await fs.writeFile(decoyPath, JSON.stringify({ version: 1, courseId: course.id, sourceId, pages: [1] }));
  await fs.rm(sidecarPath, { force: true });
  await fs.symlink(decoyPath, sidecarPath);
  await assert.rejects(() => bookmarks.get(course, { sourceId }));

  // 9. removeSource removes sidecar cleanly
  await fs.rm(sidecarPath, { force: true });
  await bookmarks.change(course, { sourceId, op: 'add', page: 2 });
  const removed = await bookmarks.removeSource(course, sourceId);
  assert.equal(removed.removed, true);
  const afterRemove = await bookmarks.get(course, { sourceId });
  assert.deepEqual(afterRemove.pages, []);

  console.log('pdf-bookmarks: get, add, remove, toggle, replace, concurrency, validation, immutability, and symlink safety passed.');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
