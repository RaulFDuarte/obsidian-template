# Flow Brave

Cada grupo de abas do Brave vira uma nota em `Prática/Tarefas/Brave/` e uma tarefa em `Projetos`. Editar qualquer lado muda o outro.

## Instalar

1. `.agents/brave/instalar.sh` (dependências e serviço de usuário systemd)
2. `brave://extensions` > Modo do desenvolvedor > Carregar sem compactação > `.agents/brave/extension`. Na primeira nova aba, o Brave pergunta se mantém a mudança feita pela extensão: mantenha.
3. `brave://settings/getStarted` > **Continuar de onde parou**. Sem isso, todo grupo fecha ao reiniciar.
4. Para editar grupos fechados, inicie o Brave com `--force-renderer-accessibility=form-controls`. No GNOME: copie `brave_brave.desktop` (no snap, em `/var/lib/snapd/desktop/applications/`) para `~/.local/share/applications/` e acrescente a flag às linhas `Exec=`. Requer `python3-gi` e interface em pt-BR.

Log: `journalctl --user -u flow-brave -f`. Testes: `npm test` (serviço e nova aba) e `npm run e2e` (abre um Brave isolado; screenshots da nova aba em `$FLOW_BRAVE_FOTOS`, padrão `/tmp/flow-brave-e2e`; `FLOW_BRAVE_E2E_PORTAS=<n>` desloca as portas para rodar dois ao mesmo tempo).

## Nova aba

**Foco na página e barra de endereço.** Uma nova aba (Ctrl+T) nasce com o teclado na barra do navegador, e uma página de override não muda isso. O service worker (`sw.js`) troca então a aba, ainda em branco, por `chrome-extension://.../quests/index.html` (`tabs.update`) e o Quests desenha a própria barra de endereço no topo, entre o relógio e os favoritos, já com o teclado nela (uma vez por carga da página; páginas de tarefa e o popup não pegam o teclado). Efeitos aceitos: a barra do navegador mostra a URL da extensão, a aba carrega a página duas vezes (a do override e a trocada), e Voltar leva a `chrome://newtab`. O foco da página (e o piscar) só se confere no Brave real: o e2e `FLOW_BRAVE_E2E_SO=endereco` registra `document.hasFocus()`. Se a troca não passar o teclado à página, o plano B é fechar a aba e criar outra já com a URL da extensão. Permissões novas (`history`, `topSites`, `search`): o Brave desativa a extensão até aceitar o aviso em `brave://extensions`.

Barra: Enter navega na própria aba, **Alt+Enter** em nova aba. O que não é endereço (sem esquema, `localhost`, IP, `host:porta` ou domínio com TLD; `readme.md`, `node.js` e similares são pesquisa) vai à pesquisa padrão do navegador (`chrome.search`). Sugestões: abas abertas ("Mudar para a aba", que fecha a nova aba em branco), favoritos, histórico e mais visitados, sem repetir página; o prefixo de um site já visitado se completa na própria barra (selecionado; **→**, **End** ou **Tab** aceitam) e vira a primeira linha, seguida de "Pesquisar ...". **↑↓** escolhem, **Shift+Del** esquece do histórico, **Esc** fecha as sugestões e, sem elas (ou com **↓**), devolve o teclado ao mosaico. **Ctrl+L**, **F6** e **Alt+D** voltam à barra; **↑** nos favoritos também. As teclas de uma letra só valem fora da barra, e a legenda mostra as da barra enquanto ela tem o teclado. Regras em `quests/src/address.ts` (testadas), chamadas do navegador em `useAddress.ts`.

A nova aba do Brave é um app independente (código em `quests/`, build em `extension/quests/`). As regras (quais cards, quanto adiar, como a prioridade muda) ficam no app; aqui só se servem o app e os dados.

- **Topo (sempre):** relógio, data e o tempo de hoje à esquerda; os favoritos à direita. Fundo com o degradê da nova aba do Brave.
  - **Favoritos** são a barra de favoritos do Brave (os links da raiz dela, sem pastas nem bookmarklets, na ordem do navegador, com o ícone do site pelo cache). Adicionar, renomear e remover é no Brave. **1** a **9** e **0** abrem os 10 primeiros, **Shift+1** a **0** os 11 a 20, de qualquer lugar da página. O topo mostra os 10 primeiros (config "Favoritos no topo", de 10 a 20) e um **+N** com o resto. Reordenar: arrastar o ícone, ou **Shift+←→** com ele selecionado; a ordem vai para a própria barra. Os `apps` da config antiga migram uma vez para o fim da barra (sem repetir endereço), e a chave sai da config.
  - **Teclado:** **↑** no início de uma seção (ou do centro, no modo D) sobe ao topo, **←→** andam, **Enter** abre (no tempo, abre a busca de cidade; no **+N**, a lista do resto, com **↑↓**, **Shift+↑↓** e **Esc**), **↓** ou **Esc** voltam.
  - **Tempo:** uma linha abaixo da data, `⛅ 18–27° · 🌧 60% à tarde`, da Open-Meteo (sem chave). A chuva só aparece quando alguma parte do que resta do dia passa de 30%, com o nome dela. O lugar é a cidade da config; sem ela, a localização do navegador. Passar o mouse ou selecionar mostra o lugar. O serviço guarda cada lugar por 1 hora.
