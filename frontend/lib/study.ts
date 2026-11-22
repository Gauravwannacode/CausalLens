import { api, Dataset } from './api';
import type { Roles } from '../app/dataset';

export type Arrow = { source: string; target: string };
export type Study = Roles & { path?: string; edges: Arrow[] };
export type Positions = Record<string, { x: number; y: number }>;
type VariableRole = 'Covariate' | 'Treatment' | 'Outcome';

export function graphVariables(study: Study, positions: Positions) {
  function variable(title: string, role: VariableRole, fallback: { x: number; y: number }) {
    return { id: title, data: { title, role }, position: Object.hasOwn(positions, title) ? positions[title] : fallback, type: 'variable' as const };
  }
  return [
    ...study.covariates.map((title, index) => variable(title, 'Covariate', { x: 25, y: 25 + index * 85 })),
    ...study.treatments.map((title, index) => variable(title, 'Treatment', { x: 210, y: 25 + index * 85 })),
    ...(study.outcome ? [variable(study.outcome, 'Outcome', { x: 400, y: 115 })] : []),
  ];
}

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
