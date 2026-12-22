import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAccountDrafts } from '../src/scripts/account-draft-data.mjs';
import { saveProjectDraft, toggleFeatured, exportShowcase } from '../src/scripts/project-drafts.mjs';
import { mergeProjects, readState } from '../src/scripts/sidework-state.mjs';
import { mergeProfileDraft } from '../src/scripts/draft-transfer.mjs';
import { createDraftWorkspace } from '../src/scripts/account-workspace.mjs';

const client = { id: 'one', name: 'Tool', url: '', workType: 'client', clientName: 'Studio', stage: 'building', nextStep: 'Review scope', dueDate: '2028-02-29' };
const personal = { id: 'two', name: 'Game', url: '', description: 'A puzzle.' };
const drafts = { projects: [client, personal], showcase: ['two'], contributionDrafts: [] };

test('linkless projects stay distinct in browser, account and backup', () => {
  const saved = validateAccountDrafts(drafts);
  assert.deepEqual(validateAccountDrafts(saved), saved);
  const restored = readState(JSON.stringify({ version: 1, ...saved }), []);
  assert.equal(mergeProjects([], restored.projects).length, 2);
  for (const [key, value] of Object.entries(client)) assert.equal(restored.projects[0][key], value);
  assert.equal(saveProjectDraft(saved, { ...client, id: 'three' }).projects.length, 3);
  assert.equal(mergeProfileDraft(saved, exportShowcase(saved, saved.projects, []), []).projects.length, 2);
});

test('invalid calendar days, types, client fields and unsafe links are rejected', () => {
  for (const patch of [{ dueDate: '2027-02-29' }, { workType: 'other' }, { workType: 'personal' }, { clientName: 'a'.repeat(81) }, { nextStep: 'a'.repeat(181) }, { url: 'javascript:alert(1)' }]) {
    assert.throws(() => validateAccountDrafts({ ...drafts, projects: [{ ...client, ...patch }, personal] }), { status: 400 });
  }
});

test('client conversion removes feature and prevents export, re-feature or overwrite by review', () => {
  const converted = saveProjectDraft(drafts, { ...client, id: 'two' });
  assert.deepEqual(converted.showcase, []);
  assert.throws(() => toggleFeatured(converted, 'two', converted.projects, []), /client/i);
  assert.throws(() => validateAccountDrafts({ ...converted, showcase: ['two'] }), /featured/i);
  assert.deepEqual(exportShowcase(drafts, converted.projects, []).projects, []);
  assert.throws(() => mergeProfileDraft(converted, exportShowcase(drafts, drafts.projects, []), []), /client/i);
});

test('browser import respects account client classification and preserves unrelated linkless work', async () => {
  const account = { ...drafts, projects: [client], showcase: [] };
  const browser = { version: 1, includeExamples: false, projects: [personal, { ...personal, id: client.id }], showcase: ['one','two'] };
  const workspace = createDraftWorkspace({ identity: { githubId: '123', handle: '@builder' },
    storage: { getItem: () => JSON.stringify(browser) }, fetcher: async () => Response.json({ revision: 1, drafts: account }) });
  await workspace.load();
  const imported = workspace.reviewBrowserImport();
  assert.deepEqual(imported.showcase, ['two']);
  assert.equal(imported.projects[0].clientName, 'Studio');
  assert.deepEqual(workspace.reviewRecovery(workspace.backup()), validateAccountDrafts(account));
});

test('split ID and link matches never feature or overwrite the wrong project in either import path', async () => {
  const linked = { ...personal, url: 'https://example.com/first' };
  const old = { ...linked, id: client.id };
  const browser = { version: 1, includeExamples: false, projects: [old], showcase: [old.id] };
  for (const projects of [[linked, client], [client, linked]]) {
    const account = { ...drafts, projects, showcase: [] };
    assert.throws(() => mergeProfileDraft(account, exportShowcase(browser, browser.projects, []), []), /different projects/);
    const workspace = createDraftWorkspace({ identity: { githubId: '123', handle: '@builder' },
      storage: { getItem: () => JSON.stringify(browser) }, fetcher: async () => Response.json({ revision: 1, drafts: account }) });
    await workspace.load();
    assert.throws(() => workspace.reviewBrowserImport(), /different projects/);
    assert.deepEqual(workspace.read().showcase, []);
  }
});

test('converting a legacy example back to personal requires explicitly featuring it again', () => {
  const seed = [{ ...personal, id: 'homeport' }, { ...personal, id: 'perch' }];
  const original = { projects: [], includeExamples: true, showcase: null };
  const privateCopy = saveProjectDraft(original, { ...client, id: 'homeport' }, seed);
  const reverted = saveProjectDraft(privateCopy, seed[0], seed);
  const result = exportShowcase(reverted, mergeProjects(seed, reverted.projects), ['homeport', 'perch']);
  assert.deepEqual(result.projects.map(item => item.id), ['perch']);
});

test('profile transfer omits private planning data and preserves it on story review', () => {
  const project = { ...personal, nextStep: 'Send a contract', dueDate: '2027-01-01' };
  const state = { ...drafts, projects: [project] };
  const draft = exportShowcase(state, state.projects, []);
  assert.doesNotMatch(JSON.stringify(draft), /nextStep|dueDate/);
  draft.projects[0].name = 'New name';
  const [saved] = mergeProfileDraft(state, draft, []).projects;
  assert.equal(saved.nextStep, project.nextStep);
  assert.equal(saved.dueDate, project.dueDate);
  assert.equal(saved.name, 'New name');
});
