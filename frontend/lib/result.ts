import { api } from './api';
import type { Study } from './study';

export type Estimate = { method: string; effect?: number; ci?: [number, number]; pValue?: number; reason?: string };
export type Check = { name: string; description: string; reference: number; effect?: number; pValue?: number; status: 'Stable' | 'Flagged' | 'Unavailable' };
export type Finding = {
  treatment: string; outcome: string; summary: string; correlation: number; standardized: number;
  estimates: Estimate[]; refutations: Check[]; adjustment: string[]; contrast: { from: number; to: number; binary: boolean };
};
export type Analysis = { rows: number; dropped: number; sampled: boolean; results: (Finding | { treatment: string; reason: string })[] };
export const analyze = (study: Study) => api<Analysis>('/analysis', study, !!study.path);
