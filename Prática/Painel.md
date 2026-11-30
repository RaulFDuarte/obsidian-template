---
cssclasses:
  - calendario-tarefas
---
```dataviewjs
// Dataview limpa o container e reexecuta este bloco a cada mudança do Projetos (a cada pausa na
// digitação). Como o bloco lê arquivos (await), o calendário ficaria em branco até o fim da
// leitura e piscaria. Devolvemos o último desenho de forma síncrona e o trocamos só quando o
// novo estiver pronto.
const RAIZ_ANTERIOR = '__calRaizAnterior';
const raizAnterior = window[RAIZ_ANTERIOR];
if (raizAnterior && !raizAnterior.isConnected) dv.container.appendChild(raizAnterior);

// ---------------------------------------------------------------------------
// Calendário de tarefas (⏳ scheduled / 📅 due) do Projetos.md e, só para consulta,
// das concluídas arquivadas em Recursos/Histórico.md (botão "Arquivar concluídas")
// - Visões: mês, semana e dia, só dias úteis (config em .agents/flow.config.json);
//   tarefas de dias de folga aparecem no dia útil anterior
// - Visão dia: lista com checkbox, tarefa pai e árvore de subtarefas; no dia de
//   cada tarefa aparece uma vez só
// - 📅 vencido e aberto, com ⏳ ausente ou passado: o ⏳ aparece em hoje, no topo
//   e em vermelho (ao arrastar, grava o ⏳ novo no arquivo)
// - ⏳ passado, 📅 ausente ou ainda no prazo, aberta: fica no dia do ⏳ e ganha
//   uma cópia laranja em hoje
// - Folga: dias de 📅 menos ⏳; negativo = atrasada em relação ao prazo
// - Drag & drop: move a data do item arrastado, editando a linha no arquivo,
//   e define a posição dele no dia (ordem salva em .ordem-do-dia.json via 🆔)
// - Seleção múltipla: arraste no fundo (célula/lista) para desenhar uma caixa de
//   seleção (Alt+arrastar começa a caixa mesmo sobre uma tarefa); Shift/Ctrl+clique
//   alterna uma tarefa; Shift/Ctrl+caixa soma à seleção; Esc ou "✕ Limpar" limpa.
//   Arrastar uma tarefa selecionada move todas, mantendo o deslocamento relativo
//   em dias úteis (na visão dia, reordena em lote). A seleção sobrevive à troca
//   de mês/semana/dia.
// - Duplo clique: abre a tarefa na origem (Ctrl = nova aba)
// - Botão direito numa tarefa: abre o modal "Edit task" do plugin Tasks
// - Botão direito no espaço vazio de um dia (ou N / Enter no dia): seletor para
//   criar uma tarefa nesse dia (vai para "Sem Categoria" do Projetos) ou dar
//   data a uma das tarefas sem ⏳ nem 📅. Tab alterna ⏳ (padrão) / 📅. Só as
//   de topo aparecem; as subtarefas abrem num submenu (→ ou mouse por cima).
// - Teclado (com o calendário em foco; legenda no rodapé): setas movem o cursor
//   entre dias e tarefas, Alt+setas movem a tarefa, e atalhos de uma tecla.
//   O anel do cursor só aparece depois de usar o teclado.
// ---------------------------------------------------------------------------

const SOURCE_PAGE = 'Prática/Projetos.md';
const HISTORICO = 'Recursos/Histórico.md';
const ARQ_ORDEM = 'Prática/.ordem-do-dia.json';
const ARQ_CONFIG = '.agents/flow.config.json';
const EMOJI = { scheduled: '⏳', due: '📅' };
const PRIORIDADES = ['🔺', '⏫', '🔼', '🔽', '⏬'];
const DRAG_TYPE = 'application/x-cal-tarefa';

// --- Links 🔗 das listas do plugin Tasks com o Projetos pinado ---------------
// O plugin abre o link com getLeaf(false), que cria aba nova se a aba alvo está
// pinada. Durante o clique num backlink, devolvemos a aba (pinada) do Projetos;
// leaf.openFile direto navega nela sem criar aba. Ctrl+clique segue o padrão.
const PATCH = '__tarefasBacklinkPatch';
window[PATCH]?.desfazer();
{
    const ws = app.workspace;
    const original = ws.getLeaf;
    let valeAte = 0;
    ws.getLeaf = function (nova, ...resto) {
        if (!nova && Date.now() < valeAte) {
            valeAte = 0;
            let alvo = null;
            ws.iterateAllLeaves((l) => {
                if (!alvo && l.view?.getViewType() === 'markdown' && l.view.file?.path === SOURCE_PAGE) alvo = l;
            });
            if (alvo) return alvo;
        }
        return original.call(this, nova, ...resto);
    };
    const aoClicar = (e) => {
        if (e.button === 0 && !e.ctrlKey && !e.metaKey && e.target.closest?.('.tasks-backlink a')) valeAte = Date.now() + 1500;
    };
    document.addEventListener('click', aoClicar, true);
    window[PATCH] = {
        desfazer() {
            ws.getLeaf = original;
            document.removeEventListener('click', aoClicar, true);
        },
    };
}

const nomesMeses = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const siglasDias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const nomesDias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

// --- Configuração da semana (.agents/flow.config.json) -----------------------
// weekStart: dia em que a semana começa; workdays: dias que aparecem no calendário.
const codigosDias = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
let avisarInicial = null;
let cfg = { weekStart: 'mon', workdays: ['mon', 'tue', 'wed', 'thu', 'fri'] };
try {
    if (await app.vault.adapter.exists(ARQ_CONFIG)) {
        cfg = { ...cfg, ...JSON.parse(await app.vault.adapter.read(ARQ_CONFIG)) };
    }
} catch (e) {
    avisarInicial = '⚠️ Config da semana inválida; usando seg–sex.';
}
const semanaComecaEm = Math.max(0, codigosDias.indexOf(cfg.weekStart));
let diasUteisCfg = new Set(cfg.workdays.map((c) => codigosDias.indexOf(c)).filter((i) => i >= 0));
if (!diasUteisCfg.size) diasUteisCfg = new Set([1, 2, 3, 4, 5]);
// Colunas da grade, na ordem da semana.
const colunas = Array.from({ length: 7 }, (_, i) => (semanaComecaEm + i) % 7).filter((i) => diasUteisCfg.has(i));

// --- Datas (sempre em horário local, chave 'YYYY-MM-DD') -------------------
const pad = (n) => String(n).padStart(2, '0');
const chaveDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const deChave = (k) => { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d); };
const somarDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const inicioSemana = (d) => somarDias(d, -((d.getDay() - semanaComecaEm + 7) % 7));
const ehFolga = (d) => !diasUteisCfg.has(d.getDay());
const diferencaDias = (de, ate) => Math.round((deChave(ate) - deChave(de)) / 86400000);
// Dia de folga vira o dia útil anterior (é onde as tarefas dele aparecem).
const diaUtil = (d) => { while (ehFolga(d)) d = somarDias(d, -1); return d; };
const proximoDiaUtil = (d, direcao) => {
    let r = somarDias(d, direcao);
    while (ehFolga(r)) r = somarDias(r, direcao);
    return r;
};

const hoje = new Date();
hoje.setHours(0, 0, 0, 0);
const chaveHoje = chaveDe(hoje);

// Estado da navegação, mantido em memória durante a sessão do Obsidian.
const stateKey = 'calendario-tarefas-estado-v3';
if (!window[stateKey]) window[stateKey] = { visao: 'mes', ref: chaveHoje };
const estado = window[stateKey];
// Seleção múltipla: chaveItem -> texto da linha (sem 🆔) para detectar mudanças.
// Vive em `window`, então sobrevive à navegação e aos re-renders.
estado.selecao ??= new Map();
// Cursor do teclado: dia ('YYYY-MM-DD') e, opcionalmente, a tarefa (chaveItem) nele.
estado.cursor ??= { dia: chaveHoje, item: null };

function avisar(msg) {
    if (typeof Notice !== 'undefined') new Notice(msg);
    else alert(msg);
}

if (avisarInicial) avisar(avisarInicial);

// [[caminho/Nota#seção|alias]] -> alias; sem alias, só o nome do arquivo.
const tituloLink = (_, alvo, alias) => alias ?? (alvo.split('#')[0].split('/').pop().replace(/\.md$/, '') || alvo.replace(/^#/, ''));
const limpar = (texto) => texto.split('\n')[0]
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/gu, tituloLink)
    .replace(/🆔\s*[\w-]+/gu, '')
    .replace(/[⏳📅🛫➕✅❌]\s*\d{4}-\d{2}-\d{2}/gu, '')
    .replace(/[🔺⏫🔼🔽⏬]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
// Título da tarefa pai, sem tags (como breadcrumb).
const pesoPrioridade = (p) => (p ? PRIORIDADES.indexOf(p) : 2.5);
const limparPai = (texto) => limpar(texto).replace(/#[\w/-]+/gu, '').replace(/\s+/g, ' ').trim();

// --- Coleta das tarefas -----------------------------------------------------
const page = dv.page(SOURCE_PAGE);
if (!page) dv.paragraph(`⚠️ Não encontrei o arquivo \`${SOURCE_PAGE}\`.`);

const todas = page ? page.file.tasks.array() : [];
const arquivadas = dv.page(HISTORICO)?.file.tasks.array() ?? [];
// Identidade de uma tarefa no calendário: a linha no Projetos, ou `h<linha>` no Histórico
// (os dois arquivos repetem números de linha).
const ref = (t) => (t.path === HISTORICO ? `h${t.line}` : t.line);
const paiDe = (t) => (t.parent !== undefined && t.parent !== null ? tarefaPorLinha.get(ref({ path: t.path, line: t.parent })) : null);
let tarefaPorLinha = new Map([...todas, ...arquivadas].map((t) => [ref(t), t]));
let porDia = {}; // 'YYYY-MM-DD' -> [tarefa]

