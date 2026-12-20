"""Página solta do painel de emergência (decisão N1 do Davy, 16/12/2026): emergencia.synapsisworks.com.

O mesmo painel do protótipo v6 (gerar_v6_emergencia.corpo), sem o portal do El Nacional: sem cabeçalho, menu, anúncio,
cookies, conta, "Seguir" nem os scripts do site. Leva a marca da Synapsis e a linha "Ofrecido a El Nacional" (P1 de
16/12; a marca do jornal só com o OK do jornal). O jornal embute por iframe (?embed=1 tira o cabeçalho).

Saída: uma pasta estática pronta para a Cloudflare Pages (index.html, assets/, _headers, robots.txt). O dado inicial
vai em assets/emergencia-dados.js (arquivo, não script embutido), para a CSP ficar só com script-src 'self'.
A página continua lendo assets/emergencia.json sozinha a cada revisão (o JavaScript do painel já faz isso).

Não edita nenhum arquivo do painel: lê o gerador e o coletor como estão e transforma o HTML aqui, conferindo cada troca
(se o gerador mudar e uma troca não achar o texto, o script para com erro em vez de publicar a marca errada).

Uso:
  py -3.12 prototipos/el-nacional/v6/solta/gerar_painel_solto.py [--dados emergencia.json] [--saida pasta] [--local]
  --local: aponta o mapa para o PMTiles do próprio servidor (prova no localhost sem depender do R2).
"""
import argparse
import datetime as dt
import html
import json
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import quote

SOLTA = Path(__file__).resolve().parent
V6 = SOLTA.parent
sys.path.insert(0, str(V6))
import gerar_v6_emergencia as GE  # noqa: E402
import gerar_tarjeta_emergencia as GT  # noqa: E402

URL = "https://emergencia.synapsisworks.com/"
SITE_SYNAPSIS = "https://synapsisworks.com/"
TITULO = "Emergencia por lluvias en Paraguay: el río, tu barrio y a quién llamar"
DESCRICAO = ("Altura del río Paraguay en Asunción, alertas vigentes, refugios, lluvia por estación y números de emergencia, "
             "con la fuente y la hora de cada dato. Hecho por Synapsis Works y ofrecido a El Nacional.")
CREDITO = "Hecho por Synapsis Works y ofrecido a El Nacional"
# quem pode embutir a página (frame-ancestors). Outro veículo entra aqui, uma linha.
EMBUTIR = ["https://elnacional.com.py", "https://www.elnacional.com.py", "https://synapsisworks.com", "https://www.synapsisworks.com"]

# o que a página usa do protótipo (o resto do portal fica de fora)
CSS_PORTAL = ["portal.css", "v6.css", "v6-site.css", "v6-r2.css", "v6-r3.css", "pecas-sb.css", "v6-blocos.css", "v6-padroes.css"]
FONTES_CSS = "fontes/fontes-052df71fbf.css"
# os 8 CSS do portal (206 KB, 1% usado) viraram solta/base-portal.css (1,6 KB, regras copiadas sem mudança)
ARQUIVOS = (["v6-emergencia.css", "v6-emergencia.js", "v6-emergencia-graf.js", "v6-emergencia-mapa3.js",
             "emergencia.json", "emergencia-mapa-py.json", "emergencia-barrios-linhas.json",
             "emergencia-previsoes.json",  # chuva e rio previstos, SEN e INE (fontes F1/F2, 17/12/2026)
             "emergencia-mancha.json",  # água vista pelo satélite (F3); a página só baixa ao ligar a camada
             "emergencia-regua.webp", "emergencia-kit.webp",
             "mapa-lib/pmtiles-3.2.1.js", "mapa-lib/protomaps-basemaps-5.1.0.js"])
# aba «Asunción» (F5, V2 + C1, 18/12/2026): só entra quando o gerador traz a aba; o JS lê os dados na pasta dele mesmo
ARQUIVOS_ASU = ["v6-emergencia-asuncion.js", "v6-emergencia-asuncion.css", "emergencia-asu-base.json", "emergencia-asu-anos.json",
                "emergencia-asu-grade.webp", "emergencia-asu-corrente.webp", "emergencia-asu-relevo-claro-C1.webp",
                "emergencia-asu-relevo-claro-C1-leve.webp", "emergencia-historico.json", "emergencia-ano.json",
                "emergencia-temporal.json"]  # tormenta (F6a-3, 18/12/2026): só baixa quando a pessoa toca «Tormenta»
