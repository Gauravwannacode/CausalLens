'use client';
import { useRef, useState } from 'react';
import { BarChart3, BookOpen, ChevronRight, Database, Download, FlaskConical, GitBranch, Play } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { Account } from './account';
import { DatasetPanel, Roles } from './dataset';
import { Graph } from './graph';
import { Distribution, Intervention } from './intervention';
import { Results } from './results';
import { Dataset, loadProfile, Profile } from '../lib/api';
import { downloadGraph, downloadReport } from '../lib/export';
import { Analysis, analyze } from '../lib/result';
import { Arrow, columns, Positions, sample, sampleEdges, samplePositions, sampleRoles } from '../lib/study';
import snapshot from '../lib/example.json';

type View = 'dataset' | 'graph' | 'results' | 'intervention' | 'guide';
const navigation = [
  { id: 'dataset', label: 'Dataset', icon: Database },
  { id: 'graph', label: 'Causal graph', icon: GitBranch },
  { id: 'results', label: 'Results', icon: BarChart3 },
  { id: 'intervention', label: 'Interventions', icon: FlaskConical },
] as const;
const headings: Record<View, { title: string; description: string }> = {
  dataset: { title: 'Dataset', description: 'Inspect your data and assign each variable a role in the study.' },
  graph: { title: 'Causal graph', description: 'Specify the causal assumptions underlying your analysis.' },
  results: { title: 'Analysis Results', description: 'Estimates of how the selected treatment affects the outcome under your causal assumptions.' },
  intervention: { title: 'Interventional query', description: 'Explore the predicted outcome distribution under a hypothetical intervention.' },
  guide: { title: 'Methods guide', description: 'Core concepts for designing and interpreting a causal study.' },
};

function Guide() {
  return <div className="card section-pad guide">
    <h2>Correlation and causation</h2><p>Correlation describes how two variables move together. A causal effect describes how the outcome would change if you intervened. A shared cause can create a correlation even when changing one variable has little effect on the other.</p>
    <h2>Directed acyclic graph</h2><p>A DAG represents assumptions about how variables are generated. Each arrow specifies an assumed causal direction, and following the arrows can never bring you back to the same variable.</p>
    <h2>Average treatment effect</h2><p>The ATE is the average difference in potential outcomes under two treatment settings. In the sample, it compares setting training to 1 with setting it to 0.</p>
    <h2>Refutation tests</h2><p>Refutation checks ask whether a result is sensitive to specific perturbations. A stable estimate can still depend on an omitted cause, measurement error, or an incorrect graph.</p>
  </div>;
}

