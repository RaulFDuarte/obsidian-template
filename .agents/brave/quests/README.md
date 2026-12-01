# Nova aba (Quests)

A nova aba do Brave do vault flow: o dia (rotina e agenda), as missões (grupos de abas e tarefas sem data),
o "Assistir mais tarde" do YouTube e as leituras do dia, em mosaico ou no modo "uma coisa agora". O código e
a pasta seguem com o nome antigo, `quests`; na tela, "Missões". É um app React (Vite) sem dados próprios: tudo vem do serviço flow-brave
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

Cada seção da página é um hook (`useToday`, `useMissions`, `useVideos`, `useDaily`) que busca os próprios
dados, guarda a própria seleção e diz o que cada tecla faz nela, e entrega um `SectionModel`
(`src/sections.ts`): coluna inteira, resumo para o modo D, legenda e `command`. O layout (`Home`) só sabe
onde as seções ficam, qual tem o teclado e quando uma se expande; nunca olha dentro de uma. No serviço, cada
seção tem uma ou mais fontes (`.agents/brave/fontes/`) com `GET /secao/<id>` e `POST /acao/<id>`.
`.agents/flow.config.json` (chave `brave`) diz quais estão ativas, em que ordem e largura.

Para criar uma seção: a fonte em `fontes/`, o id em `config.mjs` (`LARGURAS`) e em `SectionId`
(`src/flowBrave.ts`), o adaptador em `flowBrave.ts`, o hook que devolve o `SectionModel` e uma linha em
`App.tsx`.

## Estrutura

- `src/types.ts`: Quest, Block, BlockVariant. Comentado com o porquê de cada decisão de modelagem.
- `src/flowBrave.ts`: o único módulo que conhece o serviço. Converte o formato da rede (em português, como
  as notas) para os tipos do app e expõe uma função por ação.
- `src/App.tsx`: compõe a página: config, topo, as seções, o centro do modo D (foco ou bloco da rotina) e as
  telas de sessão de um bloco.
- `src/sections.ts`: o contrato entre o layout e as seções (com o título selecionável, `title`, e o modo que toma o
  teclado, `grab`), o mapa de teclas e as teclas globais (`globalFor`).
- `src/components/Home.tsx`: o layout (mosaico rolando para o lado, modo D), quem tem o teclado e as teclas
  globais. As frentes que se encaixam nele entram por props ligadas em `App.tsx`: `onCreateMission` (**Q** e
  **Enter** no título MISSÕES), `onOpenProjects` (**P**), `onOpenNotes` (**O**), `onOpenPalette` (**/**) e
  `onCalendar` (**D**/**W**/**S**/**M**). Os quatro primeiros ainda são stubs em `App.tsx`.
- `src/calendar.ts`: o calendário de Hoje, puro: vistas, datas da semana e do mês (número ISO da semana,
  início pelo `weekStart` do vault ou pelo idioma), os itens de um dia na ordem do usuário, o fantasma de
  "levar ao calendário" (`moveGhost`, `ghostWrite`) e a rolagem mínima do mosaico (`minimalScroll`).
- `src/components/Calendar.tsx`: a semana (lista por dia ou grade horária), o mês e o cabeçalho de HOJE.
- `src/useProjects.ts` e `src/components/CardDetails.tsx`: as missões do Projetos (fonte `projetos`) e o que o
  card selecionado mostra ao crescer (sub-itens, primeiras abas da nota, tarefas do bloco).
- `src/useConfig.ts`: a config da página (seções, larguras, favoritos no topo, cidade, canais, feeds, leituras fixas), gravada a cada mudança.
- `src/useTop.tsx`: o topo como área do teclado (`TopModel` em `sections.ts`): tempo, favoritos e "+N".
- `src/favorites.ts` e `src/useFavorites.ts`: os favoritos são a barra de favoritos do Brave (`chrome.bookmarks`). Regras puras
  (teclas 1-0 e Shift+1-0, índice do `bookmarks.move`, migração dos `apps` antigos) e o lado do navegador.
- `src/weather.ts` e `src/useWeather.ts`: a linha do tempo (ícone pelo código WMO, chuva acima de 30% com a parte do
  dia) e a busca (cidade da config ou geolocalização do navegador).
- `src/useToday.tsx`, `src/useMissions.tsx`, `src/useVideos.tsx`, `src/useDaily.tsx`: as seções.
- `src/useFocus.ts`: o foco numa missão (o serviço é o dono; a página espelha e consulta).
- `src/useRoutine.ts`: a rotina vinda de `Prática/Rotinas.md`. Cada mudança aparece na hora e vai para o
  checkbox da nota em segundo plano. A virada do dia (histórico e checkboxes zerados) é do serviço.
- `src/rulesEngine.ts`: regras puras da rotina: quais quests cortar quando o bloco começa atrasado
  (`selectQuestsForBlock`, `minutesLate`), se o bloco está na janela dele (`isBlockActiveNow`) e quando
  mostrar o motivo de uma quest esquecida (`neglectMotivation`, a partir do histórico).
- `src/questSession.ts`: a sessão de um bloco (fila, feita/pular/adiar, concluir direto da tela inicial).
- `src/blockVariant.ts`: variante ativa de um bloco (escolha manual, guardada pelo serviço só no dia) e as teclas de
  "Qual variante?" (`reduceVariantChoice`).
