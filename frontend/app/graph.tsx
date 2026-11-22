'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow,
  type Connection, type Node, type NodeChange, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitBranch, ImageDown, Sparkles, Trash2 } from 'lucide-react';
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
const colors = { covariate: '#93a6b3', effect: '#168778' };

export function Graph({ study, positions, onPositions, onEdges, effects, onDownload }: {
  study: Study; positions: Positions; onPositions?: (positions: Positions) => void;
  onEdges?: (edges: Arrow[]) => void; effects?: Record<string, number>; onDownload?: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>();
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
      style: { stroke: id === selected ? '#243956' : color, strokeWidth: effect === undefined ? 1.4 : 2.2 },
      labelStyle: { fill: color, fontWeight: 700 }, labelBgStyle: { fill: '#ffffff', fillOpacity: 0.94 },
    };
  });

  function connect(connection: Connection) {
    if (busy) return;
    if (study.edges.length >= 120) { setError('A causal graph supports up to 120 edges.'); return; }
    if (canConnect(study.edges, connection.source, connection.target)) {
      setError('');
      onEdges?.([...study.edges, connection]);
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
      <button className="button" disabled={busy || selected === undefined} onClick={() => {
        onEdges(study.edges.filter((_, index) => String(index) !== selected)); setSelected(undefined);
      }}><Trash2 size={16}/> Remove selected edge</button>
      <button className="button graph-download" disabled={!onDownload} onClick={onDownload}><ImageDown size={16}/> Download PNG</button>
    </div>}
    <div ref={canvas} className={'graph-canvas ' + (editable ? 'editable' : '')} aria-label="Directed acyclic graph">
      {!nodes.length ? <p className="graph-empty"><GitBranch size={20}/> Assign variable roles in the dataset panel.</p> :
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={setFlow} onNodesChange={editable ? move : undefined}
          onConnect={editable ? connect : undefined} onEdgeClick={editable ? (_, edge) => setSelected(edge.id) : undefined}
          onPaneClick={() => setSelected(undefined)} nodesDraggable={editable} nodesConnectable={editable}
          elementsSelectable={editable} fitView fitViewOptions={{ padding: 0.19, maxZoom: 1.15 }} minZoom={0.15}
          panOnDrag={editable} zoomOnScroll={false} zoomOnPinch={editable} zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}>
          <Background gap={18} size={1} color="#d5dfdf"/>
          {editable && <><Controls showInteractive={false}/><MiniMap pannable zoomable /></>}
        </ReactFlow>}
    </div>
    {editable && <p className="muted graph-help">Drag from a node’s right handle to another node’s left handle. Suggestions use numeric correlation and assume covariates precede treatment and outcome. Review every arrow against domain knowledge.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}
