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
	.replace(/🏅\d+/gu, '')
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

// --- Missões (nova aba do Brave, .agents/brave/fontes) -----------------------
// Tarefas abertas sem data viram missões; as datadas de hoje (ou atrasadas) vão para a coluna Hoje.
const RE_BRAVE = /\[\[(?:Prática\/Tarefas\/Brave|Arquivo\/Brave)\//;
const RE_GRUPO = /\[\[Prática\/Tarefas\/Brave\/([^|\]]+?)(?:\.md)?(?:\|[^\]]*)?\]\]/;
const RE_ID = /🆔\s*([\w-]+)/u;
const aberta = (s) => s === ' ' || s === '/';

// Id estável de uma tarefa sem 🆔: hash (FNV-1a) da seção e do texto, em 6 caracteres como os do Tasks.
// Sem dependências de propósito: este arquivo também roda no plugin, inclusive no celular.
function idDerivado(secao, texto) {
	let h1 = 0x811c9dc5, h2 = 0x01000193;
	for (const c of `${secao}\u0000${texto}`) {
		const k = c.codePointAt(0);
		h1 = Math.imul(h1 ^ k, 16777619) >>> 0;
		h2 = Math.imul(h2 ^ k, 2246822519) >>> 0;
	}
	return ((h1 % 46656).toString(36).padStart(3, '0') + (h2 % 46656).toString(36).padStart(3, '0'));
}

/** Texto da tarefa para mostrar: sem marcas do Tasks e do Brave, com wikilinks pelo nome. */
const tituloTarefa = (linha) => chave(linha)
	.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
	.replace(/\[\[([^\]]+)\]\]/g, (_, a) => a.split('/').pop())
	.replace(/\s+/g, ' ')
	.trim();
// "Sem Categoria" é a ausência de uma: não vira rótulo no card.
const categoria = (titulo) => {
	const nome = titulo ? normTitulo(titulo).replace(/^[^\p{L}\p{N}]+/u, '').trim() : '';
	return nome && nome.toLowerCase() !== 'sem categoria' ? nome : null;
};

/**
 * Visita cada tarefa (nó com checkbox) com o id, a seção, os ancestrais e a lista que a contém. O id é o 🆔
 * da linha ou um hash da seção, dos ancestrais e do texto; textos iguais no mesmo lugar ganham sufixo pela
 * ordem. Devolve a árvore visitada (a de `analisar`), para quem mudou nós serializar.
 */
function cadaTarefa(projetos, fn) {
	const vistos = new Map();
	const idDe = (n, secao, ancestrais) => {
		const proprio = n.linhas[0].match(RE_ID)?.[1];
		if (proprio) return proprio;
		const base = idDerivado(secao ?? '', [...ancestrais.map((a) => chave(a.linhas[0])), chave(n.linhas[0])].join('\u0001'));
		const k = (vistos.get(base) ?? 0) + 1;
		vistos.set(base, k);
		return k === 1 ? base : `${base}-${k}`;
	};
	const visita = (nos, secao, ancestrais) => {
		for (const n of nos) {
			if (n.tipo !== 'item') continue;
			if (status(n) !== null) fn(n, idDe(n, secao, ancestrais), secao, ancestrais, nos);
			visita(n.filhos, secao, status(n) === null ? ancestrais : [...ancestrais, n]);
		}
	};
	const secoes = (s, titulo) => { visita(s.corpo, titulo, []); s.secoes.forEach((x) => secoes(x, x.titulo)); };
	const raiz = analisar(projetos);
	secoes(raiz, null);
	return raiz;
}
const temAbertaAbaixo = (n) => n.filhos.some((f) => aberta(status(f)) || temAbertaAbaixo(f));
const datas = (linha) => ({ agendada: linha.match(RE_DATA('⏳'))?.[1] ?? null, prazo: linha.match(RE_DATA('📅'))?.[1] ?? null });

/**
 * Missões e agenda: `semData` são as tarefas abertas sem ⏳/📅 (nem em ancestral), sem tarefa aberta
 * abaixo (o épico não é missão, as folhas são) e que não são grupo do Brave (esses vêm das notas).
 * `datadas` são as abertas com ⏳ ou 📅 na própria linha; `grupo` é o nome da nota do Brave, se for uma.
 */
function missoes(projetos) {
	const semData = [], datadas = [];
	cadaTarefa(projetos, (n, id, secao, ancestrais) => {
		const linha = n.linhas[0];
		if (!aberta(status(n))) return;
		const d = datas(linha);
		const base = { id, titulo: tituloTarefa(linha), categoria: categoria(secao) };
		if (d.agendada || d.prazo) {
			datadas.push({ ...base, ...d, grupo: linha.match(RE_GRUPO)?.[1] ?? null });
			return;
		}
		const ancestralDatado = ancestrais.some((a) => { const x = datas(a.linhas[0]); return x.agendada || x.prazo; });
		if (ancestralDatado || temAbertaAbaixo(n) || RE_BRAVE.test(linha)) return;
		const pai = ancestrais.at(-1);
		semData.push({ ...base, epico: pai ? tituloTarefa(pai.linhas[0]).replace(/^[^\p{L}\p{N}]+/u, '') : null, criada: linha.match(RE_DATA('➕'))?.[1] ?? null });
	});
	return { semData, datadas };
}

