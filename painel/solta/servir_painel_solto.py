"""Prévia local da página solta como a Cloudflare Pages a serve: aplica o _headers da pasta (CSP, frame-ancestors,
cache) e responde pedidos parciais (Range) para o PMTiles do modo --local. Só escuta no 127.0.0.1.

Uso: py -3.12 prototipos/el-nacional/v6/solta/servir_painel_solto.py [pasta] [porta]   (padrão: solta/dist, 5201)
"""
import http.server
import os
import re
import sys
from functools import partial
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(RAIZ / "ferramentas"))
from servir_com_faixas import ComFaixas  # noqa: E402


def ler_regras(pasta):
    regras, atual = [], None
    for linha in (Path(pasta) / "_headers").read_text(encoding="utf-8").splitlines():
        if not linha.strip() or linha.lstrip().startswith("#"):
            continue
        if not linha[0].isspace():
            alvo = linha.strip()
            if alvo.startswith("https://"):  # regra só do *.pages.dev: não vale no localhost
                atual = (None, [])
            else:
                atual = (re.compile("^" + re.escape(alvo).replace(r"\*", ".*") + "$"), [])
            regras.append(atual)
        elif atual and ":" in linha:
            nome, valor = linha.strip().split(":", 1)
            atual[1].append((nome.strip(), valor.strip()))
    return regras


class Solta(ComFaixas):
    def end_headers(self):
        caminho = self.path.split("?", 1)[0]
        juntos = {}
        for padrao, cab in ler_regras(self.directory):
            if padrao and padrao.match(caminho):
                for nome, valor in cab:
                    juntos[nome] = valor if nome.lower() == "cache-control" else ", ".join(filter(None, [juntos.get(nome), valor]))
        for nome, valor in juntos.items():
            if nome.lower() not in ("cache-control", "strict-transport-security") and "upgrade-insecure" not in valor:
                self.send_header(nome, valor)
        csp = juntos.get("Content-Security-Policy")
        if csp:  # no http://127.0.0.1 o upgrade-insecure-requests quebraria tudo; o resto da CSP vale igual
            self.send_header("Content-Security-Policy", csp.replace("; upgrade-insecure-requests", ""))
        super().end_headers()


if __name__ == "__main__":
    pasta = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent / "dist")
    porta = int(sys.argv[2]) if len(sys.argv) > 2 else 5201
    http.server.ThreadingHTTPServer(("127.0.0.1", porta), partial(Solta, directory=os.path.abspath(pasta))).serve_forever()