PASTAS = ["fontes", "mapa-lib/maplibre-6.22.0", "mapa-lib/glifos"]
PMTILES_LOCAL = "assets/mapa-lib/paraguai-20261012-z14.pmtiles"
LOGO = SOLTA / "marca" if (SOLTA / "marca").exists() else V6.parents[2] / "site" / "img" / "marca"  # repositório da página: cópia em solta/marca


LOGO_CLIENTE = next(p for p in (SOLTA / "marca" / "logo-elnacional-claro.png", V6 / "marca" / "logo-elnacional-claro.png") if p.exists())


class TrocaNaoAchada(RuntimeError):
    pass


def trocar(s, velho, novo, n=1, regex=False):
    """Troca e confere: se o texto não existe mais no gerador, para (nunca publica com a marca ou a promessa errada)."""
    achados = len(re.findall(velho, s, flags=re.S)) if regex else s.count(velho)
    if achados != n:
        raise TrocaNaoAchada(f"esperava {n}, achei {achados}: {velho[:90]!r}")
    return re.sub(velho, novo, s, flags=re.S) if regex else s.replace(velho, novo)


def adaptar_corpo(c, D):
    """O painel do protótipo fala como El Nacional e tem recursos que só existem com a conta do portal."""
    # 1. "Seguir el río" depende da conta e do aviso do portal; fora dele seria promessa de alerta que ninguém envia
    c = trocar(c, r'<div class="em-seguir">.*?</button></div>', "", regex=True)
    c = trocar(c, "Seguir y compartir el río", "Compartir el río")
    c = trocar(c, "Aviso al pasar 8 m · tarjeta para WhatsApp", "Tarjeta para WhatsApp")
    # 2. a tarjeta e o texto do WhatsApp levam o endereço da página solta, não o do jornal
    c = trocar(c, 'alt="Tarjeta de El Nacional:', 'alt="Tarjeta del río Paraguay:')
    c = trocar(c, ' El Nacional:" rel="noopener"', '" rel="noopener"')
    c = trocar(c, r'https://wa\.me/\?text=[^"]*elnacional\.com\.py[^"]*"', "WA_SOLTA", regex=True)
    tx = html.unescape(re.search(r'data-texto="([^"]*)"', c).group(1))
    c = c.replace("WA_SOLTA", "https://wa.me/?text=" + quote(tx + " " + URL, safe="/:") + '"')
    # 3. crédito
    c = trocar(c, "Redacción El Nacional.", CREDITO + ".")
    # 4. dado inicial: de script embutido para arquivo (CSP sem 'unsafe-inline' e sem hash que muda a cada coleta)
    # desde 17/12 vem antes, em script próprio, o das previsões (window.EM_PREV): vai junto para o mesmo arquivo
    m = re.search(r"(?:<script>(window\.EM_PREV=.*?)</script>)?<script>(window\.EM_DADOS=.*?)</script>", c, re.S)
    if not m:
        raise TrocaNaoAchada("script do dado inicial")
    dados_js = ";".join(x for x in m.groups() if x)
    c = c.replace(m.group(0), f'<script src="assets/emergencia-dados.js?v={quote(D["coletado_em"][:16])}"></script>')
    # 5. caminhos: a página fica na raiz do domínio
    c = c.replace('"../assets/', '"assets/')
    if "../" in re.sub(r'https?://[^"]*', "", c):
        raise TrocaNaoAchada("sobrou caminho ../ no corpo")
    for proibido in ("elnacional.com.py/emergencia", "Redacción El Nacional", "Seguir el río", "logo-elnacional"):
        if proibido in c:
            raise TrocaNaoAchada(f"sobrou {proibido!r}")
    return c, dados_js


