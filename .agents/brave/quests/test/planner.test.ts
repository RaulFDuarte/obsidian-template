import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaOptions, areaTarget, creatorDraft, creatorMission, dayItems, orderWithInsert, postponeBase, toggleKind,
} from '../src/planner.ts';
import { reduceVariantChoice } from '../src/blockVariant.ts';
import type { ProjectMission, Projects } from '../src/flowBrave.ts';
import type { Block } from '../src/types.ts';

// 2026-12-01 is a Tuesday.
const today = '2026-12-01';

const S = '## 🩺 Saúde';
const projects: Projects = {
  areas: [
    { id: '## 🩺 Saúde', name: 'Saúde' },
    { id: '## 🎓 Graduação UFABC', name: 'Graduação UFABC' },
  ],
  missions: ([
    { id: 'tcc', title: 'TCC', open: true, epic: true, areaId: '## 🎓 Graduação UFABC' },
    { id: 'velho', title: 'Épico velho', open: false, epic: true, areaId: '## 🩺 Saúde' },
    { id: 'dent', title: 'Dentista 9h', time: '09:00', open: true, epic: false, areaId: '## 🩺 Saúde', scheduled: '2026-12-04' },
    { id: 'grp', title: 'Pesquisa', open: true, group: 'Pesquisa', epic: false, areaId: '## 🩺 Saúde', scheduled: '2026-12-04' },
    { id: 'solta', title: 'Solta', open: true, epic: false, areaId: '## 🩺 Saúde', scheduled: '2026-12-04' },
    { id: 'feita', title: 'Feita', open: false, epic: false, areaId: '## 🩺 Saúde', scheduled: '2026-12-04' },
    { id: 'prazo', title: 'Entrega', open: true, epic: false, areaId: '## 🩺 Saúde', due: '2026-12-04' },
    { id: 'atrasada', title: 'Atrasada', open: true, epic: false, areaId: '## 🩺 Saúde', scheduled: '2026-11-28' },
    { id: 'hoje', title: 'Hoje', open: true, epic: false, areaId: '## 🩺 Saúde', scheduled: today },
  ] as Partial<ProjectMission>[]).map((m) => ({ done: false, children: [], area: m.areaId === S ? 'Saúde' : 'Graduação UFABC', ...m }) as ProjectMission),
  order: { '2026-12-04': ['solta', 'grp'] },
};

const block = (id: string, start: string, original?: string): Block => ({
  id,
  label: id,
  scheduledStart: start,
  ...(original ? { originalStart: original } : {}),
  activeVariantId: 'completa',
  variants: [{ id: 'completa', label: 'Completa', questIds: [] }],
});

describe('areas', () => {
  it('lists the areas and the open epics, and files a choice back as area or epic', () => {
    const options = areaOptions(projects);
    assert.deepEqual(options, [
      { id: '## 🩺 Saúde', label: 'Saúde' },
      { id: '## 🎓 Graduação UFABC', label: 'Graduação UFABC' },
      { id: 'tcc', label: 'TCC', area: 'Graduação UFABC' },
    ]);
    assert.deepEqual(areaTarget(options[0]!, projects), { area: '## 🩺 Saúde' });
    assert.deepEqual(areaTarget(options[2]!, projects), { area: '## 🎓 Graduação UFABC', epic: 'tcc' });
  });
});

describe('creator', () => {
  const opts = { today, areas: areaOptions(projects) };

  it('reads the line: title, ⏳, time and area', () => {
    const draft = creatorDraft('Dentista sexta 9h #saú', {}, opts);
    assert.equal(draft.title, 'Dentista');
    assert.equal(draft.kind, 'scheduled');
    assert.equal(draft.date, '2026-12-04');
    assert.equal(draft.time, '09:00');
    assert.equal(draft.area?.id, '## 🩺 Saúde');
    assert.deepEqual(creatorMission(draft, projects), { text: 'Dentista', area: '## 🩺 Saúde', scheduled: '2026-12-04', time: '09:00' });
  });

  it('"até" makes the chip a deadline; Space swaps it, keeping the date', () => {
    const draft = creatorDraft('Relatório até sexta', {}, opts);
    assert.equal(draft.kind, 'deadline');
    assert.deepEqual(creatorMission(draft, projects), { text: 'Relatório', deadline: '2026-12-04' });
    const swapped = creatorDraft('Relatório até sexta', toggleKind(draft, {}), opts);
    assert.deepEqual(creatorMission(swapped, projects), { text: 'Relatório', scheduled: '2026-12-04' });
  });

  it('with ⏳ and 📅 in the line, the chip holds the ⏳ and the 📅 rides along', () => {
    const draft = creatorDraft('Ler artigo amanhã até sexta', {}, opts);
    assert.equal(draft.extraDeadline, '2026-12-04');
    assert.deepEqual(creatorMission(draft, projects), { text: 'Ler artigo', scheduled: '2026-12-02', deadline: '2026-12-04' });
  });

  it('a chip changed by hand wins over the line; null clears it', () => {
    const tcc = areaOptions(projects)[2]!;
    const draft = creatorDraft('Dentista sexta 9h #saúde', { date: '2026-12-10', time: null, area: tcc }, opts);
    assert.deepEqual(creatorMission(draft, projects), {
      text: 'Dentista', area: '## 🎓 Graduação UFABC', epic: 'tcc', scheduled: '2026-12-10',
    });
    const cleared = creatorDraft('Dentista sexta', { date: null, area: null }, opts);
    assert.deepEqual(creatorMission(cleared, projects), { text: 'Dentista' });
  });

  it('no title, nothing to create', () => {
    assert.equal(creatorMission(creatorDraft('amanhã 9h', {}, opts), projects), undefined);
    assert.equal(creatorMission(creatorDraft('', {}, opts), projects), undefined);
  });

  it('quoted text stays text', () => {
    const draft = creatorDraft('"reunião de sexta" amanhã', {}, opts);
    assert.equal(draft.title, 'reunião de sexta');
    assert.equal(draft.date, '2026-12-02');
  });
});

