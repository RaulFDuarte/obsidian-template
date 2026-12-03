# Nova aba (Quests)

A nova aba do Brave do vault flow: o dia (rotina e agenda), as tarefas (grupos de abas e tarefas sem data),
o "Assistir mais tarde" do YouTube e as leituras do dia, em mosaico ou no modo "uma coisa agora". O código e
a pasta seguem com o nome antigo, `quests`; na tela, "Tarefas". É um app React (Vite) sem dados próprios: tudo vem do serviço flow-brave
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
  **Enter** no título TAREFAS), `onOpenProjects` (**P**), `onOpenNotes` (**N**), `onOpenPalette` (**/**) e
  `onCalendar` (**D**/**W**/**S**/**M**). Os quatro primeiros ainda são stubs em `App.tsx`.
- `src/calendar.ts`: o calendário de Hoje, puro: vistas, datas da semana e do mês (número ISO da semana,
  início pelo `weekStart` do vault ou pelo idioma), os itens de um dia na ordem do usuário, o período do
  **Ctrl+←→** (`shiftPeriod`), a ordem manual sobre as vagas das tarefas (`orderTaskSlots`, `reorderTask`),
  o texto que o **Q** põe no criador (`creatorDateText`), o fantasma de "levar ao calendário" (`moveGhost`,
  `ghostWrite`) e a rolagem mínima do mosaico (`minimalScroll`). O dia selecionado e a vista vivem só em
  `useToday` (estado da aba): nova aba é sempre Dia, hoje.
- `src/components/Calendar.tsx`: a semana (lista por dia ou grade horária), o mês e o cabeçalho de HOJE.
- `src/useProjects.ts` e `src/components/CardDetails.tsx`: as tarefas do Projetos (fonte `projetos`) e o que o
  card selecionado mostra ao crescer (sub-itens, primeiras abas da nota, tarefas do bloco).
- `src/components/ConfigOverlay.tsx`: também a tela "Sincronia git" (`SyncPanel`: estado, usuário e token, sincronizar agora e o QR Code do celular, que o serviço gera; o token só vai, nunca volta). Ver a seção de sincronia do README do serviço.
- `src/useConfig.ts`: a config da página (seções, larguras, favoritos no topo, cidade, canais, a lista única das leituras do Do dia e quantas em rodízio), gravada a cada mudança.
- `src/useTop.tsx`: o topo como área do teclado (`TopModel` em `sections.ts`): tempo, favoritos e "+N".
- `src/favorites.ts` e `src/useFavorites.ts`: os favoritos são a barra de favoritos do Brave (`chrome.bookmarks`). Regras puras
  (teclas 1-0 e Shift+1-0, índice do `bookmarks.move`, migração dos `apps` antigos) e o lado do navegador.
- `src/weather.ts` e `src/useWeather.ts`: a linha do tempo (ícone pelo código WMO, chuva acima de 30% com a parte do
  dia) e a busca (cidade da config ou geolocalização do navegador).
- `src/useToday.tsx`, `src/useMissions.tsx`, `src/useVideos.tsx`, `src/useDaily.tsx`: as seções.
- `src/useFocus.ts`: o foco numa tarefa (o serviço é o dono; a página espelha e consulta), a origem (Projetos) e o
  seletor de dia do Adiar (`components/FocusPostpone.tsx`, também usado no popup).
- `src/useRoutine.ts`: a rotina vinda de `Prática/Rotinas.md`. Cada mudança aparece na hora e vai para o
  checkbox da nota em segundo plano. A virada do dia (histórico e checkboxes zerados) é do serviço.
- `src/rulesEngine.ts`: regras puras da rotina: quais quests cortar quando o bloco começa atrasado
  (`selectQuestsForBlock`, `minutesLate`), se o bloco está na janela dele (`isBlockActiveNow`) e quando
  mostrar o motivo de uma quest esquecida (`neglectMotivation`, a partir do histórico).
- `src/questSession.ts`: a sessão de um bloco (fila, feita/pular/adiar, concluir direto da tela inicial).
- `src/blockVariant.ts`: variante ativa de um bloco (escolha manual, guardada pelo serviço só no dia) a próxima variante (`nextVariantId`, o **V**) e as teclas de
  "Qual variante?" (`reduceVariantChoice`, o **Shift+V**).
- `src/planner.ts`: regras de criar e agendar, em TS puro: o que o criador faz da linha e dos chips
  (`creatorDraft`, `creatorMission`, `toggleKind`), as áreas e épicos como opções (`areaOptions`), a lista de um
  dia para o DayStrip (`dayItems`: rotina e tarefas, com a ordem manual do dia), a ordem nova depois de
  encaixar uma tarefa (`orderWithInsert`) e de onde o mostrador relativo de um bloco parte (`postponeBase`).
