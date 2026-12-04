import type { Project } from './types';

export type Account = { id: string; email: string };
export type CloudProject = { project: Project | null; revision: number };
export type AccountDraft = CloudProject & { mutation: string | null };
