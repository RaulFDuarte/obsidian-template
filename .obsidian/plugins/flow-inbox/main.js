// Flow Inbox: botões do flow no topo das notas, cada um só quando há algo a fazer.
// - Caixa de Entrada: triagem (processar-inbox) e, quando vence, a revisão semanal; as duas
//   conversam pela própria nota, uma rodada por clique (.agents/scripts/flow-skill.sh).
// - Projetos: "Arquivar concluídas", determinístico (.agents/scripts/projetos.js), sem IA.
// - Painel: reagendar atrasadas e rebalancear dias cheios (agendamento-dinamico, headless).
// As contagens saem do texto que o Obsidian já entrega ao salvar o Projetos (evento `changed` do
// metadataCache, uma vez por gravação); nada de polling. A virada do dia tem um timer só.
const { Plugin, MarkdownView, Notice } = require('obsidian');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CAIXA = 'Prática/Caixa de Entrada.md';
const PROJETOS = 'Prática/Projetos.md';
const PAINEL = 'Prática/Painel.md';
const HISTORICO = 'Recursos/Histórico.md';
const ESTADO = 'Prática/.flow-estado.json';
const CONFIG = '.agents/flow.config.json';
const SCRIPT = '.agents/scripts/flow-skill.sh';
const MODULO = '.agents/scripts/projetos.js';
const DIAS_REVISAO = 7;

const ROTULOS = {
	'processar-inbox': { idle: '▶ Enviar ao agente', perguntas: '▶ Enviar respostas ao agente', 'decisao-final': '✅ Aplicar triagem' },
	'revisao-semanal': { idle: '🔁 Revisão semanal', perguntas: '▶ Enviar respostas da revisão', 'decisao-final': '✅ Aplicar revisão' },
};

const hojeKey = () => new Date().toLocaleDateString('sv-SE');
const diasEntre = (a, b) => Math.round((new Date(`${b}T00:00`) - new Date(`${a}T00:00`)) / 864e5);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