def casca(corpo, D):
    v = GE.VERSAO
    asu = 'id="em-a-asuncion"' in corpo  # a aba Asunción só leva o JS e o CSS dela quando o gerador a monta
    asu_css = f'<link rel="stylesheet" href="assets/v6-emergencia-asuncion.css?v={v}">' if asu else ""
    asu_js = f'<script src="assets/v6-emergencia-asuncion.js?v={v}" defer></script>' if asu else ""
    css = '<link rel="stylesheet" href="assets/solta/base-portal.css">' 
    og = URL + "assets/emergencia-tarjeta.png"
    e = html.escape
    return f'''<!doctype html>
<html lang="es-PY">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{e(TITULO)}</title>
<meta name="description" content="{e(DESCRICAO)}">
<link rel="canonical" href="{URL}">
<link rel="icon" href="assets/solta/icone.svg" type="image/svg+xml">
<meta name="theme-color" content="#1F2C66">
<meta property="og:type" content="website"><meta property="og:url" content="{URL}"><meta property="og:title" content="Emergencia por lluvias en Paraguay">
<meta property="og:description" content="{e(DESCRICAO)}"><meta property="og:image" content="{og}"><meta property="og:image:width" content="1080"><meta property="og:image:height" content="1350">
<meta property="og:locale" content="es_PY"><meta name="twitter:card" content="summary_large_image">
<link href="assets/{FONTES_CSS}" rel="stylesheet">
{css}<link rel="stylesheet" href="assets/mapa-lib/maplibre-6.22.0/maplibre-gl.css"><link rel="stylesheet" href="assets/v6-emergencia.css?v={v}"><link rel="stylesheet" href="assets/solta/solta.css?v={v}">{asu_css}
<script src="assets/solta/solta.js?v={v}"></script>
</head>
<body data-raiz="./" class="em-pagina em-solta">
<a class="pular" href="#conteudo">Saltar al contenido</a>
<header class="so-cab"><span class="so-cliente"><img src="assets/solta/logo-elnacional-claro.png" alt="El Nacional" width="1072" height="213"></span>
<a class="so-marca" href="{SITE_SYNAPSIS}" aria-label="Ofrecido por Synapsis Works"><span class="so-of">Ofrecido por</span><img src="assets/solta/logo-claro.svg" alt="" width="98" height="26"></a></header>
{corpo}
<footer class="so-pe"><p>{CREDITO}. Datos públicos de la DMH-DINAC, la Municipalidad de Asunción y otras fuentes oficiales, con la fecha y la hora de cada lectura. En una emergencia, llamá al 911.</p>
<p><a href="{SITE_SYNAPSIS}">synapsisworks.com</a></p></footer>
<script src="assets/v6-emergencia-graf.js?v={v}"></script><script src="assets/v6-emergencia.js?v={v}"></script>
<script src="assets/mapa-lib/pmtiles-3.2.1.js"></script><script src="assets/mapa-lib/protomaps-basemaps-5.1.0.js"></script>
<script type="module" src="assets/v6-emergencia-mapa3.js?v={v}"></script>{asu_js}
</body>
</html>
'''


def headers():
    anc = " ".join(["'self'"] + EMBUTIR)
    csp = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
           "img-src 'self' data: blob:; connect-src 'self' https://mapas.synapsisworks.com; worker-src 'self' blob:; "
           f"manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors {anc}; upgrade-insecure-requests")
    return f"""/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(self)
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: {csp}
  Cross-Origin-Opener-Policy: same-origin
  X-Robots-Tag: noindex, nofollow

/
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia.json
  Cache-Control: public, max-age=0, must-revalidate
  Access-Control-Allow-Origin: *

/assets/emergencia-dados.js
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia-previsoes.json
  Cache-Control: public, max-age=0, must-revalidate

/assets/emergencia-temporal.json
  Cache-Control: public, max-age=0, must-revalidate

/assets/fontes/*
  Cache-Control: public, max-age=31536000, immutable

/assets/mapa-lib/*
  Cache-Control: public, max-age=2592000

/estado/*
  X-Robots-Tag: noindex
  Cache-Control: no-store
"""


