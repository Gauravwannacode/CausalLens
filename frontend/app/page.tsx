'use client';
import { useEffect, useState } from 'react';
import { Account } from './account';
import { DatasetPanel, Roles } from './dataset';
import { Dataset, loadProfile, Profile } from '../lib/api';

const sample = { name: 'training_outcomes.csv' };
const sampleRoles = { outcome: 'Final score', treatments: ['Training'], covariates: ['Prior score', 'Experience'] };

export default function Home() {
  const [dataset, setDataset] = useState<Dataset>(sample);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<Roles>(sampleRoles);
  async function select(next: Dataset) {
    const data = await loadProfile(next);
    setDataset(next);
    setProfile(data);
    setRoles(next.path ? { outcome: '', treatments: [], covariates: [] } : sampleRoles);
  }
  useEffect(() => { void select(sample).catch(() => undefined); }, []);
  return <main><h1>CausalLens</h1><Account /><DatasetPanel dataset={dataset} profile={profile} roles={roles} select={select} changeRoles={setRoles}/></main>;
}
