const DAY_MS = 24 * 60 * 60 * 1000;

function feedbackCorrect(attempt) {
  if (!attempt) return null;
  if (typeof attempt.grade?.correct === 'boolean') return attempt.grade.correct;
  if (attempt.feedback && typeof attempt.feedback === 'object' && typeof attempt.feedback.correct === 'boolean') {
    return attempt.feedback.correct;
  }
  return null;
}

function hasFeedback(attempt) {
  if (!attempt?.feedback) return false;
  if (typeof attempt.feedback === 'string') return Boolean(attempt.feedback.trim());
  return Boolean(attempt.feedback.feedback || attempt.feedback.text || typeof attempt.feedback.correct === 'boolean');
}

function attemptQuality(question, attempt) {
  if (question.type === 'flashcard' || attempt.grade?.status === 'self_assessed') {
    if (attempt.answer === 'again') return 1;
    if (attempt.answer === 'hard') return 3;
    if (attempt.answer === 'good') return 4;
    if (attempt.answer === 'easy') return 5;
    return 3;
  }
  const correct = feedbackCorrect(attempt);
  if (correct === false) return 1;
  if (correct === true) return (attempt.revealed || attempt.hintUsed) ? 3 : 5;
  return null;
}

export function evaluateQuestionReview(question, allAttempts = [], nowMs = Date.now()) {
  const attempts = (Array.isArray(question?.attempts)
    ? question.attempts
    : (allAttempts || []).filter(a => a && a.questionId === question?.id && (a.questionVersion||1)===(question.version||1))
  ).slice().sort((a, b) => Date.parse(a.createdAt || '') - Date.parse(b.createdAt || ''));

  const revealedBefore = Array.isArray(question?.reveals) && question.reveals.length > 0;
  if (!attempts.length) {
    return {
      mastery: revealedBefore ? 'needs_review' : 'unanswered',
      isMistake: revealedBefore,
      isDue: revealedBefore,
      nextReviewAt: revealedBefore ? nowMs : null,
      intervalDays: 0,
      ease: 2.5,
      attemptCount: 0,
      latestAttempt: null,
    };
  }

  let ease = 2.5;
  let intervalDays = 0;
  let reps = 0;
  let lastGradedAt = null;

  for (const attempt of attempts) {
    const q = attemptQuality(question, attempt);
    if (q === null) continue;
    const ts = Date.parse(attempt.createdAt || '');
    if (Number.isFinite(ts)) lastGradedAt = ts;
    if (q === 3) {
      reps = 0;
      intervalDays = 1;
    } else if (q < 3) {
      reps = 0;
      intervalDays = 0;
    } else {
      if (reps === 0) intervalDays = q === 5 ? 3 : 1;
      else if (reps === 1) intervalDays = q === 3 ? 3 : q === 5 ? 7 : 6;
      else intervalDays = Math.max(1, Math.round(intervalDays * ease));
      reps += 1;
    }
    ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  }

  const latest = attempts[attempts.length - 1];
  const latestCorrect = feedbackCorrect(latest);
  const latestPending = latest.grade?.status === 'pending_feedback' && !hasFeedback(latest);
  const isFlashcard = question.type === 'flashcard' || latest.grade?.status === 'self_assessed';

  let mastery;
  let isMistake = false;
  if (isFlashcard) {
    if (latest.answer === 'again' || latest.answer === 'hard') {
      mastery = 'needs_review';
      isMistake = true;
    } else {
      mastery = 'self_assessed';
    }
  } else if (latestPending) {
    mastery = 'pending';
  } else if (latestCorrect === false) {
    mastery = 'needs_review';
    isMistake = true;
  } else if (latestCorrect === true) {
    if (latest.revealed || latest.hintUsed) {
      mastery = 'assisted';
      isMistake = true;
    } else {
      mastery = 'mastered';
    }
  } else {
    mastery = revealedBefore ? 'needs_review' : 'assisted';
    isMistake = revealedBefore;
  }

  const nextReviewAt = lastGradedAt !== null ? lastGradedAt + intervalDays * DAY_MS : null;
  const isDue = !latestPending && (nextReviewAt === null ? isMistake : nextReviewAt <= nowMs);

  return {
    mastery,
    isMistake,
    isDue,
    nextReviewAt,
    intervalDays,
    ease: Number(ease.toFixed(2)),
    attemptCount: attempts.length,
    latestAttempt: latest,
  };
}

export function summarizeUnitMastery(items = [], attempts = [], nowMs = Date.now()) {
  const empty = () => ({ total: 0, mastered: 0, assisted: 0, selfAssessed: 0, needsReview: 0, pending: 0, unanswered: 0, dueCount: 0, mistakeCount: 0 });
  const overall = empty();
  const byUnit = new Map();

  for (const item of items) {
    const info = evaluateQuestionReview(item, attempts, nowMs);
    const unitName = (item.unit || '').trim();
    const bucket = byUnit.get(unitName) || { unit: unitName, ...empty() };
    for (const target of [overall, bucket]) {
      target.total += 1;
      if (info.mastery === 'mastered') target.mastered += 1;
      else if (info.mastery === 'assisted') target.assisted += 1;
      else if (info.mastery === 'self_assessed') target.selfAssessed += 1;
      else if (info.mastery === 'needs_review') target.needsReview += 1;
      else if (info.mastery === 'pending') target.pending += 1;
      else target.unanswered += 1;
      if (info.isDue) target.dueCount += 1;
      if (info.isMistake) target.mistakeCount += 1;
    }
    byUnit.set(unitName, bucket);
  }

  return { overall, units: [...byUnit.values()] };
}