function registrar(task, tipo, chave, folga, prazo, extra = {}) {
    const pai = paiDe(task);
    (porDia[chave] ??= []).push({
        texto: limpar(task.text),
        bruto: task.text.split('\n')[0].trim(),
        pai: pai ? limparPai(pai.text) : '',
        tipo, chave, folga, prazo,
        prioridade: PRIORIDADES.find((p) => task.text.includes(p)) || '',
        id: (task.text.match(/🆔\s*([\w-]+)/u) || [])[1] || null,
        concluida: task.completed || task.status === 'x',
        cancelada: task.status === '-',
        path: task.path,
        line: task.line,
        ...extra,
    });
}

for (const task of [...todas, ...arquivadas]) {
    const agendada = task.scheduled ? task.scheduled.toFormat('yyyy-MM-dd') : null;
    const prazo = task.due ? task.due.toFormat('yyyy-MM-dd') : null;
    // Folga só existe quando a tarefa tem as duas datas.
    const folga = agendada && prazo ? diferencaDias(agendada, prazo) : null;
    const aberta = !(task.completed || task.status === 'x' || task.status === '-');
    if (aberta && prazo && prazo < chaveHoje && (!agendada || agendada < chaveHoje)) {
        // Vencida: o ⏳ conta como hoje; `chaveArquivo` guarda o ⏳ real (ou null).
        registrar(task, 'scheduled', chaveHoje, diferencaDias(chaveHoje, prazo), prazo,
            { vencida: true, chaveArquivo: agendada });
    } else if (agendada) {
        registrar(task, 'scheduled', agendada, folga, prazo);
        // (📅 vencido já caiu no caso anterior.)
        if (aberta && agendada < chaveHoje) {
            registrar(task, 'scheduled', chaveHoje, null, prazo, { espelho: true, chaveArquivo: agendada });
        }
    }
    if (prazo) registrar(task, 'due', prazo, folga, prazo);
}

// Tarefas abertas sem ⏳ nem 📅 (as que o seletor do botão direito oferece).
const semData = todas
    .filter((t) => !t.scheduled && !t.due && !(t.completed || t.status === 'x' || t.status === '-'))
    .map((t) => {
        const pai = paiDe(t);
        return {
            texto: limpar(t.text),
            bruto: t.text.split('\n')[0].trim(),
            pai: pai ? limparPai(pai.text) : '',
            prioridade: PRIORIDADES.find((p) => t.text.includes(p)) || '',
            path: t.path,
            line: t.line,
            paiLinha: pai ? pai.line : null,
        };
    })
    .sort((a, b) => pesoPrioridade(a.prioridade) - pesoPrioridade(b.prioridade) || a.line - b.line);

// --- Ordem manual por dia ---------------------------------------------------
// Arquivo { 'YYYY-MM-DD': [id, ...] } com a ordem definida arrastando as tarefas.
// A chave é o dia da célula (o dia útil guarda também a ordem dos dias de folga seguintes).
// Fica em cache na sessão (o bloco reexecuta a cada mudança do vault; reler o
// arquivo toda vez é desperdício e, após um drop, poderia ler a versão antiga).
let ordemPorDia = estado.ordem;
if (!ordemPorDia) {
    ordemPorDia = {};
    try {
        if (await app.vault.adapter.exists(ARQ_ORDEM)) {
            ordemPorDia = JSON.parse(await app.vault.adapter.read(ARQ_ORDEM));
        }
    } catch (e) {
        avisar('⚠️ Não consegui ler a ordem do dia; usando a ordem padrão.');
    }
    estado.ordem = ordemPorDia;
}

// Escritas em fila: nunca duas ao mesmo tempo, e a última sempre vence.
function salvarOrdem() {
    // Descarta dias com mais de 30 dias para o arquivo não crescer para sempre.
    const limite = chaveDe(somarDias(hoje, -30));
    for (const k of Object.keys(ordemPorDia)) if (k < limite) delete ordemPorDia[k];
    const json = JSON.stringify(ordemPorDia, null, 2);
    estado.escrita = (estado.escrita ?? Promise.resolve())
        .then(() => app.vault.adapter.write(ARQ_ORDEM, json))
        .catch(() => avisar('⚠️ Não consegui salvar a ordem do dia.'));
    return estado.escrita;
}

const gerarId = () => Math.random().toString(36).slice(2, 8);

// Ordem dentro do dia: abertas antes de concluídas/canceladas, depois a ordem
// manual; quem não está na ordem manual vai depois, por prazo e prioridade.
const finalizada = (t) => (t.concluida || t.cancelada ? 1 : 0);
function ordenar(lista, chaveCelula) {
    const posicoes = new Map((ordemPorDia[chaveCelula] || []).map((id, i) => [id, i]));
    const posicao = (t) => (t.id && posicoes.has(t.id) ? posicoes.get(t.id) : 1e9);
    return lista.sort((a, b) =>
        finalizada(a) - finalizada(b)
        || (b.vencida ? 1 : 0) - (a.vencida ? 1 : 0)
        || posicao(a) - posicao(b)
        || (a.tipo === b.tipo ? 0 : a.tipo === 'due' ? -1 : 1)
        || pesoPrioridade(a.prioridade) - pesoPrioridade(b.prioridade));
}

// Tarefas da célula; o dia útil também recebe as dos dias de folga que o seguem.
// Na visão dia, cada tarefa aparece uma vez só (⏳ e 📅 no mesmo dia viram um item).
function tarefasDoDia(dia) {
    const celula = chaveDe(dia);
    const lista = (porDia[celula] || []).map((t) => ({ ...t, celula }));
    if (!ehFolga(dia)) {
        for (let x = somarDias(dia, 1); ehFolga(x); x = somarDias(x, 1)) {
            for (const t of (porDia[chaveDe(x)] || [])) lista.push({ ...t, celula, fimDeSemana: true });
        }
    }
    if (estado.visao !== 'dia') return ordenar(lista, celula);

    const vistas = new Set();
    return ordenar(lista, celula).filter((t) => !vistas.has(ref(t)) && vistas.add(ref(t)));
}

// Data que está escrita no arquivo (a das vencidas difere da exibida; null = sem ⏳).
const dataNoArquivo = (t) => (t.chaveArquivo !== undefined ? t.chaveArquivo : t.chave);
const temData = (linha, t) => (dataNoArquivo(t) === null
    ? !linha.includes(EMOJI[t.tipo])
    : linha.includes(`${EMOJI[t.tipo]} ${dataNoArquivo(t)}`));
const trocarData = (linha, t, nova) => (dataNoArquivo(t) === null
    ? `${linha.trimEnd()} ${EMOJI[t.tipo]} ${nova}`
    : linha.replace(`${EMOJI[t.tipo]} ${dataNoArquivo(t)}`, `${EMOJI[t.tipo]} ${nova}`));

const chaveItem = (t) => `${ref(t)}:${t.tipo}${t.espelho ? ':hoje' : ''}`;
// Cópia serializável para o drag & drop.
const paraArraste = (t) => JSON.stringify(t);

// --- Seleção múltipla -------------------------------------------------------
const semId = (s) => s.replace(/\s*🆔\s*[\w-]+/gu, '').trim();
const dadosEl = new WeakMap(); // elemento do DOM -> tarefa
let versaoScroll = 0; // sobe a cada rolagem; invalida retângulos medidos

// Índices sobre `porDia`: por chave de item e por linha do arquivo.
let itensPorChave = new Map();
let itensPorLinha = new Map();
function reindexar() {
    itensPorChave = new Map();
    itensPorLinha = new Map();
    for (const lista of Object.values(porDia)) {
        for (const t of lista) {
            itensPorChave.set(chaveItem(t), t);
            if (!itensPorLinha.has(ref(t))) itensPorLinha.set(ref(t), []);
            itensPorLinha.get(ref(t)).push(t);
        }
    }
}
reindexar();

// --- Atualização otimista ---------------------------------------------------
// O Dataview só reexecuta o bloco ~2,5 s depois de gravar o arquivo. Para a tela
// responder na hora, refletimos a mudança no estado local e redesenhamos já; a
// reexecução posterior chega ao mesmo resultado.
const clonarPorDia = () => Object.fromEntries(
    Object.entries(porDia).map(([k, lista]) => [k, lista.map((t) => ({ ...t }))]));

function aplicarLocal(mudados, novosIds) {
    for (const [line, { id }] of Object.entries(novosIds)) {
        for (const t of itensPorLinha.get(Number(line)) || []) { t.id = id; t.bruto = `${t.bruto} 🆔 ${id}`; }
    }
    const linhas = new Set();
    for (const m of mudados) {
        const itens = itensPorLinha.get(m.line) || [];
        for (const t of itens) t.bruto = trocarData(t.bruto, m, m.novaData);
        const orig = itens.find((t) => t.tipo === m.tipo && !t.espelho);
        if (!orig) continue;
        delete orig.vencida;
        delete orig.chaveArquivo;
        const lista = porDia[orig.chave];
        const i = lista ? lista.indexOf(orig) : -1;
        if (i >= 0) lista.splice(i, 1);
        orig.chave = m.novaData;
        (porDia[m.novaData] ??= []).push(orig);
        linhas.add(m.line);
    }
    for (const line of linhas) {
        // A cópia de hoje some; a reexecução do bloco a recria se ainda valer.
        for (const t of itensPorLinha.get(line).filter((x) => x.espelho)) {
            const lista = porDia[t.chave];
            if (lista?.includes(t)) lista.splice(lista.indexOf(t), 1);
        }
        itensPorLinha.set(line, itensPorLinha.get(line).filter((x) => !x.espelho));
        const itens = itensPorLinha.get(line);
        const ag = itens.find((t) => t.tipo === 'scheduled')?.chave;
        const pr = itens.find((t) => t.tipo === 'due')?.chave || null;
        const folga = ag && pr ? diferencaDias(ag, pr) : null;
        for (const t of itens) { t.folga = folga; t.prazo = pr; }
    }
}