- `src/planner.ts`: regras de criar e agendar, em TS puro: o que o criador faz da linha e dos chips
  (`creatorDraft`, `creatorMission`, `toggleKind`), as áreas e épicos como opções (`areaOptions`), a lista de um
  dia para o DayStrip (`dayItems`: rotina e missões, com a ordem manual do dia), a ordem nova depois de
  encaixar uma missão (`orderWithInsert`) e de onde o mostrador relativo de um bloco parte (`postponeBase`).
- `src/usePlanner.tsx`: os painéis de criar e agendar sobre a página e o que eles gravam: `openCreator()` (o
  criador, ligado ao **Q** por enquanto em `App.tsx`), `schedule(item)` (**A** numa tarefa de Hoje),
  `postponeBlock(id)` (**A** num bloco) e `pickVariant(id)`. Com um painel aberto (`open`), o layout fica em pausa.
- `src/backlog.ts`: regras das missões: quais 7 cards mostrar (dias parado + prioridade, rotação a cada
  vista no mesmo dia, adiados escondidos até `reviewOn`), a escada de adiamento (3, 7, 30 dias; 2, 4, 14
  para o quarto mais prioritário) e a prioridade Elo do box de comparação (`orderMatches`, `rankMatches`,
  `priorityRanks` para o "#n de N"). Grupos excluídos no Brave não viram card: esperam numa fila à parte
  (`deletedQueue`), um de cada vez no topo da coluna.
- `src/watchLater.ts`: os 6 vídeos do dia (2 curtos, 2 médios, 2 longos), estáveis por dia, com a rotação
  das missões; cada vídeo de canal seguido entra no lugar do primeiro comum (`makeRoomForFollowed`).
- `src/dailyReads.ts`: as leituras do dia de uma nova aba (as fixas e uma em rodízio, sorteada por aba) e o
  interruptor fixa/rodízio de cada fonte na config.
- `src/storage.ts`: só estado de vista no `localStorage` (vez da rotação, cards comparados hoje, qual
  leitura do dia expandir). Nada de dado: perder isso só muda a rotação.
- `src/components/`: telas, só apresentação. `Sheet` (painel modal sobre a página em blur, com as teclas no pé),
  `MissionCreator` (o criador: linha com destaque do parser e chips que viram campos), `Home` (mosaico, modo D, topo como área, expansão com blur,
  teclado e legenda), `TopBar`, `ConfigOverlay` (cada tipo de linha é um `Row`; uma opção nova é um tipo novo), as colunas (`TodayColumn`, `Backlog`, `WatchLaterColumn`,
  `DailyColumn`), `Dashboard` (o bloco da rotina), `QuestScreen` (sessão de um bloco), `VariantPicker` ("Qual variante?"),
  `FocusScreen`, `FocusPopup` e `NoteInput` (foco e o popup da extensão, `index.html?popup`).
- `src/components/tempo/`: componentes de tempo puros e reutilizáveis, sem ligação com o serviço: a faixa
  de dias com níveis (`DayStrip`: dia, ordem no dia, hora), o mostrador analógico (`Dial`: relativo para
  adiar, absoluto para a hora) e o parser pt-BR do criador de missão (`parseMission`: datas, horas, prazo,
  `#área`, aspas). A lógica fica em TS puro nos arquivos minúsculos (`dayStrip.ts`, `dial.ts`, `parser.ts`,
  `areas.ts`, `datas.ts`), para portar para Android e Wear OS; React e CSS nos maiúsculos. A API está no
  topo de cada arquivo e tudo sai por `index.ts`. Para ver e testar à mão: `npm run dev` e abrir
  `/demo/tempo.html` (fora do build da extensão; parâmetros `today`, `now`, `active`, `keys` no topo de
  `Demo.tsx`, para screenshots).
- `src/useOverlays.tsx`: Projetos, Notas e paleta, carregados sob demanda (`React.lazy`: o CodeMirror fica num
  chunk à parte). Devolve `onOpenProjects`, `onOpenNotes` e `onOpenPalette`, que as teclas P, O e / do
  `Home` chamam.
- `src/vaultApi.ts`: o cliente de `projetos` e `/vault/` (árvore, ler, salvar com versão, renomear, buscar,
  resolver link, anexos como blob URL). A tela não conhece o formato do `Projetos.md`.
- `src/projects.ts`, `src/notesTree.ts`, `src/palette.ts`: regras puras de navegação e ordem das três telas.
- `src/noteText.ts` e `src/noteSync.ts`: texto de nota (frontmatter, wikilinks, embeds) e o conflito ao salvar
  (merge de 3 vias por linha, ou cópia de conflito).
- `src/components/Overlay.tsx`: a moldura com blur e legenda. `ProjectsOverlay`, `NotesOverlay`, `Palette`: as telas.
- `src/components/editor/`: o editor de notas em CodeMirror 6 com `@lezer/markdown` (sem `lang-markdown`, que
  traz html/js/css): gramática com wikilinks e embeds (`markdownLang.ts`), listas e tarefas (`markdownEdit.ts`),
  live preview por decorações, com a linha do cursor crua (`livePreview.ts`), e o componente que salva com
  debounce e acompanha mudanças de fora (`NoteEditor.tsx`).
- `test/`: testes unitários das regras, da sessão, dos componentes de tempo (`tempo*.test.ts`), das três telas
  (`projects`, `notes`) e do live preview (`livePreview.test.ts`).

## Decisões de design

Estão nos comentários de `types.ts` e `rulesEngine.ts`, no ponto em que cada uma foi tomada.
