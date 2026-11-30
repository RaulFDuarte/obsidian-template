# Flow Brave

Cada grupo de abas do Brave vira uma nota em `Prática/Tarefas/Brave/` e uma tarefa em `Projetos`. Editar qualquer lado muda o outro.

## Instalar

1. `.agents/brave/instalar.sh` (dependências e serviço de usuário systemd)
2. `brave://extensions` > Modo do desenvolvedor > Carregar sem compactação > `.agents/brave/extension`. Na primeira nova aba, o Brave pergunta se mantém a mudança feita pela extensão: mantenha.
3. `brave://settings/getStarted` > **Continuar de onde parou**. Sem isso, todo grupo fecha ao reiniciar.
4. Para editar grupos fechados, inicie o Brave com `--force-renderer-accessibility=form-controls`. No GNOME: copie `brave_brave.desktop` (no snap, em `/var/lib/snapd/desktop/applications/`) para `~/.local/share/applications/` e acrescente a flag às linhas `Exec=`. Requer `python3-gi` e interface em pt-BR.

Log: `journalctl --user -u flow-brave -f`. Testes: `npm test` (serviço e nova aba) e `npm run e2e` (abre um Brave isolado; screenshots da nova aba em `$FLOW_BRAVE_FOTOS`, padrão `/tmp/flow-brave-e2e`).

## Nova aba

A nova aba do Brave é um app independente (código em `quests/`, build em `extension/quests/`). As regras (quais cards, quanto adiar, como a prioridade muda) ficam no app; aqui só se servem o app e os dados.

