import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/components/tempo/datas.ts';
import { parseMission } from '../src/components/tempo/parser.ts';
import { areaText, dateText, toggleDateKind, writePiece } from '../src/components/tempo/texto.ts';
import type { AreaOption } from '../src/components/tempo/areas.ts';

const today = '2026-12-01'; // a Tuesday
const areas: AreaOption[] = [
  { id: 'saude', label: 'Saúde' },
  { id: 'ufabc', label: 'Graduação UFABC' },
  { id: 'ufabc/tcc', label: 'TCC', area: 'Graduação UFABC' },
  { id: 'casa', label: 'Casa' },
  { id: 'casa/tcc', label: 'TCC', area: 'Casa' },
];
const options = { today, areas };

describe('dateText', () => {
  it('hoje, amanhã, dd/mm and dd/mm/yyyy', () => {
    assert.equal(dateText('2026-12-01', today), 'hoje');
    assert.equal(dateText('2026-12-02', today), 'amanhã');
    assert.equal(dateText('2026-12-21', today), '21/12');
    assert.equal(dateText('2027-01-05', today), '05/01');
    assert.equal(dateText('2027-12-25', today), '25/12/2027');
    assert.equal(dateText('2028-02-29', today), '29/02/2028');
  });

  it('is always read back as the same date by the parser', () => {
    for (let n = 0; n < 1500; n += 7) {
      const date = addDays(today, n);
      for (const prefix of ['', 'até ']) {
        const parsed = parseMission(`${prefix}${dateText(date, today)}`, options);
        assert.equal(prefix ? parsed.deadline : parsed.scheduled, date, `${prefix}${dateText(date, today)}`);
      }
    }
  });
});

describe('writePiece', () => {
  it('inserts the date at the start and replaces it instead of piling up', () => {
    let text = writePiece('Comprar pão', 'date', '2026-12-02', options)!;
    assert.equal(text, 'amanhã Comprar pão');
    text = writePiece(text, 'date', '2026-12-21', options)!;
    assert.equal(text, '21/12 Comprar pão');
    text = writePiece(text, 'date', '2027-12-25', options)!;
    assert.equal(text, '25/12/2027 Comprar pão');
    text = writePiece(text, 'date', '2026-12-01', options)!;
    assert.equal(text, 'hoje Comprar pão');
  });

  it('replaces the date wherever it was typed, with its prefix', () => {
    assert.equal(writePiece('Dentista na sexta 9h', 'date', '2026-12-21', options), 'Dentista 21/12 9h');
  });

  it('time: after the date, or at the start; replaced when there', () => {
    assert.equal(writePiece('amanhã Dentista', 'time', '14:30', options), 'amanhã 14:30 Dentista');
    assert.equal(writePiece('Dentista', 'time', '14:30', options), '14:30 Dentista');
    assert.equal(writePiece('Dentista às 9h', 'time', '14:30', options), 'Dentista 14:30');
    assert.equal(writePiece('amanhã 14:30 Dentista', 'time', '15:00', options), 'amanhã 15:00 Dentista');
    assert.equal(writePiece('amanhã', 'time', '14:30', options), 'amanhã 14:30 ');
  });

  it('deadline goes to the end as "até"', () => {
    let text = writePiece('Relatório', 'deadline', '2026-12-21', options)!;
    assert.equal(text, 'Relatório até 21/12');
    text = writePiece(text, 'deadline', '2026-12-10', options)!;
    assert.equal(text, 'Relatório até 10/12');
    assert.equal(writePiece('Relatório prazo dia 12', 'deadline', '2026-12-24', options), 'Relatório até 24/12');
  });

  it('keeps the scheduled date and the deadline apart', () => {
    const text = writePiece('sexta Relatório até dia 12', 'deadline', '2026-12-20', options)!;
    assert.equal(text, 'sexta Relatório até 20/12');
    assert.equal(parseMission(text, options).scheduled, '2026-12-04');
  });

  it('area: #name, epics as #area/epic, replaced on a change', () => {
    let text = writePiece('Consulta', 'area', areas[0]!, options)!;
    assert.equal(text, 'Consulta #Saúde');
    text = writePiece(text, 'area', areas[2]!, options)!;
    assert.equal(text, 'Consulta #Graduação-UFABC/TCC');
    assert.equal(parseMission(text, options).area?.option.id, 'ufabc/tcc');
    text = writePiece(text, 'area', areas[4]!, options)!;
    assert.equal(text, 'Consulta #Casa/TCC');
    text = writePiece(text, 'area', areas[3]!, options)!;
    assert.equal(text, 'Consulta #Casa');
  });

  it('removes a piece and the spaces it leaves', () => {
    assert.equal(writePiece('amanhã 14:30 Dentista #Saúde', 'time', null, options), 'amanhã Dentista #Saúde');
    assert.equal(writePiece('amanhã 14:30 Dentista #Saúde', 'date', null, options), '14:30 Dentista #Saúde');
    assert.equal(writePiece('amanhã 14:30 Dentista #Saúde', 'area', null, options), 'amanhã 14:30 Dentista');
    assert.equal(writePiece('Dentista', 'date', null, options), 'Dentista');
  });

  it('removes every piece of the kind, so a later one does not take over', () => {
    assert.equal(writePiece('amanhã sexta Dentista', 'date', null, options), 'Dentista');
  });

  it('refuses what the parser would not read back (inside an unclosed quote)', () => {
    assert.equal(writePiece('"Comprar pão', 'area', areas[0]!, options), undefined);
  });

  it('refuses a name the parser cannot land on', () => {
    assert.equal(areaText({ id: 'y', label: '??' }, areas), undefined);
  });

  it('the line stays the source of truth: everything round-trips in one line', () => {
    let text = 'Dentista';
    text = writePiece(text, 'date', '2026-12-21', options)!;
    text = writePiece(text, 'time', '14:30', options)!;
    text = writePiece(text, 'deadline', '2026-12-28', options)!;
    text = writePiece(text, 'area', areas[0]!, options)!;
    assert.equal(text, '21/12 14:30 Dentista até 28/12 #Saúde');
    const parsed = parseMission(text, options);
    assert.deepEqual(
      [parsed.title, parsed.scheduled, parsed.time, parsed.deadline, parsed.area?.option.id],
      ['Dentista', '2026-12-21', '14:30', '2026-12-28', 'saude'],
    );
  });
});

describe('toggleDateKind', () => {
  it('swaps ⏳ and 📅 on the same date', () => {
    assert.equal(toggleDateKind('amanhã Dentista', options), 'até amanhã Dentista');
    assert.equal(toggleDateKind('Dentista até 21/12', options), 'Dentista 21/12');
  });

  it('does nothing without exactly one date piece', () => {
    assert.equal(toggleDateKind('Dentista', options), undefined);
    assert.equal(toggleDateKind('sexta Relatório até dia 12', options), undefined);
  });
});
