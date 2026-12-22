export const validShowcaseSlug = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

export function isPublicShowcasePath(path) {
  return /^\/showcase\/[a-f0-9]{32}\/?$/.test(path);
}

export function isHandlePath(path) {
  return /^\/@[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/?$/i.test(path) && !path.includes('--');
}
