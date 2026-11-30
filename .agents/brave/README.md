# Flow Brave

Cada grupo de abas do Brave vira uma nota em `Prática/Tarefas/Brave/` e uma tarefa em `Projetos`. Editar qualquer lado muda o outro.

## Instalar

1. `.agents/brave/instalar.sh` (dependências e serviço de usuário systemd)
2. `brave://extensions` > Modo do desenvolvedor > Carregar sem compactação > `.agents/brave/extension`. Na primeira nova aba, o Brave pergunta se mantém a mudança feita pela extensão: mantenha.
3. `brave://settings/getStarted` > **Continuar de onde parou**. Sem isso, todo grupo fecha ao reiniciar.
4. Para editar grupos fechados, inicie o Brave com `--force-renderer-accessibility=form-controls`. No GNOME: copie `brave_brave.desktop` (no snap, em `/var/lib/snapd/desktop/applications/`) para `~/.local/share/applications/` e acrescente a flag às linhas `Exec=`. Requer `python3-gi` e interface em pt-BR.

Log: `journalctl --user -u flow-brave -f`. Testes: `npm test` (serviço e Quests) e `npm run e2e` (abre um Brave isolado; screenshots da nova aba em `$FLOW_BRAVE_FOTOS`, padrão `/tmp/flow-brave-e2e`).

## Nova aba: Quests

A nova aba do Brave é o Quests, um app independente (pensado também para relógio) com código em `quests/` e build em `extension/quests/`. As regras (quais cards, quanto adiar, como a prioridade muda) ficam no Quests; aqui só se servem o app e os dados.

