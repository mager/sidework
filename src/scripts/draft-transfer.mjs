import { cleanProject, projectKey, projectMatcher, mergeProjects } from './sidework-state.mjs';
import { saveProjectDraft } from './project-drafts.mjs';

import { validateMetadata } from './project-metadata.mjs';
import { reviewDraftOwner } from './draft-identity.mjs';
export const MAX_DRAFT_BYTES = 65536;
export function parseProfileDraft(value, identity = null) {
  if (!value || value.format !== 'sidework-profile-draft' || value.visibility !== 'private-draft') throw new Error('Choose a Sidework profile draft, version 1 or 2.');
  const owner = reviewDraftOwner(value, identity);
  if (!Array.isArray(value.projects) || value.projects.length < 1 || value.projects.length > 6) throw new Error('A profile draft must contain one to six projects.');
  const ids = new Set(), sources = new Set();
  const projects = value.projects.map(item => {
    if (!item || typeof item !== 'object') throw new Error('Each project must be an object.');
    if (item.workType === 'client') throw new Error('Client projects cannot be featured.');
    validateMetadata(item);
    const project = cleanProject(item);
    if (!project || !project.id || !project.description) throw new Error('Each project needs an ID, name and description. Check any project links.');
    if ((item.source && !project.source) || (item.image && !project.image)) throw new Error('Use HTTP(S) source links and HTTPS screenshots without embedded credentials.');
    const source = projectKey(project);
    if (ids.has(project.id) || sources.has(source)) throw new Error('Each project must appear only once in the draft.');
    ids.add(project.id); sources.add(source);
    return { ...project, local: true };
  });
  return { format: 'sidework-profile-draft', ...owner, visibility: 'private-draft', projects };
}

export function mergeProfileDraft(state, draft, seed, identity = null) {
  const checked = parseProfileDraft(draft, identity);
  const match = projectMatcher(mergeProjects(seed, state.projects));
  let next = state;
  const order = [];
  for (const project of checked.projects) {
    const existing = match(project);
    if (existing?.workType === 'client') throw new Error('This profile draft matches a client project. Client projects stay private.');
    const id = existing?.id || project.id;
    next = saveProjectDraft(next, { ...project, id, nextStep: existing?.nextStep, dueDate: existing?.dueDate }, seed);
    if (order.includes(id)) throw new Error('Two draft entries match the same existing project.');
    order.push(id);
  }
  return { ...next, showcase: order };
}

export async function decodeReviewLink(encoded, identity = null) {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 16000) throw new Error('This review link is invalid or too long. Use the draft file instead.');
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks = []; let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      total += value.length;
      if (total > MAX_DRAFT_BYTES) throw new Error('This draft is too large. Use a file smaller than 64 KB.');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const joined = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return parseProfileDraft(JSON.parse(new TextDecoder().decode(joined)), identity);
}
