import { uid } from '../shared/content.ts';
import type { Block, DiagramKind, El } from '../shared/types.ts';
import { STARTERS } from './diagram/starters.ts';

const T = (text: string): Block => ({ type: 'text', text });
const P = (text = ''): Block => (text ? { type: 'paragraph', content: [T(text)] } : { type: 'paragraph' });
const H = (level: number, text: string): Block => ({ type: 'heading', attrs: { level }, content: [T(text)] });
const L = (...items: string[]): Block => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [P(i)] })) });
const C = (...items: string[]): Block => ({ type: 'taskList', content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [P(i)] })) });
const R = (...rows: string[][]): Block => ({ type: 'table', content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [P(c)] })) })) });
const N = (tone: string, text: string): Block => ({ type: 'callout', attrs: { tone }, content: [P(text)] });
const D = (kind: DiagramKind, x = 0, y = 0): El => ({ id: uid(), type: 'diagram', kind, code: STARTERS[kind], x, y, w: 640, h: 360, z: 1 });
const E = (e: El): Block => ({ type: 'embed', attrs: { ref: e.id, open: true, label: null } });

export interface Template { id: string; name: string; about: string; make(): { title: string; doc: Block[]; canvas: El[] } }
export const TEMPLATES: Template[] = [
  { id: 'blank', name: 'Blank page', about: 'Empty document and canvas', make: () => ({ title: 'Untitled', doc: [], canvas: [] }) },
  { id: 'design', name: 'Design proposal', about: 'Problem, approach, trade-offs', make: () => { const d = D('cloud'); return { title: 'Design proposal', canvas: [d], doc: [
    N('note', 'Status: draft. Say who decides, and by when.'), H(1, 'What is wrong today'), P('Describe the problem from the point of view of the person who has it.'), H(1, 'What good looks like'), L('An outcome you can measure', 'Something that must not get worse'),
    H(1, 'Approach'), P('Explain the shape of the solution. The diagram below is live: edit it on the canvas and it changes here.'), E(d), H(1, 'Other options'), R(['Option', 'Why it is tempting', 'Why not'], ['', '', '']), H(1, 'Risks and how to back out'), P(), H(1, 'Steps'), C('First thing that can ship alone', 'Move people over', 'Remove the old way')] }; } },
  { id: 'system', name: 'System overview', about: 'Architecture and main flow', make: () => { const a = D('cloud'), s = D('sequence', 0, 620); return { title: 'System overview', canvas: [a, s], doc: [H(1, 'The pieces'), E(a), H(1, 'How a request travels'), E(s), H(1, 'What each part owns'), R(['Part', 'Owner', 'Notes'], ['', '', ''])] }; } },
  { id: 'data', name: 'Data model', about: 'Tables and relations', make: () => { const d = D('erd'); return { title: 'Data model', canvas: [d], doc: [H(1, 'Tables'), E(d), H(1, 'Rules the database must keep'), L(''), H(1, 'Migrations'), C('')] }; } },
  { id: 'process', name: 'Process map', about: 'Who does what, in order', make: () => { const d = D('bpmn'); return { title: 'Process map', canvas: [d], doc: [P('One sentence on when this process starts and when it is finished.'), E(d), H(1, 'Exceptions'), P()] }; } },
  { id: 'meeting', name: 'Meeting notes', about: 'Agenda, decisions, actions', make: () => ({ title: `Meeting, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, canvas: [], doc: [H(2, 'To discuss'), L(''), H(2, 'Decided'), L(''), H(2, 'To do'), C('')] }) },
  { id: 'runbook', name: 'Runbook', about: 'What to do when it breaks', make: () => { const d = D('flow'); return { title: 'Runbook', canvas: [d], doc: [N('danger', 'If customers are affected right now, do the first section before reading further.'), H(1, 'Stop the damage'), C('Check whether something was just released', 'Roll it back'), H(1, 'Find the cause'), E(d), H(1, 'Useful commands'), { type: 'codeBlock', attrs: { language: 'bash' }, content: [T('# Paste the commands you reach for first')] }] }; } },
];
