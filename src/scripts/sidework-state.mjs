import { cleanMetadata } from './project-metadata.mjs';
import { cleanContributionDrafts } from './contribution-drafts.mjs';
import { storageKey } from './storage-key.mjs';
export const STORAGE_KEY = storageKey('sidework-workbench-v1');
export const PLAN_STATES = ['planned', 'started', 'submitted'];
export function safeUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
// Projects in planning may have no link. Their stable ID is the only match.
export function projectKey(project) {
  const link = project.source || project.url;
  return link ? link.replace(/\/$/, '').toLowerCase() : `id:${project.id}`;
}
export const LEGACY_FEATURED = ['homeport', 'moodsh', 'perch', 'prxps'];

// Match against the saved collection before importing. Never let array order
// decide which story to replace when a repository has changed hands.
export function projectMatcher(projects) {
  const byId = new Map(projects.map(project => [project.id, project]));
  const byLink = new Map(projects.map(project => [projectKey(project), project]));
  return project => {
    const idMatch = byId.get(project.id);
    const linkMatch = byLink.get(projectKey(project));
    if (idMatch && linkMatch && idMatch.id !== linkMatch.id) {
      throw new Error('The ID and link match different projects. Check the draft before importing.');
    }
    return idMatch || linkMatch;
  };
}

export function validateTracking(value) {
  if (value.workType !== undefined && !['personal', 'client'].includes(value.workType)) throw new Error('Choose Personal or Client.');
  if (value.clientName && value.workType !== 'client') throw new Error('Client names belong to client projects only.');
  if (value.dueDate) {
    const day = new Date(value.dueDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.dueDate) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.dueDate) throw new Error('Choose a valid due date.');
  }
}
export function cleanProject(value) {
  if (!value || typeof value !== 'object' || (value.url !== '' && !safeUrl(value.url)) || typeof value.name !== 'string' || !value.name.trim()) return null;
  const text = (field, max) => typeof value[field] === 'string' ? value[field].slice(0, max).trim() : '';
  try { validateTracking(value); } catch { return null; }
  // Keep pre-existing drafts compact within the account byte limit.
  return {
    ...(value.workType === 'client' && { workType: 'client', clientName: text('clientName', 80) }),
    ...(value.nextStep && { nextStep: text('nextStep', 180) }),
    ...(value.dueDate && { dueDate: text('dueDate', 10) }),
    ...cleanMetadata(value), id: text('id', 100), name: text('name', 60), description: text('description', 280), stack: text('stack', 80), url: safeUrl(value.url), source: safeUrl(value.source), tagline: text('tagline', 120), whyBuilt: text('whyBuilt', 1200), learned: text('learned', 1200), image: safeUrl(value.image).startsWith('https://') ? safeUrl(value.image) : '', imageAlt: text('imageAlt', 180), stage: ['exploring','building','shipped','paused'].includes(value.stage) ? value.stage : '', local: value.local === true };
}
export function readState(raw, opportunityIds) {
  const empty = { projects: [], plan: {}, weekStartedAt: null, showcase: null, includeExamples: false, contributionDrafts: [] };
  if (!raw) return empty;
  try {
    const value = JSON.parse(raw);
    if (!value || value.version !== 1) return empty;
    const projects = Array.isArray(value.projects) ? value.projects.slice(0, 5000).map(cleanProject).filter(Boolean) : [];
    const plan = {};
    for (const id of opportunityIds) {
      if (PLAN_STATES.includes(value.plan?.[id])) plan[id] = value.plan[id];
    }
    const weekStartedAt = typeof value.weekStartedAt === 'string' && Number.isFinite(Date.parse(value.weekStartedAt)) ? value.weekStartedAt : null;
    const showcase = Array.isArray(value.showcase) ? [...new Set(value.showcase.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 100))].slice(0, 6) : null;
    return { projects, plan, weekStartedAt, showcase, includeExamples: value.includeExamples !== false, contributionDrafts: cleanContributionDrafts(value.contributionDrafts) };
  } catch { return empty; }
}
export function mergeProjects(seed, added) {
  const seen = new Set();
  const ids = new Set();
  return [...added, ...seed].filter(project => {
    const key = projectKey(project);
    if (seen.has(key) || (project.id && ids.has(project.id))) return false;
    seen.add(key);
    if (project.id) ids.add(project.id);
    return true;
  });
}
export function filterContributions(items, query, status) {
  const term = query.trim().toLowerCase();
  return items.filter(item => (status === 'all' || item.status === status) && `${item.title} ${item.repository} #${item.number}`.toLowerCase().includes(term));
}
export function githubContribution(item, checkedAt) {
  if (!item?.pull_request || typeof item.title !== 'string' || !Number.isInteger(item.number)) return null;
  const url = safeUrl(item.html_url);
  const match = url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+$/);
  if (!match) return null;
  return { id: `${match[1].replace('/', '-')}-${item.number}`, repository: match[1], title: item.title.slice(0, 300), number: item.number, url, status: item.pull_request.merged_at ? 'merged' : item.draft ? 'draft' : item.state === 'closed' ? 'closed' : 'open', date: item.created_at, checkedAt };
}