SOLTA_CSS = """/* página solta do painel (emergencia.synapsisworks.com, 16/12/2026): cabeçalho de 56 px com a marca da Synapsis */
body.em-solta { margin: 0; background: #fff; }
body.em-solta .em { --em-cab: 56px; }
.pular { position: absolute; left: -9999px; top: 0; z-index: 50; background: #fff; color: #1F2C66; padding: 12px 16px; font: 600 16px "Open Sans", Arial, sans-serif; }
.pular:focus { left: 8px; top: 8px; }
/* auditoria de design, 16/12/2026: o cabeçalho não fica preso, então as abas presas param no topo (não a 56 px) */
body.em-solta .em-abas { top: 0; }
body.em-solta .em-aba, body.em-solta .em-mais-i { scroll-margin-top: calc(var(--em-aba) + var(--em-e4)); }
.so-cab a:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
@media (max-width: 999px) { body.em-solta .em-legenda { flex-wrap: wrap; } }
.so-cab { position: relative; z-index: 5; height: 56px; display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 0 16px; background: #1F2C66; color: #fff; font: 400 15px/1.3 "Open Sans", Arial, sans-serif; }
/* cabeçalho (Davy, 17/12/2026): logo do El Nacional à esquerda, "Ofrecido por" + Synapsis à direita */
.so-cliente { display: inline-flex; align-items: center; min-width: 0; }
.so-cliente img { height: 26px; width: auto; aspect-ratio: auto; display: block; background: none; }
.so-marca { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; color: #fff; text-decoration: none; flex: none; }
.so-marca img { height: 20px; width: auto; aspect-ratio: auto; display: block; background: none; }
.so-of { color: rgba(255,255,255,.8); font-size: 13px; white-space: nowrap; }
@media (min-width: 1000px) { .so-cliente img { height: 30px; } .so-marca img { height: 22px; } .so-of { font-size: 14px; } }
.so-pe { padding: 24px 16px 32px; border-top: 1px solid #d9d9d9; color: #595959; font: 400 15px/1.5 "Open Sans", Arial, sans-serif; }
.so-pe p { margin: 0 0 8px; max-width: 70ch; }
.so-pe a { color: #1F2C66; }
@media (min-width: 1000px) {
  .so-cab { padding: 0 24px; } .so-pe { display: none; }
  /* o mapa e a folha cabem na tela abaixo do cabeçalho (o zoom do mapa não começa cortado) */
  body.em-solta .em-mapa-caixa { height: calc(100vh - var(--em-cab)); }
  body.em-solta .em-folha { min-height: calc(100vh - var(--em-cab)); }
  body.em-solta .em-pe-mapa { bottom: var(--em-e5); }
}
/* dentro do iframe do jornal: sem o cabeçalho; o crédito fica no pé da folha */
html.em-embed .so-cab { display: none; }
html.em-embed body.em-solta .em { --em-cab: 0px; }
html.em-embed .so-pe { display: block; }
"""

SOLTA_JS = """/* página solta: ?embed=1 ou dentro de iframe tira o cabeçalho (o crédito continua no pé) */
(function () {
  var dentro = false;
  try { dentro = window.self !== window.top; } catch (e) { dentro = true; }
  if (dentro || /[?&]embed=1\\b/.test(location.search)) document.documentElement.classList.add("em-embed");
})();
"""