// Descarta da seleção o que sumiu, fechou ou foi editado no arquivo.
for (const [k, bruto] of [...estado.selecao]) {
    const t = itensPorChave.get(k);
    if (!t || finalizada(t) || semId(t.bruto) !== bruto) estado.selecao.delete(k);
}

// Itens selecionados (cópias); o arrastado entra com o próprio objeto.
function loteDaSelecao(arrastado) {
    const lote = [];
    for (const k of estado.selecao.keys()) {
        if (k === chaveItem(arrastado)) { lote.push(arrastado); continue; }
        const base = itensPorChave.get(k);
        if (base) lote.push({ ...base });
    }
    return lote;
}

// Dias úteis entre duas chaves de dia útil (negativo se `ate` vem antes de `de`).
function uteisEntre(de, ate) {
    let d = deChave(de);
    const fim = deChave(ate);
    const dir = fim >= d ? 1 : -1;
    let n = 0;
    while ((dir > 0 ? d < fim : d > fim) && Math.abs(n) < 5000) { d = proximoDiaUtil(d, dir); n += dir; }
    return n;
}
// Anda `n` dias úteis a partir de uma chave de dia útil.
function deslocarUteis(chave, n) {
    let d = deChave(chave);
    const dir = n < 0 ? -1 : 1;
    for (let i = 0; i < Math.abs(n); i++) d = proximoDiaUtil(d, dir);
    return chaveDe(d);
}

// --- Edição do arquivo ------------------------------------------------------
// Corpo da linha sem o marcador "- [ ] ", para conferir se a linha ainda é a mesma.
const corpo = (linha) => linha.replace(/^\s*[-*+]\s+\[.\]\s*/, '').trim();
const apiTasks = () => app.plugins.plugins['obsidian-tasks-plugin']?.apiV1;

// Aplica `transformar` na linha, só se ela ainda tem o texto esperado.
async function editarLinha(path, line, bruto, transformar) {
    const arquivo = app.vault.getAbstractFileByPath(path);
    if (!arquivo) { avisar('⚠️ Arquivo da tarefa não encontrado.'); return; }
    let novo = null;
    await app.vault.process(arquivo, (conteudo) => {
        const linhas = conteudo.split('\n');
        if (linhas[line] === undefined || corpo(linhas[line]) !== bruto) return conteudo;
        linhas[line] = transformar(linhas[line]); // pode virar 2 linhas em tarefas recorrentes
        novo = linhas[line];
        return linhas.join('\n');
    });
    if (novo === null) avisar('⚠️ A tarefa mudou de lugar no arquivo. Nada foi alterado; aguarde o calendário atualizar.');
    return novo; // texto novo da linha, ou null se nada mudou
}

// Conclui/reabre pelo plugin Tasks (respeita recorrência e ✅).
async function alternarConclusao(path, line, bruto) {
    if (path === HISTORICO) { avisar('🗄️ Tarefa arquivada: para reabrir, mova-a de volta ao Projetos.'); return; }
    const api = apiTasks();
    if (!api?.executeToggleTaskDoneCommand) { avisar('⚠️ Plugin Tasks indisponível.'); return; }
    const novo = await editarLinha(path, line, bruto, (linha) => api.executeToggleTaskDoneCommand(linha, path));
    // Reflete já na tela (exceto recorrentes, que viram 2 linhas e deslocam as demais).
    const status = novo && !novo.includes('\n') ? novo.match(/^\s*[-*+]\s+\[(.)\]/)?.[1] : null;
    const itens = itensPorLinha.get(line);
    if (status && itens) {
        for (const t of itens) {
            t.concluida = status.toLowerCase() === 'x';
            t.cancelada = status === '-';
            t.bruto = corpo(novo);
            if (finalizada(t)) estado.selecao.delete(chaveItem(t));
        }
        render();
    }
}

// Abre o modal "Edit task" do plugin Tasks e grava o resultado na linha.
async function editarTarefa(path, line, bruto) {
    const api = apiTasks();
    if (!api?.editTaskLineModal) { avisar('⚠️ Plugin Tasks indisponível.'); return; }
    const arquivo = app.vault.getAbstractFileByPath(path);
    const original = arquivo && (await app.vault.read(arquivo)).split('\n')[line];
    if (!original || corpo(original) !== bruto) {
        avisar('⚠️ A tarefa mudou de lugar no arquivo; aguarde o calendário atualizar.');
        return;
    }
    const editada = await api.editTaskLineModal(original);
    if (!editada || editada === original) return; // cancelado ou sem mudança
    await editarLinha(path, line, bruto, () => editada);
}

async function abrirNaOrigem(e, path, line) {
    e.preventDefault();
    const arquivo = app.vault.getAbstractFileByPath(path);
    if (!arquivo) { avisar('⚠️ Arquivo da tarefa não encontrado.'); return; }
    const novaAba = e.ctrlKey || e.metaKey;
    // Se o arquivo já está aberto (mesmo pinado), só rola nele: getLeaf(false)
    // abriria uma nova aba quando a aba alvo está pinada.
    let aberta = null;
    if (!novaAba) {
        app.workspace.iterateAllLeaves((l) => {
            if (!aberta && l.view?.getViewType() === 'markdown' && l.view.file?.path === path) aberta = l;
        });
    }
    if (aberta) {
        await app.workspace.revealLeaf(aberta);
        app.workspace.setActiveLeaf(aberta, { focus: true });
        aberta.setEphemeralState({ line });
        return;
    }
    const leaf = app.workspace.getLeaf(novaAba ? 'tab' : false);
    await leaf.openFile(arquivo, { active: true, eState: { line } });
}

// --- Dar data / criar tarefa (seletor do botão direito) ----------------------
// Item novo no estado local (o Dataview só reexecuta o bloco segundos depois).
function registrarLocal(path, line, bruto, tipo, chave, pai = '') {
    const parent = tarefaPorLinha.get(line)?.parent ?? null;
    registrar({ text: bruto, parent, completed: false, status: ' ', path, line }, tipo, chave, null,
        tipo === 'due' ? chave : null);
    if (pai) for (const t of porDia[chave]) if (t.line === line) t.pai = pai;
    reindexar();
    estado.cursor = { dia: chaveDe(diaUtil(deChave(chave))), item: `${line}:${tipo}` };
    if (!visivel(estado.cursor.dia)) estado.ref = estado.cursor.dia;
    render();
    avisar(`${EMOJI[tipo]} ${chave} · ${limpar(bruto)}`);
}

// Grava ⏳/📅 numa tarefa que não tinha data.
async function definirData(item, tipo, chave) {
    const novo = await editarLinha(item.path, item.line, item.bruto, (l) => `${l.trimEnd()} ${EMOJI[tipo]} ${chave}`);
    if (!novo) return;
    semData.splice(semData.indexOf(item), 1);
    registrarLocal(item.path, item.line, corpo(novo), tipo, chave, item.pai);
}

