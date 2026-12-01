import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseMission, segments } from '../src/components/tempo/parser.ts';
import type { AreaOption } from '../src/components/tempo/areas.ts';

// 2026-12-01 is a Tuesday.
const today = '2026-12-01';
const areas: AreaOption[] = [
  { id: 'saude', label: 'Saúde' },
  { id: 'ufabc', label: 'Graduação UFABC' },
  { id: 'casa', label: '🏠 Casa' },
  { id: 'sem', label: '📋️ Sem Categoria' },
  { id: 'ufabc/tcc', label: 'TCC', area: 'Graduação UFABC' },
  { id: 'saude/consultas', label: 'Consultas', area: 'Saúde' },
];
const parse = (text: string) => parseMission(text, { today, areas });

describe('parseMission: dates (⏳)', () => {
  const cases: [string, string][] = [
    ['hoje', '2026-12-01'],
    ['amanhã', '2026-12-02'],
    ['amanha', '2026-12-02'],
    ['Amanhã', '2026-12-02'],
    ['depois de amanhã', '2026-12-03'],
    ['sexta', '2026-12-04'],
    ['sexta-feira', '2026-12-04'],
    ['sex', '2026-12-04'],
    ['na sexta', '2026-12-04'],
    ['nesta sexta', '2026-12-04'],
    ['na próxima sexta', '2026-12-04'],
    ['terça', '2026-12-08'], // same weekday as today: next week
    ['segunda', '2026-12-07'],
    ['sábado', '2026-12-05'],
    ['sabado', '2026-12-05'],
    ['domingo', '2026-12-06'],
    ['dia 12', '2026-12-12'],
    ['no dia 1', '2026-12-01'],
    ['dia 31', '2026-12-31'],
    ['12/12', '2026-12-12'],
    ['30/11', '2027-11-30'], // passed this year: next year
    ['1/1', '2027-01-01'],
    ['12/12/2027', '2027-12-12'],
    ['5/3/27', '2027-03-05'],
    ['em 12/12', '2026-12-12'],
    ['29/2', '2028-02-29'], // next leap year
    ['em 3 dias', '2026-12-04'],
    ['daqui a 2 dias', '2026-12-03'],
    ['em uma semana', '2026-12-08'],
    ['em duas semanas', '2026-12-15'],
    ['em 1 mês', '2027-01-01'],
    ['em três meses', '2027-03-01'],
    ['semana que vem', '2026-12-07'],
    ['na semana que vem', '2026-12-07'],
    ['próxima semana', '2026-12-07'],
    ['mês que vem', '2027-01-01'],
    ['no fim de semana', '2026-12-05'],
  ];
  for (const [text, date] of cases) {
    it(`"${text}" → ${date}`, () => {
      const parsed = parse(`Ligar ${text}`);
      assert.equal(parsed.scheduled, date);
      assert.equal(parsed.title, 'Ligar');
      assert.equal(parsed.deadline, undefined);
    });
  }

  it('"dia 31" skips months without a 31st', () => {
    assert.equal(parseMission('x dia 31', { today: '2027-02-10' }).scheduled, '2027-03-31');
  });

  it('"dia N" already passed this month goes to the next month', () => {
    assert.equal(parseMission('x dia 5', { today: '2026-12-20' }).scheduled, '2027-01-05');
  });

  it('"fim de semana" on a Saturday is today', () => {
    assert.equal(parseMission('x fim de semana', { today: '2026-12-05' }).scheduled, '2026-12-05');
  });

  it('rejects impossible dates', () => {
    for (const text of ['31/02', '12/13', '0/5', 'dia 32', 'em 0 dias', '31/04/2027']) {
      const parsed = parse(`x ${text}`);
      assert.equal(parsed.scheduled, undefined, text);
      assert.equal(parsed.tokens.length, 0, text);
    }
  });

  it('never reads ordinary words as days', () => {
    for (const text of ['ter reunião', 'dom de ensinar', 'segundo turno', 'sextante', 'quinta-essência', 'hojeemdia', 'domingueira']) {
      assert.equal(parse(text).scheduled, undefined, text);
    }
  });

  it('only the first date counts; the second stays in the title', () => {
    const parsed = parse('Ligar amanhã ou sexta');
    assert.equal(parsed.scheduled, '2026-12-02');
    assert.equal(parsed.title, 'Ligar ou sexta');
  });
});

