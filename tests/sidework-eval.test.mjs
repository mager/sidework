import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { comment, connection, examples, expected, pull, requested, review, thread, watch } from '../evals/sidework/fixtures.mjs';

async function setup(t, ...pulls) {
  const session = await watch(pulls);
  t.after(session.cleanup);
  return session;
}

function passes(wanted, actual) {
  const sorted = rows => rows.map(({ pr, status, kind, url }) => JSON.stringify([pr, status, kind, url])).sort();
  return wanted.length > 0 && isDeepStrictEqual(sorted(wanted), sorted(actual));
}

test('PR evidence replay', async t => {
  const { run } = await setup(t, ...examples());
  const result = await run('check');
  assert.deepEqual(result.errors, []);
  assert.equal(result.checked, expected.length);
  assert.doesNotMatch(JSON.stringify(result), /Private draft/);
  const actual = result.pullRequests.map(({ repository, number, status, focus }) => ({
    pr: `${repository}#${number}`, status, kind: focus.kind, url: focus.url,
  }));
  const [a, b, ...rest] = actual;
  const controls = [
    ['accept the watcher output', actual, true],
    ['accept reordered rows', actual.toReversed(), true],
    ['reject a swap even with both correct links present', [{ ...a, url: b.url }, { ...b, url: a.url }, ...rest], false],
    ['reject a duplicate replacing a missing row', [a, a, ...rest], false],
    ['reject an extra copy', [...actual, a], false],
    ['reject a missing row', [b, ...rest], false],
    ['reject the right link with the wrong signal', [{ ...a, kind: b.kind }, b, ...rest], false],
    ['reject the wrong status', [{ ...a, status: 'closed' }, b, ...rest], false],
    ['reject an empty fixture', [], false, []],
  ];
  const cases = controls.map(([name, rows, want, wanted = expected]) => ({ name, expected: wanted, actual: rows, want }));
  for (const sample of cases) {
    await t.test(sample.name, () => {
      const ok = passes(sample.expected, sample.actual);
      if (sample.want && !ok) {
        const byPR = (a, b) => a.pr.localeCompare(b.pr);
        assert.deepEqual(sample.actual.toSorted(byPR), sample.expected.toSorted(byPR));
      }
      assert.equal(ok, sample.want);
    });
  }

  if (process.env.SIDEWORK_LEAN === '1') {
    await t.test('Lean checks the same watcher output and mutations', () => {
      const file = fileURLToPath(new URL('../evals/sidework/Evidence.lean', import.meta.url));
      const output = execFileSync('lean', ['-DwarningAsError=true', '--run', file], {
        input: JSON.stringify(cases) + '\n', encoding: 'utf8',
      });
      assert.deepEqual(JSON.parse(output), cases.map(sample => sample.want));
    });
  }
});

test('poll notices reviewer changes alone, isolates a failed PR and preserves its last good checkpoint', async t => {
  const a = pull('test/a');
  const b = pull('test/b');
  const { run, stateDirectory } = await setup(t, a, b);
  assert.equal((await run('poll')).pullRequests.length, 2);
  assert.equal((await run('poll')).pullRequests.length, 0);
  a.reviewRequests = connection(requested('reader'), { requestedReviewer: { combinedSlug: 'test/core' } });
  b.failure = new Error('Rate limit reached');
  const changed = await run('poll');
  assert.deepEqual(changed.errors.map(error => error.repository), ['test/b']);
  assert.deepEqual(changed.pullRequests.map(pr => pr.repository), ['test/a']);
  assert.deepEqual(changed.pullRequests[0].requestedReviewers, ['@reader', '@test/core']);
  assert.equal(changed.pullRequests[0].focus.kind, 'review-requested');
  delete b.failure;
  a.reviewRequests.nodes.reverse();
  assert.deepEqual((await run('poll')).pullRequests, []);
  a.reviewRequests.nodes[0] = requested('another');
  assert.equal((await run('poll')).pullRequests.length, 1);
  assert.doesNotMatch(await readFile(join(stateDirectory, '123', 'poll.json'), 'utf8'), /reader|another|core/);
  a.reviewRequests = connection();
  assert.equal((await run('poll')).pullRequests[0].focus.kind, 'no-signal');
});

