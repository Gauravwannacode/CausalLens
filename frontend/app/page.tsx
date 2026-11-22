'use client';
import { useEffect, useState } from 'react';
import { Account } from './account';
import { DatasetPanel, Roles } from './dataset';
import { Graph } from './graph';
import { Dataset, loadProfile, Profile } from '../lib/api';
import { Arrow, columns, Positions, sample, sampleEdges, samplePositions, sampleRoles } from '../lib/study';

export default function Home() {
  const [dataset, setDataset] = useState<Dataset>(sample);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<Roles>(sampleRoles);
  const [edges, setEdges] = useState<Arrow[]>(sampleEdges);
  const [positions, setPositions] = useState<Positions>(samplePositions);
  const [tab, setTab] = useState<'data' | 'graph'>('data');
  async function select(next: Dataset) {
    const data = await loadProfile(next);
    setDataset(next);
    setProfile(data);
    setRoles(next.path ? { outcome: '', treatments: [], covariates: [] } : sampleRoles);
    setEdges(next.path ? [] : sampleEdges);
    setPositions(next.path ? {} : samplePositions);
  }
  useEffect(() => { void select(sample).catch(() => undefined); }, []);
  const study = { ...roles, path: dataset.path, edges };
  return <main><h1>CausalLens</h1><Account />
    <button onClick={() => setTab('data')}>Dataset</button><button onClick={() => setTab('graph')}>Causal graph</button>
    {tab === 'data' ? <DatasetPanel dataset={dataset} profile={profile} roles={roles} select={select} changeRoles={next => {
      setRoles(next);
      const retained = new Set(columns(next));
      setEdges(previous => previous.filter(edge => retained.has(edge.source) && retained.has(edge.target)));
    }}/> : <Graph study={study} positions={positions} onPositions={setPositions} onEdges={setEdges}/>}
  </main>;
}