describe('parseMission: deadline (📅)', () => {
  it('"até sexta"', () => {
    const parsed = parse('Entregar relatório até sexta');
    assert.equal(parsed.deadline, '2026-12-04');
    assert.equal(parsed.scheduled, undefined);
    assert.equal(parsed.title, 'Entregar relatório');
    assert.deepEqual(parsed.tokens.map((t) => [t.kind, t.text]), [['deadline', 'até sexta']]);
  });

  it('"prazo 12/12", "prazo: dia 20", "ate o dia 15", "até amanhã"', () => {
    assert.equal(parse('x prazo 12/12').deadline, '2026-12-12');
    assert.equal(parse('x prazo: dia 20').deadline, '2026-12-20');
    assert.equal(parse('x ate o dia 15').deadline, '2026-12-15');
    assert.equal(parse('x até amanhã').deadline, '2026-12-02');
  });

  it('a date and a deadline together', () => {
    const parsed = parse('Começar TCC amanhã até 20/12');
    assert.equal(parsed.scheduled, '2026-12-02');
    assert.equal(parsed.deadline, '2026-12-20');
    assert.equal(parsed.title, 'Começar TCC');
  });

  it('"até" without a date is plain text', () => {
    const parsed = parse('Ler até o fim');
    assert.equal(parsed.deadline, undefined);
    assert.equal(parsed.title, 'Ler até o fim');
  });
});

describe('parseMission: times', () => {
  const cases: [string, string][] = [
    ['9h', '09:00'],
    ['09h', '09:00'],
    ['9h30', '09:30'],
    ['14h', '14:00'],
    ['14:30', '14:30'],
    ['9:05', '09:05'],
    ['às 9', '09:00'],
    ['as 9', '09:00'],
    ['às 9h', '09:00'],
    ['às 14:30', '14:30'],
    ['às 2h', '02:00'],
    ['às 3 da tarde', '15:00'],
    ['às 8 da noite', '20:00'],
    ['às 7 da manhã', '07:00'],
    ['3h da tarde', '15:00'],
    ['meio-dia', '12:00'],
    ['meia noite', '00:00'],
    ['às 12 da noite', '00:00'],
    ['às 10 horas', '10:00'],
  ];
  for (const [text, time] of cases) {
    it(`"${text}" → ${time}`, () => {
      const parsed = parse(`Dentista ${text}`);
      assert.equal(parsed.time, time);
      assert.equal(parsed.title, 'Dentista');
    });
  }

  it('a bare 1h..5h is a duration, not a time', () => {
    for (const text of ['Estudar 2h', 'Ler 1h30', 'Correr 5h']) {
      const parsed = parse(text);
      assert.equal(parsed.time, undefined, text);
      assert.equal(parsed.title, text);
    }
  });

  it('rejects impossible times', () => {
    for (const text of ['25h', '9:75', 'às 24', '12:3']) assert.equal(parse(`x ${text}`).time, undefined, text);
  });

  it('a bare number is not a time', () => {
    assert.equal(parse('Comprar 9 ovos').time, undefined);
  });
});

describe('parseMission: area (#)', () => {
  it('#sau → Saúde', () => {
    const parsed = parse('Dentista #sau');
    assert.equal(parsed.area?.option.id, 'saude');
    assert.equal(parsed.areaQuery, 'sau');
    assert.equal(parsed.title, 'Dentista');
  });

  it('#ufabc → Graduação UFABC (a word of the name), not the epic', () => {
    assert.equal(parse('Prova #ufabc').area?.option.id, 'ufabc');
  });

  it('#saúde with the accent, and #casa ignoring the emoji', () => {
    assert.equal(parse('x #saúde').area?.option.id, 'saude');
    assert.equal(parse('x #casa').area?.option.id, 'casa');
  });

  it('#gu → initials of Graduação UFABC', () => {
    assert.equal(parse('x #gu').area?.option.id, 'ufabc');
  });

  it('#ufabc/tcc → the epic inside the area', () => {
    const parsed = parse('Escrever cap. 2 #ufabc/tcc');
    assert.equal(parsed.area?.option.id, 'ufabc/tcc');
    assert.equal(parsed.title, 'Escrever cap. 2');
  });

  it('#tcc alone finds the epic', () => {
    assert.equal(parse('x #tcc').area?.option.id, 'ufabc/tcc');
  });

  it('unmatched #xyz is still a token (to show as unknown) with no area', () => {
    const parsed = parse('x #zzzq');
    assert.equal(parsed.area, undefined);
    assert.equal(parsed.areaQuery, 'zzzq');
    assert.equal(parsed.tokens[0]?.kind, 'area');
    assert.equal(parsed.tokens[0]?.match, undefined);
  });

  it('#123, C# and a#b are not areas', () => {
    assert.equal(parse('Issue #123').tokens.length, 0);
    assert.equal(parse('Estudar C#').tokens.length, 0);
    assert.equal(parse('a#b').tokens.length, 0);
  });

  it('trailing punctuation is not part of the area', () => {
    const parsed = parse('Dentista #saúde, amanhã');
    assert.equal(parsed.tokens[0]?.text, '#saúde');
    assert.equal(parsed.title, 'Dentista');
  });
});