// Cria a tarefa no fim da seção "Sem Categoria" do Projetos (ou no fim do arquivo).
async function criarTarefa(texto, tipo, chave, comDetalhes) {
    const arquivo = app.vault.getAbstractFileByPath(SOURCE_PAGE);
    if (!arquivo) { avisar('⚠️ Arquivo das tarefas não encontrado.'); return; }
    const linha = `- [ ] ${texto.replace(/\s+/g, ' ').trim()} ${EMOJI[tipo]} ${chave}`;
    let idx = 0;
    await app.vault.process(arquivo, (conteudo) => {
        const linhas = conteudo.split('\n');
        const secao = linhas.findIndex((l) => /^#{1,6}\s.*Sem Categoria/i.test(l));
        if (secao < 0) {
            idx = linhas.length;
            while (idx > 0 && linhas[idx - 1].trim() === '') idx--;
        } else {
            let fim = secao + 1;
            while (fim < linhas.length && !/^(#{1,6}\s|---\s*$)/.test(linhas[fim])) fim++;
            idx = fim;
            while (idx - 1 > secao && linhas[idx - 1].trim() === '') idx--;
        }
        linhas.splice(idx, 0, linha);
        return linhas.join('\n');
    });
    // As linhas de baixo desceram uma posição: corrige o estado local e a seleção.
    const desloca = (l) => (l >= idx ? l + 1 : l);
    for (const lista of Object.values(porDia)) for (const t of lista) t.line = desloca(t.line);
    for (const t of semData) {
        t.line = desloca(t.line);
        if (t.paiLinha !== null) t.paiLinha = desloca(t.paiLinha);
    }
    tarefaPorLinha = new Map([...tarefaPorLinha].map(([l, t]) => [desloca(l), t]));
    estado.selecao = new Map([...estado.selecao].map(([k, v]) => {
        const [l, ...resto] = k.split(':'); // `h<linha>` é do Histórico, que não muda
        return [[/^\d+$/.test(l) ? desloca(Number(l)) : l, ...resto].join(':'), v];
    }));
    registrarLocal(SOURCE_PAGE, idx, corpo(linha), tipo, chave);
    if (comDetalhes) await editarTarefa(SOURCE_PAGE, idx, corpo(linha));
}

const normalizar = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const mesCurto = (d) => nomesMeses[d.getMonth()].slice(0, 3);
const rotuloData = (chave) => {
    const d = deChave(chave);
    const rel = chave === chaveHoje ? 'hoje, ' : chave === chaveDe(somarDias(hoje, 1)) ? 'amanhã, ' : '';
    return `${rel}${nomesDias[d.getDay()].toLowerCase()} ${d.getDate()} ${mesCurto(d)}`;
};

// Seletor: um campo só. Texto digitado vira "Criar" (primeira opção) e também
// filtra as tarefas sem data. Subtarefas ficam num submenu da tarefa pai (→ ou
// mouse por cima abre; ← ou Esc volta). Fica no <body> para sobreviver à
// reexecução do bloco.
function abrirSeletor(chave, pos) {
    window.__calSeletor?.fechar(false);
    let tipo = 'scheduled';
    // Uma coluna por nível: a lista principal e os submenus abertos.
    // { opcoes, ativo, lista (container das linhas), caixa (elemento posicionado) }
    let niveis = [];
    let foco = 0; // nível em que as setas e o Enter agem

    const el = document.body.createDiv({ cls: 'cal-seletor' });
    const cab = el.createDiv({ cls: 'cal-seletor-cab' });
    const rotulo = cab.createSpan({ cls: 'cal-seletor-data' });
    const grupo = cab.createDiv({ cls: 'cal-seletor-tipo' });
    const botoesTipo = {};
    for (const [t, texto] of [['scheduled', '⏳ Agendar'], ['due', '📅 Prazo']]) {
        const b = grupo.createEl('button', { text: texto });
        b.tabIndex = -1;
        b.addEventListener('mousedown', (e) => e.preventDefault()); // mantém o foco no campo
        b.addEventListener('click', () => { tipo = t; desenharTipo(); });
        botoesTipo[t] = b;
    }
    const campo = el.createEl('input', {
        type: 'text', cls: 'cal-seletor-campo',
        attr: { placeholder: 'Nova tarefa, ou buscar nas sem data…', spellcheck: 'false' },
    });
    const lista = el.createDiv({ cls: 'cal-seletor-lista' });
    const rodape = el.createDiv({ cls: 'cal-seletor-rodape' });
    for (const [k, txt] of [['↑↓', 'escolher'], ['→', 'subtarefas'], ['Enter', 'aplicar'], ['⇧Enter', 'criar e editar'], ['Tab', '⏳/📅'], ['Esc', 'fechar']]) {
        const s = rodape.createSpan();
        s.createEl('kbd', { text: k });
        s.appendText(` ${txt}`);
    }

    const filhosDe = (t) => semData.filter((x) => x.paiLinha === t.line);

    function desenharTipo() {
        rotulo.setText(`${EMOJI[tipo]} ${rotuloData(chave)}`);
        for (const [t, b] of Object.entries(botoesTipo)) b.classList.toggle('cal-ativo', t === tipo);
    }

    function marcarAtivo(n, rolar) {
        const nv = niveis[n];
        const ops = nv.lista.querySelectorAll(':scope > .cal-seletor-op');
        ops.forEach((o, i) => {
            o.classList.toggle('cal-ativo', i === nv.ativo);
            // Pai com o submenu aberto fica marcado enquanto se navega nas filhas.
            o.classList.toggle('cal-seletor-aberto', i === nv.ativo && niveis.length > n + 1);
        });
        if (rolar) ops[nv.ativo]?.scrollIntoView({ block: 'nearest' });
    }

    // Fecha os submenus abaixo do nível `n`.
    function fecharAbaixo(n) {
        for (const nv of niveis.splice(n + 1)) nv.caixa.remove();
        foco = Math.min(foco, n);
        marcarAtivo(n, false);
    }

    // Desenha as linhas de um nível a partir do índice `base` das opções dele.
    // `mostrarPai(t)`: o pai não está visível ali, então o nome dele aparece embaixo.
    function desenharLinhas(container, opcoes, n, mostrarPai, base = 0) {
        opcoes.forEach((o, j) => {
            const i = base + j;
            const op = container.createDiv({ cls: 'cal-seletor-op' });
            if (o.criar) {
                op.addClass('cal-seletor-criar');
                op.createSpan({ text: '➕ Criar ' });
                op.createEl('strong', { text: o.criar });
            } else {
                const txt = op.createDiv({ cls: 'cal-seletor-texto' });
                txt.createDiv({ text: `${o.prioridade ? o.prioridade + ' ' : ''}${o.texto}` });
                if (mostrarPai(o) && o.pai) txt.createDiv({ cls: 'cal-seletor-pai', text: o.pai });
                const qtd = filhosDe(o).length;
                if (qtd) {
                    op.addClass('cal-seletor-tem-filhos');
                    op.createSpan({ cls: 'cal-seletor-filhos', text: `${qtd} subtarefa${qtd > 1 ? 's' : ''} ›` });
                }
            }
            op.addEventListener('mousemove', () => {
                const nv = niveis[n];
                if (!nv || (nv.ativo === i && foco === n)) return;
                nv.ativo = i;
                foco = n;
                if (niveis[n + 1]?.pai !== o) {
                    fecharAbaixo(n);
                    if (!o.criar && filhosDe(o).length) abrirSub(n, false);
                }
                marcarAtivo(n, false);
            });
            op.addEventListener('mousedown', (e) => e.preventDefault());
            op.addEventListener('click', (e) => { niveis[n].ativo = i; foco = n; aplicar(e.shiftKey); });
        });
    }

    // Abre ao lado da opção ativa do nível `n` o submenu com as filhas dela.
    function abrirSub(n, peloTeclado) {
        const nv = niveis[n];
        const pai = nv.opcoes[nv.ativo];
        const filhos = pai && !pai.criar ? filhosDe(pai) : [];
        if (!filhos.length) return false;
        fecharAbaixo(n);
        const caixa = document.body.createDiv({ cls: 'cal-seletor-sub' });
        caixa.createDiv({ cls: 'cal-seletor-secao', text: `${pai.texto} · ${filhos.length}` });
        const sub = caixa.createDiv({ cls: 'cal-seletor-lista' });
        niveis.push({ opcoes: filhos, ativo: peloTeclado ? 0 : -1, lista: sub, caixa, pai });
        desenharLinhas(sub, filhos, n + 1, () => false);
        // À direita da coluna atual (ou à esquerda, se não couber), alinhado à linha do pai.
        const linha = nv.lista.querySelectorAll(':scope > .cal-seletor-op')[nv.ativo].getBoundingClientRect();
        const col = (n === 0 ? el : nv.caixa).getBoundingClientRect();
        const w = caixa.offsetWidth, h = caixa.offsetHeight, m = 8;
        const x = col.right + w + m <= innerWidth ? col.right - 2 : Math.max(m, col.left - w + 2);
        caixa.style.left = `${x}px`;
        caixa.style.top = `${Math.max(m, Math.min(linha.top - 30, innerHeight - h - m))}px`;
        if (peloTeclado) foco = n + 1;
        marcarAtivo(n, false);
        marcarAtivo(n + 1, true);
        return true;
    }

    function filtrar() {
        for (const nv of niveis.slice(1)) nv.caixa.remove();
        const q = campo.value.trim();
        const termos = normalizar(q).split(/\s+/).filter(Boolean);
        const naLista = new Set(semData.map((t) => t.line));
        let mostradas;
        if (!termos.length) {
            // Só as de topo (o pai tem data ou não existe); as filhas ficam no submenu.
            mostradas = semData.filter((t) => !naLista.has(t.paiLinha));
        } else {
            const achadas = semData.filter((t) => termos.every((w) => normalizar(`${t.texto} ${t.pai}`).includes(w)));
            const linhas = new Set(achadas.map((t) => t.line));
            // Filha cujo pai também casou é alcançada pelo submenu dele.
            mostradas = achadas.filter((t) => !linhas.has(t.paiLinha));
        }
        const visiveis = new Set(mostradas.map((t) => t.line));
        const opcoes = [...(q ? [{ criar: q }] : []), ...mostradas];
        niveis = [{ opcoes, ativo: 0, lista, caixa: el }];
        foco = 0;
        lista.empty();
        if (q) desenharLinhas(lista, opcoes.slice(0, 1), 0, () => false);
        if (mostradas.length) {
            lista.createDiv({ cls: 'cal-seletor-secao', text: `Sem data · ${semData.length}` });
            desenharLinhas(lista, mostradas, 0, (t) => !visiveis.has(t.paiLinha), q ? 1 : 0);
        } else {
            lista.createDiv({ cls: 'cal-seletor-vazio', text: q ? 'Nenhuma tarefa sem data com esse texto' : 'Nenhuma tarefa sem data' });
        }
        marcarAtivo(0, true);
    }

    function aplicar(comDetalhes) {
        const nv = niveis[foco];
        const o = nv?.opcoes[nv.ativo];
        if (!o) return;
        fechar();
        if (o.criar) criarTarefa(o.criar, tipo, chave, comDetalhes);
        else definirData(o, tipo, chave);
    }

    function fechar(devolverFoco = true) {
        document.removeEventListener('mousedown', foraDele, true);
        for (const nv of niveis.slice(1)) nv.caixa.remove();
        el.remove();
        if (window.__calSeletor === api) window.__calSeletor = null;
        if (devolverFoco) window.__calAtual?.focar();
    }
    const foraDele = (e) => { if (!e.target.closest?.('.cal-seletor, .cal-seletor-sub')) fechar(false); };
    const api = { fechar };
    window.__calSeletor = api;

    campo.addEventListener('input', filtrar);
    campo.addEventListener('keydown', (e) => {
        const nv = niveis[foco];
        const n = nv.opcoes.length;
        const noFim = campo.selectionStart === campo.value.length;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (n) {
                const passo = e.key === 'ArrowDown' ? 1 : -1;
                nv.ativo = nv.ativo < 0 ? (passo > 0 ? 0 : n - 1) : (nv.ativo + passo + n) % n;
                fecharAbaixo(foco);
                marcarAtivo(foco, true);
            }
        } else if (e.key === 'ArrowRight' && (foco > 0 || noFim)) {
            if (!abrirSub(foco, true)) return;
        } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && foco > 0) {
            foco--;
            fecharAbaixo(foco);
        } else if (e.key === 'Enter') aplicar(e.shiftKey);
        else if (e.key === 'Tab') { tipo = tipo === 'scheduled' ? 'due' : 'scheduled'; desenharTipo(); }
        else if (e.key === 'Escape') fechar();
        else return;
        e.preventDefault();
        e.stopPropagation();
    });
    document.addEventListener('mousedown', foraDele, true);

    desenharTipo();
    filtrar();
    // Posiciona no ponto pedido sem sair da janela.
    const w = el.offsetWidth, h = el.offsetHeight, m = 8;
    el.style.left = `${Math.max(m, Math.min(pos.x, innerWidth - w - m))}px`;
    el.style.top = `${pos.y + h + m > innerHeight ? Math.max(m, pos.y - h) : pos.y}px`;
    campo.focus();
}

// Solta `arrastado` na célula `destino`. Se ele faz parte da seleção, todo o lote
// vai junto, mantendo o deslocamento relativo em dias úteis: o arrastado vai para
// `destino` e os demais andam o mesmo número de dias úteis.
// `posicionar(excluir)` devolve as chaves das tarefas abertas da célula (sem as
// excluídas) e o índice em que o bloco solto entra.
async function soltar(arrastado, destino, dia, posicionar) {
    const lote = estado.selecao.has(chaveItem(arrastado)) ? loteDaSelecao(arrastado) : [arrastado];
    const n = uteisEntre(arrastado.celula, destino);
    for (const t of lote) {
        const ehAncora = t === arrastado;
        t.origem = ehAncora ? t.celula : chaveDe(diaUtil(deChave(t.chave)));
        t.muda = ehAncora ? t.celula !== destino : n !== 0;
        t.novaData = ehAncora ? destino : (t.muda ? deslocarUteis(t.origem, n) : t.chave);
        t.celulaFinal = t.muda ? chaveDe(diaUtil(deChave(t.novaData))) : t.origem;
    }
    const mudados = lote.filter((t) => t.muda);

    const prazos = mudados.filter((t) => t.tipo === 'due');
    if (prazos.length && !confirm(prazos.length === 1
        ? `📅 é prazo fixo.\nMover "${prazos[0].texto}" de ${prazos[0].chave} para ${prazos[0].novaData}?`
        : `📅 ${prazos.length} prazos fixos serão movidos junto com a seleção.\nContinuar?`)) return false;

    // Bloco que entra na célula de destino, na ordem em que aparece na tela.
    const ordemDom = new Map([...raiz.querySelectorAll('[data-item]')].map((el, i) => [el.dataset.item, i]));
    const posDom = (t) => ordemDom.get(chaveItem(t)) ?? 1e9;
    const bloco = lote.filter((t) => t.celulaFinal === destino).sort((a, b) => posDom(a) - posDom(b));
    const { chaves, indice } = posicionar(new Set(lote.map(chaveItem)));
    const chavesNaOrdem = [...chaves];
    chavesNaOrdem.splice(indice, 0, ...bloco.map(chaveItem));

    const porChave = new Map(tarefasDoDia(dia).map((t) => [chaveItem(t), t]));
    for (const t of lote) porChave.set(chaveItem(t), t);
    const itens = chavesNaOrdem.map((k) => porChave.get(k)).filter(Boolean);

    // Garante um 🆔 por linha (scheduled e due da mesma linha compartilham).
    const novosIds = {}; // line -> { id, item }
    for (const t of itens) {
        if (t.id) continue;
        novosIds[t.line] ??= { id: gerarId(), item: t };
        t.id = novosIds[t.line].id;
    }

    // Salva a ordem antes de editar o Projetos: a edição re-renderiza o bloco.
    ordemPorDia[destino] = [...new Set(itens.map((t) => t.id))];
    for (const t of mudados) {
        if (t.id && ordemPorDia[t.origem]) ordemPorDia[t.origem] = ordemPorDia[t.origem].filter((id) => id !== t.id);
    }
    const salvando = salvarOrdem(); // em paralelo com a edição do Projetos (a ordem já está em cache)

    // Datas mudaram: a seleção antiga não vale mais.
    if (mudados.length) estado.selecao.clear();

    const precisaEditar = mudados.length > 0 || Object.keys(novosIds).length > 0;
    if (!precisaEditar) { render(); await salvando; return; }

    const arquivo = app.vault.getAbstractFileByPath(SOURCE_PAGE);
    if (!arquivo) { avisar('⚠️ Arquivo das tarefas não encontrado.'); return; }

    // Atualização otimista: redesenha agora; desfaz se a edição for recusada.
    const copia = clonarPorDia();
    aplicarLocal(mudados, novosIds);
    render();

    let ok = true;
    const editando = app.vault.process(arquivo, (conteudo) => {
        const linhas = conteudo.split('\n');
        // Só edita se cada linha ainda contém a data esperada (evita editar a linha errada).
        const confere = (t) => linhas[t.line] !== undefined && temData(linhas[t.line], t);
        for (const { item } of Object.values(novosIds)) if (!confere(item)) ok = false;
        for (const t of mudados) if (!confere(t)) ok = false;
        if (!ok) return conteudo;

        for (const [line, { id }] of Object.entries(novosIds)) {
            linhas[line] = `${linhas[line].trimEnd()} 🆔 ${id}`;
        }
        // Reordenar dentro do dia útil não muda a data de tarefas dos dias de folga,
        // nem reordenar as cópias de hoje.
        for (const t of mudados) linhas[t.line] = trocarData(linhas[t.line], t, t.novaData);
        return linhas.join('\n');
    });
    await Promise.all([salvando, editando]);

    if (!ok) {
        porDia = copia;
        reindexar();
        render();
        avisar('⚠️ A tarefa mudou de lugar no arquivo. Nada foi alterado; aguarde o calendário atualizar.');
    } else if (mudados.length === 1) avisar(`${EMOJI[mudados[0].tipo]} ${mudados[0].chave} → ${mudados[0].novaData}`);
    else if (mudados.length > 1) avisar(`${mudados.length} tarefas movidas`);
}

// --- Renderização -----------------------------------------------------------
const raiz = createDiv({ cls: 'cal-raiz' }); // solta; entra no container logo antes do primeiro render()
// Focável: com o foco aqui, valem os atalhos de teclado. `estado.focado` lembra o
// foco entre reexecuções do bloco (cada mudança no vault recria o calendário).
raiz.tabIndex = 0;
const focarRaiz = () => { if (raiz.isConnected && !window.__calSeletor) raiz.focus({ preventScroll: true }); };
window.__calAtual = { focar: focarRaiz };
const atualizarModo = () => raiz.classList.toggle('cal-teclado', !!estado.teclado);
atualizarModo();
raiz.addEventListener('focusin', () => { estado.focado = true; raiz.addClass('cal-com-foco'); });
raiz.addEventListener('focusout', (e) => {
    if (raiz.contains(e.relatedTarget)) return;
    raiz.removeClass('cal-com-foco');
    if (e.relatedTarget) estado.focado = false; // foi para outro lugar (não só saiu da janela)
});
let infoSel = null; // contador e botão "Limpar" do cabeçalho (criados em render)
let btnLimpar = null;

// Atualiza só o destaque e o contador da seleção, sem redesenhar o calendário.
function atualizarSelecao() {
    marcar();
    if (!infoSel) return;
    const n = estado.selecao.size;
    infoSel.setText(`${n} selecionada(s)`);
    infoSel.hidden = btnLimpar.hidden = n === 0;
}

function botao(pai, texto, aoClicar, ativo = false) {
    const b = pai.createEl('button', { text: texto });
    if (ativo) b.addClass('cal-ativo');
    b.tabIndex = -1; // o teclado usa os atalhos; Tab entra direto no calendário
    // O render recria o botão: devolve o foco ao calendário para os atalhos seguirem valendo.
    b.onclick = (e) => { aoClicar(e); focarRaiz(); };
    return b;
}

// O cursor anda junto com o período (mesmo dia do mês, da semana ou próximo dia útil).
function navegar(direcao) {
    const ref = deChave(estado.ref);
    const c = deChave(estado.cursor.dia);
    if (estado.visao === 'mes') {
        estado.ref = chaveDe(new Date(ref.getFullYear(), ref.getMonth() + direcao, 1));
        const ultimo = new Date(c.getFullYear(), c.getMonth() + direcao + 1, 0);
        let d = new Date(ultimo.getFullYear(), ultimo.getMonth(), Math.min(c.getDate(), ultimo.getDate()));
        d = diaUtil(d);
        if (d.getMonth() !== ultimo.getMonth()) d = proximoDiaUtil(d, 1);
        estado.cursor = { dia: chaveDe(d), item: null };
    } else if (estado.visao === 'semana') {
        estado.ref = chaveDe(somarDias(inicioSemana(ref), 7 * direcao));
        estado.cursor = { dia: chaveDe(somarDias(c, 7 * direcao)), item: null };
    } else {
        estado.ref = chaveDe(proximoDiaUtil(diaUtil(ref), direcao));
        estado.cursor = { dia: estado.ref, item: null };
    }
    render();
}

// Segurar uma tarefa sobre ◀/▶ durante o arraste troca de mês/semana/dia (a cada 600 ms).
let timerNavegacao = null;
function alvoNavegacao(btn, direcao) {
    btn.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        btn.addClass('cal-drop-alvo');
        if (timerNavegacao) return;
        timerNavegacao = setTimeout(() => { timerNavegacao = null; navegar(direcao); }, 600);
    });
    const cancelar = () => {
        btn.removeClass('cal-drop-alvo');
        clearTimeout(timerNavegacao);
        timerNavegacao = null;
    };
    btn.addEventListener('dragleave', cancelar);
    btn.addEventListener('drop', (e) => { e.preventDefault(); cancelar(); });
}

