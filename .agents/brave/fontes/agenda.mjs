// Fonte `agenda`: as tarefas do Projetos para hoje (⏳ ou 📅 até hoje, as atrasadas também), que a coluna
// Hoje mistura com os blocos da rotina por horário. Um horário escrito no texto ("Dentista 9h", "às 14:30")
// vira a hora do item; sem ele, o item fica sem hora e a página o põe no "agora".
import { acao } from "./base.mjs";
import { projetosJs } from "./missoes.mjs";

const PREFIXO = "t-";
const HORA = /(?:^|[^\d:])([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)(?![\d:])/;

/** "HH:mm" do horário escrito no título, ou null. */
export function horaDoTitulo(titulo) {
  const m = titulo.match(HORA);
  return m ? `${m[1].padStart(2, "0")}:${m[2] ?? m[3] ?? "00"}` : null;
}

/** Itens de hoje: datadas com ⏳ até hoje, ou 📅 até hoje. `grupo` é o id da nota, quando é um grupo do Brave. */
export function itensAgenda(datadas, hoje, notas) {
  const porNome = new Map(notas.map((n) => [n.arquivo, n.id]));
  return datadas
    .filter((d) => (d.agendada && d.agendada <= hoje) || (d.prazo && d.prazo <= hoje))
    .map((d) => ({
      id: `${PREFIXO}${d.id}`,
      titulo: d.titulo,
      categoria: d.categoria,
      hora: horaDoTitulo(d.titulo),
      atrasada: (d.agendada ?? d.prazo) < hoje,
      prazo: !!d.prazo && d.prazo <= hoje,
      grupo: d.grupo ? porNome.get(d.grupo) ?? null : null,
    }));
}

/** ctx: `projetos()`, `mudarProjetos(fn)`, `notas()`, `hoje()`. */
export function criarAgenda(ctx) {
  return {
    id: "agenda",
    dados: () => ({ itens: itensAgenda(projetosJs.missoes(ctx.projetos()).datadas, ctx.hoje(), ctx.notas()) }),
    acoes: {
      // Concluir como no Obsidian: [x] e ✅ hoje. Num grupo do Brave, o serviço fecha e arquiva o grupo.
      concluir: acao(
        (c) => (typeof c.id === "string" && /^t-[\w-]{1,40}$/.test(c.id) ? { id: c.id } : null),
        async ({ id }) => {
          const ok = await ctx.mudarProjetos((p) => projetosJs.concluirTarefaId(p, id.slice(PREFIXO.length), ctx.hoje()));
          return ok ? { ok: true } : { ok: false, motivo: "tarefa não encontrada no Projetos" };
        },
      ),
    },
  };
}
