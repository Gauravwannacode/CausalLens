import { api, Dataset } from './api';
import type { Roles } from '../app/dataset';

export type Arrow = { source: string; target: string };
export type Study = Roles & { path?: string; edges: Arrow[] };
export type Positions = Record<string, { x: number; y: number }>;

export const sample: Dataset = { name: 'training_outcomes.csv' };
export const sampleRoles: Roles = { outcome: 'Final score', treatments: ['Training'], covariates: ['Prior score', 'Experience'] };
export const sampleEdges: Arrow[] = [
  { source: 'Prior score', target: 'Training' }, { source: 'Prior score', target: 'Final score' },
  { source: 'Experience', target: 'Training' }, { source: 'Experience', target: 'Final score' },
  { source: 'Training', target: 'Final score' },
];
export const samplePositions: Positions = {
  'Prior score': { x: 26, y: 20 }, Experience: { x: 26, y: 133 },
  Training: { x: 212, y: 20 }, 'Final score': { x: 400, y: 133 },
};

export function columns(roles: Roles) {
  return [...roles.covariates, ...roles.treatments, roles.outcome].filter(Boolean);
}

/** Test whether the new edge would create a directed path back to its source. */
export function canConnect(edges: Arrow[], source: string, target: string) {
  if (source === target || edges.some(edge => edge.source === source && edge.target === target)) return false;
  const pending = [target];
  const visited = new Set<string>();
  while (pending.length) {
    const node = pending.pop()!;
    if (node === source) return false;
    if (!visited.has(node)) {
      visited.add(node);
      pending.push(...edges.filter(edge => edge.source === node).map(edge => edge.target));
    }
  }
  return true;
}

export function suggestEdges(study: Study): Promise<Arrow[]> {
  return api('/graph/suggest', study, !!study.path);
}