function titulo(ref, dias) {
    const mesCurto = (d) => nomesMeses[d.getMonth()].slice(0, 3);
    if (estado.visao === 'mes') return `${nomesMeses[ref.getMonth()]} ${ref.getFullYear()}`;
    if (estado.visao === 'dia') {
        const d = dias[0];
        return `${nomesDias[d.getDay()]}, ${d.getDate()} ${mesCurto(d)} ${d.getFullYear()}`;
    }
    const ini = dias[0], fim = dias[dias.length - 1];
    return ini.getMonth() === fim.getMonth()
        ? `${ini.getDate()} – ${fim.getDate()} ${mesCurto(fim)} ${fim.getFullYear()}`
        : `${ini.getDate()} ${mesCurto(ini)} – ${fim.getDate()} ${mesCurto(fim)} ${fim.getFullYear()}`;
}

function diasVisiveis(ref) {
    if (estado.visao === 'dia') return [diaUtil(ref)];
    if (estado.visao === 'semana') {
        const ini = inicioSemana(ref);
        return Array.from({ length: 7 }, (_, i) => somarDias(ini, i)).filter((d) => !ehFolga(d));
    }
    // Mês: semanas completas (só dias úteis), incluindo dias do mês anterior/seguinte.
    const primeiro = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const ultimo = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    const dias = [];
    const fim = somarDias(inicioSemana(ultimo), 6);
    for (let d = inicioSemana(primeiro); d <= fim; d = somarDias(d, 1)) {
        if (!ehFolga(d)) dias.push(d);
    }
    return dias;
}

