import type { TenantRole } from '../api';

export const ROLE_RANK: Record<TenantRole, number> = { viewer: 0, developer: 1, admin: 2, owner: 3 };

export const ROLE_INFO: Record<TenantRole, { label: string; description: string }> = {
  owner: { label: 'Owner', description: 'Full control, including managing owners. A workspace always keeps at least one.' },
  admin: { label: 'Admin', description: 'Manages projects, rules, integrations, API keys and the team (except owners).' },
  developer: { label: 'Developer', description: 'Works on bugs: assign, resolve, dispatch, and chat with the AI.' },
  viewer: { label: 'Viewer', description: 'Read-only access to bugs, sessions and dashboards.' },
};