module.exports = class FlowInbox extends Plugin {
	async onload() {
		this.base = this.app.vault.adapter.getBasePath();
		// O `require` dos plugins não é o do node (sem cache/resolve): avalia o módulo direto do arquivo,
		// o que também pega a versão nova a cada recarga do plugin.
		const modulo = { exports: {} };
		new Function('module', 'exports', fs.readFileSync(path.join(this.base, MODULO), 'utf8'))(modulo, modulo.exports);
		this.projetos = modulo.exports;
		this.rodando = null; // { skill, arg } da execução do agente em andamento
		this.arquivando = false;
		this.info = { arquivar: 0, atrasadas: 0, cheios: [] };
		this.relatorio = ''; // último resultado do agendamento, mostrado no Painel
		this.config = {};
		this.estado = {};
		this.dia = hojeKey();

		const ws = this.app.workspace;
		const atualizar = () => this.atualizar();
		this.registerEvent(ws.on('file-open', atualizar));
		this.registerEvent(ws.on('active-leaf-change', atualizar));
		this.registerEvent(ws.on('layout-change', atualizar));
		this.registerEvent(this.app.metadataCache.on('changed', (f, texto) => {
			if (f.path === PROJETOS) { this.analisar(texto); this.atualizar(); }
			else if (f.path === CAIXA) this.atualizar();
		}));
		ws.onLayoutReady(async () => {
			this.migrarPainel();
			await this.carregar();
			this.agendarVirada();
		});

		const cmd = (id, name, key, pode, fazer) => this.addCommand({
			id, name, hotkeys: [{ modifiers: ['Alt', 'Shift'], key }],
			checkCallback: (checar) => { if (!pode()) return false; if (!checar) fazer(); return true; },
		});
		cmd('enviar-ao-agente', 'Enviar ao agente (Caixa de Entrada)', 'Enter', () => true, () => this.enviar());
		cmd('revisao-semanal', 'Revisão semanal', 'R', () => this.revisaoDisponivel(), () => this.rodar('revisao-semanal', 'modo-nota'));
		cmd('arquivar-concluidas', 'Arquivar concluídas no Histórico', 'A', () => this.info.arquivar > 0 && !this.arquivando, () => this.arquivar());
		cmd('reagendar-atrasadas', 'Reagendar tarefas atrasadas', 'T', () => this.info.atrasadas > 0 && !this.rodando, () => this.rodar('agendamento-dinamico', 'atrasadas'));
		cmd('rebalancear-semana', 'Rebalancear dias cheios', 'B', () => this.info.cheios.length > 0 && !this.rodando, () => this.rodar('agendamento-dinamico', 'rebalancear'));
	}

	// Abas salvas com o painel antigo (view "flow-caixa") voltam a ser a nota em markdown.
	migrarPainel() {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.getViewState().type === 'flow-caixa')
				leaf.setViewState({ type: 'markdown', state: { file: CAIXA, mode: 'source' } });
		});
	}

	async lerJson(p) {
		try { return JSON.parse(await this.app.vault.adapter.read(p)); } catch { return {}; }
	}

	async carregar() {
		this.config = await this.lerJson(CONFIG);
		this.estado = await this.lerJson(ESTADO);
		const f = this.app.vault.getFileByPath(PROJETOS);
		if (f) this.analisar(await this.app.vault.cachedRead(f));
		this.atualizar();
	}

	analisar(texto) {
		const hoje = hojeKey();
		const p = this.projetos;
		this.info = {
			arquivar: p.contarArquivaveis(texto),
			atrasadas: p.contarAtrasadas(texto, hoje),
			cheios: p.diasCheios(texto, hoje, this.config.workdays ? { workdays: this.config.workdays } : {}),
		};
	}

	// Na virada do dia mudam as atrasadas e a revisão vencida. Um timer até a meia-noite e, como timers
	// atrasam durante a suspensão, a mesma checagem barata a cada troca de aba.
	agendarVirada() {
		const agora = new Date();
		const meiaNoite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 0, 0, 5);
		window.clearTimeout(this.timerVirada);
		this.timerVirada = window.setTimeout(() => { this.conferirDia(); this.agendarVirada(); }, meiaNoite - agora);
	}

	conferirDia() {
		if (this.dia === hojeKey()) return false;
		this.dia = hojeKey();
		this.carregar();
		return true;
	}

	fase(skill) {
		const f = this.app.vault.getFileByPath(CAIXA);
		return (f && this.app.metadataCache.getFileCache(f)?.frontmatter?.[skill]) || 'idle';
	}

	diasDesdeRevisao() {
		const u = this.estado.ultimaRevisao;
		return u ? diasEntre(u, hojeKey()) : null;
	}

	revisaoDisponivel() {
		const d = this.diasDesdeRevisao();
		return !this.rodando && this.fase('processar-inbox') === 'idle' && this.fase('revisao-semanal') === 'idle'
			&& (d === null || d >= DIAS_REVISAO);
	}

	// Atalho atual do comando (o que o usuário definiu ou o padrão), para a legenda abaixo do botão.
	atalho(id) {
		const hm = this.app.hotkeyManager;
		const full = `${this.manifest.id}:${id}`;
		const hk = (hm?.getHotkeys?.(full) ?? hm?.getDefaultHotkeys?.(full) ?? [])[0];
		if (!hk) return '';
		const nomes = { Mod: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win', Ctrl: 'Ctrl' };
		return [...hk.modifiers.map((m) => nomes[m] ?? m), hk.key === ' ' ? 'Espaço' : hk.key].join('+');
	}

	ocupado(skill, arg) {
		return this.rodando && this.rodando.skill === skill && (arg === undefined || this.rodando.arg === arg);
	}

	botoes(arquivo) {
		const lista = [];
		const agente = (texto, id, skill, arg, principal = true) => lista.push({
			texto: this.ocupado(skill, arg) ? '⏳ Processando…' : texto, id, principal,
			desabilitado: !!this.rodando, acao: () => (id === 'enviar-ao-agente' ? this.enviar() : this.rodar(skill, arg)),
		});
		if (arquivo === CAIXA) {
			const rev = this.fase('revisao-semanal');
			if (rev !== 'idle') agente(ROTULOS['revisao-semanal'][rev] ?? ROTULOS['revisao-semanal'].perguntas, 'enviar-ao-agente', 'revisao-semanal', 'modo-nota');
			else {
				const fase = this.fase('processar-inbox');
				agente(ROTULOS['processar-inbox'][fase] ?? ROTULOS['processar-inbox'].idle, 'enviar-ao-agente', 'processar-inbox', 'modo-nota');
				if (this.revisaoDisponivel() || this.ocupado('revisao-semanal')) {
					const d = this.diasDesdeRevisao();
					agente(`🔁 Revisão semanal${d === null ? '' : ` · ${plural(d, 'dia', 'dias')} desde a última`}`,
						'revisao-semanal', 'revisao-semanal', 'modo-nota', false);
				}
			}
		} else if (arquivo === PROJETOS && (this.info.arquivar > 0 || this.arquivando)) {
			lista.push({
				texto: this.arquivando ? '⏳ Arquivando…' : `🗄️ Arquivar ${plural(this.info.arquivar, 'concluída', 'concluídas')}`,
				id: 'arquivar-concluidas', principal: false, desabilitado: this.arquivando, acao: () => this.arquivar(),
			});
		} else if (arquivo === PAINEL) {
			if (this.info.atrasadas > 0 || this.ocupado('agendamento-dinamico', 'atrasadas'))
				agente(`⏰ Reagendar ${plural(this.info.atrasadas, 'atrasada', 'atrasadas')}`, 'reagendar-atrasadas', 'agendamento-dinamico', 'atrasadas', false);
			if (this.info.cheios.length > 0 || this.ocupado('agendamento-dinamico', 'rebalancear'))
				agente(`⚖️ Rebalancear ${plural(this.info.cheios.length, 'dia cheio', 'dias cheios')}`, 'rebalancear-semana', 'agendamento-dinamico', 'rebalancear', false);
		}
		return lista;
	}

	// Barra entre o cabeçalho da aba e o conteúdo; some quando a nota não tem nada a oferecer.
	atualizar() {
		if (this.conferirDia()) return; // carregar() chama de novo com as contagens do dia
		this.app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) return;
			let barra = view.containerEl.querySelector(':scope > .flow-barra');
			const arquivo = view.file?.path;
			const lista = this.botoes(arquivo);
			const relatorio = arquivo === PAINEL ? this.relatorio : '';
			if (!lista.length && !relatorio) { barra?.remove(); return; }
			const assinatura = JSON.stringify([lista.map((b) => [b.texto, b.desabilitado, this.atalho(b.id)]), relatorio]);
			if (barra && barra.dataset.assinatura === assinatura) return;
			if (!barra) {
				barra = createDiv({ cls: 'flow-barra' });
				view.containerEl.insertBefore(barra, view.contentEl);
			}
			barra.dataset.assinatura = assinatura;
			barra.empty();
			const linha = barra.createDiv({ cls: 'flow-botoes' });
			for (const b of lista) {
				const celula = linha.createDiv({ cls: 'flow-botao-celula' });
				const el = celula.createEl('button', { cls: `flow-botao${b.principal ? ' mod-cta' : ''}` });
				el.createSpan({ text: b.texto });
				const tecla = this.atalho(b.id);
				if (tecla) {
					el.setAttr('aria-keyshortcuts', tecla);
					celula.createDiv({ cls: 'flow-tecla-legenda' }).createEl('kbd', { cls: 'flow-tecla', text: tecla });
				}
				el.disabled = b.desabilitado;
				el.onclick = b.acao;
			}
			if (relatorio) {
				const r = barra.createDiv({ cls: 'flow-relatorio' });
				r.createDiv({ cls: 'flow-relatorio-texto', text: relatorio });
				const fechar = r.createEl('button', { cls: 'flow-relatorio-fechar clickable-icon', text: '✕' });
				fechar.setAttr('aria-label', 'Dispensar resultado');
				fechar.onclick = () => { this.relatorio = ''; this.atualizar(); };
			}
		});
	}

	// Grava o que ainda está nos editores antes de alguém ler as notas no disco.
	async salvar(caminhos) {
		await Promise.all(this.app.workspace.getLeavesOfType('markdown')
			.filter((l) => caminhos.includes(l.view.file?.path))
			.map((l) => l.view.save?.()));
	}

	// Botão principal da Caixa: a revisão em andamento tem a vez; senão, a triagem.
	enviar() {
		return this.rodar(this.fase('revisao-semanal') !== 'idle' ? 'revisao-semanal' : 'processar-inbox', 'modo-nota');
	}

	async rodar(skill, arg) {
		if (this.rodando) return;
		await this.salvar([CAIXA, PROJETOS]);
		this.rodando = { skill, arg };
		this.atualizar();
		const filho = spawn('bash', [path.join(this.base, SCRIPT), skill, arg], { cwd: this.base, stdio: ['ignore', 'pipe', 'ignore'] });
		let saida = '';
		filho.stdout.on('data', (d) => { saida += d; });
		const fim = async (codigo) => {
			this.rodando = null;
			if (skill === 'agendamento-dinamico') {
				this.relatorio = saida.trim() || (codigo ? '❌ Falhou. Veja /tmp/flow-skill/err.log' : '');
				if (this.relatorio) new Notice(`flow: ${this.relatorio.split('\n')[0]}`);
			}
			if (skill === 'revisao-semanal') this.estado = await this.lerJson(ESTADO);
			this.atualizar();
		};
		filho.on('error', (e) => { new Notice(`⚠️ Flow: não consegui iniciar o script (${e.message})`); fim(1); });
		filho.on('close', fim);
	}

	// Move as concluídas para o Histórico. O Histórico é gravado antes; se o Projetos mudou nesse meio
	// tempo, o Histórico volta ao que era e nada se perde. Cópia dos dois em /tmp/flow-skill/backups.
	async arquivar() {
		if (this.arquivando) return;
		this.arquivando = true;
		this.atualizar();
		const { vault } = this.app;
		try {
			await this.salvar([PROJETOS, HISTORICO]);
			const fp = vault.getFileByPath(PROJETOS);
			if (!fp) throw new Error(`não encontrei ${PROJETOS}`);
			const projetos = await vault.read(fp);
			let fh = vault.getFileByPath(HISTORICO);
			const historico = fh ? await vault.read(fh) : '';

			const backup = path.join(os.tmpdir(), 'flow-skill', 'backups', `arquivar-${new Date().toISOString().replace(/[:.]/g, '-')}`);
			fs.mkdirSync(backup, { recursive: true });
			fs.writeFileSync(path.join(backup, 'Projetos.md'), projetos);
			fs.writeFileSync(path.join(backup, 'Histórico.md'), historico);

			let r = this.projetos.arquivar(projetos, historico);
			if (!r.tarefas) { new Notice('flow: nada para arquivar'); return; }
			if (fh) await vault.process(fh, (h) => { r = this.projetos.arquivar(projetos, h); return r.historico; });
			else {
				const pasta = path.posix.dirname(HISTORICO);
				if (!vault.getFolderByPath(pasta)) await vault.createFolder(pasta);
				fh = await vault.create(HISTORICO, r.historico);
			}
			let ok = false;
			await vault.process(fp, (p) => { ok = p === projetos; return ok ? r.projetos : p; });
			if (!ok) {
				await vault.modify(fh, historico);
				new Notice('flow: o Projetos mudou durante o arquivamento; nada foi movido. Tente de novo.');
				return;
			}
			new Notice(`🗄️ ${plural(r.tarefas, 'tarefa arquivada', 'tarefas arquivadas')} no Histórico`);
		} catch (e) {
			console.error('flow: arquivar', e);
			new Notice(`⚠️ flow: não consegui arquivar (${e.message})`);
		} finally {
			this.arquivando = false;
			this.atualizar();
		}
	}

	onunload() {
		window.clearTimeout(this.timerVirada);
		document.querySelectorAll('.flow-barra').forEach((el) => el.remove());
	}
};