export function Workspace() {
  const [dataset, setDataset] = useState<Dataset>(sample);
  const [profile, setProfile] = useState<Profile | null>(snapshot.profile);
  const [roles, setRoles] = useState<Roles>(sampleRoles);
  const [edges, setEdges] = useState<Arrow[]>(sampleEdges);
  const [positions, setPositions] = useState<Positions>(samplePositions);
  const [view, setView] = useState<View>('results');
  const [analysis, setAnalysis] = useState<Analysis | null>(snapshot.analysis as Analysis);
  const [distribution, setDistribution] = useState<Distribution | null>(null);
  const [treatment, setTreatment] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const requestGeneration = useRef(0);
  const study = { ...roles, path: dataset.path, edges };
  const ready = Boolean(roles.outcome && roles.treatments.length);
  const current = analysis?.results.find(item => item.treatment === treatment) || analysis?.results[0];
  const title = view === 'results' && !dataset.path && roles.outcome === sampleRoles.outcome
    && roles.treatments.length === 1 && roles.treatments[0] === sampleRoles.treatments[0]
    ? 'Training & performance' : headings[view].title;

  function navigate(next: View) {
    if (view === next) return;
    setView(next);
    window.scrollTo(0, 0);
  }

  function invalidate() {
    requestGeneration.current += 1;
    setWorking(false);
    setError('');
    setExportError('');
    setAnalysis(null);
    setDistribution(null);
  }

  async function save(kind: 'report' | 'graph') {
    setExporting(true);
    setExportError('');
    try {
      if (kind === 'report') {
        await downloadReport(study, distribution ? { variable: distribution.variable, value: distribution.value } : undefined);
      } else {
        await downloadGraph(study, positions, current && 'estimates' in current ? current : undefined);
      }
    } catch (failure) {
      setExportError(failure instanceof Error ? failure.message : 'The export could not be generated.');
    } finally {
      setExporting(false);
    }
  }

  async function select(next: Dataset) {
    const data = next.path ? await loadProfile(next) : snapshot.profile;
    invalidate();
    setDataset(next);
    setProfile(data);
    setRoles(next.path ? { outcome: '', treatments: [], covariates: [] } : sampleRoles);
    setEdges(next.path ? [] : sampleEdges);
    setPositions(next.path ? {} : samplePositions);
    if (!next.path) {
      setAnalysis(snapshot.analysis as Analysis);
      setTreatment('');
    }
  }

  function changeRoles(next: Roles) {
    invalidate();
    setRoles(next);
    const retained = new Set(columns(next));
    setEdges(previous => previous.filter(edge => retained.has(edge.source) && retained.has(edge.target)));
  }

  async function run() {
    const generation = ++requestGeneration.current;
    setWorking(true);
    navigate('results');
    setError('');
    try {
      const result = await analyze(study);
      if (generation === requestGeneration.current) {
        setAnalysis(result);
        setTreatment('');
      }
    } catch (failure) {
      if (generation === requestGeneration.current) setError(failure instanceof Error ? failure.message : 'Analysis failed.');
    } finally {
      if (generation === requestGeneration.current) setWorking(false);
    }
  }

  return <MotionConfig reducedMotion="user">
    <header className="app-header">
      <button className="identity" onClick={() => navigate('results')} aria-label="CausalLens results"><span className="brand-mark" aria-hidden="true"/><span>CausalLens<span className="brand-period">.</span></span></button>
      <div className="header-actions"><button className="button header-help" onClick={() => navigate('guide')} aria-label="Methods guide"><BookOpen size={16}/><span>Methods guide</span></button><Account open={accountOpen} setOpen={setAccountOpen}/></div>
    </header>
    <div className="app-layout">
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="side-content">
          <div className="side-label">WORKSPACE</div>
          <div className="data-chip"><div className="data-icon"><Database size={17}/></div><div><strong title={dataset.name}>{dataset.name}</strong><small>{dataset.path ? 'Private dataset' : 'Sample dataset'}</small></div></div>
          <nav aria-label="Study views">
            {navigation.map(({ id, label, icon: Icon }) => <button key={id} title={label} aria-label={label} aria-current={view === id ? 'page' : undefined} className={view === id ? 'nav-active' : ''} onClick={() => navigate(id)}>
              {view === id && <motion.span layoutId="navigation-active" className="nav-highlight" transition={{ type: 'spring', stiffness: 440, damping: 34 }}/>}
              <Icon size={18}/><span className="nav-text">{label}</span>
            </button>)}
          </nav>
        </div>
        <div className="side-footer">CAUSAL INFERENCE WORKBENCH</div>
      </aside>
      <main className="workspace">
        <motion.div key={view} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .25 }}>
        <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14}/><span>{headings[view].title}</span></div>
        <div className="page-heading">
          <div><h1>{title}</h1><p>{headings[view].description}</p></div>
          {view !== 'guide' && <div className="toolbar page-actions">
            {(view === 'results' || view === 'intervention') && analysis && <button className="button" disabled={exporting || working} onClick={() => void save('report')}><Download size={16}/> Export PDF</button>}
            <button className="button primary" disabled={working || !ready} onClick={() => void run()}><Play size={15}/>{working ? 'Running…' : 'Run analysis'}</button>
          </div>}
        </div>
        {exporting && <p className="working" role="status">Preparing download…</p>}
        {exportError && <p className="error" role="alert">{exportError}</p>}
        {view === 'dataset' && <DatasetPanel dataset={dataset} profile={profile} roles={roles} select={select} changeRoles={changeRoles} onSignIn={() => setAccountOpen(true)}/>}
        {view === 'graph' && <section className="card section-pad"><Graph study={study} positions={positions} onPositions={setPositions} onEdges={next => { invalidate(); setEdges(next); }} onDownload={columns(roles).length && !exporting ? () => void save('graph') : undefined}/></section>}
        {view === 'results' && <>
          {error && <p className="error" role="alert">{error}</p>}
          {working && <p className="working" role="status">Identifying adjustment sets, fitting estimators, and running refutation tests…</p>}
          {analysis ? <Results analysis={analysis} treatment={treatment} setTreatment={setTreatment} study={study} positions={positions} onEdit={() => navigate('graph')}/>
            : !working && <section className="card section-pad"><h2>No current analysis</h2><p className="muted">Assign variables, draw the DAG, and run the analysis to see the estimated effects.</p><div className="toolbar"><button className="button" onClick={() => navigate('dataset')}>Open dataset</button><button className="button" onClick={() => navigate('graph')}>Edit DAG</button></div></section>}
        </>}
        {view === 'guide' && <Guide/>}
        {view === 'intervention' && <Intervention study={study} ready={ready} result={distribution} onResult={setDistribution}/>}
        </motion.div>
      </main>
    </div>
  </MotionConfig>;
}