describe('parseMission: quotes', () => {
  it('text between quotes is never interpreted, and keeps its words in the title', () => {
    const parsed = parse('Preparar "reunião de sexta" amanhã');
    assert.equal(parsed.scheduled, '2026-12-02');
    assert.equal(parsed.title, 'Preparar reunião de sexta');
    assert.deepEqual(parsed.tokens.map((t) => t.kind), ['quoted', 'date']);
    assert.equal(parsed.tokens[0]?.value, 'reunião de sexta');
  });

  it('curly quotes too', () => {
    const parsed = parse('Ver “às 9h #saude” hoje');
    assert.equal(parsed.time, undefined);
    assert.equal(parsed.area, undefined);
    assert.equal(parsed.scheduled, '2026-12-01');
    assert.equal(parsed.title, 'Ver às 9h #saude');
  });

  it('an unclosed quote protects the rest while typing', () => {
    const parsed = parse('Ler "amanhã às 9');
    assert.equal(parsed.scheduled, undefined);
    assert.equal(parsed.time, undefined);
    assert.equal(parsed.title, 'Ler amanhã às 9');
  });
});

describe('parseMission: positions and the whole line', () => {
  it('the design example: "Dentista sexta 9h #saúde"', () => {
    const text = 'Dentista sexta 9h #saúde';
    const parsed = parse(text);
    assert.equal(parsed.title, 'Dentista');
    assert.equal(parsed.scheduled, '2026-12-04');
    assert.equal(parsed.time, '09:00');
    assert.equal(parsed.area?.option.id, 'saude');
    assert.deepEqual(
      parsed.tokens.map((t) => [t.kind, t.start, t.end, text.slice(t.start, t.end)]),
      [
        ['date', 9, 14, 'sexta'],
        ['time', 15, 17, '9h'],
        ['area', 18, 24, '#saúde'],
      ],
    );
  });

  it('positions hold after accented and quoted text', () => {
    const text = 'Ação "x" às 14:30';
    const token = parse(text).tokens.find((t) => t.kind === 'time')!;
    assert.equal(text.slice(token.start, token.end), 'às 14:30');
  });

  it('"dia 12/12" is one token, not "dia 12" plus text', () => {
    const parsed = parse('Prova dia 12/12');
    assert.equal(parsed.tokens.length, 1);
    assert.equal(parsed.tokens[0]?.text, 'dia 12/12');
    assert.equal(parsed.title, 'Prova');
  });

  it('dates and times side by side: "amanhã 14:30", "12/12 às 9"', () => {
    assert.deepEqual([parse('x amanhã 14:30').scheduled, parse('x amanhã 14:30').time], ['2026-12-02', '14:30']);
    assert.deepEqual([parse('x 12/12 às 9').scheduled, parse('x 12/12 às 9').time], ['2026-12-12', '09:00']);
  });

  it('cleans separators left behind', () => {
    assert.equal(parse('Dentista - sexta').title, 'Dentista');
    assert.equal(parse('amanhã: Dentista').title, 'Dentista');
    assert.equal(parse('Pagar luz, amanhã, 9h').title, 'Pagar luz');
  });

  it('empty and plain text', () => {
    assert.deepEqual(parse(''), { title: '', tokens: [] });
    assert.deepEqual(parse('Só um título'), { title: 'Só um título', tokens: [] });
  });

  it('segments() rebuilds the text around the tokens', () => {
    const text = 'Dentista sexta 9h #saúde!';
    const pieces = segments(text, parse(text).tokens);
    assert.equal(pieces.map((p) => p.text).join(''), text);
    assert.deepEqual(pieces.map((p) => p.token?.kind ?? null), [null, 'date', null, 'time', null, 'area', null]);
  });
});