def copiar(saida, local):
    a = V6 / "assets"
    for x in ARQUIVOS:
        (saida / "assets" / x).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(a / x, saida / "assets" / x)
    for x in ARQUIVOS_ASU:  # só existem depois da F5; sem a aba no corpo, ficam sem uso
        if (a / x).exists():
            shutil.copy2(a / x, saida / "assets" / x)
    for p in PASTAS:
        shutil.copytree(a / p, saida / "assets" / p, dirs_exist_ok=True)
    (saida / "assets" / "solta").mkdir(parents=True, exist_ok=True)
    shutil.copy2(LOGO / "logo-escuro.svg", saida / "assets" / "solta" / "logo-claro.svg")
    shutil.copy2(LOGO / "icone.svg", saida / "assets" / "solta" / "icone.svg")
    shutil.copy2(LOGO_CLIENTE, saida / "assets" / "solta" / "logo-elnacional-claro.png")
    (saida / "assets" / "solta" / "solta.css").write_text(SOLTA_CSS, encoding="utf-8")
    shutil.copy2(SOLTA / "base-portal.css", saida / "assets" / "solta" / "base-portal.css")
    (saida / "assets" / "solta" / "solta.js").write_text(SOLTA_JS, encoding="utf-8")
    m = saida / "assets" / "emergencia-mapa-py.json"
    M = json.loads(m.read_text(encoding="utf-8"))
    if local:  # PMTiles servido pelo próprio servidor local (link físico: 177 MB não são copiados)
        alvo = saida / PMTILES_LOCAL
        if not alvo.exists():
            try:
                alvo.hardlink_to(a / "mapa-lib" / "paraguai-20261012-z14.pmtiles")
            except OSError:
                shutil.copy2(a / "mapa-lib" / "paraguai-20261012-z14.pmtiles", alvo)
        M["pmtiles"] = ""
    elif not str(M.get("pmtiles", "")).startswith("https://mapas.synapsisworks.com/"):
        raise TrocaNaoAchada(f"mapa sem o PMTiles do R2: {M.get('pmtiles')!r}")
    m.write_text(json.dumps(M, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def tarjeta(D, saida):
    """A tarjeta de WhatsApp com a marca da Synapsis e o endereço da página solta (a do protótipo leva o El Nacional)."""
    h = GT.html_cartao(D)
    h = trocar(h, '<img src="../marca/logo-elnacional-claro.png" alt="El Nacional">', '<img src="solta/logo-claro.svg" alt="Synapsis">')
    h = trocar(h, "Más en elnacional.com.py/emergencia", "Más en emergencia.synapsisworks.com · ofrecido a El Nacional")
    h = h.replace("#2c3459", "#1F2C66")
    h = trocar(h, f'href="{GT.FONTES_CSS}"', f'href="{FONTES_CSS}"')
    tmp = saida / "assets" / "_tarjeta-tmp.html"
    tmp.write_text(h, encoding="utf-8")
    png = saida / "assets" / "emergencia-tarjeta.png"
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            try:
                nav = p.chromium.launch(channel="chrome")
            except Exception:  # noqa: BLE001 — sem o Chrome do sistema, o Chromium do Playwright
                nav = p.chromium.launch()
            pg = nav.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=1)
            pg.goto(tmp.as_uri(), wait_until="load")
            pg.evaluate("document.fonts.ready")
            pg.screenshot(path=str(png), clip={"x": 0, "y": 0, "width": 1080, "height": 1350})
            nav.close()
    finally:
        tmp.unlink(missing_ok=True)


def gerar(dados=None, saida=None, local=False, com_tarjeta=True):
    saida = Path(saida or SOLTA / "dist")
    saida.mkdir(parents=True, exist_ok=True)
    D, CH = GE.ler_dados(dados)
    c, dados_js = adaptar_corpo(GE.corpo(D, CH), D)  # corpo() também refaz assets/emergencia-mapa-py.json
    copiar(saida, local)
    if dados:
        shutil.copy2(dados, saida / "assets" / "emergencia.json")
    (saida / "assets" / "emergencia-dados.js").write_text(dados_js + "\n", encoding="utf-8")
    (saida / "index.html").write_text(casca(c, D), encoding="utf-8")
    (saida / "_headers").write_text(headers(), encoding="utf-8")
    # link privado, só para o El Nacional (Davy, 17/12/2026): fora do Google até eles decidirem usar
    (saida / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    if com_tarjeta:
        try:
            tarjeta(D, saida)
        except Exception as ex:  # noqa: BLE001 — fica a tarjeta anterior (se houver); a página não depende dela
            print(f"tarjeta não refeita ({type(ex).__name__}: {ex})", file=sys.stderr)
    print(f"ok página solta em {saida} (rio {D['rio']['nivel']:.2f} m, coleta {D['coletado_em']})")
    return saida


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dados", help="emergencia.json de entrada (padrão: o do protótipo)")
    ap.add_argument("--saida", help="pasta de saída (padrão: solta/dist)")
    ap.add_argument("--local", action="store_true", help="mapa pelo PMTiles local (prova no localhost)")
    ap.add_argument("--sem-tarjeta", action="store_true")
    a = ap.parse_args()
    gerar(a.dados, a.saida, a.local, not a.sem_tarjeta)
