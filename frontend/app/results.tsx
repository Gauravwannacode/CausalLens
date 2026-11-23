'use client';
import { motion } from 'motion/react';
import { ArrowDownRight, CheckCircle2, ChevronDown, CircleAlert, GitBranch, Info, MinusCircle, ShieldCheck } from 'lucide-react';
import { Graph } from './graph';
import type { Analysis, Finding } from '../lib/result';
import type { Positions, Study } from '../lib/study';

export const number = (value?: number) => value === undefined ? '—' : value.toFixed(2);
export const signed = (value?: number) => value === undefined ? '—' : (value >= 0 ? '+' : '−') + Math.abs(value).toFixed(2);
export const pValue = (value?: number) => value === undefined ? '—' : value < 0.001 ? '< 0.001' : value.toFixed(3);

export function Comparison({ result }: { result: Finding }) {
  const max = Math.max(0.6, Math.ceil(Math.max(Math.abs(result.correlation), Math.abs(result.standardized)) * 5) / 5);
  const diverging = result.correlation < 0 || result.standardized < 0;
  const step = max / 3;
  const ticks = diverging ? [-max, -max / 2, 0, max / 2, max] : [0, step, 2 * step, max];
  const zero = diverging ? 50 : 0;
  const extent = diverging ? 50 : 100;
  return <div className="comparison-chart" role="img" aria-label={'Pearson r ' + number(result.correlation) + ', standardized causal effect ' + number(result.standardized)}>
    {([{ label: 'Pearson correlation', value: result.correlation, className: 'observed' },
      { label: 'Standardized causal effect', value: result.standardized, className: 'adjusted' }]).map(bar =>
      <div key={bar.label} className="bar-group">
        <div className="bar-caption"><span><i className={bar.className}/>{bar.label}</span><strong>{signed(bar.value)}</strong></div>
        <div className="bar-track" style={{ backgroundSize: (100 / (ticks.length - 1)) + '% 100%' }}>
          <div className={'bar-fill ' + bar.className} style={{ width: (Math.abs(bar.value) / max * extent) + '%', left: (zero + Math.min(bar.value, 0) / max * extent) + '%' }}/>
        </div>
      </div>)}
    <div className="chart-ticks">{ticks.map(tick => <span key={tick}>{Number(tick.toFixed(2)).toString()}</span>)}</div>
  </div>;
}

