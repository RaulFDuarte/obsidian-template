---
name: revisao-semanal
description: Weekly review of the Obsidian vault backlog. Finds overdue, rolled-over, stagnant and zombie tasks in Projetos, overloaded days, finished epics, broken links and orphan notes, then interviews the user to decide what to break down, reschedule, move to Lembretes or discard. Also runs headless from the Caixa de Entrada button (argument `modo-nota`). Use when the user says "revisão semanal", "weekly review", "revisar tarefas", "revisar backlog", "limpar backlog", "tarefas zumbis" or "o que está parado".
---

# Revisão Semanal

Keep Projetos honest: everything there should be something the user still intends to do. Vault rules come from the `obsidian-vault` steering. Scheduling rules come from `agendamento-dinamico`.

## Phase 1 — Scan (facts are your job)

Read `Prática/Projetos.md`, `Prática/Caixa de Entrada.md`, `Prática/Lembretes.md` and list `Prática/Tarefas/` (except `Brave/`). Build these findings:

1. **Atrasadas**: open tasks with `📅` before today.
2. **Roladas**: open tasks with `⏳` before today (they keep reappearing in "Hoje").
3. **Dias sobrecarregados**: next 5 workdays (per `.agents/flow.config.json`) over capacity.
4. **Épicos parados**: open epics with no dated open subtask and no priority above normal.
5. **Zumbis**: undated `🔽`/`⏬` tasks, vague one-liners with no context, items untouched across reviews.
6. **Épicos concluídos**: parent `[ ]` with every child `[x]`/`[-]`.
7. **Concluídas acumuladas**: only count them. Archiving is deterministic: the `🗄️ Arquivar concluídas` button at the top of Projetos (plugin `flow-inbox`) moves every finished subtree to `Recursos/Histórico.md`, mirroring the Projetos headings. Never move them by hand; if there are any, remind the user of the button in the report.
8. **🌐 Abas do Navegador**: each pending tab item.
9. **Links quebrados**: `[[...]]` in Projetos pointing to notes that don't exist.
10. **Notas órfãs**: notes in `Prática/Tarefas/` (except `Brave/`) not linked from Projetos.
11. **Caixa pendente**: number of items still in the Caixa de Entrada.

Show a short summary with counts per category before asking anything.

## Phase 2 — Interview rounds

Use the same round format and frontier logic as `processar-inbox` (numbered questions, recommended answer for each, ask the whole frontier, dependent questions wait for the next round). Recommended actions per item:

- **Reagendar** (new `⏳`, run the cascade rules)
- **Quebrar** (vague or too big: propose concrete subtasks)
- **Promover** (raise priority / add `📅`)
- **Mover para Lembretes** (long-lived idea, not a task)
- **Virar nota própria** (too much inline context)
- **Concluir** (mark `[x]`) or **Cancelar** (`[-]`)
- **Descartar** (delete the line)

To keep rounds manageable:
- Bundle low-stakes categories (épicos concluídos, links quebrados) into one question each, with a table of proposed actions.
- For 🌐 Abas do Navegador, one question with a table `Aba | Ação sugerida` (descartar, virar tarefa em <épico>, mover para Lembretes).
- If the Caixa has items, the last question offers to run `processar-inbox` next.

## Phase 3 — Confirm and apply

1. Present the final change list (grouped by action) and the resulting cascade, and wait for explicit confirmation.
2. Apply with surgical `str_replace` edits. Never rewrite the whole file.
3. Report in pt-BR: counts per action, cascades (`tarefa: data antiga → data nova`), deadline warnings, and the next review suggestion (first day of the next week, per `weekStart` in `.agents/flow.config.json`).

## Modo nota (botão do Obsidian)

Runs when the argument is `modo-nota` (one round per press, headless, no chat). The `flow-inbox` plugin shows `🔁 Revisão semanal` in the Caixa de Entrada bar once a week has passed since the last review, and while a review is open the Caixa's main button sends its rounds (its label follows the `revisao-semanal` key). Never use AskUserQuestion: every question goes into the Caixa. Your final answer (stdout) is saved by the wrapper as the callout at the top of the Caixa: first line = summary of at most 120 characters; in question and plan rounds that line is the whole answer.

Same mechanics as `processar-inbox` modo nota (read its section for the question block, `aceitar recomendações`, `✏️ outra resposta:` and the general `### 💬 Outra mensagem ao agente` field), with these differences:

- State: frontmatter `revisao-semanal: idle | perguntas | decisao-final` and `rodada-revisao: N`. Never touch `processar-inbox`, `rodada`, the `capturas_*` keys, the status card or the Original callout.
- The review lives in its own section `## 🔁 Revisão semanal`, after the status callout and before the Original callout. The rest of the Caixa body is the user's captures: leave it exactly as it is.
- First press (`idle`): run Phase 1, write the summary of counts and the first frontier of questions (Phase 2) in the section, set `perguntas`.
- Next presses: read the answers, shrink the resolved ones under one `✅ **Decidido**` line, ask the next frontier. When it is empty, write the Phase 3 change list and cascade with one `- [ ] aprovar` per group plus `- [ ] aprovar tudo`, and set `decisao-final`.
- Apply (press in `decisao-final` with approvals checked and no answer changed): apply only what was approved, remove the section, set `revisao-semanal: idle` and `rodada-revisao: 0`; the Phase 3 report is your final answer. Nothing approved: change nothing and say what to approve. The wrapper records the review date when the phase goes from `decisao-final` to `idle`.