// Liga os eventos comuns a chips e itens da visão dia.
function ligarEventos(el, t) {
    el.addEventListener('dblclick', (e) => abrirNaOrigem(e, t.path, t.line));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); editarTarefa(t.path, t.line, t.bruto); });

    el.dataset.nav = chaveItem(t); // alvo do cursor do teclado (inclui as fechadas)
    // Tarefas fechadas não são arrastáveis nem selecionáveis.
    if (finalizada(t)) return;
    el.dataset.item = chaveItem(t);
    dadosEl.set(el, t);
    el.draggable = true;
    // Shift/Ctrl+clique alterna a tarefa na seleção.
    el.addEventListener('click', (e) => {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        e.stopPropagation();
        const k = chaveItem(t);
        if (estado.selecao.has(k)) estado.selecao.delete(k);
        else estado.selecao.set(k, semId(t.bruto));
        atualizarSelecao();
    });
    el.addEventListener('dragstart', (e) => {
        if (e.altKey) { e.preventDefault(); return; } // Alt é a caixa de seleção
        e.dataTransfer.setData(DRAG_TYPE, paraArraste(t));
        e.dataTransfer.effectAllowed = 'move';
        const marcados = estado.selecao.has(chaveItem(t)) ? raiz.querySelectorAll('.cal-selecionado') : [el];
        marcados.forEach((m) => m.addClass('cal-arrastando'));
    });
    el.addEventListener('dragend', () => {
        raiz.querySelectorAll('.cal-arrastando').forEach((m) => m.removeClass('cal-arrastando'));
        // Arraste cancelado (Esc / fora da página) não dispara dragleave: limpa marcas e medidas.
        raiz.querySelectorAll('.cal-drop-alvo, .cal-drop-antes, .cal-drop-depois')
            .forEach((m) => m.classList.remove('cal-drop-alvo', 'cal-drop-antes', 'cal-drop-depois'));
        versaoScroll++;
    });
}

function renderChip(celula, t) {
    const chip = celula.createDiv({ cls: `cal-task cal-task-${t.tipo}` });
    if (t.concluida) chip.addClass('cal-task-done');
    if (t.cancelada) chip.addClass('cal-task-cancel');

    const atrasada = t.folga !== null && t.folga < 0;
    if (atrasada && !finalizada(t)) chip.addClass('cal-task-atrasada');
    // Agendada no próprio dia do prazo: mesma cor do prazo.
    // A cópia em hoje de ⏳ passado sem 📅 também.
    if (t.folga === 0 || t.espelho) chip.addClass('cal-task-no-prazo');

    const texto = `${t.prioridade ? t.prioridade + ' ' : ''}${t.texto}`;
    chip.createSpan({ cls: 'cal-task-texto', text: texto });
    if (t.folga !== null) {
        chip.createSpan({
            cls: 'cal-task-folga',
            text: t.folga > 0 ? `+${t.folga}` : String(t.folga),
        });
    }
    if (estado.visao === 'semana' && t.pai) chip.createSpan({ cls: 'cal-task-pai', text: t.pai });

    const detalhes = [
        t.pai ? `↳ ${t.pai}` : null,
        t.vencida ? `📅 vencido; ⏳ no arquivo: ${t.chaveArquivo ?? 'nenhum'}`
            : t.espelho ? `⏳ ${t.chaveArquivo} (atrasada)${t.prazo ? `\n📅 ${t.prazo}` : ''}`
            : `${EMOJI[t.tipo]} ${t.chave}${t.fimDeSemana ? ' (dia de folga)' : ''}`,
        t.folga !== null ? `Folga até o prazo: ${t.folga} dia(s)` : null,
        '(duplo clique abre na origem; Ctrl+duplo clique em nova aba; botão direito edita)',
    ].filter(Boolean).join('\n');
    chip.setAttr('title', `${texto}\n${detalhes}`);

    ligarEventos(chip, t);
}

// Árvore de subtarefas (como o "show tree" do Tasks): subtarefas com checkbox,
// bullets de contexto como texto. Não são arrastáveis; a ordem é a do arquivo.
function renderFilhos(pai, filhos) {
    if (!filhos || !filhos.length) return;
    const ul = pai.createEl('ul', { cls: 'dia-filhos' });
    for (const f of filhos) {
        const li = ul.createEl('li', { cls: 'dia-filho' });
        const bruto = f.text.split('\n')[0].trim();
        if (f.task) {
            const fechada = f.completed || f.status === 'x' || f.status === '-';
            const check = li.createEl('input', { type: 'checkbox', cls: 'task-list-item-checkbox' });
            check.tabIndex = -1;
            check.checked = fechada;
            check.setAttr('aria-label', `Concluir: ${limpar(f.text)}`);
            check.addEventListener('click', (e) => { e.stopPropagation(); alternarConclusao(f.path, f.line, bruto); });
            if (fechada) li.addClass('dia-filho-fechado');
        } else {
            li.addClass('dia-filho-contexto');
        }
        li.createSpan({ text: limpar(f.text) });
        li.addEventListener('dblclick', (e) => { e.stopPropagation(); abrirNaOrigem(e, f.path, f.line); });
        li.addEventListener('contextmenu', (e) => {
            e.stopPropagation();
            if (f.task) { e.preventDefault(); editarTarefa(f.path, f.line, bruto); }
        });
        renderFilhos(li, f.children);
    }
}

// Item da visão dia: checkbox, texto, tarefa pai/datas e árvore de subtarefas.
function renderItemDia(lista, t) {
    const li = lista.createDiv({ cls: 'dia-item' });
    if (finalizada(t)) li.addClass('dia-item-fechado');

    const check = li.createEl('input', { type: 'checkbox', cls: 'task-list-item-checkbox' });
    check.tabIndex = -1;
    check.checked = !!finalizada(t);
    check.setAttr('aria-label', `Concluir: ${t.texto}`);
    check.addEventListener('click', (e) => { e.stopPropagation(); alternarConclusao(t.path, t.line, t.bruto); });

    const conteudo = li.createDiv({ cls: 'dia-conteudo' });
    conteudo.createSpan({ cls: 'dia-texto', text: `${t.prioridade ? t.prioridade + ' ' : ''}${t.texto}` });

    const meta = [];
    if (t.pai) meta.push(t.pai);
    if (t.vencida || t.espelho) meta.push(t.chaveArquivo ? `⏳ ${t.chaveArquivo}` : 'sem ⏳');
    else if (t.fimDeSemana) meta.push(`⏳ ${t.chave}`);
    if (t.prazo) meta.push(t.prazo === t.celula ? '📅 no dia' : `📅 ${t.prazo}`);
    if (meta.length) conteudo.createDiv({ cls: 'dia-meta', text: meta.join(' · ') });
    renderFilhos(conteudo, tarefaPorLinha.get(ref(t))?.children);

    li.setAttr('title', 'Arraste para reordenar · duplo clique abre na origem · botão direito edita');
    ligarEventos(li, t);
}

// Botão direito no espaço vazio do dia (fora de uma tarefa) abre o seletor.
function ligarSeletor(container, chave) {
    container.dataset.dia = chave;
    container.addEventListener('contextmenu', (e) => {
        if (e.target.closest('[data-nav], .cal-task, .dia-item')) return;
        e.preventDefault();
        estado.cursor = { dia: chave, item: null };
        marcarCursor(false);
        abrirSeletor(chave, { x: e.clientX, y: e.clientY });
    });
}

