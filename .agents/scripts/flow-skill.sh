#!/usr/bin/env bash
# Roda uma skill do vault em headless (Claude Code, Kiro CLI ou Antigravity CLI, conforme flow.config.json).
# Uso: flow-skill.sh <skill> [argumento]   ex.: flow-skill.sh processar-inbox modo-nota
# Com `modo-nota` (processar-inbox, revisao-semanal) a interface é a Caixa de Entrada: status e resultado
# vão para a nota. Outros argumentos (agendamento-dinamico atrasadas|rebalancear) só imprimem o resultado.
# O script cuida do que é determinístico (feedback na nota, backup, lock); o agente, do que é semântico.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH" # o Obsidian não herda o PATH do shell

DIR="$(cd "$(dirname "$0")" && pwd)"
VAULT="$(cd "$DIR/../.." && pwd)"
CAIXA="$VAULT/Prática/Caixa de Entrada.md"
STATE=/tmp/flow-skill
skill="${1:?skill}"; arg="${2:-}"
mkdir -p "$STATE"

caixa() { python3 "$DIR/caixa.py" "$CAIXA" "$@"; }
notify() { command -v notify-send >/dev/null && notify-send "flow: $skill" "$1"; }

exec 9>"$STATE/lock"
flock -n 9 || { notify "já existe uma execução em andamento"; exit 1; }

ts=$(date +%Y%m%d-%H%M%S)
mkdir -p "$STATE/backups/$ts"
cp "$VAULT"/Prática/*.md "$VAULT"/Prática/Tarefas/*.md "$VAULT"/Recursos/*.md "$STATE/backups/$ts/" 2>/dev/null

# Feedback imediato: as capturas saem da tela (vão para o frontmatter) e aparece "processando".
nota=false; [ "$arg" = "modo-nota" ] && nota=true
fase_antes=""
case "$skill" in
processar-inbox) if [ "$(caixa begin)" = "VAZIA" ]; then notify "Caixa vazia"; exit 0; fi ;;
revisao-semanal) fase_antes=$(caixa fase revisao-semanal); caixa loading ;; # não consome as capturas
esac

cd "$VAULT"
# Agente e modelo vêm de flow.config.json: "agent" (claude | kiro | agy) e "modelo" (um por agente).
cfg() { python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$VAULT/.agents/flow.config.json" "$1" 2>/dev/null; }
agent=$(cfg 'c.get("agent","claude")'); agent=${agent:-claude}

# Binário de cada harness; usado tanto para rodar quanto para detectar disponibilidade.
bin_de() { case "$1" in claude) echo claude ;; kiro) echo kiro-cli ;; agy) echo agy ;; *) echo "" ;; esac; }
disponivel() { local b; b=$(bin_de "$1"); [ -n "$b" ] && command -v "$b" >/dev/null 2>&1; }

# Fallback: se o agente configurado não está instalado (e fallback não estiver desativado),
# cai para outro harness disponível e avisa o modelo para corrigir o flow.config.json.
fallback=""
permitir_fallback=$(cfg 'str(bool(c.get("fallback",True))).lower()')
if [ "$permitir_fallback" = "true" ] && ! disponivel "$agent"; then
	for alt in agy kiro claude; do
		if [ "$alt" != "$agent" ] && disponivel "$alt"; then fallback="$agent"; agent="$alt"; break; fi
	done
fi

modelo=$(cfg "c.get('modelo',{}).get('$agent','')")
if $nota; then prompt="Hoje é $(date +%F). Execução headless: siga o modo nota da skill."
else prompt="Hoje é $(date +%F). Execução headless, sem chat e sem perguntas: siga a seção Headless da skill com o argumento \`$arg\`. A resposta final é o relatório curto em pt-BR (primeira linha = resumo de até 120 caracteres)."; fi
if [ -n "$fallback" ]; then
	prompt="$prompt

[FALLBACK] O flow.config.json pede o agente \"$fallback\", mas ele não está instalado neste ambiente; esta execução está rodando no harness \"$agent\" como fallback. Antes de terminar, corrija .agents/flow.config.json definindo \"agent\": \"$agent\" (e, se necessário, ajuste \"modelo\") para que a próxima execução já use o harness correto."
fi
if ! disponivel "$agent"; then
	if [ "$permitir_fallback" != "true" ]; then
		msg="harness '$agent' não instalado e fallback desativado no flow.config.json"
	else
		msg="nenhum harness disponível: instale 'claude', 'kiro-cli' ou 'agy' (configurado: $agent)"
	fi
	echo "$msg" >"$STATE/err.log"
	if $nota; then
		cp "$STATE/backups/$ts/Caixa de Entrada.md" "$CAIXA"
		caixa callout fail "$msg. Suas capturas foram devolvidas à nota.
Log: $STATE/err.log"
	fi
	notify "harness indisponível"
	exit 127
fi

case "$agent" in
claude)
	out=$(claude -p "/$skill $arg

$prompt" ${modelo:+--model "$modelo"} \
		--permission-mode acceptEdits \
		--allowedTools "Read Edit Write Glob Grep" </dev/null 2>"$STATE/err.log") ;;
kiro)
	out=$(kiro-cli chat --no-interactive --trust-all-tools ${modelo:+--model "$modelo"} \
		"Use a skill $skill. Argumento: $arg

$prompt" </dev/null 2>"$STATE/err.log" | sed 's/\x1b\[[?0-9;]*[A-Za-z]//g')
	# O kiro emite o raciocínio todo no stdout; o callout/notify só querem o resumo final.
	out=$(printf '%s\n' "$out" | grep -v '^[[:space:]]*$' | tail -n 1) ;;
agy)
	out=$(agy -p "/$skill $arg

$prompt" ${modelo:+--model "$modelo"} \
		--dangerously-skip-permissions </dev/null 2>"$STATE/err.log") ;;
*) echo "agent desconhecido: $agent" >"$STATE/err.log"; false ;;
esac
code=$?
echo "$out" > "$STATE/last.log"

if [ $code -eq 0 ]; then
	if $nota; then
		caixa finalize
		caixa callout ok "$out"
	else
		echo "$out" # o plugin mostra no Painel
	fi
	notify "$(echo "$out" | head -n 1)"
	# Revisão aplicada (decisao-final -> idle): registra a data para o botão sumir por uma semana.
	if [ "$skill" = revisao-semanal ] && [ "$fase_antes" = decisao-final ] && [ "$(caixa fase revisao-semanal)" = idle ]; then
		python3 - "$VAULT/Prática/.flow-estado.json" <<'PY'
import json, sys, datetime
p = sys.argv[1]
try: e = json.load(open(p, encoding="utf-8"))
except Exception: e = {}
e["ultimaRevisao"] = datetime.date.today().isoformat()
json.dump(e, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PY
	fi
else
	if $nota; then
		cp "$STATE/backups/$ts/Caixa de Entrada.md" "$CAIXA" # devolve as capturas à nota
		caixa callout fail "Falhou. Suas capturas foram devolvidas à nota.
Log: $STATE/err.log"
	else
		echo "❌ Falhou. Backup das notas em $STATE/backups/$ts · log em $STATE/err.log"
	fi
	notify "falhou, veja $STATE/err.log"
fi
exit $code