// Report independent results separately from assisted work and self-assessment.
// Only the current version contributes to the dashboard and future workload.
export function reviewAnalytics(items,now=Date.now()){
  const bucket=()=>({total:0,independent:0,correct:0,assisted:0,self:0,pending:0});
  const week=bucket(),month=bucket(),weak=new Map();
  let upcoming=0;
  for(const item of items){
    const review=evaluateQuestionReview(item,[],now);
    if(!review.isDue&&review.nextReviewAt>now&&review.nextReviewAt<=now+7*DAY_MS)upcoming++;
    const topic=item.knowledgePoint||item.unit;
    if(topic&&review.isMistake)weak.set(topic,(weak.get(topic)||0)+1);
    for(const a of item.attempts||[]){
      const age=now-Date.parse(a.createdAt);
      if(!(age>=0&&age<30*DAY_MS))continue;
      for(const row of age<7*DAY_MS?[week,month]:[month]){
        row.total++;
        const correct=feedbackCorrect(a);
        if(item.type==='flashcard'||a.grade?.status==='self_assessed')row.self++;
        else if(correct===null)row.pending++;
        else if(a.revealed||a.hintUsed)row.assisted++;
        else {row.independent++;if(correct)row.correct++}
      }
    }
  }
  return {week,month,upcoming,weak:[...weak].sort((a,b)=>b[1]-a[1]).slice(0,3)};
}

function formatAnswerText(question, isEn = false) {
  const ans = question.answer ?? question.back;
  if (typeof ans === 'boolean') return ans ? (isEn ? 'True' : '正确') : (isEn ? 'False' : '错误');
  if (Array.isArray(ans)) {
    return ans.map(id => {
      const opt = (question.options || []).find(o => o.id === id);
      return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : String(id);
    }).join(isEn ? '; ' : '；');
  }
  if (typeof ans === 'string' && Array.isArray(question.options) && question.options.length) {
    const opt = question.options.find(o => o.id === ans);
    if (opt) return `${opt.id.toUpperCase()}. ${opt.text}`;
  }
  if (ans != null && String(ans).trim()) return String(ans);
  if (Array.isArray(question.acceptedAnswers) && question.acceptedAnswers.length) {
    return question.acceptedAnswers.join(isEn ? ' / ' : ' / ');
  }
  return '';
}

function sanitizeAnkiField(text) {
  return String(text ?? '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/\n/g, '<br>');
}

function sanitizeAnkiTag(tag) {
  return String(tag ?? '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_:.-]/gu, '');
}

export function exportAnkiTsv(items = [], { courseName = '', locale = 'zh-CN' } = {}) {
  const isEn = String(locale).toLowerCase().startsWith('en');
  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
  ];
  for (const q of items) {
    let front = String(q.prompt || '').trim();
    if (Array.isArray(q.options) && q.options.length) {
      front += '\n\n' + q.options.map(o => `${o.id.toUpperCase()}. ${o.text}`).join('\n');
    }
    const answerText = formatAnswerText(q, isEn);
    const backParts = [];
    if (answerText) backParts.push(answerText);
    if (q.explanation) backParts.push((isEn ? 'Explanation: ' : '解析：') + String(q.explanation).trim());
    const tags = [courseName, q.unit, q.knowledgePoint, q.type, ...(q.tags || [])]
      .map(sanitizeAnkiTag)
      .filter(Boolean);
    const uniqueTags = [...new Set(tags)].join(' ');
    lines.push(`${sanitizeAnkiField(front)}\t${sanitizeAnkiField(backParts.join('\n\n'))}\t${uniqueTags}`);
  }
  return lines.join('\n') + '\n';
}

export function exportPracticeMarkdown(items = [], { courseName = '', includeAnswers = true, locale = 'zh-CN' } = {}) {
  const isEn = String(locale).toLowerCase().startsWith('en');
  const title = courseName
    ? (isEn ? `# ${courseName} — Practice Review Sheet` : `# ${courseName} · 练习复习卷`)
    : (isEn ? '# Practice Review Sheet' : '# 练习复习卷');
  const lines = [title, ''];
  const answers = [];
  let num = 0;

  const grouped = new Map();
  for (const q of items) {
    const key = (q.unit || '').trim() || (isEn ? 'General' : '综合练习');
    const bucket = grouped.get(key) || [];
    bucket.push(q);
    grouped.set(key, bucket);
  }

  for (const [unit, list] of grouped.entries()) {
    lines.push(`## ${unit}`, '');
    for (const q of list) {
      num += 1;
      const kp = (q.knowledgePoint || '').trim();
      const typeLabel = q.type === 'choice' ? (q.multiple ? (isEn ? 'Multi-choice' : '多选题') : (isEn ? 'Choice' : '选择题'))
        : q.type === 'true_false' ? (isEn ? 'True/False' : '判断题')
        : q.type === 'fill_blank' ? (isEn ? 'Fill-in-the-blank' : '填空题')
        : q.type === 'short_answer' ? (isEn ? 'Short answer' : '简答题')
        : (isEn ? 'Flashcard' : '闪卡');
      lines.push(`### ${num}. [${typeLabel}]${kp ? ` ${kp}` : ''}`, '', String(q.prompt || '').trim(), '');
      if (Array.isArray(q.options) && q.options.length) {
        for (const opt of q.options) lines.push(`- **${opt.id.toUpperCase()}.** ${opt.text}`);
        lines.push('');
      }
      answers.push({ num, answer: formatAnswerText(q, isEn), explanation: q.explanation || '' });
    }
  }

  if (includeAnswers && answers.length) {
    lines.push('---', '', isEn ? '## Reference Answers & Explanations' : '## 参考答案与解析', '');
    for (const entry of answers) {
      lines.push(`**${entry.num}.** ${entry.answer || (isEn ? '(See explanation)' : '（见解析）')}`);
      if (entry.explanation) lines.push('', entry.explanation);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}
