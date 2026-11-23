'use client';
import { useEffect, useRef, useState } from 'react';
import { FlaskConical, Info } from 'lucide-react';
import { api } from '../lib/api';
import type { Study } from '../lib/study';

export type Query = { variable: string; value: number };
export type Distribution = Query & {
  outcome: string; method: string; detail: string; rows: number; dropped: number;
  labels: string[]; baseline: number[]; intervention: number[]; plot: { data: object[]; layout: object };
};

function Plot({ result }: { result: Distribution }) {
  const chart = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    const element = chart.current;
    let purge: ((element: HTMLElement) => void) | undefined;
    import('plotly.js-basic-dist-min').then(plotly => {
      if (!disposed && element) {
        purge = plotly.purge;
        const layout = result.plot.layout as { xaxis?: object; yaxis?: object; legend?: object };
        const compact = element.clientWidth < 500;
        const traces = result.plot.data.map((trace, index) => ({ ...trace, marker: { color: index === 0 ? '#9bace0' : '#c7fa90' } }));
        return plotly.react(element, traces, {
          ...layout,
          paper_bgcolor: 'transparent', plot_bgcolor: 'transparent', font: { color: '#c8d5d9', size: compact ? 10 : 12 },
          xaxis: { ...layout.xaxis, tickangle: compact ? -35 : 0, gridcolor: '#334449' },
          yaxis: { ...layout.yaxis, gridcolor: '#334449', zerolinecolor: '#64767d' },
          legend: { ...layout.legend, y: 1.06 },
          margin: { t: 39, r: 12, b: compact ? 85 : 66, l: compact ? 40 : 55 },
        }, { responsive: true, displayModeBar: false });
      }
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; if (element) purge?.(element); };
  }, [result]);
  return failed ? <div className="table-scroll"><table><thead><tr><th>Outcome</th><th>Baseline</th><th>Intervention</th></tr></thead><tbody>
    {result.labels.map((label, index) => <tr key={label}><td>{label}</td><td>{(result.baseline[index] * 100).toFixed(1)}%</td><td>{(result.intervention[index] * 100).toFixed(1)}%</td></tr>)}
  </tbody></table></div> : <div className="plot" ref={chart} role="img" aria-label={'Modeled probability of ' + result.outcome + ' under baseline and intervention'}/>;
}

export function Intervention({ study, ready, result, onResult }: {
  study: Study; ready: boolean; result: Distribution | null; onResult: (data: Distribution) => void;
}) {
  const [variable, setVariable] = useState(study.treatments[0] || '');
  const [value, setValue] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function run() {
    setBusy(true);
    setError('');
    try {
      const response = await api<Distribution>('/intervention', { ...study, variable, value: Number(value) }, !!study.path);
      if (active.current) onResult(response);
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'The query could not be completed.');
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return <div className="stack">
    <section className="card section-pad">
      <h2>Set a treatment value</h2>
      <p className="muted">What would the outcome distribution look like if everyone received the same treatment value?</p>
      <form className="intervention-form" onSubmit={event => { event.preventDefault(); void run(); }}>
        <label>Treatment<select required value={variable} onChange={event => setVariable(event.target.value)}>
          {!study.treatments.length && <option value="">Select a treatment</option>}
          {study.treatments.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>Set to value<input type="number" step="any" required value={value} onChange={event => setValue(event.target.value)}/></label>
        <button className="button primary" disabled={!ready || busy || !variable}><FlaskConical size={16}/>{busy ? 'Running intervention…' : 'Run intervention'}</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
    {result && <section className="card section-pad">
      <h2>{result.outcome} under do({result.variable} = {result.value})</h2>
      <p className="muted">{result.method} · {result.rows.toLocaleString()} analysis rows</p>
      <Plot result={result}/>
      <p className="chart-note"><Info size={15}/><span>{result.detail} Estimates describe the modeled population under the selected DAG.</span></p>
    </section>}
  </div>;
}
