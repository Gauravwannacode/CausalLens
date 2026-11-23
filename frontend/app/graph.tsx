'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow,
  type Connection, type Node, type NodeChange, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitBranch, ImageDown, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Arrow, canConnect, graphVariables, Positions, Study, suggestEdges } from '../lib/study';

type Variable = Node<{ role: string; title: string }, 'variable'>;

function VariableNode({ data }: NodeProps<Variable>) {
  return <div className={'variable ' + data.role.toLowerCase()}>
    <Handle type="target" position={Position.Left}/>
    <span>{data.title}</span><small>{data.role}</small>
    <Handle type="source" position={Position.Right}/>
  </div>;
}

const nodeTypes = { variable: VariableNode };
const colors = { covariate: '#a6b3c0', effect: '#c7fa90' };

export function Graph({ study, positions, onPositions, onEdges, effects, onDownload }: {
  study: Study; positions: Positions; onPositions?: (positions: Positions) => void;
  onEdges?: (edges: Arrow[]) => void; effects?: Record<string, number>; onDownload?: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [inspected, setInspected] = useState<Variable['data']>();
  const [flow, setFlow] = useState<ReactFlowInstance<Variable>>();
  const canvas = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const editable = !!onEdges;
  const nodes: Variable[] = graphVariables(study, positions);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!flow || !canvas.current) return;
    const observer = new ResizeObserver(() => { void flow.fitView({ padding: 0.14, maxZoom: 1.15 }); });
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [flow]);
  const edges = study.edges.map((edge, index) => {
    const effect = edge.target === study.outcome ? effects?.[edge.source] : undefined;
    const id = String(index);
    const color = effect === undefined ? colors.covariate : colors.effect;
    return { ...edge, id, label: editable ? 'assumed' : effect === undefined ? undefined : 'ATE ' + effect.toFixed(2),
      markerEnd: { type: MarkerType.ArrowClosed, color },
      animated: effect !== undefined,
      style: { stroke: id === selected ? colors.effect : color, strokeWidth: effect === undefined ? 1.5 : 2.6 },
      labelStyle: { fill: color, fontWeight: 700 }, labelBgStyle: { fill: '#14201e', fillOpacity: 0.96 },
    };
  });

  function connect(connection: Arrow | Connection) {
    if (busy || !connection.source || !connection.target) return;
    if (study.edges.length >= 120) { setError('A causal graph supports up to 120 edges.'); return; }
    if (canConnect(study.edges, connection.source, connection.target)) {
      setError('');
      onEdges?.([...study.edges, { source: connection.source, target: connection.target }]);
    } else setError('That connection would duplicate an arrow or create a directed cycle.');
  }

  function move(changes: NodeChange<Variable>[]) {
    const next = { ...positions };
    for (const change of changes) if (change.type === 'position' && change.position) {
      Object.defineProperty(next, change.id, { value: change.position, writable: true, enumerable: true, configurable: true });
    }
    onPositions?.(next);
  }

  return <>
    {editable && <div className="toolbar graph-toolbar">
      <button className="button" disabled={busy || !study.outcome || !study.treatments.length} onClick={async () => {
        setError('');
        setBusy(true);
        try {
          const suggestion = await suggestEdges({ ...study, edges: [] });
          if (mounted.current) { onEdges(suggestion); setSelected(undefined); }
        }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Graph suggestion failed.'); }
        finally { setBusy(false); }
      }}><Sparkles size={16}/> {busy ? 'Checking associations…' : 'Suggest structure'}</button>
      <button className="button graph-download" disabled={!onDownload} onClick={onDownload}><ImageDown size={16}/> Download PNG</button>
    </div>}
    <div ref={canvas} className={'graph-canvas ' + (editable ? 'editable' : '')} aria-label="Directed acyclic graph">
      {!nodes.length ? <p className="graph-empty"><GitBranch size={20}/> Assign variable roles in the dataset panel.</p> :
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={setFlow} onNodesChange={editable ? move : undefined}
          onConnect={editable ? connect : undefined} onEdgeClick={editable ? (_, edge) => setSelected(edge.id) : undefined}
          onNodeClick={editable ? undefined : (_, node) => setInspected(node.data)} colorMode="dark"
          onPaneClick={() => setSelected(undefined)} nodesDraggable={editable} nodesConnectable={editable}
          elementsSelectable={editable} fitView fitViewOptions={{ padding: 0.19, maxZoom: 1.15 }} minZoom={0.15}
          panOnDrag={editable} zoomOnScroll={false} zoomOnPinch={editable} zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}>
          <Background gap={18} size={1.25} color="#425658"/>
          {editable && <><Controls showInteractive={false}/><MiniMap pannable zoomable /></>}
        </ReactFlow>}
    </div>
    {!editable && inspected && <p className="graph-inspection" role="status"><strong>{inspected.title}</strong> · {inspected.role}</p>}
    {editable && nodes.length > 1 && <div className="edge-tools">
      <form className="edge-form" onSubmit={event => { event.preventDefault(); connect({ source, target }); }}>
        <label>From<select value={source} onChange={event => setSource(event.target.value)} required><option value="">Select cause</option>{nodes.map(node => <option key={node.id}>{node.id}</option>)}</select></label>
        <label>To<select value={target} onChange={event => setTarget(event.target.value)} required><option value="">Select effect</option>{nodes.map(node => <option key={node.id} disabled={node.id === source}>{node.id}</option>)}</select></label>
        <button className="button primary" disabled={busy || !source || !target || source === target}><Plus size={16}/> Add edge</button>
      </form>
      {!!edges.length && <div className="edge-form edge-remove">
        <label>Existing edge<select value={selected ?? ''} onChange={event => setSelected(event.target.value || undefined)}><option value="">Select an edge</option>{edges.map(edge => <option key={edge.id} value={edge.id}>{edge.source} → {edge.target}</option>)}</select></label>
        <button className="button" disabled={busy || selected === undefined} onClick={() => {
          onEdges(study.edges.filter((_, index) => String(index) !== selected)); setSelected(undefined);
        }}><Trash2 size={16}/> Remove edge</button>
      </div>}
    </div>}
    {editable && <p className="muted graph-help">Use the selectors or drag between node handles. Review every suggested arrow against your knowledge of the study.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}
