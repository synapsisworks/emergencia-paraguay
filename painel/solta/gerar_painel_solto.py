"""Página solta do painel de emergência: emergencia.synapsisworks.com.

Desde 27/12/2026 é o painel simples (D1, S1 e L1 do Davy): gerar_painel_simple.py monta o dado e o HTML; aqui entram os
cabeçalhos de segurança, a marca e a cópia só do que a página usa. O painel anterior (abas, barrio, gráficos, modo
Asunción, tarjeta) saiu da página; o código dele segue em gerar_v6_emergencia.py, de onde o simples usa a leitura do dado.

Saída: pasta estática pronta para a Cloudflare (index.html, assets/, _headers, robots.txt).
Uso:
  py -3.12 prototipos/el-nacional/v6/solta/gerar_painel_solto.py [--dados emergencia.json] [--saida pasta] [--local]
  --local: aponta o mapa para o PMTiles do próprio servidor (prova no localhost sem depender do R2).
"""
import argparse
import html
import json
import shutil
import sys
from pathlib import Path

SOLTA = Path(__file__).resolve().parent
V6 = SOLTA.parent
sys.path.insert(0, str(V6))
import gerar_painel_simple as PS  # noqa: E402
import gerar_v6_emergencia as GE  # noqa: E402

URL = "https://emergencia.synapsisworks.com/"
# quem pode embutir a página (frame-ancestors). Outro veículo entra aqui, uma linha.
EMBUTIR = ["https://elnacional.com.py", "https://www.elnacional.com.py", "https://synapsisworks.com", "https://www.synapsisworks.com"]
FONTES_CSS = "fontes/fontes-052df71fbf.css"
ARQUIVOS = ["v6-emergencia-simple.css", "v6-emergencia-simple.js", "v6-emergencia-rio.js", "emergencia.json", "mapa-lib/pmtiles-3.2.1.js", "mapa-lib/protomaps-basemaps-5.1.0.js"]
PASTAS = ["fontes", "mapa-lib/maplibre-6.22.0", "mapa-lib/glifos"]
PMTILES_LOCAL = "assets/mapa-lib/paraguai-20261012-z14.pmtiles"
LOGO = SOLTA / "marca" if (SOLTA / "marca").exists() else V6.parents[2] / "site" / "img" / "marca"  # repositório da página: cópia em solta/marca
LOGO_CLIENTE = next(p for p in (SOLTA / "marca" / "logo-elnacional-claro.png", V6 / "marca" / "logo-elnacional-claro.png") if p.exists())


def headers():
    anc = " ".join(["'self'"] + EMBUTIR)
    csp = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
           "img-src 'self' data: blob:; connect-src 'self' https://mapas.synapsisworks.com; worker-src 'self' blob:; "
           f"manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors {anc}; upgrade-insecure-requests")
    return f"""/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: {csp}
  Cross-Origin-Opener-Policy: same-origin
  X-Robots-Tag: noindex, nofollow

/
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia.json
  Cache-Control: public, max-age=0, must-revalidate
  Access-Control-Allow-Origin: *

/assets/emergencia-simple.json
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia-simple-agua.json
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia-simple-rio.json
  Cache-Control: public, max-age=0, must-revalidate

/assets/fontes/*
  Cache-Control: public, max-age=31536000, immutable

/assets/mapa-lib/*
  Cache-Control: public, max-age=2592000

/estado/*
  X-Robots-Tag: noindex
  Cache-Control: no-store
"""


SOLTA_JS = """/* página solta: ?embed=1 ou dentro de iframe tira o cabeçalho (o crédito continua no pé) */
(function () {
  var dentro = false;
  try { dentro = window.self !== window.top; } catch (e) { dentro = true; }
  if (dentro || /[?&]embed=1\\b/.test(location.search)) document.documentElement.classList.add("em-embed");
})();
"""


def sem_contatos(caminho):
    """O emergencia.json público não leva nome nem celular de responsável por refúgio (27/12/2026): a tela não usa."""
    def limpa(x):
        if isinstance(x, dict):
            return {k: limpa(v) for k, v in x.items() if k != "contatos"}
        return [limpa(v) for v in x] if isinstance(x, list) else x
    return json.dumps(limpa(json.loads(Path(caminho).read_text(encoding="utf-8"))), ensure_ascii=False, indent=1)


def copiar(saida, local):
    a = V6 / "assets"
    for x in ARQUIVOS:
        (saida / "assets" / x).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(a / x, saida / "assets" / x)
    for p in PASTAS:
        shutil.copytree(a / p, saida / "assets" / p, dirs_exist_ok=True)
    s = saida / "assets" / "solta"
    s.mkdir(parents=True, exist_ok=True)
    shutil.copy2(LOGO / "logo-escuro.svg", s / "logo-claro.svg")
    shutil.copy2(LOGO / "icone.svg", s / "icone.svg")
    shutil.copy2(LOGO_CLIENTE, s / "logo-elnacional-claro.png")
    (s / "solta.js").write_text(SOLTA_JS, encoding="utf-8")
    alvo = saida / PMTILES_LOCAL
    if local and not alvo.exists():  # link físico: 177 MB não são copiados
        origem = a / "mapa-lib" / "paraguai-20261012-z14.pmtiles"
        try:
            alvo.hardlink_to(origem)
        except OSError:
            shutil.copy2(origem, alvo)


def gerar(dados=None, saida=None, local=False):
    saida = Path(saida or SOLTA / "dist")
    saida.mkdir(parents=True, exist_ok=True)
    D, _ = GE.ler_dados(dados)
    copiar(saida, local)
    (saida / "assets" / "emergencia.json").write_text(sem_contatos(dados or V6 / "assets" / "emergencia.json"), encoding="utf-8")
    P = PS.gravar(D, saida / "assets")
    t, d = html.escape(PS.TITULO), html.escape(PS.DESCRICAO)
    cabeca = (f'<meta name="robots" content="noindex, nofollow"><link rel="canonical" href="{URL}"><link rel="icon" href="assets/solta/icone.svg" type="image/svg+xml">\n'
              f'<meta property="og:type" content="website"><meta property="og:url" content="{URL}"><meta property="og:title" content="{t}">'
              f'<meta property="og:description" content="{d}"><meta property="og:locale" content="es_PY">\n')
    s = PS.pagina(P, cabeca=cabeca, pmtiles=PMTILES_LOCAL if local else GE.PMTILES_URL, script_extra=f'<script src="assets/solta/solta.js?v={PS.VERSAO}"></script>\n')
    if "../" in s or "<script>" in s:
        raise RuntimeError("a página solta não pode ter caminho ../ nem script embutido (CSP)")
    (saida / "index.html").write_text(s, encoding="utf-8")
    (saida / "_headers").write_text(headers(), encoding="utf-8")
    # link privado, só para o El Nacional (Davy, 17/12/2026): fora do Google até eles decidirem usar
    (saida / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    print(f'ok página solta em {saida} (rio {D["rio"]["nivel"]:.2f} m, {len(P["cidades"])} cidades, coleta {D["coletado_em"]})')
    return saida


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dados", help="emergencia.json de entrada (padrão: o do protótipo)")
    ap.add_argument("--saida", help="pasta de saída (padrão: solta/dist)")
    ap.add_argument("--local", action="store_true", help="mapa pelo PMTiles local (prova no localhost)")
    a = ap.parse_args()
    gerar(a.dados, a.saida, a.local)
