// Leitura determinística do Projetos para o plugin flow-inbox (sem IA):
// arquivar concluídas no Histórico espelhando as categorias, contar atrasadas e dias cheios.
// CommonJS puro, sem dependências: o plugin carrega por caminho absoluto e os testes com `node --test`.
'use strict';

const RE_TITULO = /^(#{1,6})\s+\S/;
const RE_SEP = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const RE_ITEM = /^([ \t]*)[-*+] /;
const RE_STATUS = /^\s*[-*+] \[(.)\]/;
const RE_DATA = (emoji) => new RegExp(`${emoji}\\s*(\\d{4}-\\d{2}-\\d{2})`, 'u');
const PASTA_VIVA = 'Prática/Tarefas/Brave/'; // notas que o serviço do Brave ainda acompanha

const largura = (ws) => [...ws].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
const recuo = (l) => largura(l.match(/^[ \t]*/)[0]);
const vazia = (l) => l.trim() === '';
const status = (n) => n.linhas[0].match(RE_STATUS)?.[1] ?? null;
const fechado = (s) => s === 'x' || s === 'X' || s === '-';
const concluido = (s) => s === 'x' || s === 'X';

// --- Modelo: seções (por título) com corpo de itens em árvore -----------------
// Nó `item`: { tipo, linhas: [linha do item, continuações e brancos internos], recuo, filhos }.
// Nó `texto`: { tipo, linha } (parágrafo, branco ou separador fora de lista).
// A serialização devolve o texto original byte a byte.

function analisar(texto) {
	const linhas = texto.split('\n');
	const raiz = { titulo: null, nivel: 0, corpo: [], secoes: [] };
	const pilha = [raiz];
	let abertos = []; // itens abertos da seção atual, do mais raso ao mais fundo
	for (let i = 0; i < linhas.length; i++) {
		const l = linhas[i];
		const h = l.match(RE_TITULO);
		if (h) {
			const nivel = h[1].length;
			while (pilha.at(-1).nivel >= nivel) pilha.pop();
			const s = { titulo: l, nivel, corpo: [], secoes: [] };
			pilha.at(-1).secoes.push(s);
			pilha.push(s);
			abertos = [];
			continue;
		}
		const sec = pilha.at(-1);
		const m = l.match(RE_ITEM);
		if (m) {
			const r = largura(m[1]);
			while (abertos.length && abertos.at(-1).recuo >= r) abertos.pop();
			const n = { tipo: 'item', linhas: [l], recuo: r, filhos: [] };
			(abertos.length ? abertos.at(-1).filhos : sec.corpo).push(n);
			abertos.push(n);
			continue;
		}
		const ultimo = abertos.at(-1);
		if (ultimo && !vazia(l) && recuo(l) > ultimo.recuo) { ultimo.linhas.push(l); continue; }
		if (ultimo && vazia(l)) {
			// Branco dentro da lista só se a lista continua recuada logo depois.
			let j = i + 1;
			while (j < linhas.length && vazia(linhas[j])) j++;
			if (j < linhas.length && recuo(linhas[j]) > 0 && !RE_TITULO.test(linhas[j])) { ultimo.linhas.push(l); continue; }
		}
		abertos = [];
		sec.corpo.push({ tipo: 'texto', linha: l });
	}
	return raiz;
}

const linhasDoNo = (n) => (n.tipo === 'texto' ? [n.linha] : [...n.linhas, ...n.filhos.flatMap(linhasDoNo)]);
function serializar(s) {
	return [...(s.titulo === null ? [] : [s.titulo]), ...s.corpo.flatMap(linhasDoNo), ...s.secoes.flatMap((x) => serializar(x).split('\n'))].join('\n');
}

// --- Chaves de comparação -----------------------------------------------------
const normTitulo = (t) => t.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim();
// Texto do item sem marcador, checkbox, datas, prioridade, 🆔 e marcas do Brave.
const chave = (linha) => linha
	.replace(/^\s*[-*+] (?:\[.\] )?/, '')
	.replace(/[⏳📅🛫➕✅❌]\s*\d{4}-\d{2}-\d{2}/gu, '')
	.replace(/🆔\s*[\w-]+/gu, '')
	.replace(/[🔺⏫🔼🔽⏬🟢⚪]/gu, '')
	.replace(/\s+/g, ' ')
	.trim();
const marcador = (linha) => linha.replace(/^(\s*[-*+] )\[.\] /, '$1'); // ancestral vira bullet simples

// --- Arquivar -----------------------------------------------------------------
function semAbertas(n) {
	return n.filhos.every((f) => (status(f) === null || fechado(status(f))) && semAbertas(f));
}
const arquivavel = (n, pastaViva) => concluido(status(n)) && semAbertas(n)
	&& !linhasDoNo(n).some((l) => l.includes(`[[${pastaViva}`));

// Tira do Projetos as subárvores concluídas inteiras; devolve cada uma com o caminho de títulos e ancestrais.
function colher(raiz, pastaViva) {
	const colhidos = [];
	const naLista = (lista, titulos, ancestrais) => {
		for (let i = 0; i < lista.length; i++) {
			const n = lista[i];
			if (n.tipo !== 'item') continue;
			if (arquivavel(n, pastaViva)) {
				colhidos.push({ titulos, ancestrais, no: n });
				lista.splice(i--, 1);
			} else naLista(n.filhos, titulos, [...ancestrais, n.linhas[0]]);
		}
	};
	const naSecao = (s, titulos) => {
		naLista(s.corpo, titulos, []);
		for (const x of s.secoes) naSecao(x, [...titulos, x.titulo]);
	};
	naSecao(raiz, []);
	return colhidos;
}

const tarefasNo = (n) => (status(n) === null ? 0 : 1) + n.filhos.reduce((a, f) => a + tarefasNo(f), 0);

// Posição para inserir numa lista: depois do último item, antes de brancos e separadores do fim.
function posicaoFinal(lista) {
	let i = lista.length;
	while (i > 0 && lista[i - 1].tipo === 'texto' && (vazia(lista[i - 1].linha) || RE_SEP.test(lista[i - 1].linha))) i--;
	return i;
}

// Junta `no` na lista: um bullet simples (ancestral) e uma tarefa de mesmo texto são o mesmo nó.
function mesclar(lista, no) {
	const simples = (n) => status(n) === null;
	const k = chave(no.linhas[0]);
	const igual = lista.find((m) => m.tipo === 'item' && chave(m.linhas[0]) === k && (simples(m) || simples(no)));
	if (!igual) { lista.splice(posicaoFinal(lista), 0, no); return; }
	if (simples(igual) && !simples(no)) igual.linhas = [...no.linhas];
	for (const f of no.filhos) mesclar(igual.filhos, f);
}

// Ordem de cada título no Projetos, para criar as seções do Histórico na mesma ordem.
function ordemDosTitulos(raiz) {
	const ordem = new Map();
	let i = 0;
	const visita = (s, prefixo) => {
		for (const x of s.secoes) {
			const k = [...prefixo, normTitulo(x.titulo)].join('\u0000');
			if (!ordem.has(k)) ordem.set(k, i++);
			visita(x, [...prefixo, normTitulo(x.titulo)]);
		}
	};
	visita(raiz, []);
	return ordem;
}

function secaoDestino(raiz, titulos, ordem) {
	let s = raiz;
	const prefixo = [];
	for (const t of titulos) {
		prefixo.push(normTitulo(t));
		let alvo = s.secoes.find((x) => normTitulo(x.titulo) === normTitulo(t));
		if (!alvo) {
			alvo = { titulo: t, nivel: t.match(RE_TITULO)[1].length, corpo: [], secoes: [] };
			const pos = (x) => ordem.get([...prefixo.slice(0, -1), normTitulo(x.titulo)].join('\u0000')) ?? Infinity;
			const meu = ordem.get(prefixo.join('\u0000')) ?? Infinity;
			const i = s.secoes.findIndex((x) => pos(x) > meu);
			s.secoes.splice(i < 0 ? s.secoes.length : i, 0, alvo);
		}
		s = alvo;
	}
	return s;
}

// Como no Projetos: blocos do nível de cima separados por `---`.
function separar(raiz) {
	const blocos = [raiz, ...raiz.secoes];
	for (let i = 0; i < blocos.length - 1; i++) {
		const b = blocos[i];
		const fim = b === raiz ? b.corpo : ultimoCorpo(b);
		const util = fim.filter((n) => !(n.tipo === 'texto' && vazia(n.linha)));
		if (b === raiz && !util.length) continue;
		const ultimo = util.at(-1);
		if (ultimo && ultimo.tipo === 'texto' && RE_SEP.test(ultimo.linha)) continue;
		while (fim.length && fim.at(-1).tipo === 'texto' && vazia(fim.at(-1).linha)) fim.pop();
		fim.push({ tipo: 'texto', linha: '' }, { tipo: 'texto', linha: '---' });
	}
}
const ultimoCorpo = (s) => (s.secoes.length ? ultimoCorpo(s.secoes.at(-1)) : s.corpo);

const semFimVazio = (t) => t.replace(/\s+$/, '');

/**
 * Move as tarefas concluídas (`[x]` sem nada aberto abaixo) do Projetos para o Histórico,
 * criando lá as mesmas categorias e, como bullets simples, os épicos abertos que as contêm.
 * Pula as que apontam para notas vivas do Brave (o serviço recriaria a tarefa).
 * @returns {{ projetos: string, historico: string, tarefas: number }}
 */
function arquivar(projetos, historico = '', { pastaViva = PASTA_VIVA } = {}) {
	const p = analisar(projetos);
	const colhidos = colher(p, pastaViva);
	const tarefas = colhidos.reduce((a, c) => a + tarefasNo(c.no), 0);
	if (!colhidos.length) return { projetos, historico, tarefas: 0 };

	const h = analisar(semFimVazio(historico));
	const ordem = ordemDosTitulos(p);
	for (const { titulos, ancestrais, no } of colhidos) {
		// Ancestrais abertos viram bullets simples que embrulham a tarefa, do épico para dentro.
		let arvore = no;
		for (let i = ancestrais.length - 1; i >= 0; i--) {
			const l = marcador(ancestrais[i]);
			arvore = { tipo: 'item', linhas: [l], recuo: recuo(l), filhos: [arvore] };
		}
		mesclar(secaoDestino(h, titulos, ordem).corpo, arvore);
	}
	separar(h);
	const texto = serializar(h).replace(/^\n+/, '');
	return { projetos: serializar(p), historico: `${semFimVazio(texto)}\n`, tarefas };
}

const contarArquivaveis = (projetos, opts) => arquivar(projetos, '', opts).tarefas;

// --- Datas (para os botões de agendamento) -------------------------------------
const DIAS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const chaveDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function tarefasAbertas(projetos) {
	const lista = [];
	const visita = (nos, pai) => {
		for (const n of nos) {
			if (n.tipo !== 'item') continue;
			const st = status(n);
			const t = st === ' ' || st === '/' ? {
				agendada: n.linhas[0].match(RE_DATA('⏳'))?.[1] ?? null,
				prazo: n.linhas[0].match(RE_DATA('📅'))?.[1] ?? null,
				pai, filhos: [],
			} : null;
			if (t) { lista.push(t); pai?.filhos.push(t); }
			visita(n.filhos, t ?? pai);
		}
	};
	const secoes = (s) => { visita(s.corpo, null); s.secoes.forEach(secoes); };
	secoes(analisar(projetos));
	return lista;
}

/** Abertas (`[ ]`/`[/]`) com ⏳ antes de hoje: o que o modo "atrasadas" do agendamento-dinamico move. */
const contarAtrasadas = (projetos, hoje) => tarefasAbertas(projetos).filter((t) => t.agendada && t.agendada < hoje).length;

/**
 * Dias úteis (a partir de hoje, `dias` deles) com mais de `limite` tarefas abertas, contadas como no
 * agendamento-dinamico: ⏳ no dia, ou 📅 no dia sem ⏳; hoje soma as ⏳ atrasadas; pai e filho no mesmo
 * dia contam uma vez; dias de folga caem no dia útil anterior. É só o gatilho: o esforço real o agente avalia.
 */
function diasCheios(projetos, hoje, { workdays = DIAS.slice(1, 6), dias = 5, limite = 3 } = {}) {
	const util = (d) => workdays.includes(DIAS[d.getDay()]);
	const [a, m, d] = hoje.split('-').map(Number);
	const base = new Date(a, m - 1, d);
	const uteis = [];
	for (let x = new Date(base); uteis.length < dias && x - base < 60 * 864e5; x.setDate(x.getDate() + 1)) if (util(x)) uteis.push(chaveDia(x));
	if (!uteis.length) return [];
	// Dia útil em que cada data aparece: folga cai no útil anterior; antes de hoje, em hoje.
	const diaDe = (t) => {
		const k = t.agendada ?? t.prazo;
		if (!k) return null;
		if (k < hoje) return uteis[0];
		const [y, mm, dd] = k.split('-').map(Number);
		const x = new Date(y, mm - 1, dd);
		while (!util(x)) x.setDate(x.getDate() - 1);
		const w = chaveDia(x);
		return w < hoje ? uteis[0] : (uteis.includes(w) ? w : null);
	};
	const conta = new Map();
	const abertas = tarefasAbertas(projetos);
	for (const t of abertas) {
		const dia = diaDe(t);
		if (!dia) continue;
		const desce = (f) => f.filhos.some((c) => diaDe(c) === dia || desce(c));
		if (desce(t)) continue;
		conta.set(dia, (conta.get(dia) ?? 0) + 1);
	}
	return uteis.filter((u) => (conta.get(u) ?? 0) > limite).map((u) => ({ dia: u, tarefas: conta.get(u) }));
}

module.exports = { analisar, serializar, arquivar, contarArquivaveis, contarAtrasadas, diasCheios, PASTA_VIVA };