- **Tela inicial:** o bloco de rotina ativo, se houver, e duas colunas da mesma altura: 7 grupos parados (título, `categoria:`, há quanto tempo está parado, se tem notas; nada de número de abas) e 6 vídeos do "Assistir mais tarde" do YouTube (2 de até 10 min, 2 de 10 a 25, 2 acima de 25, do mais curto ao mais longo). A legenda embaixo mostra as teclas da área ativa. O bloco de rotina é uma área do teclado: ↑ no primeiro card sobe para ele, **C** ou **Espaço** concluem ou desmarcam uma tarefa sem iniciar o bloco, **Enter** inicia.
- **Grupos:** ↑↓ (ou J/K) escolhem, ←→ (ou H/L) trocam de coluna, **Enter** abre, **A** adia, **N** mostra as notas (o hover também).
- **Prioridade (box de comparação):** **Shift+↑↓** (ou arrastar) num card o leva ao box dourado no topo; outros cards entram do mesmo jeito. Dentro do box, Shift+↑↓ reordena (mais importante no topo), **Esc** (ou arrastar para fora) tira, **Enter** (ou "Confirmar ordem") confirma, com pelo menos 2 cards. Só a confirmação grava: cada par do box vira uma partida Elo, e o resultado vai para `prioridade:` (padrão 1500) no frontmatter. Os cards mostram a variação (▲ 12) e a posição no backlog (#7 de 41) por um instante e saem da tela de hoje (nada é fechado nem arquivado). Para ver no Obsidian, o serviço mantém `ranking:` (a posição) nas notas comparadas e põe `🏅3` na tarefa delas em `Prática/Projetos.md`, depois do 🟢/⚪. Grupos nunca comparados não ganham posição. Só regrava as notas cuja posição mudou. O marcador não é `#3` porque o plugin Tasks leria como tag, e as tags do vault identificam épicos. A escolha dos cards soma dias parado com prioridade (20 pontos valem 1 dia). Adiar empurra 3, 7 e 30 dias; para o quarto mais prioritário (acima de 1500), 2, 4 e 14.
- **Foco:** Enter abre o grupo (ou o foca), mostra o timer e dá play no brain.fm. Durante o foco, toda nova aba cai no timer, e o ícone da extensão mostra os minutos (`25m`). **Alt+Q** (ou clicar no ícone) abre o popup: nota (Enter salva), Alt+E encerra, Alt+G vai ao grupo. Encerrar pausa o brain.fm e fecha o grupo salvo (nunca apaga). Fechar o grupo à mão também encerra o foco.
- **Notas do grupo:** vão para a nota dele, na seção `## Notas`, como `- AAAA-MM-DD HH:mm texto`. Como começam com data, nunca viram abas.
- **YouTube:** a extensão lê o "Assistir mais tarde" com a sua sessão (a API pública não dá acesso a essa lista), no máximo uma vez por dia (**U** força), e o cache fica em `~/.local/state/flow-brave/<hash>-youtube.json`. **Enter** assiste, **R** remove da playlist (a mesma ação do botão "Adicionado" do YouTube, só aquele vídeo) e **P** pula. Os removidos ficam registrados em `Prática/Tarefas/YouTube WL.md`. Uma falha vira mensagem com a ação (entrar no YouTube, recarregar a extensão) e **U** tenta de novo. Depois de um deploy, a nova aba já é a nova mas o service worker só muda ao recarregar a extensão; o serviço compara a versão dele com a do manifest e avisa.
- **"Parado há":** vem do último uso visto pelo serviço (aba do grupo ativada ou grupo aberto pelo Quests, em `<hash>-tocados.json`); sem registro, do mtime da nota.
- **brain.fm:** a extensão procura uma aba de `my.brain.fm` (deixe-a fixada) e clica no play ou na pausa; sem aba, abre uma fixada. Se não achar o botão, só avisa no rodapé.

### Seções e config

Cada seção da nova aba (`rotina`, `backlog`, `youtube`) é uma fonte em `fontes/`, com os próprios dados e a validação das próprias ações (o foco, em `fontes/backlog.mjs`, não se desliga). Quais aparecem, e em que ordem, fica em `.agents/flow.config.json`, chave `brave` (modelo em `flow.config.example.json`):

```json
"brave": {
  "secoes": [{ "id": "rotina", "ativa": true }, { "id": "backlog", "ativa": true }, { "id": "youtube", "ativa": false }],
  "apps": []
}
```

Seção desligada não é buscada e sai do teclado; sem a chave, todas aparecem. É config de ambiente: cada vault (o do PC do trabalho, por exemplo) tem a sua, fora do template público. Só o serviço grava o arquivo (`POST /config`), preservando as outras chaves. `apps` (`[{ "nome", "url" }]`) fica guardado para os atalhos de apps.

### Rotinas

Os blocos vêm de `Prática/Rotinas.md`. Sem a nota, a nova aba mostra uma dica no lugar do bloco.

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

Depois de mudar o Quests: `npm run quests` aqui (compila `quests/`) e recarregue a extensão. O build fica versionado para a nova aba funcionar num PC que só recebeu o vault, sem build. `quests/docs/` fica fora do template público.

API (mesma porta e mesma regra de origem do WebSocket): `GET /secao/<id>` devolve os dados de uma seção e `POST /acao/<id>` executa uma ação dela, com `{ "acao": ..., ... }` no corpo. Seção desligada ou inexistente responde 404. As ações de cada fonte (formatos em `fontes/`):

| Seção | Ações |
|---|---|
| `foco` | `encerrar`, `irAoGrupo` |
| `backlog` | `abrir`, `adiar`, `nota`, `priorizar` |
| `youtube` | `remover`, `atualizar` |
| `rotina` | `marcar`, `variante` |

`GET /config` e `POST /config` leem e gravam a chave `brave` do `flow.config.json` (corpo validado: todas as seções conhecidas, uma vez cada). Para criar uma seção: a fonte em `fontes/` (`dados()` e `acoes`; `comCache` de `fontes/base.mjs` quando a busca é cara ou remota), registrá-la em `servico.mjs` e o id em `SECOES` (`config.mjs`), e o lado do Quests (`quests/README.md`).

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