export function Results({ analysis, treatment, setTreatment, study, positions, onEdit }: {
  analysis: Analysis; treatment: string; setTreatment: (value: string) => void; study: Study;
  positions: Positions; onEdit: () => void;
}) {
  const result = analysis.results.find(item => item.treatment === treatment) || analysis.results[0];
  const menu = analysis.results.length > 1 && <label className="result-selector">Treatment
    <select value={result.treatment} onChange={event => setTreatment(event.target.value)}>
      {analysis.results.map(item => <option key={item.treatment}>{item.treatment}</option>)}
    </select>
  </label>;
  if ('reason' in result) return <section className="card section-pad">{menu}<h2>{result.treatment}</h2><p>{result.reason}</p></section>;
  const primary = result.estimates[0];
  const stable = result.refutations.filter(check => check.status === 'Stable').length;
  return <div className="stack results">
    {menu}
    <section className="finding card" onPointerMove={event => {
      if (event.pointerType !== 'mouse') return;
      const box = event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty('--spot-x', event.clientX - box.left + 'px');
      event.currentTarget.style.setProperty('--spot-y', event.clientY - box.top + 'px');
    }}>
      <div className="signal-field" aria-hidden="true"><div className="signal-rings"/><i/><span/></div>
      <div className="finding-main">
        <h2 className="finding-label"><ShieldCheck size={17}/> Average treatment effect</h2>
        <div className="finding-number"><motion.strong key={primary.effect} aria-label={signed(primary.effect)}
          initial={{ opacity: .7, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .38 }}>
          {signed(primary.effect)}
        </motion.strong><span>{result.outcome}</span></div>
        <p>{result.summary}</p>
        <div className="finding-note"><span className="pill">95% CI [{primary.ci?.map(number).join(', ')}]</span><span className={stable === result.refutations.length ? 'pill pass' : 'pill attention'}>
          {stable === result.refutations.length ? <CheckCircle2 size={13}/> : <CircleAlert size={13}/>}
          {stable} of {result.refutations.length} checks stable
        </span><span className="pill">{analysis.rows.toLocaleString()} observations{analysis.sampled && ' (sampled)'}{analysis.dropped > 0 && ' · ' + analysis.dropped.toLocaleString() + ' incomplete rows excluded'}</span></div>
      </div>
    </section>
    <div className="result-grid">
      <section className="card chart-card">
        <header className="card-heading"><div className="card-icon indigo"><ArrowDownRight size={18}/></div>
          <div><h2>Correlation vs. causation</h2><p>Observed association and adjusted estimate</p></div>
        </header>
        <Comparison result={result}/>
        <p className="chart-note"><Info size={15}/><span>Pearson r describes co-movement. The standardized effect estimates a change after DAG-based adjustment.</span></p>
      </section>
      <section className="card chart-card graph-card">
        <header className="card-heading"><div className="card-icon teal"><GitBranch size={18}/></div>
          <div><h2>Causal graph</h2><p>Assumed data-generating relationships</p></div><button className="text-button" onClick={onEdit}>Edit DAG</button>
        </header>
        <Graph study={study} positions={positions} effects={primary.effect === undefined ? undefined : { [result.treatment]: primary.effect }}/>
        <div className="graph-legend"><span><i className="legend-covariate"/>Covariate</span><span><i className="legend-treatment"/>Treatment</span><span><i className="legend-outcome"/>Outcome</span></div>
      </section>
      <section className="card lower-card">
        <header className="card-heading"><div className="card-icon indigo"><ArrowDownRight size={18}/></div>
          <div><h2>Estimator comparison</h2><p>Estimates in original outcome units</p></div>
        </header>
        <div className="table-scroll"><table className="responsive-table estimates-table"><thead><tr><th>Estimator</th><th>ATE</th><th>95% CI</th><th>p-value</th></tr></thead>
          <tbody>{result.estimates.map((row, index) => <tr key={row.method}><th scope="row">{row.method}{index === 0 && <small className="table-note">Primary estimator</small>}{row.reason && <small className="table-note">{row.reason}</small>}</th>
            <td data-label="ATE" className="effect">{signed(row.effect)}</td><td data-label="95% CI">{row.ci ? row.ci.map(number).join(' to ') : '—'}</td><td data-label="p-value">{pValue(row.pValue)}</td></tr>)}</tbody></table></div>
        <p className="lower-note"><strong>Adjustment set:</strong> {result.adjustment.join(', ') || 'None implied by the DAG'}</p>
      </section>
      <section className="card lower-card">
        <header className="card-heading"><div className="card-icon teal"><ShieldCheck size={18}/></div>
          <div><h2>Refutation tests</h2><p>Stress tests for the primary estimate</p></div>
        </header>
        <div className="refutations">{result.refutations.map(check => <details key={check.name} className="check">
          <summary>
          {check.status === 'Stable' ? <CheckCircle2 size={18} className="teal-text"/> : <MinusCircle size={18} className="warning-text"/>}
          <strong>{check.name}</strong><span className={'check-value ' + (check.status === 'Stable' ? 'teal-text' : 'warning-text')}>{check.status}</span><ChevronDown size={15} className="check-arrow"/>
          </summary>
          <p>{check.description} <small>{check.pValue === undefined ? '—' : 'p ' + (check.pValue < 0.001 ? pValue(check.pValue) : '= ' + pValue(check.pValue))} · Δ {check.effect === undefined ? '—' : signed(check.effect - check.reference)}</small></p>
        </details>)}</div>
      </section>
    </div>
  </div>;
}
