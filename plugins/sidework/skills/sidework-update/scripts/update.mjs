import { spawnSync } from 'node:child_process';

function git(args, allowMissing = false) {
  const result = spawnSync('git', ['--no-pager', '--no-replace-objects', ...args], {
    encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.error?.code === 'ENOENT') throw new Error('Install Git to read local history.');
  if (allowMissing && result.status === 1) return null;
  if (result.status !== 0) throw new Error('Could not read local history. Check the checkout and Git support for --since-as-filter.');
  return result.stdout;
}

// Reduce accidental disclosure before handing subjects to the agent.
// This is a best-effort filter, not a detector for arbitrary private text.
function cleanSubject(raw) {
  const text = raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
  if (/(?:gh[pousr]_|github_pat_|sk-)[a-z0-9_-]{12,}|(?:password|secret|api[_-]?key|token)\s*[:=]|bearer\s+\S+/i.test(text)) {
    return '[subject withheld]';
  }
  const clean = text.replace(/\S+/g, word => /@|:\/\/|www\./i.test(word) ? '[redacted]' : word);
  return clean.length > 160 ? clean.slice(0, 159) + '…' : clean;
}

function readUpdate(args) {
  if (args.length > 1 || (args.length && !/^(?:[1-9]|[1-8][0-9]|90)$/.test(args[0]))) {
    throw new Error('Use update.mjs [days] with a whole number from 1 to 90.');
  }
  const days = Number(args[0] ?? 7);
  const end = Math.floor(Date.now() / 1000);
  const start = end - days * 86400;
  const iso = seconds => new Date(seconds * 1000).toISOString();
  const scope = git(['rev-parse', '--show-prefix']) === '\n' ? 'checkout' : 'directory';
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  const commits = [];
  const report = { scope, days, since: iso(start), until: iso(end), shallow, truncated: false, commits };
  const head = git(['rev-parse', '--verify', '--quiet', 'HEAD'], true);
  if (!head) {
    const ref = git(['symbolic-ref', '--quiet', 'HEAD']).trim();
    if (git(['show-ref', '--verify', '--quiet', ref], true) === null) return report;
    throw new Error('Could not resolve the current commit.');
  }
  // Use the committer timestamp. A merge represents its branch once.
  const log = git(['log', '--first-parent', '--no-color', '--no-patch', '--no-show-signature', '--no-notes', '--no-decorate',
    '--since-as-filter=@' + start, '--until=@' + end, '-n', '51', '-z', '--format=%H%x00%ct%x00%s', head.trim(), '--',
    ...(scope === 'directory' ? ['.'] : [])]);
  const fields = log.split('\0');
  fields.pop();
  for (let i = 0; i < fields.length; i += 3) {
    const [sha, timestamp, raw] = fields.slice(i, i + 3);
    commits.push({ sha, committedAt: iso(Number(timestamp)), subject: cleanSubject(raw) });
  }
  report.truncated = commits.length > 50;
  if (report.truncated) commits.pop();
  return report;
}

try {
  process.stdout.write(JSON.stringify(readUpdate(process.argv.slice(2)), null, 2) + '\n');
} catch (error) {
  process.stderr.write('Sidework: ' + error.message + '\n');
  process.exitCode = 1;
}
