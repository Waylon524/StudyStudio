const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let current = '';
  let currentBytes = 0;
  const enc = new TextEncoder();
  for (const ch of line) {
    const chLen = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (currentBytes + chLen > limit && current) {
      out.push((out.length === 0 ? '' : ' ') + current);
      current = ch;
      currentBytes = chLen;
    } else {
      current += ch;
      currentBytes += chLen;
    }
  }
  if (current) out.push((out.length === 0 ? '' : ' ') + current);
  return out.join('\r\n');
}

function addDaysToDateString(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

function formatUtcStamp(date) {
  const dt = date instanceof Date ? date : new Date(date);
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mi = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${yy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

export function buildScheduleIcs(events, { calendarName = 'Study Studio', now = new Date() } = {}) {
  const stamp = formatUtcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Study Studio//Course Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const event of events || []) {
    if (!event || typeof event.start !== 'string' || !event.start.trim()) continue;
    const isAllDay = Boolean(event.allDay) || DATE_ONLY.test(event.start);
    let dtStart = '';
    let dtEnd = '';
    if (isAllDay) {
      const startDay = event.start.slice(0, 10);
      if (!DATE_ONLY.test(startDay)) continue;
      dtStart = `DTSTART;VALUE=DATE:${startDay.replace(/-/g, '')}`;
      const endDay = typeof event.end === 'string' && DATE_ONLY.test(event.end.slice(0, 10))
        ? event.end.slice(0, 10)
        : startDay;
      // RFC 5545 DATE DTEND is non-inclusive, so advance by 1 day.
      dtEnd = `DTEND;VALUE=DATE:${addDaysToDateString(endDay, 1)}`;
    } else {
      const startMs = Date.parse(event.start);
      if (!Number.isFinite(startMs)) continue;
      const endMs = typeof event.end === 'string' && Number.isFinite(Date.parse(event.end)) && Date.parse(event.end) > startMs
        ? Date.parse(event.end)
        : startMs + 60 * 60 * 1000;
      dtStart = `DTSTART:${formatUtcStamp(new Date(startMs))}`;
      dtEnd = `DTEND:${formatUtcStamp(new Date(endMs))}`;
    }

    const summary = event.courseName ? `[${event.courseName}] ${event.title || ''}` : (event.title || '');
    const descParts = [];
    if (event.conditions) descParts.push(`适用条件：${event.conditions}`);
    if (event.timeText) descParts.push(`时间原文：${event.timeText}`);
    if (event.source?.quote) descParts.push(`来源摘录：${event.source.quote}`);
    if (event.status === 'unverified') descParts.push('状态：待核实');
    else if (event.status === 'conflicted') descParts.push('状态：存在冲突，请核对');

    const safeId = String(event.id || 'event').replace(/[^A-Za-z0-9._-]/g, '-');
    const safeCourse = String(event.courseId || 'course').replace(/[^A-Za-z0-9._-]/g, '-');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${safeCourse}-${safeId}@studystudio.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(dtStart);
    lines.push(dtEnd);
    lines.push(`SUMMARY:${escapeIcsText(summary.trim() || 'Course Event')}`);
    if (descParts.length) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
    }
    if (event.courseName) {
      lines.push(`CATEGORIES:${escapeIcsText(event.courseName)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function calendarDayDiff(dateString, referenceDate = new Date()) {
  if (typeof dateString !== 'string' || !DATE_ONLY.test(dateString.slice(0, 10))) return null;
  const [y, m, d] = dateString.slice(0, 10).split('-').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d);
  const refUtc = Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  return Math.round((targetUtc - refUtc) / 86400000);
}
