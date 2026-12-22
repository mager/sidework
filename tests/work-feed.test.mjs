import test from 'node:test';
import assert from 'node:assert/strict';
import { workFeed } from '../src/scripts/work-feed.mjs';

const projects = [
  { id:'music', name:'Music', category:'learning', tagline:'Learn through songs.' },
  { id:'shell', name:'Shell', category:'developer-tools', tagline:'A shell tool.' },
];
const stories = [
  { id:'sdk', name:'SDK', repository:'team/sdk', author:'@maker', story:'Added a client.' },
  { id:'own', name:'Own fork', repository:'Maker/fork', author:'@maker', story:'An owned repository.' },
  { id:'docs', name:'Docs', repository:'upstream/docs', author:'@maker', story:'Wrote examples.' },
  { id:'fix', name:'Fix', repository:'upstream/fix', author:'@maker', story:'Fixed a bug.' },
];

test('all work groups projects separately from contributions, preserving the order in each', () => {
  const result = workFeed(projects, stories);
  assert.deepEqual(result.entries.map(item => item.id), ['music','shell','sdk','docs','fix']);
  assert.equal(result.entries[2].detail, 'team/sdk');
  assert.equal(result.entries[2].href, '/contributions/sdk/');
  assert.equal(result.entries[0].href, '/projects/music/');
  assert.equal(stories.length, 4);
});

test('contributions exclude own-account repositories and ignore a stale project category', () => {
  const result = workFeed(projects, stories, {kind:'contributions', category:'learning'});
  assert.equal(result.category, '');
  assert.deepEqual(result.entries.map(item => item.id), ['sdk','docs','fix']);
});

test('project category links keep their meaning, including old links without a kind', () => {
  assert.deepEqual(workFeed(projects, stories, {category:'learning'}).entries.map(item => item.id), ['music']);
  assert.deepEqual(workFeed(projects, stories, {kind:'projects', category:'utilities'}).entries, []);
  assert.equal(workFeed(projects, stories, {kind:'projects', category:'invalid'}).entries.length, 2);
});

test('unknown filters and empty collections retain all available work', () => {
  assert.equal(workFeed(projects, stories, {kind:'unknown', category:'invalid'}).entries.length, 5);
  assert.equal(workFeed([], stories).entries.length, 3);
  assert.equal(workFeed(projects, []).entries.length, 2);
  assert.deepEqual(workFeed([], []).entries, []);
});

test('the profile credits the exact public source and avoids leaking private or guessing missing repository names', () => {
  const { entries, totals } = workFeed([
    { ...projects[0], source: 'https://github.com/maker/actual-name' },
    { ...projects[1], source: 'https://github.com/maker/confidential', sourceVisibility: 'private' },
    { ...projects[0], source: 'https://github.com.example/other/unsafe' },
    { ...projects[1], source: 'https://github.com/maker/other/issues/1' },
    { ...projects[1] },
  ], stories);
  assert.deepEqual(totals, { projects: 5, contributions: 3 });
  assert.equal(entries[0].repositoryUrl, 'https://github.com/maker/actual-name');
  assert.equal(entries[0].detail, 'maker/actual-name');
  assert.equal(entries[1].detail, 'Private repository');
  assert.doesNotMatch(JSON.stringify(entries), /confidential|unsafe/);
  for (const item of entries.slice(1, 5)) assert.equal(item.repositoryUrl, '');
  assert.equal(entries[5].repositoryUrl, 'https://github.com/team/sdk');
});

test('copy links keep only validated public filters, with stable totals across views', () => {
  const filtered = workFeed(projects, stories, { category:'learning', other:'private' });
  assert.equal(filtered.path, '/mager/?kind=projects&category=learning');
  assert.deepEqual(filtered.totals, { projects: 2, contributions: 3 });
  assert.equal(workFeed(projects, stories, { kind: 'contributions', category: 'games' }).path, '/mager/?kind=contributions');
  assert.equal(workFeed(projects, stories, { kind: 'invalid', category: 'invalid' }).path, '/mager/');
});