- **Topo (sempre):** relógio e data à esquerda, apps à direita (config `apps`, teclas **1** a **9**, ícone do site pelo cache do navegador). Fundo com o degradê da nova aba do Brave.
- **Mosaico (padrão):** grade de 12 colunas; cada seção tem a largura da config. **←→** (ou H/L) trocam de seção, **↑↓** (ou J/K) andam nela. Uma seção estreita (largura 2, como Do dia) se expande sobre as vizinhas, com o resto em blur, enquanto está em foco (teclado ou mouse); **Esc** recolhe. A legenda embaixo mostra as teclas da área ativa.
- **"Uma coisa agora" (modo D):** substitui o mosaico quando há foco numa missão ou um bloco de rotina na janela dele (com tarefas por fazer). O foco (ou o bloco) fica no centro e cada seção vira um resumo embaixo. **↓** no fim do centro foca o primeiro resumo, **←→** passam de um a outro; o resumo em foco (ou sob o mouse) cresce para cima na coluna inteira, com o resto em blur, sem Enter. **Esc** (ou **↑** no topo da lista) volta ao centro. No bloco: **C**/**Espaço** concluem ou desmarcam, **Enter** inicia, **V** troca a variante. No foco: **E** encerra, **A** adia, **G** vai ao grupo, **N** escreve uma nota.
- **Hoje:** blocos da rotina (`Prática/Rotinas.md`) e a agenda (tarefas do Projetos com ⏳ ou 📅 hoje, e as atrasadas), por horário. Um horário no texto da tarefa ("Dentista 9h", "às 14:30") vira a hora dela; sem horário, ela fica no "agora". **C** conclui (`[x]` e ✅ no Projetos), **Enter** inicia o bloco ou abre a missão que é um grupo.
- **Missões:** uma lista só com os grupos do Brave e as tarefas sem data do Projetos (folhas abertas, sem ⏳/📅 nem no épico; o épico aparece no card). 7 cards por vez. **Enter** abre o grupo em foco; numa tarefa sem grupo, cria o grupo (a linha do Projetos passa a ser a do grupo, a nota nasce com a página da missão como aba) e entra em foco. **D** abre o seletor de dia (hoje + 6, **←→** e **Enter**) e grava ⏳ na tarefa: ela sai de Missões e aparece em Hoje no dia. **A** adia, **N** mostra as notas. Nenhuma tela mostra horas ou limite por dia: a capacidade é variável e fica oculta.
- **Prioridade (box de comparação):** **Shift+↑↓** (ou arrastar) num card o leva ao box dourado no topo; outros cards entram do mesmo jeito. Dentro do box, Shift+↑↓ reordena (mais importante no topo), **Esc** (ou arrastar para fora) tira, **Enter** (ou "Confirmar ordem") confirma, com pelo menos 2 cards. Só a confirmação grava: cada par do box vira uma partida Elo. Nos grupos, o resultado vai para `prioridade:` (padrão 1500) no frontmatter; nas tarefas, para o estado do serviço (`<hash>-missoes.json`, junto do adiamento), porque a linha do Projetos não tem onde guardar. Os cards mostram a variação (▲ 12) e a posição (#7 de 41) por um instante e saem da tela de hoje. Para ver no Obsidian, o serviço mantém `ranking:` nas notas comparadas e põe `🏅3` na tarefa delas em `Prática/Projetos.md`, depois do 🟢/⚪ (não `#3`, que o Tasks leria como tag). A escolha dos cards soma dias parado com prioridade (20 pontos valem 1 dia). Adiar empurra 3, 7 e 30 dias; para o quarto mais prioritário (acima de 1500), 2, 4 e 14.
- **Ids das tarefas:** toda escrita numa tarefa (agendar, concluir, virar grupo) põe `🆔 xxxxxx` (o campo do Tasks) na linha, para ela continuar a mesma tarefa depois de editada. Sem 🆔, o id vem da seção, dos pais e do texto.
- **Foco:** abre o grupo (ou o foca), mostra o timer no centro e dá play no brain.fm. Durante o foco, toda nova aba cai no modo D, e o ícone da extensão mostra os minutos (`25m`). **Alt+Q** (ou clicar no ícone) abre o popup: nota (Enter salva), Alt+E encerra, Alt+G vai ao grupo. Encerrar pausa o brain.fm e fecha o grupo salvo (nunca apaga). Fechar o grupo à mão também encerra o foco.
- **Notas do grupo:** vão para a nota dele, na seção `## Notas`, como `- AAAA-MM-DD HH:mm texto`. Como começam com data, nunca viram abas.
- **Assistir mais tarde:** a extensão lê o "Assistir mais tarde" com a sua sessão (a API pública não dá acesso a essa lista), no máximo uma vez por dia (**U** força), com cache em `~/.local/state/flow-brave/<hash>-youtube.json`. Mostra 6 vídeos (2 de até 10 min, 2 de 10 a 25, 2 acima de 25). No topo, com borda rosa, o vídeo mais novo (da última semana) de cada canal seguido (config `canais`, lido do feed público do canal a cada 3 horas). **Enter** assiste, **R** remove da playlist (ou dispensa de vez o do canal seguido), **P** pula. Os removidos ficam em `Prática/Tarefas/YouTube WL.md`. Uma falha vira mensagem com a ação e **U** tenta de novo. Depois de um deploy, o serviço compara a versão da extensão com a do manifest e avisa para recarregá-la.
- **Do dia:** o artigo destacado da Wikipedia (da portuguesa quando houver; ela não tem um por dia, então costuma vir o da inglesa), o desafio do dia do LeetCode e uma newsletter (o item mais novo de um dos feeds da config, um feed por dia, em rodízio; sem feeds, ela sai do grupo). Uma leitura expandida e as outras recolhidas; cada nova aba expande a próxima. Cada uma é buscada uma vez por dia; **U** força.
- **"Parado há":** vem do último uso visto pelo serviço (aba do grupo ativada ou grupo aberto pela nova aba, em `<hash>-tocados.json`); sem registro, do mtime da nota. Numa tarefa, da data ➕ ou de quando apareceu pela primeira vez.
- **brain.fm:** a extensão procura uma aba de `my.brain.fm` (deixe-a fixada) e clica no play ou na pausa; sem aba, abre uma fixada. Se não achar o botão, só avisa no rodapé.

### Seções e config

**,** (vírgula) abre a config sobre a página, só teclado: **Espaço** liga/desliga a seção, **Shift+↑↓** muda a ordem, **Enter** abre as opções dela (largura com **←→**; canais seguidos em Assistir mais tarde; feeds em Do dia), e os apps do topo logo abaixo (**Enter** edita, **X** remove, "Adicionar app"). Toda mudança é gravada na hora em `.agents/flow.config.json`, chave `brave` (modelo em `flow.config.example.json`):

```json
"brave": {
  "secoes": [
    { "id": "hoje", "ativa": true, "largura": 3 },
    { "id": "missoes", "ativa": true, "largura": 4 },
    { "id": "youtube", "ativa": false, "largura": 3 },
    { "id": "dodia", "ativa": true, "largura": 2 }
  ],
  "apps": [{ "nome": "Agenda", "url": "https://calendar.google.com" }],
  "canais": [{ "url": "https://www.youtube.com/@TwoMinutePapers" }],
  "feeds": [{ "nome": "Quanta", "url": "https://www.quantamagazine.org/feed/" }]
}
```

Seção desligada não é buscada e sai do teclado; sem a chave, todas aparecem com a largura padrão (Hoje 3, Missões 4, Assistir mais tarde 3, Do dia 2). Os nomes antigos (`rotina`, `backlog`) continuam valendo. É config de ambiente: cada vault (o do PC do trabalho, por exemplo) tem a sua, fora do template público. Só o serviço grava o arquivo (`POST /config`), preservando as outras chaves. Um canal pode ser o endereço `@nome`, `/channel/UC…` ou o próprio feed.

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
- O dia, a variante escolhida e a hora de cada marcação ficam em `~/.local/state/flow-brave/<hash>-rotina.json`.

Depois de mudar a nova aba: `npm run quests` aqui (compila `quests/`) e recarregue a extensão. O build fica versionado para a nova aba funcionar num PC que só recebeu o vault, sem build. `quests/docs/` fica fora do template público.

API (mesma porta e mesma regra de origem do WebSocket): `GET /secao/<id>` devolve os dados de uma seção e `POST /acao/<id>` executa uma ação dela, com `{ "acao": ..., ... }` no corpo. Fonte de seção desligada ou inexistente responde 404. As ações de cada fonte (formatos em `fontes/`):

| Fonte | Seção da config | Ações |
|---|---|---|
| `foco` | (sempre ligada) | `encerrar`, `irAoGrupo` |
| `missoes` | `missoes` | `abrir`, `adiar`, `nota`, `priorizar`, `agendar` |
| `agenda` | `hoje` | `concluir` |
| `rotina` | `hoje` | `marcar`, `variante` |
| `youtube` | `youtube` | `remover`, `atualizar`, `dispensar` |
| `dodia` | `dodia` | `atualizar` |

`GET /config` e `POST /config` leem e gravam a chave `brave` do `flow.config.json` (corpo validado: todas as seções conhecidas, uma vez cada, com largura de 2 a 12, e as listas `apps`, `canais` e `feeds`). Para criar uma seção: a fonte em `fontes/` (`dados()` e `acoes`; `comCache` de `fontes/base.mjs` quando a busca é cara ou remota), registrá-la em `servico.mjs` (e em `SECAO_DA_FONTE`), o id e a largura padrão em `LARGURAS` (`config.mjs`), e o lado da página (`quests/README.md`). Os testes trocam os endereços da Wikipedia e do LeetCode por `FLOW_BRAVE_WIKIPEDIA` e `FLOW_BRAVE_LEETCODE`.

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
| Apaga o grupo no navegador | Conclui a tarefa (✅ hoje) e move a nota para `Arquivo/Brave/` |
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

## Segurança

- O serviço só aceita conexões (WebSocket e HTTP) da origem da extensão, porque páginas web também alcançam `localhost`.
- Mudança de nota que fecharia mais de 20 abas de uma vez é desfeita, com aviso na Caixa. Nota com marcador de conflito do git suspende a sincronização.
- Se a mesma nota mudou nos dois lados, a remoção da nota não fecha a aba.
- Estado local: `~/.local/state/flow-brave/`. É seguro apagar: a próxima sincronização une os dois lados sem fechar nada.