- `src/usePlanner.tsx`: os painéis de criar e agendar sobre a página e o que eles gravam: `openCreator()` (o
  criador, ligado ao **Q** por enquanto em `App.tsx`), `schedule(item)` (**A** numa tarefa de Hoje),
  `postponeBlock(id)` (**A** num bloco) e `pickVariant(id)`. Com um painel aberto (`open`), o layout fica em pausa.
- `src/backlog.ts`: regras das tarefas: quais 7 cards mostrar (dias parado + prioridade, rotação a cada
  vista no mesmo dia, adiados escondidos até `reviewOn`), a escada de adiamento (3, 7, 30 dias; 2, 4, 14
  para o quarto mais prioritário) e a prioridade Elo do box de comparação (`orderMatches`, `rankMatches`,
  `priorityRanks` para o "#n de N"). Grupos excluídos no Brave não viram card: esperam numa fila à parte
  (`deletedQueue`), um de cada vez no topo da coluna.
- `src/watchLater.ts`: os 6 vídeos do dia (2 curtos, 2 médios, 2 longos), estáveis por dia, com a rotação
  das tarefas; cada vídeo de canal seguido entra no lugar do primeiro comum (`makeRoomForFollowed`).
- `src/dailyReads.ts`: as leituras do dia de uma nova aba (as fixas e as em rodízio, sorteadas por aba, quantas a
  config mandar) e as regras da lista única de fontes (desligada/fixa/rodízio, excluir, restaurar as padrão, feeds).
- `src/openLink.ts`: o clique com o botão do meio (`auxclick`) nos cards: abre o link em nova aba em segundo plano.
- `src/useDaily.tsx` e `src/useVideos.tsx`: a troca automática (20 s, pausada com a coluna em foco, via `SectionModel.setFocus`)
  e o U em segundo plano (mostra a próxima janela da lista em cache e troca a lista nova quando o serviço termina de ler).
- `src/storage.ts`: só estado de vista no `localStorage` (vez da rotação, cards comparados hoje, qual
  leitura do dia expandir). Nada de dado: perder isso só muda a rotação.
- `src/components/`: telas, só apresentação. `Sheet` (painel modal sobre a página em blur, com as teclas no pé),
  `MissionCreator` (o criador: linha com destaque do parser e chips que viram campos), `Home` (mosaico, modo D, topo como área, expansão com blur,
  teclado e legenda), `TopBar`, `ConfigOverlay` (cada tipo de linha é um `Row`; uma opção nova é um tipo novo), as colunas (`TodayColumn`, `Backlog`, `WatchLaterColumn`,
  `DailyColumn`), `Dashboard` (o bloco da rotina), `QuestScreen` (sessão de um bloco), `VariantPicker` ("Qual variante?"),
  `FocusScreen`, `FocusPopup` e `NoteInput` (foco e o popup da extensão, `index.html?popup`: com foco, os botões Encerrar/Adiar/Ir ao grupo; sem foco, o criador de tarefa).
- `src/components/tempo/`: componentes de tempo puros e reutilizáveis, sem ligação com o serviço: a faixa
  de dias com níveis (`DayStrip`: dia, ordem no dia, hora), o mostrador analógico (`Dial`: relativo para
  adiar, absoluto para a hora, que abre com a hora selecionada e **→** passa ao minuto) e o parser pt-BR do criador de tarefa (`parseMission`: datas, horas, prazo,
  `#área`, aspas). `texto.ts` escreve de volta na linha o que um chip escolheu (`writePiece`, `dateText`). `MissionCreator` aceita `textoInicial` (a linha já começa com esse texto, cursor no fim). A lógica fica em TS puro nos arquivos minúsculos (`dayStrip.ts`, `dial.ts`, `parser.ts`,
  `texto.ts`, `areas.ts`, `datas.ts`), para portar para Android e Wear OS; React e CSS nos maiúsculos. A API está no
  topo de cada arquivo e tudo sai por `index.ts`. Para ver e testar à mão: `npm run dev` e abrir
  `/demo/tempo.html` (fora do build da extensão; parâmetros `today`, `now`, `active`, `keys` no topo de
  `Demo.tsx`, para screenshots).
