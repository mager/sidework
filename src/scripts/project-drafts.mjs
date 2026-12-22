import { cleanProject, mergeProjects, projectKey, validateTracking, LEGACY_FEATURED } from './sidework-state.mjs';
import { validateMetadata } from './project-metadata.mjs';
import { draftOwnerFields } from './draft-identity.mjs';
export const MAX_FEATURED = 6;
export const STAGES = { exploring:'Exploring', building:'Building', shipped:'Shipped', paused:'Paused' };
export function showcaseProjects(state, projects, defaults) {
  const order = state.showcase ?? defaults;
  return order.map(id => projects.find(project => project.id === id)).filter(project => project && project.workType !== 'client').slice(0, MAX_FEATURED);
}
export function saveProjectDraft(state, values, seed = []) {
  validateMetadata(values);
  validateTracking(values);
  const project = cleanProject({ ...values, local:true });
  if (!project || !project.id) throw new Error('Enter a project name and check any project link.');
  if (mergeProjects(seed,state.projects).some(item => item.id !== project.id && projectKey(item) === projectKey(project))) throw new Error('This project is already in your workbench. Edit the existing project instead.');
  if (state.projects.length >= 5000 && !state.projects.some(item => item.id === project.id)) throw new Error('This browser holds up to 5,000 drafts. Remove a draft before adding another.');
  const projects = [...state.projects];
  const index = projects.findIndex(item => item.id === project.id);
  if (index < 0) projects.unshift(project); else projects[index] = project;
  if (project.workType === 'client') {
    const order = state.showcase ?? (state.includeExamples ? LEGACY_FEATURED : []);
    return { ...state, projects, showcase: order.filter(id => id !== project.id) };
  }
  return {...state,projects};
}
export function toggleFeatured(state, projectId, projects, defaults) {
  const order = showcaseProjects(state,projects,defaults).map(project => project.id);
  if (order.includes(projectId)) return {...state,showcase:order.filter(id => id !== projectId)};
  if (projects.some(project => project.id === projectId && project.workType === 'client')) throw new Error('Client projects stay private.');
  if (!projects.some(project => project.id === projectId)) throw new Error('Save this project before adding it to your profile draft.');
  if (order.length >= MAX_FEATURED) throw new Error('Choose up to six projects. Remove one from your profile draft first.');
  return {...state,showcase:[...order,projectId]};
}
export function moveFeatured(state, projectId, direction, projects, defaults) {
  const order = showcaseProjects(state,projects,defaults).map(project => project.id);
  const index = order.indexOf(projectId), next = index + direction;
  if (![1,-1].includes(direction) || index < 0 || next < 0 || next >= order.length) return state;
  [order[index],order[next]]=[order[next],order[index]];
  return {...state,showcase:order};
}
export function exportShowcase(state, projects, defaults, identity = null) {
  return { format:'sidework-profile-draft', ...draftOwnerFields(identity), visibility:'private-draft', projects:showcaseProjects(state,projects,defaults).map(cleanProject).map(({ nextStep, dueDate, ...story }) => story) };
}