// Torna o container um alvo de drop: a posição vertical do cursor define onde a tarefa entra.
function tornarAlvo(container, chave, dia) {
    const abertos = () => [...container.querySelectorAll(':scope > [data-item]:not(.cal-arrastando)')];
    // Posições medidas uma vez por passagem do cursor (o layout não muda durante
    // o arraste); recalculadas se houve rolagem.
    let medidas = null, versao = -1;
    const itens = () => {
        if (!medidas || versao !== versaoScroll) {
            medidas = abertos().map((el) => { const r = el.getBoundingClientRect(); return { el, meio: r.top + r.height / 2 }; });
            versao = versaoScroll;
        }
        return medidas;
    };
    const indiceDrop = (lista, y) => {
        const i = lista.findIndex((c) => y < c.meio);
        return i < 0 ? lista.length : i;
    };
    // Só uma marca de posição por vez; só mexe no DOM quando ela muda.
    let marca = null;
    const limparMarcas = () => { if (marca) { marca.el.classList.remove(marca.cls); marca = null; } };
    const marcarDrop = (el, cls) => {
        if (marca && marca.el === el && marca.cls === cls && el.classList.contains(cls)) return;
        limparMarcas();
        if (el) { el.classList.add(cls); marca = { el, cls }; }
    };
    const sair = () => {
        container.classList.remove('cal-drop-alvo');
        limparMarcas();
        medidas = null;
    };

    container.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        container.classList.add('cal-drop-alvo');
        const lista = itens();
        const i = indiceDrop(lista, e.clientY);
        if (i < lista.length) marcarDrop(lista[i].el, 'cal-drop-antes');
        else if (lista.length) marcarDrop(lista[lista.length - 1].el, 'cal-drop-depois');
        else marcarDrop(null);
    });
    container.addEventListener('dragleave', (e) => {
        if (container.contains(e.relatedTarget)) return;
        sair();
    });
    const posicionar = (lista, y, excluir) => {
        const restantes = lista.filter((c) => !excluir.has(c.el.dataset.item));
        return { chaves: restantes.map((c) => c.el.dataset.item), indice: indiceDrop(restantes, y) };
    };
    container.addEventListener('drop', async (e) => {
        const lista = itens();
        sair();
        const dados = e.dataTransfer.getData(DRAG_TYPE);
        if (!dados) return;
        e.preventDefault();
        const arrastado = JSON.parse(dados);
        const y = e.clientY;
        await soltar(arrastado, chave, dia, (excluir) => posicionar(lista, y, excluir));
    });
}

function renderCelula(grid, dia, mesRef) {
    const celula = grid.createDiv({ cls: 'cal-cel' });
    if (estado.visao === 'mes' && dia.getMonth() !== mesRef) celula.addClass('cal-cel-fora');

    const chave = chaveDe(dia);
    if (chave === chaveHoje) celula.addClass('cal-cel-hoje');

    const rotuloDia = estado.visao === 'semana'
        ? `${siglasDias[dia.getDay()]} ${dia.getDate()}`
        : String(dia.getDate());
    const num = celula.createDiv({ cls: 'cal-num', text: rotuloDia });
    // Clique no número do dia abre a visão dia.
    num.addEventListener('click', () => { estado.visao = 'dia'; estado.ref = chave; estado.cursor = { dia: chave, item: null }; render(); });

    for (const t of tarefasDoDia(dia)) renderChip(celula, t);
    tornarAlvo(celula, chave, dia);
    ligarSeletor(celula, chave);
}

function renderDia(dia) {
    const chave = chaveDe(dia);
    const lista = raiz.createDiv({ cls: 'dia-lista' });
    if (chave === chaveHoje) lista.addClass('dia-lista-hoje');

    const tarefas = tarefasDoDia(dia);
    if (!tarefas.length) lista.createDiv({ cls: 'dia-vazio', text: 'Nada para este dia 🎉' });
    for (const t of tarefas) renderItemDia(lista, t);
    tornarAlvo(lista, chave, dia);
    ligarSeletor(lista, chave);
}

function render() {
    raiz.empty();
    const ref = deChave(estado.ref);
    const dias = diasVisiveis(ref);

    // Cursor fora do período visível: hoje, se aparece; senão o primeiro dia útil do período.
    if (!dias.some((d) => chaveDe(d) === estado.cursor.dia)) {
        const alvo = dias.find((d) => chaveDe(d) === chaveHoje)
            ?? dias.find((d) => estado.visao !== 'mes' || d.getMonth() === ref.getMonth()) ?? dias[0];
        estado.cursor = { dia: chaveDe(alvo), item: null };
    }

    // Barra superior.
    const header = raiz.createDiv({ cls: 'cal-header' });
    alvoNavegacao(botao(header, '◀', () => navegar(-1)), -1);
    header.createEl('span', { text: titulo(ref, dias), cls: 'cal-titulo' });
    alvoNavegacao(botao(header, '▶', () => navegar(1)), 1);
    botao(header, 'Hoje', () => irParaHoje());
    infoSel = header.createSpan({ cls: 'cal-sel-info' });
    btnLimpar = botao(header, '✕ Limpar', () => { estado.selecao.clear(); atualizarSelecao(); });

    const grupoVisao = header.createDiv({ cls: 'cal-toggle' });
    for (const [visao, rotulo] of [['mes', 'Mês'], ['semana', 'Semana'], ['dia', 'Dia']]) {
        botao(grupoVisao, rotulo, () => { estado.visao = visao; render(); }, estado.visao === visao);
    }

    if (estado.visao === 'dia') renderDia(dias[0]);
    else {
        // Grade.
        const grid = raiz.createDiv({ cls: 'cal-grid' });
        grid.style.gridTemplateColumns = `repeat(${colunas.length}, minmax(0, 1fr))`;
        if (estado.visao === 'semana') grid.addClass('cal-grid-semana');
        else for (const i of colunas) grid.createDiv({ cls: 'cal-dow', text: siglasDias[i] });
        for (const dia of dias) renderCelula(grid, dia, ref.getMonth());
    }

    // Legenda dos atalhos (realçada com o calendário em foco).
    const legenda = raiz.createDiv({ cls: 'cal-atalhos' });
    legenda.setAttr('title', 'Clique no calendário ou use Tab para ativar os atalhos');
    for (const [k, txt] of ATALHOS) {
        const s = legenda.createSpan();
        s.createEl('kbd', { text: k });
        s.appendText(` ${txt}`);
    }

    atualizarSelecao();
    marcarCursor(false);
}

// Destaca as tarefas do conjunto de chaves (por padrão, a seleção atual).
function marcar(conjunto = estado.selecao) {
    raiz.querySelectorAll('[data-item]').forEach((el) => {
        el.classList.toggle('cal-selecionado', conjunto.has(el.dataset.item));
    });
}

// Caixa de seleção: arrastar no fundo (ou Alt+arrastar sobre uma tarefa).
// Shift/Ctrl soma à seleção atual; sem modificador, substitui.
raiz.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, .cal-header, .cal-num, .dia-filhos')) return;
    if (!e.altKey && e.target.closest('.cal-task, .dia-item')) return;
    e.preventDefault();
    iniciarCaixa(e);
});

function iniciarCaixa(ini) {
    const aditivo = ini.shiftKey || ini.ctrlKey || ini.metaKey;
    const base = aditivo ? new Set(estado.selecao.keys()) : new Set();
    let caixa = null;
    let tocados = new Map(); // chaveItem -> tarefa
    let ultimo = null;       // último mousemove
    let quadro = 0;          // requestAnimationFrame pendente
    let alvos = null, versao = -1; // retângulos medidos uma vez (e de novo se rolar)
    let destacados = new Set(estado.selecao.keys()); // o que o DOM mostra agora

    const medir = () => {
        if (alvos && versao === versaoScroll) return;
        alvos = [...raiz.querySelectorAll('[data-item]')]
            .map((el) => ({ el, k: el.dataset.item, b: el.getBoundingClientRect() }));
        versao = versaoScroll;
    };
    const atualizar = () => {
        quadro = 0;
        if (!ultimo) return;
        if (!caixa) {
            if (Math.hypot(ultimo.clientX - ini.clientX, ultimo.clientY - ini.clientY) < 4) return;
            caixa = document.body.createDiv({ cls: 'cal-caixa' });
        }
        const esq = Math.min(ini.clientX, ultimo.clientX), dir = Math.max(ini.clientX, ultimo.clientX);
        const topo = Math.min(ini.clientY, ultimo.clientY), baixo = Math.max(ini.clientY, ultimo.clientY);
        Object.assign(caixa.style, {
            left: `${esq}px`, top: `${topo}px`, width: `${dir - esq}px`, height: `${baixo - topo}px`,
        });
        medir();
        tocados = new Map();
        const novos = new Set(base);
        for (const { el, k, b } of alvos) {
            if (b.left < dir && b.right > esq && b.top < baixo && b.bottom > topo) {
                tocados.set(k, dadosEl.get(el));
                novos.add(k);
            }
        }
        // Só mexe nos elementos cujo destaque mudou.
        for (const { el, k } of alvos) {
            const quer = novos.has(k);
            if (quer !== destacados.has(k)) el.classList.toggle('cal-selecionado', quer);
        }
        destacados = novos;
    };
    const mover = (e) => {
        ultimo = e;
        if (!quadro) quadro = requestAnimationFrame(atualizar);
    };
    const fim = () => {
        document.removeEventListener('mousemove', mover, true);
        document.removeEventListener('mouseup', fim, true);
        if (quadro) { cancelAnimationFrame(quadro); atualizar(); }
        caixa?.remove();
        if (!aditivo) estado.selecao.clear();
        for (const [k, t] of tocados) if (t) estado.selecao.set(k, semId(t.bruto));
        atualizarSelecao();
    };
    document.addEventListener('mousemove', mover, true);
    document.addEventListener('mouseup', fim, true);
}

