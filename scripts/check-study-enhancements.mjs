import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildScheduleIcs, calendarDayDiff } from '../shared/schedule-ics.mjs';
import {
  evaluateQuestionReview,
  summarizeUnitMastery,
  exportAnkiTsv,
  exportPracticeMarkdown,
} from '../shared/practice-review.mjs';
import { checkedPdfAnnotation } from '../shared/pdf-markup.mjs';
import { formatChemicalSpecies, parseChemicalEquation } from '../shared/chemical-equation.mjs';
import { LearningStore } from '../server/learning.mjs';
import { CourseSearch } from '../server/course-search.mjs';
import { CodexBridge } from '../server/codex.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'study-enhancements-check-'));

try {
  // 1. Schedule .ics export & calendar day countdown
  const ics = buildScheduleIcs(
    [
      {
        id: 'req-1',
        title: 'Midterm Exam, Room 204; bring calculator',
        start: '2026-12-05',
        allDay: true,
        courseName: 'Organic Chemistry',
        conditions: 'Closed book\nChapters 1-5',
        timeText: '2026-12-05',
        source: { name: 'Syllabus.pdf', page: 2 },
      },
      {
        id: 'req-2',
        title: 'Lab Report Submission',
        start: '2026-12-06T14:30:00Z',
        end: '2026-12-06T15:30:00Z',
        allDay: false,
        courseName: 'Organic Chemistry',
      },
      {
        id: 'req-undated',
        title: 'No date event should be skipped',
        allDay: false,
      },
    ],
    { calendarName: 'Study Studio, Test', now: new Date('2026-12-01T00:00:00Z') },
  );
  assert(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'ICS starts with VCALENDAR');
  assert(ics.includes('END:VCALENDAR\r\n'), 'ICS ends with VCALENDAR');
  assert(ics.includes('X-WR-CALNAME:Study Studio\\, Test\r\n'), 'ICS escapes calendar name');
  assert(ics.includes('DTSTART;VALUE=DATE:20261205\r\n'), 'all-day DTSTART formatted');
  assert(ics.includes('DTEND;VALUE=DATE:20261206\r\n'), 'all-day DTEND is exclusive (+1 day)');
  assert(ics.includes('DTSTART:20261206T143000Z\r\n'), 'timed DTSTART in UTC');
  assert(ics.includes('DTEND:20261206T153000Z\r\n'), 'timed DTEND in UTC');
  assert(!ics.includes('req-undated'), 'undated events are omitted');
  for (const line of ics.split('\r\n')) {
    assert(Buffer.byteLength(line, 'utf8') <= 75, `ICS line exceeds 75 octets: ${line}`);
  }
  const refDate = new Date(2026, 11, 1, 12, 0, 0);
  assert.equal(calendarDayDiff('2026-12-01', refDate), 0);
  assert.equal(calendarDayDiff('2026-12-02', refDate), 1);
  assert.equal(calendarDayDiff('2026-12-06', refDate), 5);
  assert.equal(calendarDayDiff('2026-11-29', refDate), -2);
  assert.equal(calendarDayDiff('invalid', refDate), null);

  // 2. Practice review engine, truthful mastery & exports
  const t0 = Date.parse('2026-11-01T10:00:00Z');
  const qChoice = { id: 'q1', type: 'choice', unit: 'Unit 1', knowledgePoint: 'SN2', prompt: 'Which solvent favors SN2?', options: [{ id: 'a', text: 'DMSO' }, { id: 'b', text: 'Water' }], answer: 'a', explanation: 'Polar aprotic solvents do not cage the nucleophile.' };
  const qAssisted = { id: 'q2', type: 'fill_blank', unit: 'Unit 1', knowledgePoint: 'E2', prompt: 'E2 requires ___ geometry.', answer: 'anti-periplanar' };
  const qWrong = { id: 'q3', type: 'true_false', unit: 'Unit 2', knowledgePoint: 'Acid', prompt: 'pKa lower means weaker acid.', answer: false };
  const qFlash = { id: 'q4', type: 'flashcard', unit: 'Unit 2', knowledgePoint: 'Carbocation', prompt: 'Stability order?', answer: '3° > 2° > 1°' };
  const qFresh = { id: 'q5', type: 'short_answer', unit: 'Unit 2', prompt: 'Explain resonance.' };

  const attempts = [
    { id: 'a1', questionId: 'q1', createdAt: new Date(t0).toISOString(), answer: 'a', grade: { status: 'graded', correct: true }, revealed: false, hintUsed: false },
    { id: 'a2', questionId: 'q1', createdAt: new Date(t0 + 3 * DAY_MS).toISOString(), answer: 'a', grade: { status: 'graded', correct: true }, revealed: false, hintUsed: false },
    { id: 'a3', questionId: 'q2', createdAt: new Date(t0).toISOString(), answer: 'anti-periplanar', grade: { status: 'graded', correct: true }, revealed: true, hintUsed: false },
    { id: 'a4', questionId: 'q3', createdAt: new Date(t0).toISOString(), answer: true, grade: { status: 'graded', correct: false }, revealed: false, hintUsed: false },
    { id: 'a5', questionId: 'q4', createdAt: new Date(t0).toISOString(), answer: 'good', grade: { status: 'self_assessed' }, revealed: true, hintUsed: false },
  ];

  const r1BeforeDue = evaluateQuestionReview(qChoice, attempts, t0 + 5 * DAY_MS);
  assert.equal(r1BeforeDue.mastery, 'mastered');
  assert.equal(r1BeforeDue.isMistake, false);
  assert.equal(r1BeforeDue.intervalDays, 7);
  assert.equal(r1BeforeDue.isDue, false);

  const r1AfterDue = evaluateQuestionReview(qChoice, attempts, t0 + 11 * DAY_MS);
  assert.equal(r1AfterDue.isDue, true, 'mastered question becomes due after SM-2 interval');

  const r2 = evaluateQuestionReview(qAssisted, attempts, t0 + 1 * DAY_MS);
  assert.equal(r2.mastery, 'assisted', 'revealed correct answer must NEVER be marked independently mastered');
  assert.equal(r2.isMistake, true, 'assisted question stays in mistake/weak review queue');

  const r3 = evaluateQuestionReview(qWrong, attempts, t0 + 1 * DAY_MS);
  assert.equal(r3.mastery, 'needs_review');
  assert.equal(r3.isMistake, true);
  assert.equal(r3.isDue, true);

  const r4Early = evaluateQuestionReview(qFlash, attempts, t0 + 12 * 3600 * 1000);
  assert.equal(r4Early.mastery, 'self_assessed', 'flashcard self-rating must NEVER be marked independently mastered');
  assert.equal(r4Early.isMistake, false);
  assert.equal(r4Early.isDue, false);
  const r4Due = evaluateQuestionReview(qFlash, attempts, t0 + 2 * DAY_MS);
  assert.equal(r4Due.isDue, true, 'flashcard becomes due once SM-2 interval elapses');

  const r5 = evaluateQuestionReview(qFresh, attempts, t0 + 1 * DAY_MS);
  assert.equal(r5.mastery, 'unanswered');
  assert.equal(r5.isMistake, false);
  assert.equal(r5.isDue, false);

  const summary = summarizeUnitMastery([qChoice, qAssisted, qWrong, qFlash, qFresh], attempts, t0 + 5 * DAY_MS);
  assert.equal(summary.overall.total, 5);
  assert.equal(summary.overall.mastered, 1, 'only q1 is independently mastered');
  assert.equal(summary.overall.assisted, 1);
  assert.equal(summary.overall.selfAssessed, 1);
  assert.equal(summary.overall.mistakeCount, 2);
  assert.equal(summary.units.length, 2);

  const tsv = exportAnkiTsv([qChoice, qFlash]);
  assert(tsv.includes('#separator:tab'));
  assert(tsv.includes('DMSO'));
  assert(tsv.includes('3° > 2° > 1°'));

  const mdWithAns = exportPracticeMarkdown([qChoice], { title: 'Chem Review', includeAnswers: true, locale: 'en' });
  assert(mdWithAns.includes('Polar aprotic solvents'));
  const mdBlank = exportPracticeMarkdown([qChoice], { title: 'Chem Quiz', includeAnswers: false, locale: 'en' });
  assert(!mdBlank.includes('Polar aprotic solvents'));

  // 3. PDF Highlight & Underline annotation validation
  const hl = checkedPdfAnnotation({
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'highlight',
    x: 0.1,
    y: 0.2,
    endX: 0.6,
    endY: 0.24,
    color: 'yellow',
    strokeWidth: 2,
    text: 'Key equilibrium step',
    embedPdf: {
      version: 3,
      annotation: {
        subtype: 'highlight',
        rect: { x: 10, y: 20, width: 50, height: 4 },
        quadPoints: [{ upperLeft: { x: 10, y: 20 }, upperRight: { x: 60, y: 20 }, lowerLeft: { x: 10, y: 24 }, lowerRight: { x: 60, y: 24 } }],
        blendMode: 'Multiply',
        color: '#e9b818',
        opacity: 0.4,
      },
    },
  });
  assert.equal(hl.kind, 'highlight');
  assert.equal(hl.text, 'Key equilibrium step');
  assert.equal(hl.embedPdf.annotation.subtype, 'highlight');

  const ul = checkedPdfAnnotation({
    id: '22222222-2222-4222-8222-222222222222',
    kind: 'underline',
    x: 0.15,
    y: 0.3,
    endX: 0.7,
    endY: 0.32,
    color: 'blue',
    strokeWidth: 2,
  });
  assert.equal(ul.kind, 'underline');

  // 4. LearningStore.saveUserNote & updateUserTextFile + CourseSearch
  const store = new LearningStore({ root: path.join(root, 'workspace') });
  const course = { id: 'chem-101', name: 'Physical Chemistry' };
  await store.initCourse(course);

  const note1 = await store.saveUserNote(course, {
    title: 'Thermodynamics Summary',
    content: '# First Law\n\n$$\\Delta U = q + w$$\n\nInternal energy is a state function.',
  });
  assert.equal(note1.relativePath, '笔记/Thermodynamics Summary.md');
  assert(note1.sourceId && note1.version);

  const note2 = await store.saveUserNote(course, {
    title: 'Thermodynamics Summary',
    content: '# Second Copy\n\nNever overwrites.',
  });
  assert.equal(note2.relativePath, '笔记/Thermodynamics Summary (2).md', 'duplicate note titles auto-deduplicate instead of overwriting');

  const updated = await store.updateUserTextFile(course, {
    relativePath: note1.relativePath,
    content: '# First Law\n\nEnthalpy $H = U + pV$.\n',
    version: note1.version,
  });
  assert.notEqual(updated.version, note1.version);
  assert(updated.text.includes('Enthalpy'));

  // Optimistic concurrency conflict check (stale version -> 409)
  await assert.rejects(
    store.updateUserTextFile(course, {
      relativePath: note1.relativePath,
      content: 'stale write',
      version: note1.version,
    }),
    err => err.status === 409,
    'stale version must fail with HTTP 409',
  );

  // System files & protected folders blocked from inline text edit
  await assert.rejects(
    store.updateUserTextFile(course, { relativePath: 'AGENTS.md', content: 'hack', version: 'abc' }),
    err => err.status === 403,
  );
  await assert.rejects(
    store.updateUserTextFile(course, { relativePath: '课件/notes.md', content: 'hack', version: 'abc' }),
    err => err.status === 403,
  );

  // Full-text CourseSearch (incremental index, HTML stripping, page splitting, invalidation)
  const htmlPath = path.join(store.coursePath(course), '其他资料', 'kinetics.html');
  await fs.mkdir(path.dirname(htmlPath), { recursive: true });
  await fs.writeFile(htmlPath, '<html><head><style>.x{color:red}</style></head><body><h1>Arrhenius Equation</h1><p>Activation energy controls rate constant.</p></body></html>');
  const pagedTxt = path.join(store.coursePath(course), '笔记', 'slides-dump.txt');
  await fs.writeFile(pagedTxt, '[第 1 页]\nIntroduction to quantum mechanics.\n[第 2 页]\nSchrodinger wave equation and Hamiltonian operator.');

  const searcher = new CourseSearch({ store });
  const hit1 = await searcher.search(course, 'Enthalpy');
  assert.equal(hit1.results.length, 1);
  assert.equal(hit1.results[0].relativePath, note1.relativePath);

  const hitHtml = await searcher.search(course, 'Arrhenius Activation');
  assert.equal(hitHtml.results.length, 1);
  assert.equal(hitHtml.results[0].relativePath, '其他资料/kinetics.html');
  assert(!hitHtml.results[0].snippet.includes('<p>'), 'HTML tags stripped from search snippets');

  const hitPage = await searcher.search(course, 'Hamiltonian');
  assert.equal(hitPage.results.length, 1);
  assert.equal(hitPage.results[0].page, 2, 'page marker parsed accurately');

  // Verify cache file written and incremental update works on edit
  const cacheFile = path.join(store.coursePath(course), '.study-studio', 'fulltext-v2.sqlite');
  assert((await fs.stat(cacheFile)).size>0,'search index persisted incrementally');

  await store.updateUserTextFile(course, {
    relativePath: note1.relativePath,
    content: '# Gibbs Free Energy\n\nSpontaneity at constant T and P.\n',
    version: updated.version,
  });
  const hitAfterEdit = await searcher.search(course, 'Gibbs Spontaneity');
  assert.equal(hitAfterEdit.results.length, 1);
  assert.equal((await searcher.search(course, 'Enthalpy')).results.length, 0, 'stale content invalidated after file edit');

  // 5. CodexBridge studyMode additionalContext propagation
  const terra = { id: 'gpt-6.1-terra', model: 'gpt-6.1-terra', supportedReasoningEfforts: ['medium', 'high', 'xhigh'].map(reasoningEffort => ({ reasoningEffort })) };
  class ModeStubBridge extends CodexBridge {
    constructor() { super(); this.calls = []; }
    async start() {}
    async request(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'config/read') return { config: { mcp_servers: {} }, layers: [{ name: { type: 'user', file: path.join(root, 'c.toml') } }], origins: {} };
      if (method === 'mcpServerStatus/list') return { data: [], nextCursor: null };
      if (method === 'thread/start') return { thread: { id: 't-mode' }, model: params.model };
      if (method === 'turn/start') return { turn: { id: 'turn-mode' } };
      if (method === 'model/list') return { data: [terra], nextCursor: null };
      throw Error('Unexpected ' + method);
    }
  }
  await fs.writeFile(path.join(root, 'c.toml'), '# test\n');
  const bridge = new ModeStubBridge();
  const created = await bridge.newThread('gpt-6.1-terra', 'Chem', 'explain', store.coursePath(course));
  bridge.calls = [];
  await bridge.turn(created.thread.id, 'Give me a problem', 'gpt-6.1-terra', 'medium', {
    cwd: store.coursePath(course),
    coursePolicy: 'AGENTS',
    studyMode: 'review',
    context: 'ctx',
  });
  const turnParams = bridge.calls[0].params;
  assert.equal(turnParams.additionalContext.course_policy.value, 'AGENTS');
  assert.equal(turnParams.additionalContext.study_visual_policy.kind, 'application');
  assert.match(turnParams.additionalContext.study_visual_policy.value, /annotated_figure/);
  assert(turnParams.additionalContext.study_mode_policy.value.includes('review'), 'studyMode policy injected on turn/start');
  assert(turnParams.additionalContext.study_mode_policy.value.includes('独立作答'), 'review mode incorporates active practice');
  bridge.calls = [];
  await bridge.turn(created.thread.id, 'Legacy practice mode', 'gpt-6.1-terra', 'medium', {
    cwd: store.coursePath(course),
    studyMode: 'practice',
  });
  assert(bridge.calls[0].params.additionalContext.study_mode_policy.value.includes('review'), 'legacy practice mode normalizes to review');

  // 6. Organic condensed chemical equations with =, #, prime R', and CJK labels
  assert.equal(formatChemicalSpecies('R2C=O'), 'R₂C=O');
  assert.equal(formatChemicalSpecies("R'2C=O"), 'R′₂C=O');
  assert.equal(formatChemicalSpecies("R2C=NR'"), 'R₂C=NR′');
  assert.equal(formatChemicalSpecies('HC#CH'), 'HC≡CH');
  assert.equal(formatChemicalSpecies('N-丁基环戊亚胺'), 'N–丁基环戊亚胺');
  const ketalEq = parseChemicalEquation('R2C=O + 2 CH3CH2OH ->[H+] R2C(OCH2CH3)2 + H2O');
  assert.equal(ketalEq.rows[0].items[0].text, 'R₂C=O');
  assert.equal(ketalEq.rows[0].items[2].text, '2 CH₃CH₂OH');
  assert.equal(ketalEq.rows[0].items[3].label, 'H⁺');
  assert.equal(ketalEq.rows[0].items[4].text, 'R₂C(OCH₂CH₃)₂');
  const imineEq = parseChemicalEquation("R2C=O + R'NH2 ->[H+] R2C=NR' + H2O");
  assert.equal(imineEq.rows[0].items[2].text, 'R′NH₂');
  assert.equal(imineEq.rows[0].items[4].text, 'R₂C=NR′');
  const zhEq = parseChemicalEquation('环戊酮 + 丁胺 ->[H+] N-丁基环戊亚胺 + H2O');
  assert.equal(zhEq.rows[0].items[0].text, '环戊酮');
  assert.equal(zhEq.rows[0].items[4].text, 'N–丁基环戊亚胺');
  assert.throws(() => parseChemicalEquation('A = B -> C'), /复杂结构或排版/);

  console.log('Study enhancement checks passed: .ics export & countdown, SM-2 & truthful mastery, Anki/MD export, PDF highlight/underline, note save & optimistic-concurrency MD edit, incremental CourseSearch, live studyMode switching, and organic chemical equation bonds.');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
