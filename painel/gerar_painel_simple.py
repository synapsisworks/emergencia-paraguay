"""Painel de emergência simples (D1, S1 e L1 do Davy, 27/12/2026): onde há água no Paraguai e o que acontece em cada cidade.

Regras da tela: área pintada é só água; cada fato leva fonte e data; sem dado, a tela diz que não tem dado.
Junta quatro fontes e grava duas saídas que a página lê sozinha a cada 10 min:
  assets/emergencia-simple.json       cidades, distritos (rio e água perto), refúgios e alertas
  assets/emergencia-simple-agua.json  água do satélite, aliviada para o celular
Entradas: emergencia.json (coletor), emergencia-mancha.json (satélite), emergencia-ciudades.json (aprovada por uma
pessoa) e distritos-paraguay.json.

Uso: py -3.12 gerar_painel_simple.py   (grava as saídas e v6/emergencia/index.html)
"""
import datetime as dt
import html
import json
import math
import os
import re
import unicodedata
from pathlib import Path

from shapely import STRtree
from shapely.geometry import Point, mapping, shape

import gerar_v6_emergencia as GE
import rio_historico

AQUI = Path(__file__).resolve().parent
A = AQUI / "assets"
VERSAO = "0201a"
CIUDADES = Path(os.environ.get("EM_CIUDADES") or A / "emergencia-ciudades.json")  # EM_CIUDADES: só para a prévia do rascunho
TITULO = "Dónde hay agua en Paraguay: inundaciones, ciudad por ciudad"
DESCRICAO = "Mapa del agua que vio el satélite, ciudades con evacuación, altura del río y refugios de Asunción, con la fuente y la fecha de cada dato."
# «Nivel Desastre» de cada porto: percentil 99, PDF 01_resumen_umbral_actualizado da DMH, lido em 27/12/2026
DESASTRE = {"Pilar": 8.25, "Alberdi": 9.25, "Villeta": 7.33, "Asunción": 7.34, "Rosario": 6.94, "Concepción": 7.18,
            "Vallemi": 7.26, "Isla Margarita": 7.35, "Fuerte Olimpo": 8.70, "Bahía Negra": 6.37}
PORTO_DE = {"Antequera": "Puerto Antequera"}  # distrito → nome do porto na DMH, quando muda
EXTRA = [("Itá Enramada", "Asunción", -25.36, -57.655, "Ita Enramada"), ("Vallemí", "Concepción", -22.16, -57.95, "Vallemi")]
MESMO = {"General José Eduvigis Díaz": "General Díaz", "Mayor José Martínez": "Mayor Martínez"}
KX, KY = 111 * math.cos(math.radians(25)), 111