/**
 * Muda a linha da tarefa `id` (🆔 ou o id derivado) com `mudar(linha)` e garante o 🆔 nela, para o id
 * continuar o mesmo depois da mudança. Devolve o Projetos novo, ou null se a tarefa não existe.
 */
function mudarTarefa(projetos, id, mudar) {
	return mudarTarefaOnde(projetos, (n, idN) => idN === id, mudar);
}
function mudarTarefaOnde(projetos, eh, mudar) {
	let achou = false;
	const raiz = cadaTarefa(projetos, (n, id) => {
		if (achou || !eh(n, id)) return;
		achou = true;
		// O 🆔 do Tasks não aceita o sufixo de repetidos: grava o id sem hífen.
		const l = RE_ID.test(n.linhas[0]) ? n.linhas[0] : `${n.linhas[0].replace(/\s+$/, '')} 🆔 ${id.replace('-', '')}`;
		n.linhas[0] = mudar(l);
	});
	return achou ? serializar(raiz) : null;
}

/** Agenda a tarefa para `data` (⏳), trocando a que houver. */
const agendarTarefa = (projetos, id, data) =>
	mudarTarefa(projetos, id, (l) => `${l.replace(/\s*⏳\s*\d{4}-\d{2}-\d{2}/u, '').replace(/\s+$/, '')} ⏳ ${data}`);

/** Agenda a tarefa aberta do grupo do Brave `nome` (a nota em Prática/Tarefas/Brave). */
const agendarGrupo = (projetos, nome, data) => mudarTarefaOnde(projetos, (n) => aberta(status(n)) && n.linhas[0].match(RE_GRUPO)?.[1] === nome,
	(l) => `${l.replace(/\s*⏳\s*\d{4}-\d{2}-\d{2}/u, '').replace(/\s+$/, '')} ⏳ ${data}`);

/** Conclui a tarefa hoje, como o plugin Tasks (`[x]` e ✅). */
const concluirTarefaId = (projetos, id, hoje) =>
	mudarTarefa(projetos, id, (l) => `${l.replace(/^(\s*[-*+] )\[.\]/, '$1[x]').replace(/\s+$/, '')} ✅ ${hoje}`);

/** Texto da linha da tarefa `id` depois do checkbox (com datas, 🆔 e tudo), ou null. Para desfazer o grupo depois. */
function textoTarefa(projetos, id) {
	let texto = null;
	cadaTarefa(projetos, (n, idN) => {
		if (texto === null && idN === id) texto = n.linhas[0].replace(/^\s*[-*+] \[.\] /, '');
	});
	return texto;
}

// Marcas que a linha do grupo herda da tarefa: 🆔, criação, prioridade e as datas.
const RE_MARCAS = /(?:🆔|➕|🔺|⏫|🔼|🔽|⏬|⏳|📅)\s*[\w-]*/gu;
const RE_DATAS = /\s*(?:⏳|📅)\s*\d{4}-\d{2}-\d{2}/gu;

/** A tarefa vira a de um grupo do Brave: o texto dá lugar ao link da nota (o texto vai para a nota). */
const tarefaParaGrupo = (projetos, id, pasta, nome) =>
	mudarTarefa(projetos, id, (l) => {
		const m = l.match(/^(\s*[-*+] \[.\] )/);
		const resto = [...l.matchAll(RE_MARCAS)].map((x) => x[0].trim()).join(' ');
		return `${m[1]}[[${pasta}/${nome}|${nome}]]${resto ? ` ${resto}` : ''}`;
	});

/**
 * O contrário de tarefaParaGrupo: a linha aberta do grupo `nome` volta a ser a tarefa `texto` (o de antes,
 * guardado na nota). Mantém o status, o 🆔 e as datas ⏳/📅 de agora (o grupo pode ter sido agendado depois).
 * Sem `texto`, a tarefa leva o nome da nota e as marcas da linha. Devolve o Projetos novo, ou null se a linha não existe.
 */
const grupoParaTarefa = (projetos, nome, texto) =>
	mudarTarefaOnde(projetos, (n) => aberta(status(n)) && n.linhas[0].match(RE_GRUPO)?.[1] === nome, (l) => {
		const m = l.match(/^(\s*[-*+] \[.\] )/);
		const id = l.match(RE_ID)?.[0];
		const datas = l.match(RE_DATAS)?.map((d) => d.trim()) ?? [];
		const marcas = [...l.matchAll(RE_MARCAS)].map((x) => x[0].trim()).filter((x) => !/^(?:⏳|📅|🆔)/u.test(x));
		let corpo = (texto ?? [nome, ...marcas].join(' ')).replace(RE_DATAS, '').replace(/\s+$/, '');
		if (id && !RE_ID.test(corpo)) corpo += ` ${id}`;
		return [m[1] + corpo, ...datas].join(' ');
	});

module.exports = {
	analisar, serializar, cadaTarefa, mudarTarefa, tituloTarefa, posicaoFinal, linhasDoNo, statusDo: status, RE_GRUPO,
	arquivar, contarArquivaveis, contarAtrasadas, diasCheios, missoes, agendarTarefa, agendarGrupo, concluirTarefaId, tarefaParaGrupo, grupoParaTarefa, textoTarefa, PASTA_VIVA };