describe('a day for the DayStrip', () => {
  const blocks = [block('almoco', '12:00'), block('manha', '07:30')];

  it('routine blocks and the day\'s open missions, timed by time, then the untimed in the manual order', () => {
    const items = dayItems('2026-12-04', today, projects, blocks);
    assert.deepEqual(
      items.map((item) => [item.id, item.kind, item.time ?? null]),
      [
        ['rotina:manha', 'routine', '07:30'],
        ['dent', 'task', '09:00'],
        ['rotina:almoco', 'routine', '12:00'],
        ['solta', 'task', null],
        ['grp', 'mission', null],
        ['prazo', 'task', null],
      ],
    );
  });

  it('leaves out the item being scheduled', () => {
    assert.ok(!dayItems('2026-12-04', today, projects, blocks, 'dent').some((item) => item.id === 'dent'));
    assert.ok(!dayItems(today, today, projects, blocks, 'rotina:almoco').some((item) => item.id === 'rotina:almoco'));
  });

  it('today has the overdue ones too, and a postponed block at its new time (the note\'s on other days)', () => {
    const shifted = [block('almoco', '13:15', '12:00')];
    const todayItems = dayItems(today, today, projects, shifted);
    assert.deepEqual(todayItems.map((item) => item.id), ['rotina:almoco', 'atrasada', 'hoje']);
    assert.equal(todayItems[0]!.time, '13:15');
    assert.equal(dayItems('2026-12-02', today, projects, shifted)[0]!.time, '12:00');
  });

  it('works before Projetos loads', () => {
    assert.deepEqual(dayItems(today, today, undefined, [block('almoco', '12:00')]).map((item) => item.id), ['rotina:almoco']);
  });

  it('the new order puts the id at the slot, without the routine', () => {
    const items = dayItems('2026-12-04', today, projects, blocks);
    assert.deepEqual(orderWithInsert(items, 0, 'novo'), ['novo', 'dent', 'solta', 'grp', 'prazo']);
    assert.deepEqual(orderWithInsert(items, 3, 'novo'), ['dent', 'novo', 'solta', 'grp', 'prazo']);
    assert.deepEqual(orderWithInsert(items, 99, 'novo'), ['dent', 'solta', 'grp', 'prazo', 'novo']);
  });
});

describe('postponing a routine block', () => {
  it('starts from its time, or from now once that has passed (rounded up to 5 min)', () => {
    assert.equal(postponeBase('12:00', '11:40'), '12:00');
    assert.equal(postponeBase('12:00', '12:07'), '12:10');
    assert.equal(postponeBase('12:00', '12:10'), '12:10');
    assert.equal(postponeBase('07:00', '23:58'), '23:55');
  });
});

describe('"Qual variante?" by keyboard', () => {
  it('↑/↓ wrap, 1-9 pick at once, Enter picks, Esc cancels', () => {
    assert.deepEqual(reduceVariantChoice(0, 'ArrowDown', 3), { index: 1, handled: true });
    assert.deepEqual(reduceVariantChoice(2, 'ArrowDown', 3), { index: 0, handled: true });
    assert.deepEqual(reduceVariantChoice(0, 'ArrowUp', 3), { index: 2, handled: true });
    assert.deepEqual(reduceVariantChoice(0, '2', 3), { index: 1, handled: true, done: 'pick' });
    assert.deepEqual(reduceVariantChoice(0, '7', 3), { index: 0, handled: true });
    assert.deepEqual(reduceVariantChoice(1, 'Enter', 3), { index: 1, handled: true, done: 'pick' });
    assert.deepEqual(reduceVariantChoice(1, 'Escape', 3), { index: 1, handled: true, done: 'cancel' });
    assert.deepEqual(reduceVariantChoice(1, 'x', 3), { index: 1, handled: false });
  });
});
