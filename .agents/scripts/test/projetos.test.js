// node --test .agents/scripts/test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analisar, serializar, arquivar, contarArquivaveis, contarAtrasadas, diasCheios, missoes, agendarTarefa, concluirTarefaId, tarefaParaGrupo, grupoParaTarefa, textoTarefa } = require('../projetos.js');

const PROJ = [
	'### 📋️ Sem Categoria',
	'- [x] solta feita ✅ 2026-11-01',
	'- [ ] solta aberta',
	'',
	'---',
	'## 💎 Obsidian',
	'- [ ] 🧱 Épico #tag ⏳ 2026-12-01',
	'\t- [x] filha feita ✅ 2026-11-02',
	'\t\t- contexto da filha',
	'\t- [ ] filha aberta',
	'- [x] épico fechado ✅ 2026-11-03',
	'\t- [x] sub ✅ 2026-11-03',
	'\t- [-] cancelada',
	'- [x] pai feito com filha aberta',
	'\t- [ ] ainda aberta',
	'- [x] 🟢 [[Prática/Tarefas/Brave/grupo|grupo]] ✅ 2026-11-04',
	'- [x] [[Arquivo/Brave/velho|velho]] ✅ 2026-11-04',
	'',
	'---',
	'## 🏠 Casa',
	'- [ ] nada feito',
	'',
].join('\n');

test('analisar e serializar devolvem o texto original', () => {
	for (const t of [PROJ, '', 'texto\n\n- a\n\n\t- b\n- c\n# T\nx', '- a\n\tcontinua\n\n  - b\n']) {
		assert.equal(serializar(analisar(t)), t);
	}
});

test('tira só as subárvores concluídas e fechadas, menos as de notas vivas do Brave', () => {
	const r = arquivar(PROJ, '');
	assert.equal(r.tarefas, 6); // solta, filha, épico fechado + sub + cancelada, Arquivo/Brave
	assert.equal(r.projetos, [
		'### 📋️ Sem Categoria',
		'- [ ] solta aberta',
		'',
		'---',
		'## 💎 Obsidian',
		'- [ ] 🧱 Épico #tag ⏳ 2026-12-01',
		'\t- [ ] filha aberta',
		'- [x] pai feito com filha aberta',
		'\t- [ ] ainda aberta',
		'- [x] 🟢 [[Prática/Tarefas/Brave/grupo|grupo]] ✅ 2026-11-04',
		'',
		'---',
		'## 🏠 Casa',
		'- [ ] nada feito',
		'',
	].join('\n'));
	assert.equal(r.historico, [
		'### 📋️ Sem Categoria',
		'- [x] solta feita ✅ 2026-11-01',
		'',
		'---',
		'## 💎 Obsidian',
		'- 🧱 Épico #tag ⏳ 2026-12-01',
		'\t- [x] filha feita ✅ 2026-11-02',
		'\t\t- contexto da filha',
		'- [x] épico fechado ✅ 2026-11-03',
		'\t- [x] sub ✅ 2026-11-03',
		'\t- [-] cancelada',
		'- [x] [[Arquivo/Brave/velho|velho]] ✅ 2026-11-04',
		'',
	].join('\n'));
	assert.equal(contarArquivaveis(r.projetos), 0);
});

test('mescla no Histórico existente, na ordem das categorias do Projetos', () => {
	const hist = '- [x] antiga sem categoria ✅ 2026-10-01\n\n---\n## 🏠 Casa\n- [x] lavar ✅ 2026-10-02\n';
	const proj = '## 💎 Obsidian\n- [x] nova ✅ 2026-11-05\n\n---\n## 🏠 Casa\n- [x] varrer ✅ 2026-11-05\n';
	const r = arquivar(proj, hist);
	assert.equal(r.historico, [
		'- [x] antiga sem categoria ✅ 2026-10-01',
		'',
		'---',
		'## 💎 Obsidian',
		'- [x] nova ✅ 2026-11-05',
		'',
		'---',
		'## 🏠 Casa',
		'- [x] lavar ✅ 2026-10-02',
		'- [x] varrer ✅ 2026-11-05',
		'',
	].join('\n'));
	assert.equal(r.projetos, '## 💎 Obsidian\n\n---\n## 🏠 Casa\n');
});

test('épico concluído depois substitui o bullet que já guardava as filhas', () => {
	const p1 = '## A\n- [ ] Épico ⏳ 2026-11-01\n\t- [x] um ✅ 2026-11-01\n\t- [ ] dois\n';
	const r1 = arquivar(p1, '');
	const p2 = r1.projetos.replace('- [ ] Épico ⏳ 2026-11-01', '- [x] Épico ⏳ 2026-11-01 ✅ 2026-11-09').replace('- [ ] dois', '- [x] dois ✅ 2026-11-09');
	const r2 = arquivar(p2, r1.historico);
	assert.equal(r2.historico, '## A\n- [x] Épico ⏳ 2026-11-01 ✅ 2026-11-09\n\t- [x] um ✅ 2026-11-01\n\t- [x] dois ✅ 2026-11-09\n');
	assert.equal(r2.projetos, '## A\n');
});

test('nada a arquivar devolve os textos intactos', () => {
	const r = arquivar('## A\n- [ ] x\n', 'h\n');
	assert.deepEqual(r, { projetos: '## A\n- [ ] x\n', historico: 'h\n', tarefas: 0 });
});

