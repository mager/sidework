import { PROJECT_CATEGORIES, projectMatches } from './project-metadata.mjs';
import { safeUrl } from './sidework-state.mjs';

// Preserve the source identifier even when the product has a different name.
// A personal project may be published without a public repository.
export function projectRepository(project) {
  if (project.sourceVisibility === 'private') return { detail: 'Private repository', repositoryUrl: '' };
  const match = safeUrl(project.source).match(/^https:\/\/github\.com\/([a-z\d-]+\/[a-z\d_.-]+)\/?$/i);
  if (match) return { detail: match[1], repositoryUrl: 'https://github.com/' + match[1] };
  return { detail: PROJECT_CATEGORIES[project.category] || project.kind, repositoryUrl: '' };
}

export function workFeed(projects, stories, { kind = '', category = '' } = {}) {
  category = Object.hasOwn(PROJECT_CATEGORIES, category) ? category : '';
  kind = ['projects', 'contributions'].includes(kind) ? kind : category ? 'projects' : 'all';
  if (kind !== 'projects') category = '';
  const personal = projects.filter(project => projectMatches(project, '', category)).map(project => ({
    id: project.id, kind: 'project', name: project.name, description: project.tagline,
    href: `/projects/${project.id}/`, image: project.image, ...projectRepository(project),
  }));
  const upstream = stories.filter(story => {
    const owner = story.repository.split('/')[0].toLowerCase();
    return owner !== story.author.replace(/^@/, '').toLowerCase();
  }).map(story => ({
    id: story.id, kind: 'contribution', name: story.name, description: story.story,
    href: `/contributions/${story.id}/`, detail: story.repository,
    repositoryUrl: /^[a-z\d-]+\/[a-z\d_.-]+$/i.test(story.repository) ? `https://github.com/${story.repository}` : '',
    image: safeUrl(story.ownerAvatarUrl).startsWith('https://avatars.githubusercontent.com/') ? safeUrl(story.ownerAvatarUrl) : '',
  }));

  const entries = kind === 'projects' ? personal : kind === 'contributions' ? upstream : [...personal, ...upstream];
  const totals = { projects: projects.length, contributions: upstream.length };
  const params = new URLSearchParams();
  if (kind !== 'all') params.set('kind', kind);
  if (category) params.set('category', category);
  return { kind, category, entries, totals, path: params.size ? `/mager/?${params}` : '/mager/' };
}
