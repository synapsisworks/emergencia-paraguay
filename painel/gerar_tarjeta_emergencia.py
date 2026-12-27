"""F2 do painel de emergência: "Tarjeta del día para WhatsApp" (1080 x 1350, 15/12/2026).

Desenha o cartão em HTML com as fontes do portal (cópias locais em assets/fontes) e fotografa com o Playwright.
Mostra a altura do rio em Asunción, a variação em 24 h, a cota em que está, a data e a hora absolutas da leitura e da
consulta, "Fuente: DMH-DINAC" e a marca do El Nacional. Tom sóbrio: fundo branco, marinho do portal, vermelho só no
rótulo da cota. O contraste de cada par de cores é medido aqui (WCAG) e gravado em assets/emergencia-tarjeta.json.

Chamado pelo coletor (atualizar_emergencia.py) a cada coleta; sozinho: py -3.12 gerar_tarjeta_emergencia.py
Se falhar, a tarjeta anterior continua valendo (o coletor segue sem ela).
"""
import html
import json
import re
from pathlib import Path

AQUI = Path(__file__).resolve().parent
ASSETS = AQUI / "assets"
SAIDA = ASSETS / "emergencia-tarjeta.png"
FONTES_CSS = "fontes/fontes-052df71fbf.css"  # Source Serif 4 e Open Sans, as do portal
# pares (texto, fundo) usados no cartão; o teste exige >= 4,5:1 em todos
CORES = {"marinho_sobre_branco": ("#2c3459", "#ffffff"), "tinta_sobre_branco": ("#0d0d0d", "#ffffff"),
         "cinza_sobre_branco": ("#595959", "#ffffff"), "vermelho_sobre_rosa": ("#c8102e", "#fbe9ec"),
         "branco_sobre_marinho": ("#ffffff", "#2c3459")}
e = html.escape


def luminancia(hexa):
    r, g, b = (int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5))
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def contraste(a, b):
    la, lb = sorted((luminancia(a), luminancia(b)), reverse=True)
    return round((la + 0.05) / (lb + 0.05), 2)


def br(v, n=2):
    return f"{v:.{n}f}".replace(".", ",")


def dh(iso):
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)", iso)
    return f"{m.group(3)}/{m.group(2)}/{m.group(1)}, {m.group(4)}:{m.group(5)}"


def d_br(iso):
    a, m, d = iso[:10].split("-")
    return f"{d}/{m}/{a}"


def html_cartao(D):
    r, a = D["rio"], D.get("alerta_rio")
    var = r["variacao_cm"]
    cota = (f'<p class="cota">{"Sobre la cota de evacuación" if a["cota"] >= 8 else "Sobre la cota crítica"} de {br(a["cota"])} m</p>' if a and a["cota"] >= 5.5
            else (f'<p class="cota">Sobre la alerta amarilla de {br(a["cota"])} m</p>' if a else '<p class="cota ok">Debajo de las cotas de alerta</p>'))
    from gerar_v6_emergencia import recorde_rio
    rec = recorde_rio(D)
    rec_txt = (f'Igualó el récord de {br(rec["nivel"])} m, del {d_br(rec["data"])}' if rec["igualado"] == r["data"]
               else "Es un nuevo récord. El de 1983 era de 9,01 m" if rec["novo"] and rec["data"] == r["data"]
               else f'Récord: {br(rec["nivel"])} m, el {d_br(rec["data"])}')
    velho = "" if r.get("ok") else f'<p class="velho">Dato del {dh(r["dado_de"])}: la DMH no actualizó después</p>'
    return f'''<!doctype html><html lang="es"><head><meta charset="utf-8"><link rel="stylesheet" href="{FONTES_CSS}"><style>
*{{box-sizing:border-box;margin:0}} html,body{{width:1080px;height:1350px;background:#fff}}
body{{font-family:"Open Sans",Arial,sans-serif;color:#0d0d0d;display:flex;flex-direction:column}}
.cab{{background:#2c3459;height:150px;display:flex;align-items:center;justify-content:space-between;padding:0 72px}}
.cab img{{height:60px}} .cab span{{color:#fff;font:600 28px "Open Sans";letter-spacing:.04em;text-transform:uppercase}}
.m{{padding:72px 72px 0;flex:1}}
.ch{{font:700 30px "Open Sans";color:#2c3459;text-transform:uppercase;letter-spacing:.04em}}
h1{{font:700 64px/1.12 "Source Serif 4",Georgia,serif;color:#2c3459;margin-top:14px}}
.n{{font:700 260px/1 "Source Serif 4",Georgia,serif;color:#0d0d0d;margin-top:40px;letter-spacing:-4px}} .n small{{font-size:110px;letter-spacing:0}}
.var{{font:600 44px "Open Sans";margin-top:18px}}
.cota{{display:inline-block;font:700 38px "Open Sans";color:#c8102e;background:#fbe9ec;padding:10px 22px;border-radius:8px;margin-top:34px}}
.cota.ok{{color:#2c3459;background:#eef2fa}}
.rec{{font:400 34px/1.4 "Open Sans";color:#595959;margin-top:30px}}
.velho{{font:700 32px "Open Sans";color:#0d0d0d;margin-top:20px}}
.pe{{border-top:2px solid #d9d9d9;margin:0 72px;padding:34px 0 60px;font:400 30px/1.5 "Open Sans";color:#595959}}
.pe b{{color:#0d0d0d;font-weight:700}}
</style></head><body>
<div class="cab"><img src="../marca/logo-elnacional-claro.png" alt="El Nacional"><span>Emergencia por lluvias</span></div>
<div class="m"><p class="ch">Río Paraguay en Asunción</p><h1>Altura del río, lectura del {d_br(r["data"])}</h1>
<p class="n">{br(r["nivel"])}<small> m</small></p>
<p class="var">{"Subió" if var >= 0 else "Bajó"} {abs(var)} cm en 24 horas</p>{cota}
<p class="rec">{rec_txt}.</p>{velho}</div>
<div class="pe"><b>Fuente: DMH-DINAC</b>, lectura diaria del puerto de Asunción.<br>Consultada el {dh(D["coletado_em"])}. Más en elnacional.com.py/emergencia</div>
</body></html>'''


def gerar(D, saida=SAIDA):
    from playwright.sync_api import sync_playwright
    tmp = ASSETS / "_tarjeta-tmp.html"
    tmp.write_text(html_cartao(D), encoding="utf-8")
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(channel="chrome")  # Chrome do sistema: a tarefa agendada não enxerga o chromium baixado pelo app (16/12/2026)
            pg = nav.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=1)
            pg.goto(tmp.as_uri(), wait_until="load")
            pg.evaluate("document.fonts.ready")
            novo = saida.with_suffix(".tmp.png")
            pg.screenshot(path=str(novo), clip={"x": 0, "y": 0, "width": 1080, "height": 1350})
            nav.close()
        novo.replace(saida)
    finally:
        tmp.unlink(missing_ok=True)
    meta = {"arquivo": saida.name, "largura": 1080, "altura": 1350, "rio_nivel": D["rio"]["nivel"], "leitura": D["rio"]["data"],
            "coletado_em": D["coletado_em"], "contraste": {k: contraste(*v) for k, v in CORES.items()}}
    (ASSETS / "emergencia-tarjeta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print("ok tarjeta", saida.name, "| contraste mínimo", min(meta["contraste"].values()))
    return meta


if __name__ == "__main__":
    gerar(json.loads((ASSETS / "emergencia.json").read_text(encoding="utf-8")))