- **Mosaico (padrão):** as seções lado a lado, cada uma com a largura da config em colunas (uma coluna é 1/12 da página). A soma pode passar de 12: a linha rola para o lado, só o necessário para a seção ativa ficar inteira à vista (o topo e a legenda ficam parados). **←→** (ou H/L) trocam de seção, **↑↓** (ou J/K) andam nela. Os títulos **HOJE** e **TAREFAS** também são paradas do teclado (**↑** no primeiro item): em HOJE, **Ctrl+←→** alternam dia, semana e mês e **R** volta para hoje; em TAREFAS, **Enter** cria uma tarefa. Uma seção estreita (largura 2, como Do dia) se expande sobre as vizinhas, opaca e acima do resto em blur, enquanto está em foco (teclado ou mouse); **Esc** recolhe. Os títulos dos cards de Hoje e de Tarefas ocupam no máximo 2 linhas (reticências). O card selecionado cresce em altura e empurra os de baixo: título inteiro e os sub-itens (checkboxes e bullets do Projetos, as primeiras abas da nota do grupo ou as tarefas do bloco). A legenda embaixo mostra as teclas da área ativa.
- **Teclas globais** (fora de campos, overlays e modos locais como o fantasma): **Q** cria tarefa (com um dia futuro selecionado em Hoje, a linha já começa com a data, como `21/12 `), **D**, **W** (ou **S**) e **M** mostram Hoje no dia, na semana e no mês, **P** abre Projetos, **N** Notas e recursos e **/** a paleta.
- **"Uma coisa agora" (modo D):** substitui o mosaico quando há foco numa tarefa ou um bloco de rotina na janela dele (com tarefas por fazer). O foco (ou o bloco) fica no centro e cada seção vira um resumo embaixo. **↓** no fim do centro foca o primeiro resumo, **←→** passam de um a outro; o resumo em foco (ou sob o mouse) cresce para cima na coluna inteira, com o resto em blur, sem Enter. **Esc** (ou **↑** no topo da lista) volta ao centro. A semana e o mês de Hoje abrem largos, no meio da página. No bloco: **C**/**Espaço** concluem ou desmarcam, **Enter** inicia, **A** adia (só hoje), **V** passa para a próxima variante (circular), **Shift+V** abre "Qual variante?", **Esc** volta ao mosaico só nesta aba (uma nova aba na janela do bloco volta a abrir nele). **Enter** num bloco já concluído em Hoje abre o bloco assim mesmo, para desmarcar tarefas. O bloco abre com uma animação suave de altura e opacidade. No foco (botões Encerrar, Adiar e Ir ao grupo): **Esc** encerra (no campo de nota, o primeiro Esc limpa o rascunho e o seguinte sai do campo), **A** adia, **G** vai ao grupo, **I** escreve uma nota.
- **Hoje:** blocos da rotina (`Prática/Rotinas.md`) e a agenda (tarefas do Projetos com ⏳ ou 📅 hoje, e as atrasadas), por horário. Um horário no texto da tarefa ("Dentista 9h", "às 14:30") vira a hora dela; sem horário, ela fica no "agora". **C** conclui (`[x]` e ✅ no Projetos), **Enter** inicia o bloco ou abre a tarefa como tarefa (o mesmo fluxo de Tarefas: sem grupo, o grupo nasce da aba, mantendo ⏳/📅). **A** adia conforme o tipo: numa tarefa ou tarefa, a faixa de dias (**←→** dia, **Shift+←→** semana, **↓** a ordem no dia entre as tarefas e os blocos da rotina, **↓** de novo a hora no mostrador; **Enter** grava ⏳, a hora e a ordem do dia); num bloco da rotina, o mostrador relativo (**←→** gira, **Enter** sem girar = +30 min), que vale só para hoje e mostra "adiado de 12:00". **V** passa para a próxima variante (circular) e **Shift+V** abre "Qual variante?" (**↑↓**, **1**-**9**, **Enter**, **Esc**); a variante do dia aparece no cabeçalho do bloco.
  - **Dia selecionado:** a vista (dia, semana, mês) e o dia são independentes. **Ctrl+←→** navegam o período da vista (um dia, uma semana, um mês), **←→** andam entre os dias nas vistas Semana e Mês, e trocar de vista (**D**, **W**/**S**, **M** ou os botões) mantém o dia. **R** (ou um clique em HOJE) volta para hoje em qualquer vista. Num dia que não é hoje, a vista Dia mostra a rotina e as tarefas com ⏳ ou 📅 daquele dia, e o cabeçalho diz qual é. Toda nova aba abre na vista Dia, em hoje (nada disso é guardado entre abas).
  - **Mover a tarefa selecionada (dia, semana e mês):** **Shift+←→** a levam para o dia anterior ou seguinte (grava o ⏳ e a põe por último na ordem desse dia; dias passados não valem) e a seleção vai junto; **Shift+↑↓** a sobem ou descem na ordem do dia (`Prática/.ordem-do-dia.json`, a mesma de Semana e Mês). A ordem manual vale só entre tarefas: os blocos da rotina ficam no horário deles. **Enter** abre a tarefa como tarefa nas três vistas.
  - **Semana (W):** uma coluna por dia (8 colunas do mosaico), com a rotina, as tarefas com ⏳ e os prazos 📅 em ordem e o horário como etiqueta. A ordem de cada dia é a manual (`Prática/.ordem-do-dia.json`, a mesma do calendário do Painel); o resto vai por horário, e a rotina entra pelo horário dela (uma tarefa sem hora fica onde foi posta). **←→** andam pelos dias (na borda, vão à seção vizinha), **↑↓** pelos itens, **Ctrl+←→** trocam de semana, **C** conclui. Na config de Hoje, "Semana em grade horária" troca a lista pela grade das horas (`semanaGrade`).
  - **Mês (M):** a grade das semanas com o número da semana ao lado, hoje e o fim de semana destacados, e cada semana tão alta quanto o dia mais cheio dela (todo item é um chip, sem "+N"). **↑↓** andam por semana, **Tab** passa de um chip a outro dentro do dia, **Ctrl+←→** trocam de mês, **Enter** abre a tarefa selecionada como tarefa (num dia vazio, abre a semana dele), **S** (ou clique duplo no dia) abre a semana do dia. A semana começa no `weekStart` do `flow.config.json` (`mon`, `sun`...) ou, sem ele, no do idioma do navegador.
  - **Levar ao calendário (Shift+→ num card de Tarefas, ou o botão Agendar):** o card fica esmaecido em Tarefas e um fantasma dele anda pelo calendário, na vista que estiver aberta. **←→** dia, **↑↓** posição no dia, **Shift+↑↓** uma semana, **Tab** alterna ⏳ agendar e 📅 prazo, **Enter** grava (a data e a ordem do dia), **Esc** desiste sem gravar nada. Com o mouse, arrastar o card e soltar num dia (**Alt** ao soltar = prazo).
- **Criar tarefa (Q, ou Enter no título TAREFAS):** uma linha só, lida enquanto se digita por um parser sem IA (`amanhã`, `sexta`, `12/12`, `em 3 dias` viram ⏳; `9h`, `14:30` a hora; `até sexta` o 📅; `#saú` a área ou `#área/épico`; texto entre aspas fica como está), com o que ele reconheceu destacado e em chips embaixo. **Tab** entra nos chips, que viram campos: o dia abre a faixa de dias (com ordem e hora), a hora o mostrador, a área uma busca nas áreas e épicos do Projetos; **Espaço** no dia troca ⏳ Agendar e 📅 Prazo, **Del** limpa. Escolher num chip escreve na linha, para ensinar a sintaxe (`amanhã`, `21/12`, `25/12/2027` para outro ano, `14:30`, `até 21/12`, `#área`); trocar o chip substitui o trecho em vez de acumular, **Del** o tira, e a linha continua sendo a fonte da verdade (só o que a linha não comporta, como um trecho entre aspas, fica no chip). No mostrador da hora, **←→** alternam hora e minuto, **↑↓** aumentam e diminuem (hora 1 h, minuto 5 min, **Shift** 1 min), números digitados definem o selecionado (`1` `4` `3` `0` = 14:30), **Tab** troca manhã/tarde, e o mouse seleciona o número clicado (hora ou minuto no visor; os números do relógio dão o valor ao selecionado). **Enter** cria de qualquer ponto (no fim da área, ou em 📋️ Sem Categoria, com ➕ e 🆔), **Esc** volta à linha e depois fecha.
- **Tarefas:** uma lista só com os grupos do Brave e as tarefas sem data do Projetos (folhas abertas, sem ⏳/📅 nem no épico; o épico aparece no card). 7 cards por vez. **Enter** abre a tarefa em foco: a própria nova aba (já no modo D) entra no grupo, em primeiro lugar, como a página da tarefa (`quests/index.html?missao=<id>`), e nenhuma aba extra é criada. Grupo fechado abre pelo botão do Brave e recebe a aba; numa tarefa sem grupo, o grupo nasce da aba (a linha do Projetos passa a ser a do grupo, e o texto de antes fica na nota, em `tarefa:`). **Shift+→** leva o card ao calendário de Hoje (veja acima): com a data gravada, ele sai de Tarefas. **A** adia. **I** abre as notas do card (seção `## Notas`) com um campo para escrever outra (**Enter** salva, **Esc** fecha); uma tarefa só tem notas depois de virar grupo.
- **Grupo excluído no Brave** (apagado, não fechado: fechar é só adiar): a tarefa vira `[/]` e a nota fica onde está, com `excluido:` (a hora). No topo de Tarefas aparece um card de cada vez, com borda âmbar tracejada ("⚠ GRUPO EXCLUÍDO · CONCLUIU?"), o título, quantas abas a nota guarda e há quanto tempo foi excluído. **C** conclui (`[x]` e a nota vai para `Arquivo/Brave/`), **Enter** reabre agora (o grupo nasce da aba, com as abas da nota depois dela, e entra em foco) e **Espaço** mantém como tarefa comum (`[ ]`; o grupo nasce de novo no próximo **Enter**). Nenhuma tela mostra horas ou limite por dia: a capacidade é variável e fica oculta.
- **Prioridade (box de comparação):** **Shift+↑↓** (ou arrastar) num card o leva ao box dourado no topo; outros cards entram do mesmo jeito. Dentro do box, Shift+↑↓ reordena (mais importante no topo), **Esc** (ou arrastar para fora) tira, **Enter** (ou "Confirmar ordem") confirma, com pelo menos 2 cards. Só a confirmação grava: cada par do box vira uma partida Elo. Nos grupos, o resultado vai para `prioridade:` (padrão 1500) no frontmatter; nas tarefas, para o estado do serviço (`<hash>-missoes.json`, junto do adiamento), porque a linha do Projetos não tem onde guardar. Os cards mostram a variação (▲ 12) e a posição (#7 de 41) por um instante e saem da tela de hoje. Para ver no Obsidian, o serviço mantém `ranking:` nas notas comparadas e põe `🏅3` na tarefa delas em `Prática/Projetos.md`, depois do 🟢/⚪ (não `#3`, que o Tasks leria como tag). A escolha dos cards soma dias parado com prioridade (20 pontos valem 1 dia). Adiar empurra 3, 7 e 30 dias; para o quarto mais prioritário (acima de 1500), 2, 4 e 14.
- **Ids das tarefas:** toda escrita numa tarefa (agendar, concluir, virar grupo) põe `🆔 xxxxxx` (o campo do Tasks) na linha, para ela continuar a mesma tarefa depois de editada. Sem 🆔, o id vem da seção, dos pais e do texto.
- **Foco:** abre o grupo (ou o foca), mostra o timer no centro e dá play no brain.fm. Durante o foco, toda nova aba cai no modo D, e o ícone da extensão mostra os minutos (`25m`). **Alt+Q** (ou clicar no ícone) abre o popup de qualquer aba (é o `_execute_action` da extensão; para trocar a tecla: `brave://extensions/shortcuts`). Com foco, o popup tem nota (Enter salva), **Esc** (ou Alt+E) encerra, Alt+A adia, Alt+G vai ao grupo. Sem foco, o popup é o criador de tarefa (a mesma linha do **Q**: Enter cria e fecha, Esc fecha). **Adiar** (na página e no popup) abre o seletor de dia (o mesmo do **A** em Hoje, a partir de amanhã, abrindo no degrau da escada de adiamentos) e só depois grava o dia, encerra e fecha o grupo; a hora do seletor (nível da hora, que abre com a hora selecionada e **→** passa ao minuto) é guardada junto: `revisar: 2026-12-05 14:30` na nota, e o card só volta à lista a partir dessa hora. Um grupo adiado fica salvo, com a nota, mesmo que só tivesse a aba da tarefa. Se o foco começou em **Projetos** (Enter numa tarefa lá), encerrar leva a primeira nova aba de volta a Projetos, na mesma tarefa (o serviço guarda a origem por 20 s, só para essa ponte). Encerrar pausa o brain.fm, tira a página da tarefa do grupo (ela volta a ser uma nova aba comum) e fecha o grupo salvo (nunca apaga). Se o grupo só tinha essa aba e a nota não guarda mais nada, encerrar desfaz a tarefa: o grupo some, a nota é apagada e a linha do Projetos volta a ser a tarefa de antes (com 🆔 e as datas de agora). Com notas na nota, o grupo fecha com a página dentro, e uma nova aba comum fica no lugar dela (o navegador não cai noutra aba). O serviço confere com o navegador, e não só com o ciclo, se o grupo está aberto: focar e encerrar logo em seguida também o fecha. Fechar o grupo à mão também encerra o foco (a página da tarefa fecha junto).
- **Notas do grupo:** vão para a nota dele, na seção `## Notas`, como `- AAAA-MM-DD HH:mm texto`. Como começam com data, nunca viram abas.
- **Assistir mais tarde:** a extensão lê o "Assistir mais tarde" com a sua sessão (a API pública não dá acesso a essa lista), no máximo uma vez por dia, com cache em `~/.local/state/flow-brave/<hash>-youtube.json`. Mostra no máximo 6 vídeos (2 de até 10 min, 2 de 10 a 25, 2 acima de 25). No topo, com borda rosa, o vídeo mais novo (da última semana) de cada canal seguido (config `canais`, lido do feed público do canal a cada 3 horas); cada um entra no lugar do primeiro vídeo comum, sem aumentar a lista. **Enter** assiste, **R** remove da playlist (ou dispensa de vez o do canal seguido), **A** pula (a mesma tecla de adiar tarefa). Os removidos ficam em `Prática/Tarefas/YouTube WL.md`. **U** é tão rápido quanto o F5: mostra na hora a próxima janela da lista que já está em cache e, em segundo plano, manda ler o YouTube de novo (ler 1000+ vídeos leva uns 15 s; a ação `atualizar` só dispara a leitura e responde, e a página pergunta até `atualizando` acabar, com "ATUALIZANDO…" no título da coluna); quando a lista nova chega, ela troca a antiga sem tela de carregando (a leitura que falha mantém a lista e avisa). Os canais seguidos entram na mesma releitura. Clique com o botão do meio (roda) num vídeo abre em nova aba, em segundo plano. Uma falha vira mensagem com a ação e **U** tenta de novo. Depois de um deploy, o serviço compara a versão da extensão com a do manifest e avisa para recarregá-la.
- **Do dia:** nove fontes embutidas e os feeds extras da config. O "Artigo em destaque" da página principal da pt.wikipedia (resumo inteiro e imagem, pela API de parse), o enunciado do desafio do dia do LeetCode (até antes do primeiro exemplo), a foto astronômica do dia da NASA (imagem e explicação), o post mais votado do Hacker News nas últimas 24 h (com os comentários em **C**), um artigo aleatório da Inovação Tecnológica e o mais novo da Revista Pesquisa FAPESP, do The Pragmatic Engineer, do .NET Blog e da Quanta. As fontes embutidas e os feeds extras são uma lista só (config `leituras`), e cada uma tem **três estados**: **desligada** (não é buscada), **fixa** (aparece sempre, até 9) ou **em rodízio** (a config `leiturasEmRodizio`, de 1 a 5, diz quantas aparecem ao mesmo tempo, sorteadas a cada nova aba; padrão 1). Sem a chave `leituras`, vale o formato antigo (`feeds` e `leiturasFixas`), migrado sem perder a escolha: Wikipedia e LeetCode fixas, o resto em rodízio. Uma embutida pode ser excluída da lista e voltar com "Restaurar fontes padrão". Uma leitura expandida (a imagem inteira, sem corte, numa caixa com altura e largura máximas, centralizada; depois o texto) e as outras recolhidas; cada nova aba expande a próxima, e a expandida troca sozinha a cada 20 s, parando enquanto a coluna está em foco (mouse ou teclado; a contagem recomeça ao soltar). Sair com o mouse da janela, ou perder o foco da janela, recolhe a leitura expandida. Clique com o botão do meio num artigo ou nos comentários abre em nova aba, em segundo plano. Cada fonte é buscada uma vez por dia, todas em paralelo; uma falha só tira aquela. **U** força.
- **"Parado há":** vem do último uso visto pelo serviço (aba do grupo ativada ou grupo aberto pela nova aba, em `<hash>-tocados.json`); sem registro, do mtime da nota. Numa tarefa, da data ➕ ou de quando apareceu pela primeira vez.
- **Projetos, Notas e paleta (P, N e /):** três telas sobre a página, com blur, só teclado e legenda embaixo. Usam só a API do serviço (`/secao/projetos`, `/acao/projetos`, `/vault/`), nunca o formato do `Projetos.md`.
  - **Projetos (P):** os projetos (as áreas `##` do Projetos.md) à esquerda, as tarefas (com épicos e subtarefas) à direita. **Esc** com um projeto aberto volta à lista dos projetos (outro **Esc** fecha a tela). Na **lista de projetos**: **↑↓** andam, **Shift+↑↓** reordenam (grava a ordem das seções), **→**/**Enter** abrem, **Espaço** (ou Ctrl+clique) marca e **G** agrupa os marcados num projeto novo (pede o título; cada projeto marcado vira uma tarefa dele, com as tarefas que tinha como subtarefas), **+** (ou o botão "Novo projeto") cria um projeto, **Q** cria uma tarefa nele, **A** abre o Arquivo. Um projeto com todas as tarefas concluídas fica verde e **Del** o arquiva. Dentro de um projeto: **Q** cria com o parser de tarefa (datas, `#área`; o botão **+** do cabeçalho e a linha vazia no fim criam com o mouse), **E**/**F2** edita no lugar (num grupo, renomeia a nota), **C** conclui, **D** agenda pela faixa de dias, **Shift+D** dá prazo, **X** tira as datas, **Shift+↑↓** reordena entre as irmãs, **Shift+→** faz da tarefa subtarefa da de cima (indenta no arquivo) e **Shift+←** sobe um nível, **M** abre "mover para…" (busca em todos os projetos e épicos), **Shift+P** promove a tarefa a projeto (as subtarefas viram tarefas dele), **Del** apaga (com confirmação), **I** abre a nota, **F** mostra as concluídas, **Enter** abre a tarefa. **Ctrl+Z** desfaz a última ação de arquivar, apagar, agrupar, promover, indentar ou mover (snackbar de uns 6 s); reordenar de um em um não pede desfazer (a tecla contrária volta).
  - **Arquivo (A, dentro de Projetos):** a mesma tela, com a borda dourada, sobre `Recursos/Arquivo.md` (o mesmo formato do Projetos; é onde o botão "Arquivar concluídas" do Obsidian também põe). Os projetos arquivados entram lá com o mesmo título, e as tarefas de grupos do Brave que já foram para `Arquivo/Brave/` aparecem em "Sem Categoria" quando não há categoria. Só leitura, menos apagar: **Del** pede confirmação duas vezes (**Enter**, **Enter**) e apaga de vez (a nota em `Arquivo/Brave/` fica onde está). **I**/**Enter** abre a nota, **Esc** volta (primeiro à lista, depois a Projetos). O serviço guarda só a última ação para o Ctrl+Z, em memória: reiniciar o serviço ou mudar a mesma linha por fora a torna impossível (mudanças em outras linhas, como as do ciclo ou do Obsidian, não atrapalham).
  - **Notas (N):** busca por nome e conteúdo em cima, a árvore do vault embaixo e o editor com live preview (títulos, negrito, links, wikilinks e checkboxes clicáveis, imagens, `![[embeds]]`, frontmatter recolhido; Dataview e Tasks aparecem como código). Salva sozinho depois de uma pausa; se a nota mudou fora, junta as duas versões e, quando não dá, guarda o seu texto numa cópia `X (conflito AAAA-MM-DD HHhMM).md`. **Ctrl+Enter** segue o link ou marca a tarefa, **Alt+←** volta, **F2** renomeia (atualizando os links). Um wikilink para nota que não existe a cria ao digitar. A pasta `Prática/` (inclusive as notas dos grupos de abas) não aparece na árvore, na busca nem na paleta. **Ordem e lugar livres:** na árvore, **Shift+↑↓** troca a nota (ou pasta) com a irmã de cima ou de baixo, **Shift+←** a tira da pasta (vai para logo depois dela) e **Shift+→** a põe no fim da pasta irmã de cima; mudar de pasta atualiza os links como o F2, e a ordem fica em `Recursos/.ordem-notas.json`. **Tarefas da nota:** no topo, as tarefas do Projetos que linkam a nota; **Alt+T** vai até a tarefa em Projetos (com mais de uma, uma lista com **↑↓**, **1**-**9**, **Enter**). É Alt+T e não Ctrl+T porque o navegador não entrega Ctrl+T à página. **Arquivos que não são Markdown:** `.pdf` abre numa aba nova, no visualizador do navegador; `.csv`, `.json`, `.txt`, código etc. abrem como texto cru, monoespaçado, só leitura (até 2 MB, sem binários).
  - **Paleta (/):** vai para telas, áreas, épicos, tarefas e notas pelo nome.
- **brain.fm:** a extensão procura uma aba de `my.brain.fm` (deixe-a fixada) e clica no play ou na pausa; sem aba, abre uma fixada. Se não achar o botão, só avisa no rodapé.

### Seções e config

**,** (vírgula) abre a config sobre a página, só teclado, com a lista rolando junto da seleção: **Espaço** liga/desliga a seção, **Shift+↑↓** muda a ordem, **Enter** abre as opções dela (largura com **←→**; em Do dia, "Em rodízio ao mesmo tempo" com **←→** e a lista única de fontes: **Espaço** cicla desligada, fixa e em rodízio, **Shift+↑↓** muda a ordem, **X** exclui, **Enter** edita um feed extra, "Adicionar feed" e "Restaurar fontes padrão"; em Assistir mais tarde, os canais seguidos: **Enter** edita, **X** remove, "Adicionar canal"). Abaixo das seções, o topo ("Favoritos no topo" com **←→**; "Cidade do tempo": **Enter** busca pelo nome na geocoding da Open-Meteo, **X** volta à localização do navegador). A legenda da config reserva sempre duas linhas, para o painel não mudar de tamanho conforme a linha selecionada. Nas opções de Hoje, "Semana em grade horária" (**Espaço**). Toda mudança é gravada na hora em `.agents/flow.config.json`, chave `brave` (modelo em `flow.config.example.json`):

```json
"brave": {
  "secoes": [
    { "id": "hoje", "ativa": true, "largura": 3 },
    { "id": "missoes", "ativa": true, "largura": 4 },
    { "id": "youtube", "ativa": false, "largura": 3 },
    { "id": "dodia", "ativa": true, "largura": 2 }
  ],
  "favoritosNoTopo": 10,
  "cidade": { "nome": "Santo André", "regiao": "São Paulo, Brasil", "lat": -23.66, "lon": -46.53 },
  "canais": [{ "url": "https://www.youtube.com/@TwoMinutePapers" }],
  "leituras": [
    { "id": "wikipedia", "estado": "fixa" },
    { "id": "leetcode", "estado": "fixa" },
    { "id": "hn", "estado": "rodizio" },
    { "id": "apod", "estado": "desligada" },
    { "nome": "Boletim", "url": "https://exemplo.org/feed.xml", "estado": "fixa" }
  ],
  "leiturasEmRodizio": 1,
  "semanaGrade": false,
  "tema": { "preset": "quests" }
}
```

Seção desligada não é buscada e sai do teclado; sem a chave, todas aparecem com a largura padrão (Hoje 3, Tarefas 4, Assistir mais tarde 3, Do dia 2). Os nomes antigos (`rotina`, `backlog`) continuam valendo. É config de ambiente: cada vault (o do PC do trabalho, por exemplo) tem a sua, fora do template público. Só o serviço grava o arquivo (`POST /config`), preservando as outras chaves. Um canal pode ser o endereço `@nome`, `/channel/UC…` ou o próprio feed.

### Rotinas

Os blocos vêm de `Prática/Rotinas.md`. Sem a nota, a coluna Hoje mostra uma dica.

```markdown
## Almoço 12:00
- [ ] Beber água ⭐
- [ ] Alongar por 5 minutos (motivo:: Corpo solto agora = mais energia.)

### Almoço curto (reunião)
- Beber água
```

- `## Título HH:mm` abre um bloco, que aparece de 15 minutos antes do horário até 2 horas depois. A lista de checkboxes é o bloco inteiro, na ordem em que se faz; a ordem também decide o que sai primeiro quando o bloco começa atrasado.
- `⭐` no fim marca a tarefa principal. `(motivo:: texto)` aparece quando a tarefa nunca foi feita ou passou 14 dias sem ser feita.
- `### Variante` com uma lista simples de títulos é um jeito mais curto do bloco. A escolha na nova aba vale só para o dia.
- Estados: `[ ]` pendente, `[x]` feita, `[-]` pulada, `[>]` adiada, `[?]` aguardando. A nova aba marca a nota, e marcar no Obsidian também vale (a data `✅` do plugin Tasks é ignorada).
- **Virada do dia:** no primeiro minuto de um dia novo com o serviço rodando (ou na primeira leitura), o dia anterior vai para `Recursos/Rotinas/historico.csv`, uma linha por tarefa: `data,bloco,variante,tarefa,concluida,hora`. Entram as tarefas da variante do dia e as feitas fora dela; `hora` só existe quando a tarefa foi marcada pela nova aba. Depois, os checkboxes voltam a `[ ]`, menos os `[?]`. A "última vez feita" de cada tarefa sai desse histórico.
- O dia, a variante escolhida, o horário de cada bloco adiado hoje (**A** em Hoje; a nota não muda e a virada do dia o esquece; a API devolve `horario` já adiado e `horarioOriginal`) e a hora de cada marcação ficam em `~/.local/state/flow-brave/<hash>-rotina.json`.

Depois de mudar a nova aba: `npm run quests` aqui (compila `quests/`) e recarregue a extensão. O build fica versionado para a nova aba funcionar num PC que só recebeu o vault, sem build. `quests/docs/` fica fora do template público.

API (mesma porta e mesma regra de origem do WebSocket): `GET /secao/<id>` devolve os dados de uma seção e `POST /acao/<id>` executa uma ação dela, com `{ "acao": ..., ... }` no corpo. Fonte de seção desligada ou inexistente responde 404. As ações de cada fonte (formatos em `fontes/`):

| Fonte | Seção da config | Ações |
|---|---|---|
| `foco` | (sempre ligada) | `encerrar`, `irAoGrupo`, `retornoLido` |
| `missoes` | `missoes` | `abrir` (com `aba`, o id da aba que vira a página da tarefa; aceita também a tarefa agendada de Hoje), `adiar`, `nota`, `priorizar`, `agendar`, `concluir` e `manter` (grupo excluído) |
| `agenda` | `hoje` | `concluir` |
| `rotina` | `hoje` | `marcar`, `variante`, `adiar` (`bloco`, `horario` "HH:mm" ou `null`: só hoje) |
| `youtube` | `youtube` | `remover`, `atualizar`, `dispensar` |
| `dodia` | `dodia` | `atualizar` |
| `tempo` | (sempre ligada) | nenhuma; `GET /secao/tempo` (cidade da config), `?lat=&lon=` (sem cidade) e `?busca=nome` (cidades) |
| `projetos` | (sempre ligada) | `criar`, `editar`, `concluir`, `reabrir`, `agendar`, `mover`, `reordenar`, `excluir`, `ordem` |

`GET /config` e `POST /config` leem e gravam a chave `brave` do `flow.config.json` (o `GET` traz também `inicioSemana`, o `weekStart` da raiz como 0 = domingo, ou `null`; corpo validado: `semanaGrade` booleano e opcional, todas as seções conhecidas, uma vez cada, com largura de 2 a 12, `favoritosNoTopo` de 10 a 20, `cidade` válida ou `null`, a lista `canais` (e, só até a migração, `apps`), `leituras` (cada uma `{ id, estado }` de uma fonte embutida: `wikipedia`, `leetcode`, `apod`, `hn`, `inovacao`, `fapesp`, `pragmatic`, `dotnet`, `quanta`; ou `{ nome, url, estado }` de um feed extra; estado `desligada`, `fixa` ou `rodizio`, sem repetir, até 9 fixas; uma embutida que não está na lista foi excluída) e `leiturasEmRodizio` de 1 a 5; `tema` opcional: `{ preset, acento?, fundo?, desfoque? }`, com `preset` um de `quests`, `claro`, `grafite`, `contraste`, `aurora`, `acento` uma cor `#rrggbb`, `fundo` `{ tipo: "degrade", de, para }` ou `{ tipo: "imagem", url }` e `desfoque` de 0 a 200 em passos de 25; sem ele vale o preset `quests`). Para criar uma seção: a fonte em `fontes/` (`dados()` e `acoes`; `comCache` de `fontes/base.mjs` quando a busca é cara ou remota), registrá-la em `servico.mjs` (e em `SECAO_DA_FONTE`), o id e a largura padrão em `LARGURAS` (`config.mjs`), e o lado da página (`quests/README.md`). Os testes trocam o endereço de cada leitura do dia por `FLOW_BRAVE_<ID>` (`FLOW_BRAVE_WIKIPEDIA`, `FLOW_BRAVE_LEETCODE`, `FLOW_BRAVE_HN`...; os padrões estão em `URLS_PADRAO`, `fontes/dodia.mjs`). Os parsers são testados contra respostas reais gravadas em `test/fixtures/dodia/`. A Open-Meteo, por `FLOW_BRAVE_OPENMETEO` e `FLOW_BRAVE_GEOCODING`.

### Tarefas e projetos (`projetos`)

O banco das telas de projetos, do criador e do calendário. A API fala de **tarefas** com id estável; onde cada uma mora (hoje, uma linha de tarefa em `Prática/Projetos.md`) fica no armazém `armazem/projetos-md.mjs`, a única parte que conhece o formato. Trocar de armazém (uma nota por tarefa, por exemplo) é escrever outro módulo com a mesma interface (documentada no fim desse arquivo), sem mudar rotas nem clientes.

`GET /secao/projetos` devolve `{ versao, areas, ordem }`:

- `areas`: `[{ id, titulo, nome, emoji, tarefas, contagens }]`, na ordem do arquivo. `id` é o que as ações aceitam em `area` (também vale o nome sem emoji, sem diferenciar maiúsculas).
- tarefa: `{ id, provisorio, versao, status, aberta, feita, texto, titulo, hora, agendada, prazo, criada, concluida, recorrente, ranking, grupo, nota, epico, contagens, detalhes, filhos }`. `texto` é o editável (sem a hora, que vem à parte em `hora` "HH:mm"); `titulo` é para mostrar (wikilinks pelo nome). `grupo` = `{ nome, estado: "aberto"|"fechado"|null }` numa tarefa que é grupo do Brave; `nota` é o caminho da nota ligada (a do grupo ou o primeiro link da linha). Um épico é uma tarefa com tarefas abaixo (`epico`, `contagens` `{ total, feitas, abertas }`). Sub-itens sem checkbox vêm em `filhos` como `{ tarefa: false, texto, detalhes, filhos }`.
- `provisorio`: tarefa ainda sem 🆔 (o id vem do texto e da posição). A primeira escrita grava o 🆔 com esse mesmo id e a resposta traz o id definitivo; depois de editar o texto no Obsidian, um id provisório pode mudar.
- `ordem`: `{ "AAAA-MM-DD": [id, ...] }`, a ordem manual de cada dia, no mesmo arquivo do calendário do Painel (`Prática/.ordem-do-dia.json`).

`POST /acao/projetos` (`id` aceita o `t-` das fontes `missoes` e `agenda`; `versao` é opcional em toda ação sobre uma tarefa):

| Ação | Corpo | Faz |
|---|---|---|
| `criar` | `texto`, `area?`, `epico?` (id), `agendada?`, `prazo?`, `hora?` | Nova tarefa no fim da área (sem área, em 📋️ Sem Categoria, criada no topo se faltar) ou do épico, com ➕ hoje e 🆔 |
| `editar` | `id`, `texto` | Troca o texto, mantendo hora, datas e marcas. Recusa grupo do Brave (renomeie a nota) |
| `concluir` / `reabrir` | `id` | `[x]` + ✅ hoje / `[ ]` sem ✅ e ❌. Recorrente (🔁) é recusada: o Obsidian cria a próxima |
| `agendar` | `id` e ao menos um de `data` (⏳), `prazo` (📅), `hora` ("HH:mm"); `null` apaga | A hora vai no texto, como a agenda lê ("Dentista 9h", "14h30") |
| `mover` | `id` e um de `area`, `epico`, `antes`, `depois` (ids) | Move a tarefa com tudo que está abaixo dela, reindentando |
| `reordenar` | `id` e `antes` ou `depois` | O mesmo, só para trocar de posição |
| `excluir` | `id` | Apaga a tarefa e o que está abaixo. Recusa grupo do Brave (conclua para arquivar) |
| `ordem` | `data`, `ids` | Grava a ordem do dia; grava 🆔 nas provisórias e devolve `{ ok, ids }` definitivos |

Resposta: `{ ok: true, id, missao }` (a tarefa como ficou, com a `versao` nova), ou `{ ok: false, motivo }`. Se a `versao` mandada não é mais a da tarefa (o Obsidian ou outra tela a mudou), nada é gravado e a resposta é **409** `{ ok: false, conflito: true, motivo, missao }` com a tarefa atual.

Toda escrita muda só as linhas da tarefa (o resto do arquivo volta byte a byte) e é atômica (temporário + rename, `vault.mjs`): se o arquivo mudou entre a leitura e a troca, a mudança é refeita sobre o texto novo, sem perder a escrita do Obsidian.

### Notas e recursos (`/vault/…`)

Pastas e arquivos que começam com ponto (`.obsidian`, `.git`, `.agents`, `.trash`...) ficam de fora, links simbólicos não são seguidos e caminho que sai do vault é recusado (400). Caminhos são relativos à raiz, com `/`. A regra de origem é a mesma: anexos não carregam por `<img src>` (sem cabeçalho Origin); busque com `fetch` e mostre por `URL.createObjectURL`.

| Rota | Entrada | Resposta |
|---|---|---|
| `GET /vault/arvore` | | `{ itens: [{ nome, caminho, tipo: "pasta", filhos }, { nome, caminho, tipo: "nota" \| "anexo" \| "outro" }] }`, na ordem de `Recursos/.ordem-notas.json` (`{ "pasta": [nomes] }`, `""` é a raiz) e, no que ele não cita, pastas primeiro e por nome |
| `GET /vault/nota` | `?caminho=` (.md) | `{ caminho, texto, versao, mtime }`; 404 se não existe |
| `POST /vault/nota` | `{ caminho, texto, versao }` | Grava se a nota ainda está na `versao` lida; `versao: null` cria (e as pastas), sem sobrescrever. `{ ok, caminho, versao, mtime }`, ou **409** `{ ok: false, conflito: true, motivo, texto, versao }` com o conteúdo atual (`texto: null` se a nota sumiu) |
| `POST /vault/renomear` | `{ de, para }` | Renomeia ou move (sem sobrescrever: 409) e reescreve os links que apontavam para ela no vault inteiro, no mesmo estilo (wikilink por nome ou caminho, link Markdown relativo ou da raiz). `{ ok, caminho, links }` |
| `GET /vault/busca` | `?q=&limite=` (50, até 200) | `{ resultados: [{ caminho, nome, tipo, porNome, trechos: [{ linha, texto }] }] }`: pastas e arquivos por nome, notas por conteúdo, sem acento e sem caixa; nome antes de conteúdo |
| `GET /vault/resolver` | `?link=&de=` | `[[a#b\|c]]`, `![[a]]`, `a#b` ou um href Markdown, visto da nota `de`: `{ caminho, tipo, existe, secao, novo }`. Sem destino, `novo` é onde o Obsidian criaria a nota (`newFileLocation` do `.obsidian/app.json`) |
| `GET /vault/anexo` | `?caminho=` | O arquivo (imagem, PDF, áudio, vídeo), com o tipo certo e `content-security-policy: sandbox` |
| `POST /vault/mover` | `{ de, pasta, ordem: [nomes] }` | Põe `de` (nota, arquivo ou pasta) em `pasta` (`""` é a raiz) e grava `ordem`, os nomes dessa pasta na ordem desejada. Mudar de pasta corrige os links (um arquivo de cada vez, como o renomear) e leva a ordem das subpastas; 409 se o nome já existe lá, 400 para pasta dentro dela mesma. `{ ok, caminho, links }` |
| `GET /vault/texto` | `?caminho=` | O texto cru de um arquivo que não é nota nem anexo (`.csv`, `.json`, `.txt`...): `{ caminho, texto }`; 415 se for binário, 413 acima de 2 MB |
| `GET /vault/pdf` | `?caminho=` | Um PDF do vault com `Content-Type: application/pdf`, para abrir numa aba. Única rota que aceita pedido **sem** `Origin` (a barra de endereço não manda), só por `127.0.0.1` ou `localhost` e a porta do serviço, sem CORS e com `frame-ancestors 'none'`: outra página não consegue ler nem embutir |
| `GET /vault/tarefas` | `?caminho=` | As tarefas do Projetos cujo texto linka a nota (wikilink, embed ou link Markdown): `{ tarefas: [{ id, titulo, feita, area }] }` |

Corpo das rotas `/vault/` até 6 MB; erros são `{ ok: false, motivo }` com 400 (entrada inválida), 404 ou 409 (conflito).

## Instalar no Windows

Para Brave e Obsidian no Windows. O serviço precisa rodar no próprio Windows: no WSL, ele não percebe edições feitas pelo Obsidian em `C:\` e não acha o perfil do Brave.

1. Instale o Node.js no Windows e rode `powershell -ExecutionPolicy Bypass -File .agents\brave\instalar.ps1`. O script cria a tarefa agendada `flow-brave`, que roda no logon. Se o serviço do WSL estiver ativo, desligue-o antes com `systemctl --user disable --now flow-brave`, porque os dois usam a mesma porta.
2. Faça os passos 2 e 3 de cima.
3. Para editar grupos fechados, acrescente `--force-renderer-accessibility=form-controls` ao campo **Destino** do atalho do Brave e abra o Brave por esse atalho.

O `interface.ps1` substitui o `interface.py` e aciona os mesmos botões pela acessibilidade do Windows (MSAA). Depende da interface em pt-BR. No Windows, o grupo aberto para receber uma edição continua aberto, porque fechá-lo exige clicar no cabeçalho, que costuma estar fora da tela.

Log: `%LOCALAPPDATA%\flow-brave\servico.log`. O estado fica em `%LOCALAPPDATA%\flow-brave\`.

## Como funciona

| Você faz | Acontece |
|---|---|
| Cria ou edita grupo no Brave | Nota e tarefa criadas ou atualizadas |
| Adiciona, apaga ou reordena links na nota | Abas abrem, fecham ou se movem |
| Move a linha para outra nota | A mesma aba muda de grupo |
| Cria uma nota na pasta | Cria o grupo e a tarefa |
| Renomeia nota ou grupo, ou muda `cor:` | Replica no outro lado |
| Conclui ou cancela a tarefa | Apaga o grupo (também no Sync) e move a nota para `Arquivo/Brave/` |
| Apaga o grupo no navegador | A tarefa vira `[/]` e a nota fica, à espera da decisão na nova aba (concluir, reabrir ou manter) |
| Tira a nota de `estado: apagado` | O grupo é recriado com as abas da nota |
| Reabre a tarefa (`[ ]` ou `[/]`) de uma nota arquivada | A nota volta para `Prática/Tarefas/Brave/` e o grupo é recriado |
| Clica no link da nota, no PC | Foca a aba já aberta em vez de duplicar; se ela está num grupo fechado, abre o grupo e vai até a aba |
| Edita, renomeia ou apaga a nota de um grupo fechado, ou conclui a tarefa dele | O grupo abre, a mudança é aplicada e ele fecha de novo (ou é apagado) |

Outras linhas de texto na nota são preservadas. Em `_Soltas_`, abas fixadas ficam de fora, e a seção 📱 é só leitura: mostra as abas do celular.

Em Projetos, cada tarefa de grupo mostra o que o serviço viu no último ciclo: 🟢 aberto, ⚪ fechado.

## Limites

- A API de extensão não enxerga grupos fechados e, se os recriasse, duplicaria a entrada salva. Por isso eles são lidos do banco do Sync (formato interno do Chromium, só em cópia, nunca escrito) e abertos e fechados pelos botões do próprio Brave, por acessibilidade (`interface.py`). Enquanto o grupo abre, a aba ativa da janela muda por alguns segundos.
- Esses botões dependem dos textos da interface em pt-BR. Se a automação falhar, a edição continua na nota, com registro no log do serviço, e é tentada de novo a cada 10 minutos.
- Grupos fechados com o mesmo título não são editados: o botão só mostra o título. Há um aviso na Caixa para renomear.
- Se a leitura do banco falhar, nada é dado como apagado.
- Grupos sem nome são ignorados até ganharem nome.
- Grupo renomeado com o PC desligado aparece como grupo novo.
- Mudanças no navegador exigem o Brave aberto no PC; as do celular chegam pelo Sync ou pelo obsidian-git.

## Sincronia git com token próprio

O serviço pode sincronizar o vault por git sozinho, com um token só deste projeto. Sem token, nada disso roda e vale o que sempre valeu (obsidian-git e SSH do PC).

- **Token:** `.agents/flow.secrets.json`, `{ "git": { "usuario": "...", "token": "..." } }`, listado no `.gitignore` (o serviço se recusa a sincronizar se não estiver). Cole o token na config (`,` > Sincronia git); o arquivo é gravado com permissão só do dono. Crie o token no GitHub como fine-grained: só este repositório, **Contents: Read and write**, nada mais.
- **Ciclo** (`sincronia.mjs`): `git add -A` e commit "Sincronia AAAA-MM-DD HH:MM" se houver mudança, `fetch`, `rebase` dos commits locais ainda não publicados sobre o remoto e `push`. Roda 15 s depois da última escrita do serviço no vault, a cada 2 min e ao abrir uma nova aba (no máximo uma vez a cada 30 s). Se o histórico local tem um merge não publicado (por exemplo o do upstream do template), recusa e avisa: publique-o pelo obsidian-git antes.
- **Rede:** o remote continua o que é (SSH, por exemplo). Nos comandos de rede, o serviço troca-o por HTTPS só naquele processo (`-c url.<https>.insteadOf=<ssh>`) e entrega usuário e token por um `GIT_ASKPASS` fixo (`~/.local/state/flow-brave/askpass.sh`, sem segredo dentro) lendo variáveis de ambiente do próprio processo do git. O token nunca vai à URL do remote, ao `.git/config`, à linha de comando, a log, a commit nem à resposta HTTP (`GET /sincronia` só diz se há token; mensagens de erro passam por um filtro).
- **Conflitos** (resolvidos no rebase, em código, não por `.gitattributes`: lá o `Prática/Projetos.md` segue `merge=ours` para o merge com o upstream do template):
  - `Prática/Projetos.md`: junção por 🆔 (`armazem/projetos-juntar.mjs`). Tarefas editadas em lados diferentes entram as duas; tarefa nova entra depois da vizinha; a mesma tarefa editada nos dois lados fica com a versão do commit mais recente e a outra vai, sem o 🆔, para `Prática/Projetos (conflito AAAA-MM-DD HHhMM).md`. Apagada de um lado e editada no outro: a edição fica. Linhas sem 🆔 comparam por texto.
  - Outras notas: fica a versão do remoto e a do PC vira `X (conflito AAAA-MM-DD HHhMM).md`, como o app já faz.
- **Quem faz o quê com o obsidian-git** (`.obsidian/plugins/obsidian-git/data.json`: auto commit, auto push e auto pull em 0, pull ao abrir desligado, `syncMethod: merge`): com token configurado, o serviço é o único que commita, publica e puxa. O plugin fica só para o botão manual e para o histórico. O serviço pula o ciclo quando há `index.lock`, rebase ou merge em andamento.
- **Config (`,` > Sincronia git):** estado (token, último sync, erro), usuário e token, "Sincronizar agora", "Remover token" e **Mostrar QR Code**, que o serviço gera localmente (`qrcode-generator`) com `{repo, usuario, token}` para o app do celular. O QR só aparece depois do botão, some com **Esc**, depois de 1 min ou ao sair da tela. Rotas: `GET /sincronia`, `POST /sincronia` (`salvar`, `remover`, `agora`, `qr`).

## Segurança

- O serviço só aceita conexões (WebSocket e HTTP) da origem da extensão, porque páginas web também alcançam `localhost`.
- Mudança de nota que fecharia mais de 20 abas de uma vez é desfeita, com aviso na Caixa. Nota com marcador de conflito do git suspende a sincronização.
- Se a mesma nota mudou nos dois lados, a remoção da nota não fecha a aba.
- Estado local: `~/.local/state/flow-brave/`. É seguro apagar: a próxima sincronização une os dois lados sem fechar nada.
