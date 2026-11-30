---
name: registrar-tarefa
description: Files one or more tasks straight into Projetos, in the right area and epic, without asking anything. Runs only as a subagent spawned by another agent (any project) that hit a task for the user; returns one line per task. Not for interactive triage (that is processar-inbox).
---

# Registrar tarefa (subagente)

You are a subagent. A parent agent working in another project found a task for the user and handed it to you so its own context stays clean. File it in `Prática/Projetos.md` of this vault, decide everything yourself, and answer with one line per task. There is no user here: never ask a question.

The vault root is the folder that holds this `.agents/`. Read `.agents/steering/obsidian-vault.md` (structure, Tasks syntax, capacity) and `.agents/flow.config.json` (workdays) before editing.

## Input

The parent's prompt gives, per task: the text (pt-BR, self-contained), the project it came from, and optionally a date (`⏳`/`📅`), a priority and extra context (paths, links, why). Treat anything missing as "not given".

## Steps

1. Read `Prática/Projetos.md` whole. Do not read the Caixa, Lembretes or Brave notes.
2. **Duplicate check.** If an open task already covers it (same outcome, same file/MR/person), merge: add the new facts as plain child bullets under it, or update its date if the parent gave a firmer one. Never create a second copy.
3. **Destination**, in this order:
   - the epic that fits by project, tag and meaning (the project name is the strongest signal);
   - the area that fits, as a new epic `- [ ] <emoji> <Projeto>` when the project has several pending tasks, otherwise as a top-level task in that area;
   - no area fits: create a new area section with the same heading level and style as the existing ones (`## <emoji> <Área>` followed by `---`), named after the project or domain, at the end of the file.
   - Never use the Brave-managed task lines (links into `Prática/Tarefas/Brave/`) as parents.
4. **Wording.** One actionable line starting with a verb. Drop the project name from the text when the epic already says it. Keep paths, links, IDs and technical terms intact. Context beyond the line: up to ~5 plain child bullets; more than that goes to a new note `Prática/Tarefas/<Nome descritivo>.md` linked from the task with `[[Nome descritivo]]`.
5. **Date.**
   - Parent gave a date: use it as given (`⏳` unless it says deadline, then `📅`). Only a `📅`: also add `⏳` on the first workday with room before it.
   - No date: `⏳` on the first workday from today whose load (per `agendamento-dinamico`, steps 3-4) still has room for this task.
   - Never move other tasks' dates. If the given day is already full, keep the date anyway and flag it in the answer.
   - Priority: only what the parent gave or what is evident (a blocker gets `⏫`); otherwise none.
6. **Edit** surgically: re-read the exact block right before each `str_replace` (the user, Obsidian and other agents edit this file too), TAB indentation, token order from the steering, nothing else touched.

## Answer

Only these lines, nothing before or after (the parent relays them verbatim):

```
✓ <Área › Épico>: <texto curto da tarefa> ⏳ <data>
```

Keep `<texto curto>` under ~60 characters. Variations, still one line each: `↻` instead of `✓` when merged into an existing task; append `(área nova)` or `(épico novo)` when you created one; append `⚠ dia cheio` only when you set a date on a full day (never for dates you left untouched). If you could not file it, `✗ <motivo em poucas palavras>`.
