'use client';
import { useState } from 'react';
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow,
  type Connection, type Node, type NodeChange, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitBranch, Sparkles, Trash2 } from 'lucide-react';
import { Arrow, canConnect, Positions, Study, suggestEdges } from '../lib/study';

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

export function Graph({ study, positions, onPositions, onEdges, effects, capture }: {
  study: Study; positions: Positions; onPositions?: (positions: Positions) => void;
  onEdges?: (edges: Arrow[]) => void; effects?: Record<string, number>; capture?: React.Ref<HTMLDivElement>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>();
  const editable = !!onEdges;
  const nodes: Variable[] = [
    ...study.covariates.map((title, index) => ({ id: title, data: { title, role: 'Covariate' }, position: positions[title] || { x: 25, y: 25 + index * 85 } })),
    ...study.treatments.map((title, index) => ({ id: title, data: { title, role: 'Treatment' }, position: positions[title] || { x: 210, y: 25 + index * 85 } })),
    ...(study.outcome ? [{ id: study.outcome, data: { title: study.outcome, role: 'Outcome' }, position: positions[study.outcome] || { x: 400, y: 115 } }] : []),
  ].map(node => ({ ...node, type: 'variable' }));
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
    if (canConnect(study.edges, connection.source, connection.target)) {
      setError('');
      onEdges?.([...study.edges, connection]);
    } else setError('That connection would duplicate an arrow or create a directed cycle.');
  }

  function move(changes: NodeChange<Variable>[]) {
    const next = { ...positions };
    for (const change of changes) if (change.type === 'position' && change.position) next[change.id] = change.position;
    onPositions?.(next);
  }

  return <>
    {editable && <div className="toolbar graph-toolbar">
      <button className="button" disabled={busy || !study.outcome || !study.treatments.length} onClick={async () => {
        setError('');
        setBusy(true);
        try { onEdges(await suggestEdges({ ...study, edges: [] })); setSelected(undefined); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Graph suggestion failed.'); }
        finally { setBusy(false); }
      }}><Sparkles size={16}/> {busy ? 'Checking associations…' : 'Suggest structure'}</button>
      <button className="button" disabled={selected === undefined} onClick={() => {
        onEdges(study.edges.filter((_, index) => String(index) !== selected)); setSelected(undefined);
      }}><Trash2 size={16}/> Remove selected edge</button>
    </div>}
    <div ref={capture} className={'graph-canvas ' + (editable ? 'editable' : '')} aria-label="Directed acyclic graph">
      {!nodes.length ? <p className="graph-empty"><GitBranch size={20}/> Assign variable roles in the dataset panel.</p> :
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={editable ? move : undefined}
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