test('mixed pages or foreign source links fail only their PR and never become a checkpoint', async t => {
  const a = pull('test/a');
  const b = pull('test/b');
  const { run } = await setup(t, a, b);
  a.reviewThreads.pageInfo = { hasNextPage: true, endCursor: 'next' };
  a.pages = { next: b };
  const mixed = await run('poll');
  assert.deepEqual(mixed.errors.map(error => error.repository), ['test/a']);
  assert.deepEqual(mixed.pullRequests.map(pr => pr.repository), ['test/b']);
  const next = a.pages.next = pull('test/a');
  next.reviewThreads.nodes.push(thread(comment(b, 45)));
  assert.equal((await run('poll')).checked, 1);
  next.reviewThreads.nodes = [thread(comment(a, 46))];
  a.comments = connection({ ...comment(a, 1), url: 'https://github.com/test/a/pull/70#issuecomment-1' });
  assert.equal((await run('poll')).checked, 1);
  a.comments = connection();
  a.reviews = connection(review(b, 23, 'COMMENTED'));
  assert.equal((await run('poll')).checked, 1);
  a.reviews = connection();
  const recovered = await run('poll');
  assert.deepEqual(recovered.errors, []);
  assert.deepEqual(recovered.pullRequests.map(pr => pr.focus.url), ['https://github.com/test/a/pull/7#discussion_r46']);
});

test('a current decision without its review in the sample cites the PR and reports gaps', async t => {
  const pr = pull('test/limited');
  pr.reviewDecision = 'CHANGES_REQUESTED';
  pr.reviews = { totalCount: 31, nodes: [review(pr, 51, 'CHANGES_REQUESTED')] };
  pr.reviewRequests = { totalCount: 3, nodes: [requested('reader'), { requestedReviewer: null }] };
  const { run } = await setup(t, pr);
  const result = await run('check');
  assert.deepEqual(result.errors, []);
  const [item] = result.pullRequests;
  assert.deepEqual(item.focus, { kind: 'changes-requested', url: pr.url });
  assert.equal(item.omittedReviews, 30);
  assert.equal(item.omittedReviewRequests, 2);
});

test('the author opening a thread is not a reply to a reviewer', async t => {
  const pr = pull('test/self');
  pr.reviewThreads.nodes.push(thread(comment(pr, 1, 'Dev', 'This line moved.')));
  const { run } = await setup(t, pr);
  assert.equal((await run('check')).pullRequests[0].focus.kind, 'no-signal');
});

test('current individual feedback works without a branch decision and clears after approval', async t => {
  const pr = pull('test/opinion');
  const change = review(pr, 51, 'CHANGES_REQUESTED');
  pr.reviews = connection(change);
  pr.latestOpinionatedReviews = connection(change);
  const { run } = await setup(t, pr);
  assert.deepEqual((await run('poll')).pullRequests[0].focus, { kind: 'changes-requested', url: change.url });
  const approval = review(pr, 52, 'APPROVED');
  pr.latestOpinionatedReviews = connection(approval);
  pr.reviews = connection(change, approval);
  assert.equal((await run('poll')).pullRequests[0].focus.kind, 'no-signal');
});

test('the most recent open reviewer thread wins even if page order and a pending reply disagree', async t => {
  const pr = pull('test/order');
  const newer = thread(comment(pr, 54), { ...comment(pr, 55, 'dev'), state: 'PENDING' });
  pr.reviewThreads.nodes.push(newer, thread(comment(pr, 12)));
  const { run } = await setup(t, pr);
  const [result] = (await run('check')).pullRequests;
  assert.equal(result.focus.url, 'https://github.com/test/order/pull/7#discussion_r54');
});