def ler(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def norm(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()


def dia(iso):
    return f"{int(iso[8:10])} {GE.MES[int(iso[5:7]) - 1]}"


def mil(n):
    return f"{n:,}".replace(",", ".")


def poligonos(mancha):
    out = []
    for f in mancha["mancha"]["features"]:
        g = shape(f["geometry"])
        g = g if g.is_valid else g.buffer(0)
        out += [x for x in getattr(g, "geoms", [g]) if x.geom_type == "Polygon"]
    return out


def agua_leve(mancha):
    def r(c):
        return [round(c[0], 4), round(c[1], 4)] if isinstance(c[0], (int, float)) else [r(x) for x in c]
    fs = []
    for f in mancha["mancha"]["features"]:
        m = f["geometry"]
        fs.append({"type": "Feature", "properties": {}, "geometry": {"type": m["type"], "coordinates": r(m["coordinates"])}})
    return {"type": "FeatureCollection", "features": fs}


def montar(D, agora=None):
    agora = agora or dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    C, S, T = ler(CIUDADES), ler(A / "emergencia-mancha.json"), ler(AQUI / "distritos-paraguay.json")["distritos"]
    polis = poligonos(S)
    arv = STRtree(polis)
    portos = {p["nome"]: p for p in D.get("portos", [])}
    limite = (agora.date() - dt.timedelta(days=1)).isoformat()

    def perto(lon, lat, km):
        q = Point(lon, lat).buffer(km / KX)
        return round(sum(polis[i].intersection(q).area * KX * KY for i in arv.query(q)), 1)

    def rio(nome):
        p = D["rio"] if nome == "Asunción" else portos.get(nome)
        if not p or p["data"] < limite:  # leitura de antes de ontem não diz como está o rio hoje
            return None
        return {"n": p["nivel"], "v": p["variacao_cm"], "des": nome in DESASTRE and p["nivel"] > DESASTRE[nome], "d": dia(p["data"])}

    cidades = []
    for c in C["cidades"]:
        if dt.datetime.fromisoformat(c["vence"]) <= agora:
            continue
        x = {k: c[k] for k in ("nome", "depto", "g", "tit", "txt", "url", "vence", "lat", "lon")}
        x["fonte"] = c["fonte"].replace(", con", f', {dia(c["data"])}, con') if ", con" in c["fonte"] else f'{c["fonte"]}, {dia(c["data"])}'
        cidades.append(dict(x, km2=perto(c["lon"], c["lat"], 5), rio=rio(c.get("porto", c["nome"]))))
    al, oc = D.get("alerta_rio") or {}, GE.ocup_atual(D)
    roja = al.get("cor") == "roja" and GE.vigente(al["vigente_hasta"], agora)
    if roja or oc:  # Asunción sai da coleta, a cada 30 min: não depende de aprovação
        cidades.insert(min(2, len(cidades)), {
            "nome": "Asunción", "depto": "Capital", "g": "evac" if roja else "ref",
            "tit": "Evacuación en Bañados y Chacarita" if roja else "Familias en refugios",
            "txt": f'{mil(oc["familias"])} familias en {oc["refugios"]} refugios.' if oc else "",
            "fonte": f'Municipalidad, conteo hasta el {dia(oc["ate"])}' if oc else "Municipalidad", "url": "https://emergencia.asuncion.gov.py/",
            "vence": "2099-01-01T00:00:00-03:00", "lat": -25.28, "lon": -57.6344, "km2": perto(-57.6344, -25.28, 5), "rio": rio("Asunción")})
    na_lista = {norm(c["nome"]) for c in cidades} | {"asuncion"}
    outros = []
    for t in T:
        nome = MESMO.get(t["nome"], t["nome"])
        if norm(nome) in na_lista and not (nome == "Concepción" and t["departamento"] != "Concepción") or t.get("lat") is None:
            continue
        outros.append({"nome": nome, "depto": t["departamento"], "lat": t["lat"], "lon": t["lon"], "km2": perto(t["lon"], t["lat"], 10),
                       "rio": rio(PORTO_DE.get(nome, nome))})
    for nome, dep, lat, lon, porto in EXTRA:
        outros.append({"nome": nome, "depto": dep, "lat": lat, "lon": lon, "km2": perto(lon, lat, 10), "rio": rio(porto)})
    base = ler(A / "emergencia-mapa-py-base.json")
    pt = GE.deptos_sen(base, None)[1]["features"]
    area = S.get("area_por_depto") or {}
    deps = [{"n": f["properties"]["nome"], "c": f["geometry"]["coordinates"], "k": round(area.get(f["properties"]["nome"], 0))} for f in pt]
    R = GE.juntar_ocupacao(GE.ler_refugios()[0], D)
    refs = [{"n": r["nome"], "z": (r.get("zona") or "").split(" - ")[-1], "c": [r["lon"], r["lat"]]} for r in R if r.get("lat")]
    passagens = S.get("passagens") or []
    sat = f"{dia(passagens[0]).split()[0]} al {dia(passagens[-1])}" if len(passagens) > 1 and passagens[0][:7] == passagens[-1][:7] else \
        " al ".join(dia(p) for p in (passagens[:1] + passagens[-1:]))
    cap, av = D.get("cap") or {}, D.get("aviso") or {}
    tor = next((x for x in (cap, av) if x.get("vigente_hasta") and GE.vigente(x["vigente_hasta"], agora)), None)
    pais = C.get("pais")
    if pais and dt.datetime.fromisoformat(pais["vence"]) <= agora:
        pais = None
    emp = C.get("empresas")
    if emp and dt.datetime.fromisoformat(emp["vence"]) <= agora:
        emp = None
    return {"coletado_em": D["coletado_em"], "revisado_em": C["aprovado_em"], "satelite": sat, "deps": [d for d in deps if d["k"] >= 100],
            "pais": pais and {"familias": pais["familias"], "fonte": f'{pais["fonte"]}, {dia(pais["data"])}'},
            "empresas": emp and {"n": emp["n"], "trab": emp["trabajadores"], "fonte": f'{emp["fonte"]}, {dia(emp["data"])}', "url": emp["url"], "vence": emp["vence"]},
            "alerta": {"ate": al["vigente_hasta"], "nivel": al["nivel"], "cota": al["cota"]} if roja else None,
            "tormenta": tor and {"ate": tor["vigente_hasta"], "severa": norm(tor.get("severidade") or "") in ("severa", "extrema"), "que": que_trae(tor) if os.environ.get("EM_RAJADAS") else ""},
            "refugios": refs, "refugios_total": (oc or {}).get("refugios"), "cidades": cidades, "outros": outros}


def que_trae(a):
    """Ráfagas e granizo do aviso da DMH, só quando o texto oficial traz: nada é deduzido."""
    t = norm(f'{a.get("evento") or ""} {a.get("detalhe") or ""}')
    v = re.search(r"rafagas[^.;]*?(\d{2,3})\s*km/h", t)
    return " y ".join(([f"ráfagas de unos {v[1]} km/h"] if v else []) + (["granizo"] if "granizo" in t else []))


def gravar(D, pasta=A, agora=None):
    P = montar(D, agora)
    for nome, o in (("emergencia-simple.json", P), ("emergencia-simple-agua.json", agua_leve(ler(A / "emergencia-mancha.json")))):
        (Path(pasta) / nome).write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    rio_historico.gravar(D, pasta)
    return P


IC = {"rio": '<path d="M4 15l5-5 3.5 3.5L20 6M15 6h5v5M4 20h16"/>',
      "mapa": '<path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7 9 4zM9 4v13M15 7v13"/>',
      "casa": '<path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6"/>',
      "tel": '<path d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>'}


def ic(n):
    return f'<svg class="i" viewBox="0 0 24 24" aria-hidden="true">{IC[n]}</svg>'


def corpo(P, raiz, logo_cliente, logo, pmtiles=""):
    """raiz: caminho até a pasta que tem assets/. Sem JavaScript, a lista das cidades continua legível."""
    e = html.escape
    lista = "".join(f'<li><b>{e(c["nome"])}</b>, {e(c["depto"])}: {e(c["tit"])}. {e(c["txt"])} {e(c["fonte"])}</li>' for c in P["cidades"])
    return f'''<header class="cab"><img class="cl" src="{logo_cliente}" alt="El Nacional" width="1072" height="213"><a class="sy" href="https://synapsisworks.com/" target="_blank" rel="noopener">Ofrecido por <img src="{logo}" alt="Synapsis" width="98" height="26"></a></header>
<section class="avs" aria-label="Alertas"><button class="ale" id="ale" type="button" hidden></button><p class="tor" id="tor" hidden></p></section>
<main class="corpo" id="conteudo" data-raiz="{raiz}" data-pmtiles="{e(pmtiles)}"><div class="esq"><div class="mapa"><div id="m" role="region" aria-label="Mapa de las zonas con agua"></div></div>
<p class="leg" id="leg"><span><i></i>agua</span><span><i class="e"></i>evacuación</span><span id="lz" hidden><i class="z"></i>otras</span><button id="pais" type="button">Ver el país</button></p></div>
<p class="so-lector" id="sta" role="status"></p><div class="lado" id="lado"><noscript><h1>Dónde hay agua</h1><ul>{lista}</ul></noscript></div>
<nav class="pe" aria-label="Secciones"><button type="button" data-v="agua" aria-current="page">{ic("mapa")}Dónde hay agua</button><button type="button" data-v="rio">{ic("rio")}El río</button><button type="button" data-v="ref">{ic("casa")}Refugios</button><a class="sos" href="tel:911">{ic("tel")}Llamar al 911</a></nav></main>'''


def pagina(P, raiz="", logo_cliente="assets/solta/logo-elnacional-claro.png", logo="assets/solta/logo-claro.svg", cabeca="", pmtiles="", script_extra=""):
    e = html.escape
    a = raiz + "assets/"
    return f'''<!doctype html>
<html lang="es-PY">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(TITULO)}</title><meta name="description" content="{e(DESCRICAO)}"><meta name="theme-color" content="#1F2C66">
{cabeca}<link rel="stylesheet" href="{a}fontes/fontes-052df71fbf.css"><link rel="stylesheet" href="{a}mapa-lib/maplibre-6.22.0/maplibre-gl.css"><link rel="stylesheet" href="{a}v6-emergencia-simple.css?v={VERSAO}">
{script_extra}</head>
<body>
{corpo(P, raiz, logo_cliente, logo, pmtiles)}
<script type="module" src="{a}v6-emergencia-simple.js?v={VERSAO}"></script>
</body>
</html>
'''


def gerar_local():
    """A página do protótipo no localhost. É o que a tarefa de 30 min deste PC chama depois de coletar."""
    D, _ = GE.ler_dados()
    P = gravar(D)
    s = pagina(P, "../", "../marca/logo-elnacional-claro.png", "../marca/logo-synapsis-claro.svg", '<meta name="robots" content="noindex">\n', "assets/mapa-lib/paraguai-20261012-z14.pmtiles")
    (AQUI / "emergencia" / "index.html").write_text(s, encoding="utf-8")
    return D, P


if __name__ == "__main__":
    _, P = gerar_local()
    print(f'ok emergencia/index.html: {len(P["cidades"])} cidades, {len(P["outros"])} distritos, {len(P["refugios"])} refúgios, água de {P["satelite"]}')
