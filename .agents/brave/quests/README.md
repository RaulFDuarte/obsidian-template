# Quests

A nova aba do Brave do vault flow: rotina diária em formato "RPG", backlog de grupos de abas parados e o
"Assistir mais tarde" do YouTube. É um app React (Vite) sem dados próprios: tudo vem do serviço flow-brave
(a pasta de cima, `.agents/brave`), que lê e grava o vault. Instalação, seções, config e formato das notas
estão no README de lá; aqui fica só o código.

## Rodando

```
npm install
npm test              # testes da lógica (node:test)
npm run typecheck     # tipos estritos, sem build
npm run dev           # só o visual: fora da extensão o serviço recusa os pedidos e não há dados
```

`npm test` usa `node --experimental-strip-types --test` quando o Node tem suporte a TypeScript, e
`tsx --test` quando não tem (caso do Node de algumas distros Linux).

Depois de mudar o código: `npm run quests` em `.agents/brave` (compila daqui para `extension/quests/`) e
recarregar a extensão em `brave://extensions`. Os testes de ponta a ponta (`npm run e2e` lá) abrem um Brave
real com a extensão, o serviço e um vault temporário.

## Seções

Cada seção da página tem uma fonte no serviço (`.agents/brave/fontes/`) com duas rotas: `GET /secao/<id>`
para os dados e `POST /acao/<id>` para as ações. `.agents/flow.config.json` (chave `brave`) diz quais estão
ativas e em que ordem; uma seção desligada não é buscada nem entra no teclado. Para criar uma seção: a fonte
em `fontes/`, o id em `config.mjs` (`SECOES`) e em `SectionId` (`src/flowBrave.ts`), o adaptador em
`flowBrave.ts` e a tela.

## Estrutura

- `src/types.ts`: Quest, Block, BlockVariant. Comentado com o porquê de cada decisão de modelagem.
- `src/flowBrave.ts`: o único módulo que conhece o serviço. Converte o formato da rede (em português, como
  as notas) para os tipos do app e expõe uma função por ação.
- `src/useRoutine.ts`: a rotina vinda de `Prática/Rotinas.md`. Cada mudança aparece na hora e vai para o
  checkbox da nota em segundo plano. A virada do dia (histórico e checkboxes zerados) é do serviço.
- `src/useHome.ts`: config, colunas, foco e ranking da nova aba. `App.tsx` só compõe as telas.
- `src/rulesEngine.ts`: regras puras da rotina: quais quests cortar quando o bloco começa atrasado
  (`selectQuestsForBlock`, `minutesLate`), se o bloco está na janela dele (`isBlockActiveNow`) e quando
  mostrar o motivo de uma quest esquecida (`neglectMotivation`, a partir do histórico).
- `src/questSession.ts`: a sessão de um bloco (fila, feita/pular/adiar, concluir direto da tela inicial).
- `src/blockVariant.ts`: variante ativa de um bloco (escolha manual, guardada pelo serviço só no dia).
- `src/backlog.ts`: regras do backlog: quais 7 cards mostrar (dias parado + prioridade, rotação a cada vista
  no mesmo dia, adiados escondidos até `reviewOn`), a escada de adiamento (3, 7, 30 dias; 2, 4, 14 para o
  quarto mais prioritário) e a prioridade Elo do box de comparação (`orderMatches`, `rankMatches`,
  `priorityRanks` para o "#n de N").
- `src/watchLater.ts`: os 6 vídeos do dia (2 curtos, 2 médios, 2 longos), estáveis por dia, com a rotação
  do backlog.
- `src/storage.ts`: só estado de vista no `localStorage` (vez da rotação, cards comparados hoje). Nada de
  dado: perder isso só muda a rotação.
- `src/components/`: telas, só apresentação. `Home` (bloco ativo, colunas, mapa de teclas e legenda),
  `Backlog` e `WatchLaterColumn` (colunas), `Dashboard` (o bloco da rotina), `QuestScreen` e
  `VariantPicker` (sessão de um bloco), `FocusScreen`, `FocusPopup` e `NoteInput` (modo foco e o popup da
  extensão, `index.html?popup`).
- `test/`: testes unitários das regras e da sessão.

## Decisões de design

Estão nos comentários de `types.ts` e `rulesEngine.ts`, no ponto em que cada uma foi tomada.
