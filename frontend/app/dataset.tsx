'use client';
import { useEffect, useState } from 'react';
import { Database, FileUp } from 'lucide-react';
import { Dataset, Profile } from '../lib/api';
import { browserClient } from '../lib/supabase';

export type Roles = { outcome: string; treatments: string[]; covariates: string[] };

export function DatasetPanel({ dataset, profile, roles, select, changeRoles, onSignIn }: {
  dataset: Dataset; profile: Profile | null; roles: Roles;
  select: (dataset: Dataset) => Promise<void>; changeRoles: (roles: Roles) => void;
  onSignIn: () => void;
}) {
  const [client] = useState(browserClient);
  const [owner, setOwner] = useState<string>();
  const [files, setFiles] = useState<Dataset[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [opened, setOpened] = useState('');

  useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_, session) => setOwner(session?.user.id));
    return () => data.subscription.unsubscribe();
  }, [client]);

  useEffect(() => {
    if (!client || !owner) return;
    let active = true;
    async function list() {
      const bucket = client!.storage.from('datasets');
      const { data, error } = await bucket.list(owner, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
      if (error) throw error;
      const groups = await Promise.all((data || []).map(async folder => {
        const { data: entries, error: entryError } = await bucket.list(owner + '/' + folder.name);
        if (entryError) throw entryError;
        return (entries || []).map(item => ({ name: item.name, path: owner + '/' + folder.name + '/' + item.name }));
      }));
      if (active) setFiles(groups.flat());
    }
    list().catch(() => { if (active) setMessage('Your saved datasets could not be loaded.'); });
    return () => { active = false; };
  }, [client, owner]);

  async function open(next: Dataset, file?: File) {
    setMessage('');
    setOpened('');
    setBusy(true);
    try {
      if (file) {
        if (!client || !owner) throw new Error('Sign in to upload a dataset.');
        if (!/\.csv$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024) {
          throw new Error('Choose a nonempty CSV file up to 10 MB.');
        }
        const name = file.name.replace(/[^A-Za-z0-9._ -]/g, '_');
        const path = owner + '/' + crypto.randomUUID() + '/' + name;
        const { error } = await client.storage.from('datasets').upload(path, file, { contentType: 'text/csv' });
        if (error) throw error;
        next = { name, path };
        setFiles(previous => [next, ...previous]);
      }
      await select(next);
      setOpened(next.path ? 'Dataset opened.' : 'Sample dataset loaded.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The dataset could not be opened.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <section className="card section-pad">
      <h2>Dataset library</h2>
      <p className="muted">Upload a UTF-8 CSV up to 10 MB. Files are private to your account.</p>
      <div className="toolbar">
        {owner ? <label className={'button primary ' + (busy ? 'disabled' : '')}><FileUp size={17}/> Upload CSV
          <input className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={event => {
            const file = event.target.files?.[0];
            if (file) void open({ name: file.name }, file);
            event.target.value = '';
          }}/>
        </label> : <button className="button primary" onClick={onSignIn}><FileUp size={17}/> Upload CSV</button>}
        <button className="button" disabled={busy} onClick={() => void open({ name: 'training_outcomes.csv' })}><Database size={16}/> Load sample</button>
        {!!owner && !!files.length && <select aria-label="Choose a saved dataset" value="" disabled={busy} onChange={event => {
          const next = files.find(item => item.path === event.target.value);
          if (next) void open(next);
        }}><option value="">Open saved dataset</option>{files.map(item => <option key={item.path} value={item.path}>{item.name}</option>)}</select>}
      </div>
      {!owner && <p className="muted">Sign in to upload and reopen your CSV files.</p>}
      {busy && <p role="status">Opening and profiling dataset…</p>}
      {opened && <p className="working" role="status">{opened}</p>}
      {message && <p className="error" role="alert">{message}</p>}
    </section>
    {profile && <section className="card section-pad">
      <h2>{dataset.name}</h2>
      <p className="muted">{profile.rows.toLocaleString()} observations · {profile.columns.length} variables</p>
      <div className="table-scroll"><table className="responsive-table profile-table"><thead><tr><th>Variable</th><th>Type</th><th>Missing</th><th>Distribution</th><th>Role</th></tr></thead>
        <tbody>{profile.columns.map(column => {
          const role = roles.outcome === column.name ? 'outcome' : roles.treatments.includes(column.name) ? 'treatment' : roles.covariates.includes(column.name) ? 'covariate' : '';
          const max = Math.max(1, ...column.distribution.map(bin => bin.count));
          return <tr key={column.name}><th scope="row">{column.name}</th><td data-label="Type">{column.kind}</td><td data-label="Missing">{column.missing.toLocaleString()}</td>
            <td data-label="Distribution"><div className="mini-chart" role="img" aria-label={column.distribution.map(bin => bin.label + ': ' + bin.count).join('; ') || 'No values'}>
              {column.distribution.map(bin => <span key={bin.label} title={bin.label + ': ' + bin.count} style={{ height: Math.max(2, bin.count * 100 / max) + '%' }}/>)}
            </div></td><td data-label="Role"><select aria-label={'Role for ' + column.name} value={role} onChange={event => {
              const next = event.target.value;
              changeRoles({
                outcome: next === 'outcome' ? column.name : roles.outcome === column.name ? '' : roles.outcome,
                treatments: roles.treatments.filter(name => name !== column.name).concat(next === 'treatment' ? [column.name] : []),
                covariates: roles.covariates.filter(name => name !== column.name).concat(next === 'covariate' ? [column.name] : []),
              });
            }}><option value="">Unassigned</option><option value="outcome" disabled={column.kind !== 'Numeric'}>Outcome</option><option value="treatment" disabled={column.kind !== 'Numeric' || (role !== 'treatment' && roles.treatments.length >= 5)}>Treatment</option><option value="covariate" disabled={role !== 'covariate' && roles.covariates.length >= 15}>Covariate</option></select></td>
          </tr>;
        })}</tbody></table></div>
    </section>}
  </div>;
}
