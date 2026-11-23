# Flow Brave

Cada grupo de abas do Brave vira uma nota em `Prática/Tarefas/Brave/` e uma tarefa em `Projetos`. Editar qualquer lado muda o outro.

## Instalar

1. `.agents/brave/instalar.sh` (dependências e serviço de usuário systemd)
2. `brave://extensions` > Modo do desenvolvedor > Carregar sem compactação > `.agents/brave/extension`
3. `brave://settings/getStarted` > **Continuar de onde parou**. Sem isso, todo grupo fecha ao reiniciar.
4. Para editar grupos fechados, inicie o Brave com `--force-renderer-accessibility=form-controls`. No GNOME: copie `brave_brave.desktop` (no snap, em `/var/lib/snapd/desktop/applications/`) para `~/.local/share/applications/` e acrescente a flag às linhas `Exec=`. Requer `python3-gi` e interface em pt-BR.

Log: `journalctl --user -u flow-brave -f`. Testes: `npm test` e `npm run e2e` (abre um Brave isolado).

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

- O serviço só aceita conexões da origem da extensão, porque páginas web também alcançam `localhost`.
- Mudança de nota que fecharia mais de 20 abas de uma vez é desfeita, com aviso na Caixa. Nota com marcador de conflito do git suspende a sincronização.
- Se a mesma nota mudou nos dois lados, a remoção da nota não fecha a aba.
- Estado local: `~/.local/state/flow-brave/`. É seguro apagar: a próxima sincronização une os dois lados sem fechar nada.