- Design system (`src/theme/`): `tokens.css` é o único lugar onde cores, raios, sombras, desfoque e durações são escritos (as outras folhas usam só `var(--...)`; um teste em `test/theme.test.ts` falha se aparecer cor, raio em rem/px ou duração literal fora de `theme/`, ou um `var(--x)` sem definição). Três blocos: os tokens-raiz do preset padrão (iguais ao `quests` de `presets.ts`, conferido por teste), os de estrutura (fontes, `--ease`, `--dur-*`, `--radius-*`, `--shadow-*`, `--blur-*`) e os derivados (`--tint-10`, `--color-accent-...`: a cor-base com aquela opacidade, por `color-mix`, para o preset e o destaque chegarem a toda borda e brilho). As cores semânticas têm nome de papel: `--color-accent` (destaque e Side Quests), `--color-priority` (dourado: Main Quests, Arquivo), `--color-late` (rosa: atrasado), `--color-followed` (canal seguido), `--color-pending` (âmbar: espera decisão), `--color-done` (verde). `presets.ts` tem os 5 presets (Quests, Claro, Grafite, Alto contraste, Aurora) como objetos de tokens em TS puro; `theme.ts` resolve preset mais ajustes (`resolveTokens`), checa contraste AA (`contrastProblems`, testado para cada preset e para cada cor que a config aceita) e aplica na `<html>` (`applyTheme`). `main.tsx` aplica o último tema usado (cache no `localStorage`) antes do primeiro paint; `useConfig` reaplica quando a config chega ou muda. `presets.json` é a exportação portátil para o app do celular e o Wear (`npm run tema` regera; um teste falha se divergir). Na config (`,`), a linha **Tema** troca o preset com **←→** (prévia ao vivo, grava na hora); **Enter** abre os ajustes: cor de destaque, fundo (degradê de 2 cores ou imagem por endereço), desfoque dos painéis (0 a 200%) e "Restaurar o preset". Uma cor ou fundo sem contraste suficiente é recusado com o motivo; trocar de preset mantém os ajustes que ainda são legíveis nele.
- Animações: todas usam a curva `--ease` (`theme/tokens.css`) e só `transform`/`opacity`, exceto o crescimento de altura dos sub-itens de um card e da rotina (`grid-template-rows`), que precisa empurrar o que vem abaixo. Durações não mudam.
- `src/useOverlays.tsx`: Projetos, Notas e paleta, carregados sob demanda (`React.lazy`: o CodeMirror fica num
  chunk à parte). Devolve `onOpenProjects`, `onOpenNotes` e `onOpenPalette`, que as teclas P, N e / do
  `Home` chamam.
- `src/vaultApi.ts`: o cliente de `projetos` e `/vault/` (árvore, ler, salvar com versão, renomear, buscar,
  resolver link, anexos como blob URL). A tela não conhece o formato do `Projetos.md`.
  Cada projeto traz `progresso` (concluídas do Arquivo de mesmo título mais as `[x]` do Projetos, sobre o total), contado pelo armazém (`comProgresso`); a lista de Projetos mostra uma barra fina embaixo do nome e `7/12` no projeto atual ou sob o mouse.
- `src/projects.ts`, `src/notesTree.ts`, `src/palette.ts`: regras puras de navegação e ordem das três telas. Em `projects.ts`,
  as de Projetos: linhas visíveis, reordenar, indentar (`indentTarget`, `outdentTarget`), "mover para" (`moveTargets`),
  ordem e marcas dos projetos (`areaReorderTarget`, `toggleMark`, `markedAreas`) e o projeto concluído (`isProjectDone`). Em `notesTree.ts`: o que Notas esconde (`Prática/`) e `planMove`, que transforma Shift+setas num pedido de `POST /vault/mover`.
- `NotesOverlay` recebe `onOpenTask(id)` (de `useOverlays`, que abre Projetos naquela tarefa): é a ponte da tecla Alt+T de uma nota para a tarefa que a linka.
- `src/useUndo.ts` e `src/components/Snackbar.tsx`: o Ctrl+Z genérico. A tela chama `push(rótulo, desfazer)` depois de uma ação
  destrutiva ou estrutural; o `Snackbar` mostra "<rótulo> · Ctrl+Z desfaz" por ~6 s e o Ctrl+Z (fora de campos de texto) ou o
  botão roda o `desfazer`. Só a última ação, sem histórico. Em Projetos o `desfazer` chama o serviço (`undoAction`, com o token
  que a própria ação devolveu); qualquer tela pode usar o hook com a sua própria função.
- `src/noteText.ts` e `src/noteSync.ts`: texto de nota (frontmatter, wikilinks, embeds) e o conflito ao salvar
  (merge de 3 vias por linha, ou cópia de conflito).
- `src/components/Overlay.tsx`: a moldura com blur e legenda. `ProjectsOverlay`, `NotesOverlay`, `Palette`: as telas. `ProjectsOverlay` também é o Arquivo (`A`: outra árvore, `?arquivo=1`, mesma tela com outra borda).
- `src/components/editor/`: o editor de notas em CodeMirror 6 com `@lezer/markdown` (sem `lang-markdown`, que
  traz html/js/css): gramática com wikilinks e embeds (`markdownLang.ts`), listas e tarefas (`markdownEdit.ts`),
  live preview por decorações, com a linha do cursor crua (`livePreview.ts`), e o componente que salva com
  debounce e acompanha mudanças de fora (`NoteEditor.tsx`).
- `test/`: testes unitários das regras, da sessão, dos componentes de tempo (`tempo*.test.ts`), das três telas
  (`projects`, `notes`) e do live preview (`livePreview.test.ts`).

## Decisões de design

Estão nos comentários de `types.ts` e `rulesEngine.ts`, no ponto em que cada uma foi tomada.