// --- Teclado ----------------------------------------------------------------
const ATALHOS = [
    ['←→↑↓', 'navegar'], ['PgUp PgDn', 'período'], ['T', 'hoje'], ['M S D', 'visão'],
    ['N', 'nova / dar data'], ['Enter', 'abrir'], ['E', 'editar'], ['X', 'concluir'],
    ['Espaço', 'selecionar'], ['Alt+←→', 'mover de dia'], ['Alt+↑↓', 'reordenar'], ['Esc', 'limpar'],
];

function irParaHoje() {
    estado.ref = chaveHoje;
    estado.cursor = { dia: chaveDe(diaUtil(new Date(hoje))), item: null };
    render();
}

// Realça o dia ou a tarefa do cursor (o anel só aparece em `.cal-teclado`).
function marcarCursor(rolar) {
    raiz.querySelectorAll('.cal-foco, .cal-cel-foco').forEach((el) => el.classList.remove('cal-foco', 'cal-cel-foco'));
    const c = estado.cursor;
    const cel = raiz.querySelector(`[data-dia="${c.dia}"]`);
    if (!cel) return;
    const alvo = c.item ? cel.querySelector(`[data-nav="${CSS.escape(c.item)}"]`) : null;
    if (!alvo) c.item = null;
    const el = alvo || cel;
    el.classList.add(alvo ? 'cal-foco' : 'cal-cel-foco');
    if (rolar) el.scrollIntoView({ block: 'nearest' });
}

const visivel = (chave) => diasVisiveis(deChave(estado.ref)).some((d) => chaveDe(d) === chave);
// Leva o cursor a `cursor`, trocando de período se o dia não está na tela.
function irPara(cursor) {
    estado.cursor = cursor;
    if (visivel(cursor.dia)) { marcarCursor(true); return; }
    estado.ref = cursor.dia;
    render();
    marcarCursor(true);
}

const chavesDoDia = (chave) => tarefasDoDia(deChave(chave)).map(chaveItem);
const tarefaDoCursor = () => (estado.cursor.item
    ? tarefasDoDia(deChave(estado.cursor.dia)).find((t) => chaveItem(t) === estado.cursor.item) : null);

// ←/→: dia útil vizinho, mantendo a linha (ou o cabeçalho) quando possível.
function moverHorizontal(dir) {
    const { dia, item } = estado.cursor;
    const i = item ? chavesDoDia(dia).indexOf(item) : -1;
    const novo = chaveDe(proximoDiaUtil(deChave(dia), dir));
    const lista = chavesDoDia(novo);
    irPara({ dia: novo, item: i < 0 || !lista.length ? null : lista[Math.min(i, lista.length - 1)] });
}

// ↑/↓: cabeçalho do dia e tarefas formam uma coluna; no mês, passa para a semana vizinha.
function moverVertical(dir) {
    const { dia, item } = estado.cursor;
    const lista = chavesDoDia(dia);
    const j = (item ? lista.indexOf(item) : -1) + dir;
    if (j >= -1 && j < lista.length) { estado.cursor.item = j < 0 ? null : lista[j]; marcarCursor(true); return; }
    if (estado.visao !== 'mes') return;
    const novo = chaveDe(somarDias(deChave(dia), 7 * dir));
    irPara({ dia: novo, item: dir < 0 ? (chavesDoDia(novo).at(-1) ?? null) : null });
}

// Alt+←/→ move a tarefa (ou a seleção dela) um dia útil; Alt+↑/↓ reordena no dia.
// Usa o mesmo caminho do arrastar e soltar.
async function moverTarefa(t, dx, dy) {
    if (!t || finalizada(t)) return;
    const k = chaveItem(t);
    const abertasDe = (chave) => tarefasDoDia(deChave(chave)).filter((x) => !finalizada(x)).map(chaveItem);
    const daOrigem = abertasDe(t.celula);
    const i = daOrigem.indexOf(k);
    const destino = dx ? chaveDe(proximoDiaUtil(deChave(t.celula), dx)) : t.celula;
    const indice = dx ? i : Math.max(0, i + dy);
    if (!dx && (indice === i || indice >= daOrigem.length)) return;
    const posicionar = (excluir) => {
        const chaves = abertasDe(destino).filter((x) => !excluir.has(x));
        return { chaves, indice: Math.min(indice, chaves.length) };
    };
    const antes = { ...estado.cursor };
    const refAntes = estado.ref;
    // A cópia laranja de hoje vira a tarefa em si quando muda de dia.
    estado.cursor = { dia: destino, item: dx ? `${t.line}:${t.tipo}` : k };
    if (!visivel(destino)) estado.ref = destino;
    const r = await soltar({ ...t }, destino, deChave(destino), posicionar);
    if (r === false) { estado.cursor = antes; estado.ref = refAntes; render(); }
    marcarCursor(true);
}

function alternarSelecao(t) {
    if (!t || finalizada(t)) return;
    const k = chaveItem(t);
    if (estado.selecao.has(k)) estado.selecao.delete(k);
    else estado.selecao.set(k, semId(t.bruto));
    atualizarSelecao();
}

function abrirSeletorNoCursor() {
    const cel = raiz.querySelector(`[data-dia="${estado.cursor.dia}"]`);
    const r = (raiz.querySelector('.cal-foco') || cel)?.getBoundingClientRect();
    abrirSeletor(estado.cursor.dia, r ? { x: r.left + 4, y: r.top + Math.min(r.height, 28) } : { x: 100, y: 100 });
}

raiz.addEventListener('keydown', (e) => {
    if (e.target !== raiz || e.metaKey || (e.ctrlKey && e.key !== 'Enter')) return;
    const setas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const t = tarefaDoCursor();
    const tecla = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    let feito = true;
    if (setas[e.key] && !estado.teclado && !e.altKey) {
        // Primeira tecla só revela onde o cursor está.
    } else if (setas[e.key] && e.altKey) {
        const [dx, dy] = setas[e.key];
        moverTarefa(t, dx, dy);
    } else if (setas[e.key]) {
        const [dx, dy] = setas[e.key];
        if (dx) moverHorizontal(dx); else moverVertical(dy);
    } else if (e.altKey) feito = false;
    else if (tecla === 'PageUp' || tecla === 'PageDown') navegar(tecla === 'PageUp' ? -1 : 1);
    else if (tecla === 't') irParaHoje();
    else if (tecla === 'm' || tecla === 's' || tecla === 'd') {
        estado.visao = { m: 'mes', s: 'semana', d: 'dia' }[tecla];
        estado.ref = estado.cursor.dia;
        render();
    } else if (tecla === 'n' || (tecla === 'Enter' && !t)) abrirSeletorNoCursor();
    else if (tecla === 'Enter') abrirNaOrigem(e, t.path, t.line);
    else if (tecla === 'e' && t) editarTarefa(t.path, t.line, t.bruto);
    else if (tecla === 'x' && t) alternarConclusao(t.path, t.line, t.bruto);
    else if (tecla === ' ' && t) alternarSelecao(t);
    else if (tecla === 'Escape' && !estado.selecao.size && estado.cursor.item) { estado.cursor.item = null; marcarCursor(true); }
    else feito = false;
    if (!feito) return;
    e.preventDefault();
    e.stopPropagation();
    if (!estado.teclado) { estado.teclado = true; atualizarModo(); marcarCursor(true); }
});

// Mouse: o cursor acompanha o clique e o anel do teclado some até a próxima tecla.
raiz.addEventListener('mousedown', (e) => {
    const nav = e.target.closest('[data-nav]');
    const cel = e.target.closest('[data-dia]');
    if (cel) {
        estado.cursor = { dia: cel.dataset.dia, item: nav && cel.contains(nav) ? nav.dataset.nav : null };
        marcarCursor(false);
    }
    if (estado.teclado) { estado.teclado = false; atualizarModo(); }
    if (!e.target.closest('input, button')) setTimeout(focarRaiz, 0);
}, true);

// Esc limpa a seleção. O bloco é reexecutado a cada mudança do Projetos, então
// o listener anterior é removido para não acumular.
const ESC = '__calSelecaoEsc';
window[ESC]?.();
{
    const aoTeclar = (e) => {
        if (e.key !== 'Escape' || !estado.selecao.size || !raiz.isConnected) return;
        estado.selecao.clear();
        atualizarSelecao();
    };
    // Qualquer rolagem invalida as medidas em cache (caixa de seleção e arraste).
    const aoRolar = () => { versaoScroll++; };
    // Ao ativar a aba do Painel, o calendário recebe o foco (atalhos prontos sem mouse).
    const contemRaiz = (leaf) => !!leaf?.view?.containerEl?.contains(raiz);
    const aoAtivar = app.workspace.on('active-leaf-change', (leaf) => {
        if (contemRaiz(leaf)) setTimeout(focarRaiz, 0);
    });
    document.addEventListener('keydown', aoTeclar);
    document.addEventListener('scroll', aoRolar, { capture: true, passive: true });
    window[ESC] = () => {
        document.removeEventListener('keydown', aoTeclar);
        document.removeEventListener('scroll', aoRolar, true);
        app.workspace.offref(aoAtivar);
    };
}

// Troca o desenho anterior pelo novo no mesmo instante, sem quadro em branco.
if (raizAnterior?.parentElement === dv.container) raizAnterior.replaceWith(raiz);
else dv.container.appendChild(raiz);
window[RAIZ_ANTERIOR] = raiz;
render();
// Reexecução do bloco com o calendário em foco (ou aba ativa sem foco em nada): recupera o foco.
requestAnimationFrame(() => {
    const livre = !document.activeElement || document.activeElement === document.body;
    const abaAtiva = app.workspace.activeLeaf?.view?.containerEl?.contains(raiz);
    if (livre && (estado.focado || abaAtiva)) focarRaiz();
});
```