test('a current request survives 30 newer comments and is counted only once', async t => {
  const pr = pull('test/long');
  const request = review(pr, 1, 'CHANGES_REQUESTED');
  const recent = Array.from({ length: 30 }, (_, index) => review(pr, index + 2, 'COMMENTED', 'other'));
  pr.reviews = { totalCount: 31, nodes: recent };
  pr.latestOpinionatedReviews = connection(request);
  const { run } = await setup(t, pr);
  const [item] = (await run('check')).pullRequests;
  assert.deepEqual(item.focus, { kind: 'changes-requested', url: request.url });
  assert.equal(item.omittedReviews, 0);
  assert.equal(item.reviews.filter(r => r.id === request.id).length, 1);
  pr.reviews = connection(request, ...recent.slice(1));
  const [overlap] = (await run('check')).pullRequests;
  assert.equal(overlap.reviews.length, 30);
  assert.equal(overlap.omittedReviews, 0);
});

test('a decision changing between thread pages fails without replacing a good checkpoint', async t => {
  const pr = pull('test/changing');
  const { run } = await setup(t, pr);
  assert.equal((await run('poll')).checked, 1);
  pr.reviewThreads.pageInfo = { hasNextPage: true, endCursor: 'next' };
  pr.reviewDecision = 'CHANGES_REQUESTED';
  pr.pages = { next: { ...pull('test/changing'), reviewDecision: 'APPROVED' } };
  const inconsistent = await run('poll');
  assert.equal(inconsistent.checked, 0);
  assert.deepEqual(inconsistent.pullRequests, []);
  pr.reviewDecision = pr.pages.next.reviewDecision = null;
  const retry = await run('poll');
  assert.equal(retry.checked, 1);
  assert.deepEqual(retry.pullRequests, []);
});

test('one-off checks validate a specific authored upstream PR without changing selections or alerts', async t => {
  const a = pull('test/a');
  const b = pull('test/b');
  const { run } = await setup(t, a, b);
  await run('contribution', 'deselect', b.url);
  await run('poll');
  b.reviewRequests = connection(requested('reader'));
  const brief = await run('check', b.url);
  assert.deepEqual(brief.pullRequests.map(pr => pr.url), [b.url]);
  assert.deepEqual((await run('list')).contributions.map(pr => pr.url), [a.url]);
  a.isDraft = true;
  assert.equal((await run('check', 'test/a#7')).pullRequests[0].status, 'draft');
  assert.deepEqual((await run('poll')).pullRequests.map(pr => pr.url), [a.url]);
  await assert.rejects(run('check', 'test/a'), /pull request/);
  await assert.rejects(run('poll', b.url), /Unknown command/);
});

test('alerts distinguish review requests from later activity, even after a failed check', async t => {
  const pr = pull('test/alerts');
  const { run } = await setup(t, pr);
  const changes = async () => (await run('poll')).pullRequests[0].changes;
  assert.deepEqual(await changes(), ['initial']);
  pr.reviewRequests = connection(requested('reader'));
  assert.deepEqual(await changes(), ['reviewers']);
  pr.comments = connection(comment(pr, 21));
  pr.reviewThreads.nodes.push(thread(comment(pr, 22)));
  pr.failure = new Error('offline');
  assert.equal((await run('poll')).checked, 0);
  delete pr.failure;
  assert.deepEqual(await changes(), ['conversation', 'threads']);
  pr.reviewThreads.nodes[0].isResolved = true;
  assert.deepEqual(await changes(), ['threads']);
  pr.title = 'Renamed';
  pr.isDraft = true;
  pr.reviews = connection(review(pr, 23, 'APPROVED'));
  pr.reviewDecision = 'APPROVED';
  assert.deepEqual(await changes(), ['title', 'status', 'decision', 'reviews']);
  assert.deepEqual((await run('poll')).pullRequests, []);
});
