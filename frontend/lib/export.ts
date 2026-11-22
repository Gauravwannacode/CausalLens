import { apiResponse } from './api';
import type { Finding } from './result';
import { graphVariables, type Positions, type Study } from './study';
import type { Query } from '../app/intervention';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

export async function downloadReport(study: Study, scenario?: Query) {
  const response = await apiResponse('/report', { ...study, scenario }, !!study.path);
  download(await response.blob(), 'causallens-report.pdf');
}

/** Draw every node at its editor position, including parts outside the viewport. */
export async function downloadGraph(study: Study, positions: Positions, finding?: Finding) {
  const nodes = graphVariables(study, positions);
  if (!nodes.length) throw new Error('Assign at least one variable to export a graph.');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PNG export is unavailable in this browser.');
  const nodeWidth = 128;
  const nodeHeight = 44;
  const padding = 36;
  const minX = Math.min(...nodes.map(node => node.position.x));
  const minY = Math.min(...nodes.map(node => node.position.y));
  const width = Math.max(...nodes.map(node => node.position.x)) - minX + nodeWidth + padding * 2;
  const height = Math.max(...nodes.map(node => node.position.y)) - minY + nodeHeight + 100;
  const scale = Math.min(2.5, 3800 / Math.max(width, height));
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#f8fbfb';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#172a3a';
  ctx.font = 'bold 18px Georgia, serif';
  ctx.fillText('CausalLens · Causal graph', 18, 28);
  const coordinates = new Map(nodes.map(node => [node.id, {
    x: node.position.x - minX + padding,
    y: node.position.y - minY + 59,
  }]));

  for (const { source, target } of study.edges) {
    const from = coordinates.get(source);
    const to = coordinates.get(target);
    if (!from || !to) continue;
    const start = from.x + nodeWidth;
    const end = to.x;
    const firstY = from.y + nodeHeight / 2;
    const lastY = to.y + nodeHeight / 2;
    const grip = Math.max(18, Math.abs(end - start) * 0.45);
    const effect = finding?.treatment === source && finding.outcome === target ? finding.estimates[0].effect : undefined;
    const stroke = effect === undefined ? '#8196a3' : '#087969';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = effect === undefined ? 1.4 : 2.4;
    ctx.beginPath();
    ctx.moveTo(start, firstY);
    ctx.bezierCurveTo(start + grip, firstY, end - grip, lastY, end, lastY);
    ctx.stroke();
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(end, lastY);
    ctx.lineTo(end - 8, lastY - 4);
    ctx.lineTo(end - 8, lastY + 4);
    ctx.closePath();
    ctx.fill();
    if (effect !== undefined) {
      ctx.font = 'bold 11px sans-serif';
      const label = 'ATE ' + effect.toFixed(2);
      const labelWidth = ctx.measureText(label).width;
      const x = (start + end - labelWidth) / 2;
      const y = (firstY + lastY) / 2;
      ctx.fillStyle = '#f8fbfb';
      ctx.fillRect(x - 3, y - 10, labelWidth + 6, 15);
      ctx.fillStyle = stroke;
      ctx.fillText(label, x, y);
    }
  }

  const fills = { Covariate: '#eaf0f4', Treatment: '#dbefe7', Outcome: '#eaebf7' };
  for (const node of nodes) {
    const { x, y } = coordinates.get(node.id)!;
    ctx.fillStyle = fills[node.data.role];
    ctx.strokeStyle = '#9bb0bc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, nodeWidth, nodeHeight, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#243c4d';
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px sans-serif';
    let title = node.data.title;
    if (ctx.measureText(title).width > nodeWidth - 12) {
      while (ctx.measureText(title + '…').width > nodeWidth - 12) title = title.slice(0, -1);
      title += '…';
    }
    ctx.fillText(title, x + nodeWidth / 2, y + 17);
    ctx.font = '10px sans-serif';
    ctx.fillText(node.data.role, x + nodeWidth / 2, y + 32);
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not render the graph as a PNG.');
  download(blob, 'causallens-graph.png');
}
