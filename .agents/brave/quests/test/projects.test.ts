import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allMissions, areaReorderTarget, createTarget, dayItems, epicsAbove, findMission, indentTarget, isProjectDone, markedAreas, moveTargets, orderWith, outdentTarget,
  reorderTarget, shortDate, toggleMark, visibleRows,
} from '../src/projects.ts';
import { actionToWire, childFromWire, type Area, type Mission, type Projects } from '../src/vaultApi.ts';

const wire = (id: string, extra: Record<string, unknown> = {}, filhos: unknown[] = []) => ({
  tarefa: true, id, versao: 'abcdef0123', status: ' ', aberta: true, feita: false, texto: id, titulo: id,
  detalhes: [], filhos, ...extra,
});

const mission = (id: string, extra: Record<string, unknown> = {}, filhos: unknown[] = []) => childFromWire(wire(id, extra, filhos) as never) as Mission;

const area = (id: string, missions: Mission[]): Area => ({ id, title: id, name: id, missions, counts: { total: 0, done: 0, open: 0 } });

const epic = mission('epico', { epico: true, contagens: { total: 3, feitas: 1, abertas: 2 } }, [
  wire('a'),
  wire('b', { status: 'x', aberta: false, feita: true }),
  wire('c', {}, [wire('c1')]),
  { tarefa: false, texto: 'contexto', detalhes: [], filhos: [] },
]);
const saude = area('⚕️ Saúde', [mission('solta'), epic, mission('agendada', { agendada: '2026-12-03', hora: '09:00' })]);
const casa = area('🏠 Casa', [mission('lavar', { agendada: '2026-12-03', grupo: { nome: 'lavar', estado: 'aberto' } })]);
const projects: Projects = { version: 'v', areas: [saude, casa], order: { '2026-12-03': ['lavar'] } };

test('wire: a mission comes with its dates, group and children; bullets stay bullets', () => {
  assert.equal(epic.epic, true);
  assert.deepEqual(epic.counts, { total: 3, done: 1, open: 2 });
  assert.equal(epic.children.length, 4);
  assert.equal(epic.children[3]!.kind, 'bullet');
  const scheduled = saude.missions[2] as Mission;
  assert.equal(scheduled.scheduled, '2026-12-03');
  assert.equal(scheduled.time, '09:00');
  assert.equal(scheduled.due, undefined);
  assert.deepEqual((casa.missions[0] as Mission).group, { name: 'lavar', state: 'aberto' });
});

test('wire: actions go out in Portuguese, with null to clear a date', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(actionToWire({ action: 'agendar', id: 'x', version: 'v', date: null, time: '09:00' }))), {
    acao: 'agendar', id: 'x', versao: 'v', data: null, hora: '09:00',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(actionToWire({ action: 'criar', text: 'Nova', epic: 'e1', scheduled: '2026-12-02' }))), {
    acao: 'criar', texto: 'Nova', epico: 'e1', agendada: '2026-12-02',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(actionToWire({ action: 'reordenar', id: 'x', before: 'y' }))), { acao: 'reordenar', id: 'x', antes: 'y' });
  assert.deepEqual(JSON.parse(JSON.stringify(actionToWire({ action: 'mover', id: 'x', area: 'Casa' }))), { acao: 'mover', id: 'x', area: 'Casa' });
});

test('rows: epics fold, done missions hide unless asked', () => {
  const closed = visibleRows(saude, new Set(), false);
  assert.deepEqual(closed.map((row) => row.mission.id), ['solta', 'epico', 'agendada']);
  assert.equal(closed[1]!.hasChildren, true);
  assert.equal(closed[1]!.expanded, false);
  const open = visibleRows(saude, new Set(['epico']), false);
  assert.deepEqual(open.map((row) => `${row.depth}:${row.mission.id}`), ['0:solta', '0:epico', '1:a', '1:c', '0:agendada']);
  assert.equal(open[3]!.parent?.id, 'epico');
  const all = visibleRows(saude, new Set(['epico', 'c']), true);
  assert.deepEqual(all.map((row) => row.mission.id), ['solta', 'epico', 'a', 'b', 'c', 'c1', 'agendada']);
});

test('rows: an epic whose missions are all done has nothing to unfold while they hide', () => {
  const done = area('x', [mission('e', {}, [wire('f', { status: 'x', aberta: false, feita: true })])]);
  assert.equal(visibleRows(done, new Set(['e']), false)[0]!.hasChildren, false);
  assert.equal(visibleRows(done, new Set(['e']), true)[0]!.hasChildren, true);
});

test('reorder: Shift+↑↓ goes before the previous visible sibling or after the next, never across levels', () => {
  const rows = visibleRows(saude, new Set(['epico']), false);
  assert.deepEqual(reorderTarget(rows, 'epico', -1), { before: 'solta' });
  assert.deepEqual(reorderTarget(rows, 'epico', 1), { after: 'agendada' });
  assert.deepEqual(reorderTarget(rows, 'a', 1), { after: 'c' }); // the done "b" is hidden
  assert.equal(reorderTarget(rows, 'a', -1), undefined);
  assert.equal(reorderTarget(rows, 'agendada', 1), undefined);
});

