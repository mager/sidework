import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runSidework } from '../plugins/sidework/skills/sidework-pr-watch/scripts/sidework.mjs';
import { createGitHub } from '../plugins/sidework/skills/sidework-pr-watch/scripts/github.mjs';

function fixture() {
  let account = { id: '123', handle: '@developer' };
  let snapshot = { status: 'open', threads: [{ id: 'thread', isResolved: false, body: 'Please add a regression case.' }] };
  const github = {
    account: async () => account,
    repository: async repository => ({ repository, url: `https://github.com/${repository}`, fork: false }),
    contribution: async (repository, number) => ({ repository, number, url: `https://github.com/${repository}/pull/${number}` }),
    review: async () => {
      if (snapshot instanceof Error) throw snapshot;
      return snapshot;
    },
  };
  return { github, switchAccount: () => { account = { id: '456', handle: '@other' }; }, setSnapshot: next => { snapshot = next; } };
}

async function workspace(t, github) {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'sidework-plugin-'));
  t.after(() => rm(stateDirectory, { recursive: true, force: true }));
  return { stateDirectory, run: (...args) => runSidework(args, { github, stateDirectory }) };
}

test('the installed PR skill carries its runner and can start outside a checkout', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sidework-installed-skill-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const skill = new URL('../plugins/sidework/skills/sidework-pr-watch/', import.meta.url);
  const installed = join(directory, 'installed skill');
  await cp(skill, installed, { recursive: true });
  const { stdout } = await promisify(execFile)(process.execPath, [join(installed, 'scripts', 'sidework.mjs'), '--help'], { cwd: directory });
  assert.ok(JSON.parse(stdout).commands.includes('check'));
});

test('setup keeps public projects and selected contributions separate per GitHub account', async t => {
  const { github, switchAccount } = fixture();
  const { run } = await workspace(t, github);
  await run('project', 'add', 'https://github.com/Developer/theme');
  await run('project', 'add', 'developer/theme');
  await run('contribution', 'select', 'https://github.com/upstream/tool/pull/7#discussion_r42');
  const list = await run('list');
  assert.equal(list.projects.length, 1);
  assert.equal(list.contributions[0].number, 7);
  await assert.rejects(run('contribution', 'select', 'https://github.com.example/upstream/tool/pull/7'), /GitHub/);
  await run('contribution', 'deselect', 'UPSTREAM/tool#7');
  assert.deepEqual((await run('check')).pullRequests, []);
  await run('project', 'remove', 'developer/theme');
  assert.deepEqual((await run('list')).projects, []);
  await run('project', 'add', 'developer/theme');
  switchAccount();
  assert.deepEqual((await run('list')).projects, []);
});

test('poll reports changes, preserves its checkpoint on GitHub failure, and omits comment text from disk', async t => {
  const { github, setSnapshot } = fixture();
  const { run, stateDirectory } = await workspace(t, github);
  await run('contribution', 'select', 'upstream/tool#7');
  assert.equal((await run('poll')).pullRequests.length, 1);
  assert.equal((await run('poll')).pullRequests.length, 0);
  assert.equal((await run('check')).pullRequests.length, 1);
  setSnapshot(new Error('GitHub unavailable'));
  const failed = await run('poll');
  assert.equal(failed.checked, 0);
  assert.equal(failed.errors[0].number, 7);
  setSnapshot({ status: 'open', threads: [{ id: 'thread', isResolved: false, body: 'Please add a regression case.' }] });
  assert.equal((await run('poll')).pullRequests.length, 0);
  setSnapshot({ status: 'merged', threads: [] });
  assert.equal((await run('poll')).pullRequests[0].status, 'merged');
  const saved = await readFile(join(stateDirectory, '123', 'poll.json'), 'utf8');
  assert.doesNotMatch(saved, /regression|merged|thread/);
  await run('contribution', 'deselect', 'upstream/tool#7');
  await run('contribution', 'select', 'upstream/tool#7');
  assert.equal((await run('poll')).pullRequests.length, 1);
});

test('overlapping polls cannot report the same change twice', async t => {
  const { github } = fixture();
  const { run } = await workspace(t, github);
  await run('contribution', 'select', 'upstream/tool#7');
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  github.review = async () => {
    entered.resolve();
    await release.promise;
    return { status: 'open' };
  };
  const first = run('poll');
  await entered.promise;
  try {
    await assert.rejects(run('poll'), /Another Sidework operation/);
  } finally {
    release.resolve();
  }
  assert.equal((await first).pullRequests.length, 1);
  assert.equal((await run('poll')).pullRequests.length, 0);
});

test('GitHub selection verifies authorship and polling stops at the public repository check', async () => {
  let visibility = 'public';
  let requests = 0;
  const github = createGitHub(async ([endpoint]) => {
    if (endpoint === 'repos/upstream/tool') return { full_name: 'upstream/tool', visibility };
    requests++;
    if (endpoint.endsWith('/pulls/7')) return { user: { id: 999 } };
    throw new Error('Unexpected request');
  });
  await assert.rejects(github.contribution('upstream/tool', 7, { id: '123', handle: '@developer' }), /authored/);
  visibility = 'private';
  await assert.rejects(github.review('upstream/tool', 7), /public/);
  assert.equal(requests, 1);
});

