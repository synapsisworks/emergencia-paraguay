"""Manda um aviso ao celular do Davy pelo ntfy, no jeito de app de banco (rodada notificacoes-1, 04/12/2026).

Ele reclamou: "não são comerciais igual de outros aplicativos. Sempre tem um texto enorme e difícil de entender".
Escolheu as quatro recomendadas da rodada (D:/dev/synapsis/synapsisworks/_opcoes/notificacoes/):
  A1  título com o fato (até ~40 caracteres) e corpo de 1 a 2 linhas com o que fazer, em linguagem de dono;
  B1  o toque abre a tela do sistema onde se resolve (com login); sem tela, abre o texto completo no app;
  C1  só o urgente chega na hora e com som; o resto entra na fila e sai num resumo silencioso às 8h;
  D1  logo da empresa no canto (campo "icon" do ntfy), sem emoji e sem o nome da empresa no título.
O detalhe (números, lista, caminho de registro) vai em `detalhe`: fica depois de uma linha em branco, que só aparece
com a notificação aberta ou no app.

Uso em Python (só biblioteca padrão; servidores podem levar uma cópia deste arquivo):
    from avisar_no_celular import avisar
    avisar("Site do Diário Local fora do ar", "Caiu às 14:12. Estou tentando de novo a cada 15 min.",
           empresa="diario", urgente=True, link="https://diariolocal.com.br")
    avisar("Correção do Conexão venceu", "Prazo de 7 dias passou.", empresa="conexao")   # vai para o resumo das 8h

Uso na linha de comando (shell, PowerShell):
    python3 avisar_no_celular.py --titulo "..." --texto "..." [--detalhe "..."] [--empresa conexao]
                                 [--urgente] [--link URL] [--topico-arquivo CAMINHO]
    python3 avisar_no_celular.py --enviar-resumo      # agendado às 8h: junta a fila num aviso só, sem som
    python3 avisar_no_celular.py --conferir --titulo "..." --texto "..."   # só mostra o que fere a régua

Canal: NTFY_TOPICO (nome do canal ou endereço completo) ou o arquivo --topico-arquivo, ou
~/.segredos/synapsis/ntfy-topico.txt. O nome do canal funciona como senha: nunca imprimir.
O aviso nunca derruba quem chamou: falha de rede vira linha no stderr e volta False.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

LIMITE_TITULO = 40      # o que cabe numa linha do Samsung/Pixel com fonte padrão (medido na rodada de 04/12)
LIMITE_TEXTO = 110      # duas linhas da notificação fechada

# D1: logo de cada empresa, em endereço público (o ntfy baixa a imagem). Sem logo público, fica sem imagem.
EMPRESAS = {
    "conexao": ("Conexão", "https://www.conexaopolitica.com.br/wp-content/themes/codex-staging/assets/brand/favicon-192.png"),
    "55invest": ("55 Invest", "https://55invest.com.br/apple-icon.png"),
    "imigra": ("Imigra", "https://www.imigraparaguai.com/apple-icon.png"),
    "diario": ("Diário Local", "https://diariolocal.com.br/apple-icon.png"),
    "synapsis": ("Synapsis", None),   # synapsisworks.com ainda não está no ar; logo entra quando publicar
}

FILA = Path(os.environ.get("AVISOS_FILA") or Path.home() / ".local" / "state" / "avisos-no-celular" / "fila.jsonl")

JARGAO = re.compile(r"\b(HTTP|5\d\d|4\d\d|cron|JSON|GC|stack|traceback|exception|timeout|SSL|DNS|API|B2|R2|"
                    r"blob|PI \d{3,}|C-\d{2,})\b", re.I)
EMOJI = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF]")


def conferir_redacao(titulo: str, texto: str) -> list[str]:
    """Devolve o que fere a régua A1 (vazio = ok). Serve para teste e para quem escreve um aviso novo."""
    problemas = []
    if len(titulo) > LIMITE_TITULO:
        problemas.append(f"título com {len(titulo)} caracteres (limite {LIMITE_TITULO})")
    if len(texto) > LIMITE_TEXTO or texto.count("\n") > 1:
        problemas.append(f"texto com {len(texto)} caracteres ou mais de 2 linhas (limite {LIMITE_TEXTO}); o resto vai em detalhe")
    for nome, t in (("título", titulo), ("texto", texto)):
        if EMOJI.search(t):
            problemas.append(f"{nome} com emoji (a marca vem do logo)")
        if (m := JARGAO.search(t)):
            problemas.append(f"{nome} com termo técnico ou código: {m.group(0)!r} (vai em detalhe)")
        if t.lstrip().startswith("-"):
            problemas.append(f"{nome} começa com lista; escreva a frase do fato")
    return problemas


def _canal(topico_arquivo: str | None = None) -> str | None:
    bruto = os.environ.get("NTFY_TOPICO")
    if not bruto:
        for arq in filter(None, [topico_arquivo, Path.home() / ".segredos" / "synapsis" / "ntfy-topico.txt"]):
            p = Path(arq)
            if p.exists() and p.read_text(encoding="utf-8").strip():
                bruto = p.read_text(encoding="utf-8").strip()
                break
    if not bruto:
        return None
    return bruto.rstrip("/").rsplit("/", 1)[-1]      # aceita "canal" ou "https://ntfy.sh/canal"


def _cortar(t: str, limite: int) -> str:
    t = " ".join(t.split())
    return t if len(t) <= limite else t[: limite - 1].rsplit(" ", 1)[0] + "…"


def _publicar(dados: dict, topico_arquivo: str | None) -> bool:
    canal = _canal(topico_arquivo)
    if not canal:
        print("[aviso sem canal do ntfy]", dados.get("title"), file=sys.stderr)
        return False
    dados = {"topic": canal, **{k: v for k, v in dados.items() if v not in (None, "", [])}}
    # JSON em vez de cabeçalho: acento no título chega inteiro (o cabeçalho HTTP virava "C�pia" no PowerShell).
    req = urllib.request.Request("https://ntfy.sh/", data=json.dumps(dados, ensure_ascii=False).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "User-Agent": "synapsis-avisos/1"})
    try:
        urllib.request.urlopen(req, timeout=20).read()
        return True
    except Exception as e:   # noqa: BLE001 — o aviso nunca derruba quem chamou
        print("[ntfy falhou]", e, file=sys.stderr)
        return False


def avisar(titulo: str, texto: str, detalhe: str = "", *, empresa: str = "synapsis", urgente: bool = False,
           link: str | None = None, agora: bool | None = None, topico_arquivo: str | None = None) -> bool:
    """Manda já (urgente, com som) ou guarda para o resumo das 8h (o resto). `agora=True` força o envio já, sem som
    alto (para aviso que não pode esperar o dia seguinte mas não é emergência, ex.: matéria retida à noite)."""
    for p in conferir_redacao(titulo, texto):
        print(f"[régua do aviso] {p}: {titulo!r}", file=sys.stderr)
    titulo, texto = _cortar(titulo, LIMITE_TITULO + 8), texto.strip()
    if not urgente and not agora:
        FILA.parent.mkdir(parents=True, exist_ok=True)
        with FILA.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"quando": datetime.now().isoformat(timespec="minutes"), "empresa": empresa,
                                "titulo": titulo, "texto": texto, "link": link}, ensure_ascii=False) + "\n")
        return True
    nome, icone = EMPRESAS.get(empresa, (empresa, None))
    mensagem = texto + (f"\n\n{detalhe.strip()}" if detalhe and detalhe.strip() else "")
    return _publicar({"title": titulo, "message": mensagem, "priority": 4 if urgente else 3,
                      "icon": icone, "click": link}, topico_arquivo)


def enviar_resumo(topico_arquivo: str | None = None) -> bool:
    """Junta a fila num aviso só, sem som (prioridade 2). Fila vazia: não manda nada."""
    if not FILA.exists() or not FILA.read_text(encoding="utf-8").strip():
        return True
    itens = [json.loads(l) for l in FILA.read_text(encoding="utf-8").splitlines() if l.strip()]
    vezes: dict[str, int] = {}
    for i in itens:
        vezes[i["titulo"]] = vezes.get(i["titulo"], 0) + 1
    itens = list({i["titulo"]: i for i in itens}.values())          # o mesmo aviso repetido vira uma linha com (N)
    por_empresa: dict[str, int] = {}
    for i in itens:
        nome = EMPRESAS.get(i["empresa"], (i["empresa"], None))[0]
        por_empresa[nome] = por_empresa.get(nome, 0) + 1
    partes = [f"{n} {'da' if nome in ('Imigra', 'Synapsis') else 'do'} {nome}" for nome, n in por_empresa.items()]
    texto = (", ".join(partes[:-1]) + " e " + partes[-1] if len(partes) > 1 else partes[0]) + "."
    titulo = f"Bom dia: {len(itens)} {'coisa' if len(itens) == 1 else 'coisas'} para hoje"
    detalhe = "\n".join(f"• {i['titulo']}" + (f" ({vezes[i['titulo']]})" if vezes[i["titulo"]] > 1 else "")
                        for i in itens[:12]) + (f"\n• e mais {len(itens) - 12}" if len(itens) > 12 else "")
    detalhe += "\n\nNo Claude, diga: resolver alertas."
    unica = list(por_empresa)[0] if len(por_empresa) == 1 else None
    icone = next((v[1] for v in EMPRESAS.values() if v[0] == unica), None) if unica else None
    ok = _publicar({"title": titulo, "message": f"{texto}\n\n{detalhe}", "priority": 2, "icon": icone,
                    "click": itens[0].get("link") if len(itens) == 1 else None}, topico_arquivo)
    if ok:
        FILA.unlink()
    return ok


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Aviso ao celular do Davy no jeito de banco (ntfy).")
    ap.add_argument("--titulo")
    ap.add_argument("--texto", default="")
    ap.add_argument("--detalhe", default="")
    ap.add_argument("--detalhe-arquivo", help="lê o detalhe de um arquivo (para listas longas vindas do shell)")
    ap.add_argument("--empresa", default="synapsis", choices=sorted(EMPRESAS))
    ap.add_argument("--urgente", action="store_true")
    ap.add_argument("--agora", action="store_true", help="manda já, sem ser urgente")
    ap.add_argument("--link")
    ap.add_argument("--topico-arquivo")
    ap.add_argument("--enviar-resumo", action="store_true")
    ap.add_argument("--conferir", action="store_true", help="só mostra o que fere a régua; não envia")
    a = ap.parse_args(argv)
    if a.enviar_resumo:
        return 0 if enviar_resumo(a.topico_arquivo) else 1
    if not a.titulo:
        ap.error("--titulo é obrigatório")
    if a.conferir:
        problemas = conferir_redacao(a.titulo, a.texto)
        print("\n".join(problemas) or "ok")
        return 1 if problemas else 0
    detalhe = Path(a.detalhe_arquivo).read_text(encoding="utf-8") if a.detalhe_arquivo else a.detalhe
    return 0 if avisar(a.titulo, a.texto, detalhe, empresa=a.empresa, urgente=a.urgente, link=a.link,
                       agora=a.agora, topico_arquivo=a.topico_arquivo) else 1


if __name__ == "__main__":
    raise SystemExit(main())