test('levels: Shift+→ goes under the visible sibling above, Shift+← after the mission that held it', () => {
  const rows = visibleRows(saude, new Set(['epico']), false);
  assert.deepEqual(indentTarget(rows, 'epico'), { epic: 'solta' });
  assert.deepEqual(indentTarget(rows, 'agendada'), { epic: 'epico' }); // closed or open, the one above takes it
  assert.deepEqual(indentTarget(rows, 'c'), { epic: 'a' }); // the done "b" is hidden
  assert.equal(indentTarget(rows, 'solta'), undefined); // first of its list
  assert.equal(indentTarget(rows, 'a'), undefined);
  assert.deepEqual(outdentTarget(rows, 'c'), { after: 'epico' });
  assert.equal(outdentTarget(rows, 'epico'), undefined); // already at the top of the project
});

test('move to: every area and epic, but not the mission or what is inside it', () => {
  const ids = (id: string) => moveTargets(projects, id).map((option) => `${option.area ? `${option.area} > ` : ''}${option.label}`);
  assert.deepEqual(ids('solta'), ['⚕️ Saúde', '⚕️ Saúde > epico', '⚕️ Saúde > c', '🏠 Casa']);
  assert.deepEqual(ids('epico'), ['⚕️ Saúde', '🏠 Casa']);
  assert.deepEqual(ids('c'), ['⚕️ Saúde', '⚕️ Saúde > epico', '🏠 Casa']);
});

test('projects: finished ones, order among them, marks and the grouped selection', () => {
  const finished: Area = { ...area('Feito', []), counts: { total: 3, done: 3, open: 0 } };
  assert.equal(isProjectDone(finished), true);
  assert.equal(isProjectDone({ ...finished, counts: { total: 3, done: 2, open: 1 } }), false);
  assert.equal(isProjectDone(area('Vazio', [])), false); // nothing to finish
  const list = [saude, casa, finished];
  assert.deepEqual(areaReorderTarget(list, casa.id, -1), { before: saude.id });
  assert.deepEqual(areaReorderTarget(list, casa.id, 1), { after: 'Feito' });
  assert.equal(areaReorderTarget(list, saude.id, -1), undefined);
  assert.equal(areaReorderTarget(list, 'Feito', 1), undefined);
  assert.equal(areaReorderTarget(list, 'nope', 1), undefined);
  const marks = toggleMark(toggleMark(new Set(), 'Feito'), saude.id);
  assert.deepEqual(markedAreas(list, marks).map((a) => a.id), [saude.id, 'Feito']); // list order, not marking order
  assert.deepEqual([...toggleMark(marks, 'Feito')], [saude.id]);
});

test('create: inside the selected epic, next to a mission in an epic, else at the end of the area', () => {
  const rows = visibleRows(saude, new Set(['epico']), false);
  assert.deepEqual(createTarget(saude, rows[1]), { epic: 'epico', title: 'epico' });
  assert.deepEqual(createTarget(saude, rows[2]), { epic: 'epico', title: 'epico' });
  assert.deepEqual(createTarget(saude, rows[0]), { area: '⚕️ Saúde' });
  assert.deepEqual(createTarget(saude, undefined), { area: '⚕️ Saúde' });
});

test('lookups: by id (also with the t- of Tarefas), and the epics above', () => {
  assert.equal(findMission(projects, 't-c1')?.area.id, '⚕️ Saúde');
  assert.deepEqual(epicsAbove(projects, 'c1'), ['epico', 'c']);
  assert.equal(allMissions(projects).length, 8);
});

test('dates read short: hoje, amanhã, ontem, the weekday within a week, else day/month (year when another)', () => {
  const today = '2026-12-01'; // a Tuesday
  assert.equal(shortDate('2026-12-01', today), 'hoje');
  assert.equal(shortDate('2026-12-02', today), 'amanhã');
  assert.equal(shortDate('2026-11-30', today), 'ontem');
  assert.equal(shortDate('2026-12-04', today), 'sex');
  assert.equal(shortDate('2026-12-19', today), '19/12');
  assert.equal(shortDate('2027-01-23', today), '23/01/27');
});

test('day strip: the day list follows the manual order, then the time, and leaves the mission out', () => {
  assert.deepEqual(
    dayItems(projects, '2026-12-03', 'x').map((item) => `${item.id}:${item.kind}:${item.time ?? ''}`),
    ['lavar:mission:', 'agendada:task:09:00']
  );
  assert.deepEqual(dayItems(projects, '2026-12-03', 'lavar').map((item) => item.id), ['agendada']);
  const items = dayItems(projects, '2026-12-03', 'novo');
  assert.deepEqual(orderWith(items, 'novo', 1), ['lavar', 'novo', 'agendada']);
  assert.deepEqual(orderWith(items, 'novo', 9), ['lavar', 'agendada', 'novo']);
});