test('review reads all thread pages and preserves resolution, review state, links, and limited evidence counts', async () => {
  const comment = { id: 'comment', url: 'https://github.com/upstream/tool/pull/7#discussion_r42', body: 'Add a regression case', author: { login: 'reviewer' }, createdAt: '2026-11-20T00:00:00Z' };
  const pending = { ...comment, id: 'pending', state: 'PENDING', body: 'Unpublished review' };
  const page = (id, isResolved) => ({ id, isResolved, isOutdated: false, path: 'test.js', firstComment: { nodes: [comment] }, comments: { totalCount: 12, nodes: [comment] } });
  const github = createGitHub(async ([endpoint], request) => {
    if (endpoint === 'repos/upstream/tool') return { full_name: 'upstream/tool', visibility: 'public' };
    const next = request.variables.cursor === 'next';
    return { data: { repository: { isPrivate: false, pullRequest: {
      url: 'https://github.com/upstream/tool/pull/7', author: { login: 'developer' },
      title: 'Fix a bug', state: 'OPEN', isDraft: true, reviewDecision: 'CHANGES_REQUESTED',
      reviewRequests: { totalCount: 0, nodes: [] }, latestOpinionatedReviews: { totalCount: 1, nodes: [{ ...comment, state: 'CHANGES_REQUESTED' }] },
      reviewThreads: { nodes: next ? [page('t2', true)] : [
        { ...page('t1', false), comments: { totalCount: 13, nodes: [comment, pending] } },
        { ...page('unpublished', false), firstComment: { nodes: [pending] }, comments: { totalCount: 1, nodes: [pending] } },
      ], pageInfo: { hasNextPage: !next, endCursor: next ? null : 'next' } },
      comments: { totalCount: 31, nodes: [comment] },
      reviews: { totalCount: 1, nodes: [{ ...comment, state: 'CHANGES_REQUESTED' }] },
    } } } };
  });
  const result = await github.review('upstream/tool', 7);
  assert.equal(result.status, 'draft');
  assert.equal(result.reviewDecision, 'CHANGES_REQUESTED');
  assert.equal(result.reviews[0].state, 'CHANGES_REQUESTED');
  assert.deepEqual(result.threads.map(item => item.isResolved), [false, true]);
  assert.equal(result.threads[0].comments[0].url, comment.url);
  assert.equal(result.threads[0].omittedComments, 11);
  assert.equal(result.omittedConversationComments, 30);
  assert.doesNotMatch(JSON.stringify(result), /Unpublished review/);
});

test('a rejected environment token gets a safe diagnostic instead of a login loop', { skip: process.platform === 'win32' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sidework-gh-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'gh'), `#!/bin/sh
echo "gh: Bad credentials (HTTP 401) $GH_TOKEN $GITHUB_TOKEN" >&2
exit 1
`, { mode: 0o700 });
  const script = new URL('../plugins/sidework/skills/sidework-pr-watch/scripts/sidework.mjs', import.meta.url);
  for (const token of ['GH_TOKEN', 'GITHUB_TOKEN', null]) {
    const env = { PATH: directory, HOME: directory };
    if (token) env[token] = 'sensitive-placeholder';
    await assert.rejects(promisify(execFile)(process.execPath, [fileURLToPath(script), 'list'], { env }), error => {
      assert.equal(error.code, 1);
      assert.doesNotMatch(error.stderr, /sensitive-placeholder/);
      assert.match(error.stderr, token ? new RegExp(token) : /gh auth login/);
      return true;
    });
  }
});

test('upgrading an existing poll checkpoint stays quiet until a real change', async t => {
  const { createHash } = await import('node:crypto');
  const { github, setSnapshot } = fixture();
  const { run, stateDirectory } = await workspace(t, github);
  const { contributions: [{ trackingId }] } = await run('contribution', 'select', 'upstream/tool#7');
  const path = join(stateDirectory, '123', 'poll.json');
  const stamp = createHash('sha256').update(JSON.stringify(await github.review())).digest('hex');
  const legacy = JSON.stringify({ [trackingId]: stamp });
  await writeFile(path, legacy);
  assert.deepEqual((await run('poll')).pullRequests, []);
  setSnapshot({ status: 'closed', threads: [] });
  assert.deepEqual((await run('poll')).pullRequests[0].changes, ['status', 'threads']);
  await writeFile(path, legacy);
  assert.deepEqual((await run('poll')).pullRequests[0].changes, ['snapshot']);
});

test('one-off checks require the same authorship verification as selection', async t => {
  const { github } = fixture();
  github.contribution = async () => { throw new Error('Wrong author'); };
  const { run } = await workspace(t, github);
  await assert.rejects(run('check', 'upstream/tool#7'), /Wrong author/);
});

