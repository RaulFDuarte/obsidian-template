#!/usr/bin/env python3
"""Mexe na estrutura da Caixa de Entrada para o flow-skill.sh (a parte determinística).

begin     guarda as capturas no frontmatter, tira o template da tela e mostra "processando"
loading   só mostra "processando" (skills que não consomem as capturas, como a revisão semanal)
fase      <chave>: imprime a fase gravada no frontmatter (idle se ausente)
finalize  limpa o que o agente deixou no frontmatter
callout   <ok|fail> <texto>: grava o resultado persistente no topo da nota
rodape    arruma a ordem da nota: status · conteúdo · Original
"""
import re
import sys
from datetime import datetime

CAIXA = sys.argv[1]
# Quando ociosa, a Caixa é texto livre: tudo fora do status e do Original é captura.
CHAVE = "capturas_para_categorizar"
SECAO_ANTIGA = re.compile(r"^## 🗂️ Para categorizar[ \t]*\n?", re.M)
MARCA_A, MARCA_B = "<!--flow-status-->", "<!--/flow-status-->"
# Blocos dataviewjs de versões antigas (botão e OK); a interface agora é a nota com o botão do plugin flow-inbox.
BOTAO_RE = re.compile(r"```dataviewjs\n// flow-(?:botao|ok).*?```\n?", re.S)
STATUS_RE = re.compile(rf"{MARCA_A}.*?{MARCA_B}\n?", re.S)
ORIGINAL = re.compile(r"^> \[!note\]- Original.*\n(?:>.*\n?)*", re.M)
TIPOS = {"loading": ("info", "⏳"), "ok": ("success", "✅"), "fail": ("failure", "❌")}


def ler():
    s = open(CAIXA, encoding="utf-8").read()
    m = re.match(r"---\n(.*?)\n---\n", s, re.S)
    return (m.group(1), s[m.end():]) if m else ("", s)


def gravar(fm, corpo):
    cab = f"---\n{fm}\n---\n" if fm else ""
    open(CAIXA, "w", encoding="utf-8").write(cab + corpo)


def fase(fm, chave="processar-inbox"):
    m = re.search(rf"^{re.escape(chave)}:\s*(\S+)", fm, re.M)
    return m.group(1) if m else "idle"


def tirar_chaves(fm):
    fm = re.sub(r"^status:.*\n?", "", fm, flags=re.M)  # chave antiga do wrapper
    return re.sub(r"^capturas_\w+:.*(?:\n(?: .*)?)*\n?", "", fm, flags=re.M).strip("\n")


def rodape(corpo):
    """Ordem final: status · conteúdo · Original."""
    corpo = BOTAO_RE.sub("", corpo)
    corpo = re.sub(r"^\[▶.*\n?", "", corpo, flags=re.M)  # botão antigo (links)
    corpo = re.sub(r"^(## )?💬( Nota ao agente)?[ \t]*\n+", "", corpo, flags=re.M)  # campo de nota antigo
    st = STATUS_RE.search(corpo)
    status = st.group(0).strip("\n") if st else ""
    if st:
        corpo = corpo[:st.start()] + corpo[st.end():]
    m = ORIGINAL.search(corpo)
    original = m.group(0).rstrip("\n") if m else ""
    if m:
        corpo = corpo[:m.start()] + corpo[m.end():]
    partes = [status, corpo.strip("\n"), original]
    return "\n\n".join(p for p in partes if p) + "\n"


def com_callout(corpo, tipo, texto):
    css, icone = TIPOS[tipo]
    linhas = texto.strip().splitlines() or [""]
    titulo = f"{icone} {datetime.now():%H:%M} · {linhas[0]}"
    card = [f"> [!{css}] {titulo}", *[f"> {l}".rstrip() for l in linhas[1:]]]
    bloco = "\n".join([MARCA_A, *card, MARCA_B]) + "\n"
    corpo = STATUS_RE.sub("", corpo)
    return bloco + "\n" + corpo.lstrip("\n")


def begin():
    fm, corpo = ler()
    fm = tirar_chaves(fm)
    if fase(fm) == "idle":
        st = STATUS_RE.search(corpo)
        status = st.group(0) if st else ""
        livre = BOTAO_RE.sub("", ORIGINAL.sub("", STATUS_RE.sub("", corpo)))
        capturas = SECAO_ANTIGA.sub("", livre).strip()
        if not capturas:
            gravar(fm, rodape(com_callout(corpo, "ok", "Caixa vazia, nada para processar.")))
            print("VAZIA")
            return
        corpo = status
        bloco = "\n".join(("  " + l) if l else "" for l in capturas.splitlines())
        fm += f"\n{CHAVE}: |-\n{bloco}"
    corpo = com_callout(corpo, "loading", "Agente processando…\nPode levar cerca de 30 s. Não edite a nota até terminar.")
    gravar(fm.strip("\n"), rodape(corpo))


def loading():
    fm, corpo = ler()
    corpo = com_callout(corpo, "loading", "Agente processando…\nPode levar cerca de 30 s. Não edite a nota até terminar.")
    gravar(fm, rodape(corpo))


def so_fase():
    print(fase(ler()[0], sys.argv[3]))


def finalize():
    fm, corpo = ler()
    fm = tirar_chaves(fm)
    gravar(fm, rodape(SECAO_ANTIGA.sub("", corpo)))


def callout():
    fm, corpo = ler()
    gravar(fm, rodape(com_callout(corpo, sys.argv[3], sys.argv[4])))


def so_rodape():
    fm, corpo = ler()
    gravar(fm, rodape(corpo))


{"begin": begin, "loading": loading, "fase": so_fase, "finalize": finalize, "callout": callout, "rodape": so_rodape}[sys.argv[2]]()