test('atrasadas: abertas com ⏳ antes de hoje', () => {
	const p = '- [ ] a ⏳ 2026-11-29\n- [/] b ⏳ 2026-11-01\n- [x] c ⏳ 2026-11-01\n- [ ] d ⏳ 2026-11-30\n- [ ] e 📅 2026-11-01\n';
	assert.equal(contarAtrasadas(p, '2026-11-30'), 2);
});

test('dias cheios: mais de 3 no dia útil, folga no útil anterior, pai e filho contam uma vez', () => {
	const seg = '2026-11-30'; // segunda
	const p = [
		'- [ ] a ⏳ 2026-12-01', '- [ ] c 📅 2026-12-01',
		'- [ ] pai ⏳ 2026-12-01', '\t- [ ] filho ⏳ 2026-12-01',
		'- [ ] sexta ⏳ 2026-12-04', '- [ ] sab ⏳ 2026-12-05', '- [ ] dom ⏳ 2026-12-06', '- [ ] sexta2 ⏳ 2026-12-04',
		'- [ ] atrasada ⏳ 2026-11-20', '- [ ] hoje ⏳ 2026-11-30',
	].join('\n');
	assert.deepEqual(diasCheios(p, seg), [{ dia: '2026-12-04', tarefas: 4 }]);
	assert.deepEqual(diasCheios(p, seg, { limite: 1 }).map((d) => d.dia), ['2026-11-30', '2026-12-01', '2026-12-04']);
	assert.deepEqual(diasCheios(p, seg, { workdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }), []);
});

test('missoes: folhas abertas sem data (nem no épico), com o épico de cada uma', () => {
	const { semData, datadas } = missoes(PROJ);
	assert.deepEqual(semData.map((t) => [t.titulo, t.categoria, t.epico]), [
		['solta aberta', null, null],
		['ainda aberta', 'Obsidian', 'pai feito com filha aberta'],
		['nada feito', 'Casa', null],
	]);
	assert.deepEqual(datadas.map((d) => [d.titulo, d.agendada]), [['🧱 Épico #tag', '2026-12-01']]); // 'filha aberta' herda a data do épico
});

test('missoes: agendar, concluir e virar grupo mudam só a linha da tarefa, por id estável', () => {
	const [t] = missoes(PROJ).semData;
	const agendado = agendarTarefa(PROJ, t.id, '2026-12-05');
	assert.ok(agendado.includes(`- [ ] solta aberta 🆔 ${t.id} ⏳ 2026-12-05`));
	assert.equal(agendado.split('\n').length, PROJ.split('\n').length);
	assert.equal(missoes(agendado).semData.length, 2);
	assert.ok(concluirTarefaId(PROJ, t.id, '2026-11-30').includes(`- [x] solta aberta 🆔 ${t.id} ✅ 2026-11-30`));
	assert.ok(tarefaParaGrupo(PROJ, t.id, 'P/B', 'solta aberta').includes(`- [ ] [[P/B/solta aberta|solta aberta]] 🆔 ${t.id}`));
	assert.equal(agendarTarefa(PROJ, 'zzzzzz', '2026-12-05'), null);
});

test('missoes: virar grupo e desfazer devolve a tarefa de antes, com 🆔 e as datas de agora', () => {
	const proj = '## 🏠 Casa\n\t- [ ] Ler [[Livro]] #leitura ⏫ ➕ 2026-11-10 📅 2026-12-20\n- [ ] outra\n';
	const [t] = missoes(proj).datadas.filter((x) => x.titulo.startsWith('Ler'));
	const texto = textoTarefa(proj, t.id);
	assert.equal(texto, 'Ler [[Livro]] #leitura ⏫ ➕ 2026-11-10 📅 2026-12-20');
	const grupo = tarefaParaGrupo(proj, t.id, 'Prática/Tarefas/Brave', 'Ler Livro');
	assert.ok(grupo.includes(`\t- [ ] [[Prática/Tarefas/Brave/Ler Livro|Ler Livro]] ⏫ ➕ 2026-11-10 📅 2026-12-20 🆔 ${t.id}`));
	const volta = grupoParaTarefa(grupo, 'Ler Livro', texto);
	assert.equal(volta, `## 🏠 Casa\n\t- [ ] Ler [[Livro]] #leitura ⏫ ➕ 2026-11-10 🆔 ${t.id} 📅 2026-12-20\n- [ ] outra\n`);
	assert.equal(missoes(volta).semData.find((x) => x.titulo.startsWith('Ler')), undefined); // tem 📅: volta para a agenda
	// Agendado depois de virar grupo: a data nova fica; sem texto guardado, a tarefa leva o nome da nota.
	const agendado = grupo.replace('📅 2026-12-20', '⏳ 2026-12-03');
	assert.ok(grupoParaTarefa(agendado, 'Ler Livro', null).includes(`\t- [ ] Ler Livro ⏫ ➕ 2026-11-10 🆔 ${t.id} ⏳ 2026-12-03`));
	assert.equal(grupoParaTarefa(grupo, 'Outro', texto), null);
	assert.equal(textoTarefa(proj, 'zzzzzz'), null);
});