test('the installed update skill limits project evidence to dated local commit subjects', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sidework update '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repo = join(directory, 'private-checkout');
  const installed = join(directory, 'installed skill');
  const git = (...args) => promisify(execFile)('git', ['-C', repo, ...args]);
  await promisify(execFile)('git', ['init', '-q', repo]);
  await cp(new URL('../plugins/sidework/skills/sidework-update/', import.meta.url), installed, { recursive: true });
  const run = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, [join(installed, 'scripts/update.mjs'), ...args], { cwd: repo })).stdout);
  await assert.rejects(run('--all'), /days/);
  await assert.rejects(run('0'), /days/);
  assert.deepEqual((await run()).commits, []);
  async function commit(daysAgo, title) {
    const date = new Date(Date.now() - daysAgo * 86400000).toISOString();
    await promisify(execFile)('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=internal@example.invalid',
      '-c', 'commit.gpgSign=false', 'commit', '-q', '--allow-empty', '-m', title, '-m', 'Private body'], {
      env: { ...process.env, GIT_COMMITTER_DATE: date },
    });
  }
  await commit(10, 'Older change');
  await commit(4, 'Improve mobile save');
  await commit(1, 'Check https://private.invalid/a and dev@example.invalid');
  await commit(-1, 'Future change');
  await writeFile(join(repo, 'private.txt'), 'unfinished changes');
  const output = await run();
  assert.equal(output.scope, 'checkout');
  assert.equal(output.days, 7);
  assert.equal(output.shallow, false);
  assert.equal(output.truncated, false);
  assert.equal(output.commits.length, 2);
  assert.equal(output.commits[1].subject, 'Improve mobile save');
  assert.match(output.commits[1].sha, /^[a-f0-9]{40,64}$/);
  assert.ok(Date.parse(output.commits[1].committedAt) >= Date.parse(output.since));
  assert.doesNotMatch(JSON.stringify(output), /private|example|unfinished|Older|Future|private-checkout|Fixture/i);
  assert.equal((await run('2')).commits.length, 1);
  assert.equal((await run('14')).commits.length, 3);

  await git('checkout', '-q', '-b', 'side-branch');
  await commit(1, 'Side branch detail');
  await git('checkout', '-q', '-');
  await git('-c', 'user.name=Fixture', '-c', 'user.email=internal@example.invalid', '-c', 'commit.gpgSign=false',
    'merge', '--no-ff', '-m', 'Integrate changes', 'side-branch');
  const merged = await run();
  assert.equal(merged.commits[0].subject, 'Integrate changes');
  assert.doesNotMatch(JSON.stringify(merged), /Side branch detail/);
  await commit(0, 'Remove ghp_' + 'x'.repeat(36) + ' token and password=EXAMPLE_PRIVATE_VALUE');
  const masked = await run();
  assert.doesNotMatch(masked.commits[0].subject, /ghp_|EXAMPLE_PRIVATE_VALUE/);
  await git('config', 'color.ui', 'always');
  for (let i = 0; i < 50; i++) await commit(0, 'Change ' + i);
  const capped = await run();
  assert.equal(capped.truncated, true);
  assert.equal(capped.commits.length, 50);
  assert.equal(capped.commits.at(-1).subject, 'Change 0');
  const shallow = join(directory, 'shallow');
  await git('clone', '-q', '--depth=1', '--no-local', repo, shallow);
  const { stdout } = await promisify(execFile)(process.execPath, [join(installed, 'scripts/update.mjs')], { cwd: shallow });
  assert.equal(JSON.parse(stdout).shallow, true);
});

test('OpenCode registers all three packaged skills and releases them on unload', async () => {
  const { default: plugin } = await import('../plugins/sidework/index.js');
  const skills = [];
  let disposed = false;
  const unload = await plugin.setup({ skill: { transform(register) {
    register({ add: skill => skills.push(skill) });
    return { dispose() { disposed = true; } };
  } } });
  assert.deepEqual(skills.map(s => s.id), ['sidework-init', 'sidework-pr-watch', 'sidework-update']);
  for (const skill of skills) {
    assert.match(skill.description, /^Use when/);
    assert.ok(skill.content.length > 0);
    assert.ok(skill.path.endsWith(join(skill.id, 'SKILL.md')));
  }
  unload();
  assert.equal(disposed, true);
});

test('a project subdirectory does not include sibling-only work in the recap', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'sidework-multiple-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const git = (...args) => promisify(execFile)('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=internal@example.invalid',
    '-c', 'commit.gpgSign=false', ...args]);
  await git('init', '-q');
  for (const name of ['selected', 'sibling']) {
    await mkdir(join(repo, name));
    await writeFile(join(repo, name, 'file'), 'example');
    await git('add', name);
    await git('commit', '-q', '-m', 'Work on ' + name);
  }
  const script = fileURLToPath(new URL('../plugins/sidework/skills/sidework-update/scripts/update.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [script], { cwd: join(repo, 'selected') });
  assert.doesNotMatch(stdout, /sibling/);
  assert.deepEqual(JSON.parse(stdout).commits.map(c => c.subject), ['Work on selected']);
  assert.equal(JSON.parse(stdout).scope, 'directory');
});
