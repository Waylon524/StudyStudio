import { parseChemicalEquation, parseChemicalFormula } from '../shared/chemical-equation.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';

const python = process.env.STUDY_CHEM_PYTHON || join(homedir(), '.local/share/codex-organic-chem/.venv/bin/python');
const worker = fileURLToPath(new URL('./chem-worker.py', import.meta.url));
const MAX_BODY = 200_000;
const MAX_OUTPUT = 4_000_000;

function reply(res, code, result) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(result));
}

export async function renderChemistry(input) {
  if (!input || !['molecule', 'reaction', 'mechanism', 'equation', 'formula'].includes(input.kind) || !['string', 'object'].includes(typeof input.source) || input.source === null) {
    throw new Error('Provide a valid kind and source.');
  }
  const data = { kind: input.kind, source: input.source };
  if (data.kind === 'equation') {
    if (typeof data.source !== 'string') throw new Error('Chemical equation requires formula text.');
    data.source = parseChemicalEquation(data.source);
    data.kind = 'reaction';
  } else if (data.kind === 'formula') {
    if (typeof data.source !== 'string') throw new Error('Chemical formula requires formula text.');
    data.source = parseChemicalFormula(data.source);
    data.kind = 'reaction';
  }
  const payload = JSON.stringify(data);
  if (Buffer.byteLength(payload, 'utf8') > MAX_BODY) {
    throw new Error('Input exceeds 200 KB.');
  }
  const result = await new Promise((resolve, reject) => {
    const child = spawn(python, ['-B', worker], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', PYTHONNOUSERSITE: '1' } });
    let stdout = '', stderr = '', settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('Chemistry rendering timed out.')); }, 20000);
    child.on('error', error => finish(error));
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > MAX_OUTPUT) { child.kill('SIGKILL'); finish(new Error('Renderer output exceeds limit.')); } });
    child.stderr.on('data', chunk => { if (stderr.length < 4000) stderr += chunk; });
    child.on('close', code => { if (code !== 0) return finish(new Error('Chemistry renderer failed.')); try { finish(null, JSON.parse(stdout)); } catch { finish(new Error('Invalid renderer output.')); } });
    child.stdin.on('error', () => {});
    child.stdin.end(payload);
  });
  // Coarse rejection at the service boundary. The formula component also
  // rebuilds inline SVG using an allowlist; raw renderer markup is never mounted.
  if (typeof result.svg === 'string' && /<\s*(?:script|foreignObject|iframe)|\son\w+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|file:|javascript:|\/\/)/i.test(result.svg)) {
    result.svg = null; result.status = 'error'; result.warnings = [...(result.warnings || []), 'Unsafe SVG was rejected.'];
  }
  return result;
}

export async function checkChemistry(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('化学结构校验参数无效。');
  }
  const kind = String(args.kind || '').trim().toLowerCase();
  const normalizedKind = kind === 'smiles' ? 'molecule' : kind;
  if (!['molecule', 'reaction', 'mechanism', 'equation', 'formula'].includes(normalizedKind)) {
    throw new Error('kind 仅支持 molecule、reaction、mechanism、equation 或 formula。');
  }
  let source = args.source;
  if (normalizedKind === 'mechanism' && typeof source === 'string') {
    try { source = JSON.parse(source); } catch { throw new Error('mechanism 的 source 必须是有效的 JSON 对象。'); }
  }
  const result = await renderChemistry({ kind: normalizedKind, source });
  const ok = Boolean((result.status === 'ok' || result.status === 'ok_with_warnings') && typeof result.svg === 'string' && result.svg.includes('<svg'));
  const semanticStatus = result.validation?.semantic_checks?.status ?? null;
  const errors = Array.isArray(result.validation?.blocking_issues) && result.validation.blocking_issues.length
    ? result.validation.blocking_issues
    : (!ok && Array.isArray(result.warnings) ? result.warnings : []);
  return {
    ok,
    status: result.status,
    svgRendered: Boolean(result.svg && result.svg.includes('<svg')),
    ...(semanticStatus ? { semanticStatus } : {}),
    ...(errors.length ? { errors } : {}),
    ...(Array.isArray(result.warnings) && result.warnings.length ? { warnings: result.warnings } : {}),
    ...(Array.isArray(result.layout_notes) && result.layout_notes.length ? { layoutNotes: result.layout_notes } : {}),
    ...(Array.isArray(result.audit?.electron_arrows) ? { arrowCount: result.audit.electron_arrows.length } : {}),
  };
}

export async function handleChemistry(req, res, url) {
  if (url.pathname !== '/api/chem/render' || req.method !== 'POST') return false;
  let size = 0, body = '';
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) { reply(res, 413, { status: 'error', warnings: ['Input exceeds 200 KB.'] }); return true; }
      body += chunk.toString('utf8');
    }
    const data = JSON.parse(body);
    const result = await renderChemistry(data);
    reply(res, 200, result);
  } catch (error) { reply(res, 400, { status: 'error', svg: null, warnings: [error.message] }); }
  return true;
}
