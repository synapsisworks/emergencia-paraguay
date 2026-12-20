"""A cidade depois da tormenta de 8/12/2026, para o modo Asunción do painel de emergência (El Nacional v6, I-014, F6a).

Grava assets/emergencia-temporal.json. Os dados são do TEMPORAL de 8/12 (luz, água, sinal, árvores, semáforos), não da
cheia do rio. Duas fontes abertas:

1. Mapa público «Estado de Semaforos» (Google My Maps, sem autor declarado, mid=1zyS5VXhOBXjtnpLeMGtG9grmrrqQVLc). Cada dia é uma pasta
   ("Semaforos 17-12-26"); vale a mais recente. Estado pela cor do estilo do ícone, conferida com o nome do ponto:
   097138 «Funciona» (Operativo), A52714 «No funciona» (Fuera de servicio), F9A825/FFD600 «No revisado» e 795548
   «Sin implementar» (cruzamento previsto no sistema central, ainda sem o equipamento ligado). Ponto sem estilo fica
   «sin_estado». A pasta "waze_10-12-26.csv" NÃO entra: só coordenadas soltas, sem tipo nem hora, tiradas do Waze
   (terceiro, sem licença de redistribuição).
2. Mapa de Emergencia Gran Asunción (mapaemergencia.org), iniciativa de voluntários, CC BY 4.0 com crédito. Supabase
   whllvpsufbhwyethggkf; a chave anon é PÚBLICA (está no config.js do site) e é lida a cada rodada, nunca gravada.
   - reportes: lidos pelo REST em páginas de 1.000 por id, com pausa; só o agregado por bairro sai daqui.
   - arboles: a tabela inteira (~1.078 em 17/12) só com id, posição, nível, levantado e hora. Plano B: o
     rpc/arboles_mapa (só as últimas 48 h). Nunca foto, aparelho, nome, telefone ou texto livre. Marcas a até 50 m viram
     uma árvore (regra do site) e cada árvore vai para o barrio pelo polígono oficial (com 20 m de tolerância no limite).
   - Relatos: por barrio, «con_falla» (luz, água ou sinal caídos), por serviço, por dia e «arbol_grave» (árvore que
     corta o passo ou sobre cabos). Nomes do INE casados com os da Municipalidad (APELIDOS); San José não existe no INE.

Redundância: cada rodada boa deixa uma cópia datada em logs/temporal-AAAAMMDD-HHMM.json (fora do git, logs/*.json).
Se uma fonte cair, a parte dela fica a da última rodada boa, com "ok": false e o erro no log (coletor.log).

Uso: py -3.12 prototipos/el-nacional/v6/atualizar_temporal.py [--saida X] [--sem-relatos]
"""
import argparse
import datetime as dt
import html as h
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
SAIDA = AQUI / "assets" / "emergencia-temporal.json"
GRADE = AQUI / "assets" / "emergencia-asu-grade.json"
COPIAS = AQUI / "logs"
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
PY = dt.timezone(dt.timedelta(hours=-3))
KML = "https://www.google.com/maps/d/kml?mid=1zyS5VXhOBXjtnpLeMGtG9grmrrqQVLc&forcekml=1"
SITIO = "https://mapaemergencia.org"
SB = "https://whllvpsufbhwyethggkf.supabase.co"
NS = {"k": "http://www.opengis.net/kml/2.2"}
CORES = {"097138": "operativo", "A52714": "fuera_de_servicio", "F9A825": "no_revisado", "FFD600": "no_revisado",
         "795548": "sin_implementar"}
CREDITO = "Mapa de Emergencia Gran Asunción (mapaemergencia.org), CC BY 4.0"
TIPOS = ("luz", "agua", "senal")
# grafia do site -> nome oficial da grade (normalizados)
APELIDOS = {"canada del yvyray": "canada del ybyray", "tte silvio pettirossi": "pettirossi",
            # grafia do INE (barrios.js do site) -> grafia da Municipalidad (crítica de dados F6a, 17/12/2026)
            "madame elisa alicia linch": "madame elisa alicia lynch", "ykua sati": "ycua sati", "nu guasu": "nu guazu"}
SEM_INE = ["San José"]  # a malha do INE tem 68 barrios em Asunción: San José não existe nela (a fonte não o separa)
MESMA_ARVORE_M = 50     # regra do próprio mapaemergencia.org: marcas a até 50 m são a mesma árvore
TOLERANCIA_LIMITE_M = 20  # ponto na avenida de limite (a 5-15 m do polígono) conta no barrio mais próximo

if sys.stdout is None or sys.stderr is None:  # pythonw na tarefa agendada
    sys.stdout = sys.stderr = open(AQUI / "coletor.log", "a", encoding="utf-8", buffering=1)


def baixar(url, cab=None, dados=None, limite=20_000_000):
    if not url.startswith(("https://www.google.com/maps/d/", SITIO + "/", SB + "/")):
        raise ValueError("endereço fora das fontes do temporal")
    rq = urllib.request.Request(url, headers={"User-Agent": UA, **(cab or {})}, data=dados)
    with urllib.request.urlopen(rq, timeout=60) as r:
        b = r.read(limite + 1)
    if len(b) > limite:
        raise ValueError("resposta grande demais")
    return b


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return APELIDOS.get(s, s)


# ---------------------------------------------------------------- semáforos
def semaforos():
    b = baixar(KML)
    if b[:2] == b"PK":  # KMZ
        with zipfile.ZipFile(io.BytesIO(b)) as z:
            b = z.read(next(n for n in z.namelist() if n.lower().endswith(".kml")))
    doc = ET.fromstring(b).find("k:Document", NS)
    pastas = []
    for f in doc.iter("{%s}Folder" % NS["k"]):
        m = re.search(r"semaforos\s+(\d{2})\D(\d{2})\D(\d{2})(?:\s+(\d{4}))?", norm(f.findtext("k:name", "", NS)))
        if m:
            d, mes, a, hh = m.groups()
            pastas.append((f"20{a}-{mes}-{d}" + (f"T{hh[:2]}:{hh[2:]}" if hh else ""), f))
    if not pastas:
        raise ValueError("nenhuma pasta «Semaforos DD-MM-AA» no mapa")
    quando, f = max(pastas, key=lambda x: x[0] if "T" in x[0] else x[0] + "T00:00")
    titulo = (doc.findtext("k:name", "", NS) or "").strip() or "Estado de Semaforos"
    pontos, cont = [], {}
    for p in f.findall("k:Placemark", NS):
        cor = (p.findtext("k:styleUrl", "", NS) or "")[-6:].upper()
        estado = CORES.get(cor, "sin_estado")
        cont[estado] = cont.get(estado, 0) + 1
        campos = {}
        for par in h.unescape(p.findtext("k:description", "", NS) or "").split("<br>"):
            if ":" in par:
                k, v = par.split(":", 1)
                campos[norm(k)] = v.strip()
        pt = p.findtext(".//k:Point/k:coordinates", "", NS).strip()
        lon = lat = None
        if pt:
            lon, lat = (round(float(x), 6) for x in pt.split(",")[:2])
        pontos.append({"codigo": campos.get("codigo") or None, "interseccion": campos.get("interseccion") or None,
                       "estado": estado, "lat": lat, "lon": lon})
    return {"ok": True, "fonte": f"mapa público «{titulo}» (Google My Maps), sin autor declarado", "titulo": titulo,
            "url": KML, "pasta": f.findtext("k:name", "", NS), "dado_de": quando, "total": len(pontos), "contagem": cont,
            "legenda": {"operativo": "Funciona", "fuera_de_servicio": "No funciona", "no_revisado": "No revisado",
                        "sin_implementar": "Sin implementar (punto previsto, aún sin equipo en línea)",
                        "sin_estado": "Sin estado en el mapa"},
            "sem_coordenada": sum(1 for x in pontos if x["lat"] is None), "pontos": pontos}


# ---------------------------------------------------------------- mapaemergencia.org
def chave():
    cfg = baixar(SITIO + "/config.js", limite=200_000).decode("utf-8", "replace")
    m = re.search(r'SUPABASE_ANON_KEY:\s*"([A-Za-z0-9._-]{20,})"', cfg)
    if not m or SB not in cfg:
        raise ValueError("config.js sem a chave pública ou com outro projeto Supabase")
    return {"apikey": m.group(1), "Authorization": "Bearer " + m.group(1)}


def nomes_dos_barrios():
    """barrio_id -> (nome, cidade), do barrios.js do próprio site (não há tabela de bairros no REST)."""
    txt = baixar(SITIO + "/barrios.js", limite=5_000_000).decode("utf-8", "replace")
    fc = json.loads(txt[txt.index("{"): txt.rindex("}") + 1])
    return {f["properties"]["id"]: (f["properties"].get("nombre"), f["properties"].get("ciudad"), f["properties"].get("viv"))
            for f in fc["features"]}


def relatos(cab, ids):
    agora = time.time()
    por, ultimo, lidos, ultimo_id, primeiro, dias = {}, None, 0, 0, {}, {}
    while True:
        b = baixar(f"{SB}/rest/v1/reportes?select=id,barrio_id,luz,agua,senal,arbol,created_at"
                   f"&id=gt.{ultimo_id}&order=id.asc&limit=1000", cab)
        lote = json.loads(b)
        for r in lote:
            ultimo_id = r["id"]
            lidos += 1
            t = dt.datetime.fromisoformat(r["created_at"])
            ultimo = max(ultimo, t) if ultimo else t
            rec = agora - t.timestamp() <= 86400
            bid = r.get("barrio_id") or "sin_barrio"
            primeiro[bid] = min(primeiro.get(bid, t), t)
            falla = r.get("luz") is False or r.get("agua") is False or r.get("senal") is False
            a = por.setdefault(bid, {"total": 0, "con_falla": 0, "ult24h": 0, "con_falla_24h": 0, "arbol_grave": 0,
                                     **{f"sin_{x}": 0 for x in TIPOS}, **{f"sin_{x}_24h": 0 for x in TIPOS}})
            a["total"] += 1
            a["ult24h"] += rec
            a["con_falla"] += falla
            a["con_falla_24h"] += falla and rec
            a["arbol_grave"] += (r.get("arbol") or 0) >= 3  # 3 corta el paso, 4 sobre cables (app.js del sitio)
            if falla:
                dias.setdefault(bid, {}).setdefault(t.astimezone(PY).date().isoformat(), 0)
                dias[bid][t.astimezone(PY).date().isoformat()] += 1
            for x in TIPOS:
                if r.get(x) is False:
                    a[f"sin_{x}"] += 1
                    a[f"sin_{x}_24h"] += rec
        if len(lote) < 1000:
            break
        time.sleep(0.4)  # paginação educada
    return por, lidos, ultimo, primeiro, dias


def arvores(cab):
    try:
        pts, ult = [], 0
        while True:  # o servidor devolve no máximo 1.000 por vez
            lote = json.loads(baixar(f"{SB}/rest/v1/arboles?select=id,lat,lng,nivel,levantado,created_at,barrio_id"
                                     f"&id=gt.{ult}&order=id.asc&limit=1000", cab))
            for a in lote:
                ult = a["id"]
                if a.get("lat") is not None:
                    pts.append({"lat": a["lat"], "lon": a["lng"], "nivel": a.get("nivel"),
                                "levantado": bool(a.get("levantado")), "barrio_id": a.get("barrio_id"),
                                "hora": a.get("created_at")})
            if len(lote) < 1000:
                break
            time.sleep(0.4)
        return pts, "tabla arboles (todas las marcadas)"
    except Exception as e:
        print(f"temporal: arboles pela tabela falhou ({type(e).__name__}), plano B rpc/arboles_mapa")
    d = json.loads(baixar(f"{SB}/rest/v1/rpc/arboles_mapa", {**cab, "Content-Type": "application/json"}, b"{}"))
    pts = [{"lat": round(m[2], 5), "lon": round(m[3], 5), "nivel": m[4], "levantado": bool(m[5]), "barrio_id": m[8],
            "hora": dt.datetime.fromtimestamp(m[7], dt.timezone.utc).isoformat()} for m in d.get("m", [])]
    return pts, "rpc arboles_mapa (solo 48 h)"


def poligonos():
    """Os 69 polígonos oficiais (Municipalidad), na ordem dos barrios da grade. Devolve uma função ponto -> k (1..69) ou 0.
    Dentro do polígono; senão, o mais próximo a até TOLERANCIA_LIMITE_M (cruzamento na avenida de limite)."""
    grade = [b["nome"] for b in json.loads(GRADE.read_text(encoding="utf-8"))["barrios"]]
    try:
        sys.path.insert(0, str(AQUI))
        import montar_grade_de_asuncion as M  # mesmos polígonos e nomes da grade
        from shapely.geometry import Point
        from shapely.strtree import STRtree
        geos, _ = M.geometrias()
        ks = [grade.index(n) + 1 for n in geos]
        gs = list(geos.values())
        arv = STRtree(gs)
        tol = TOLERANCIA_LIMITE_M / 105_000  # graus, aproximado em Asunción

        def k_de(lat, lon):
            p = Point(lon, lat)
            for i in arv.query(p):
                if gs[i].contains(p):
                    return ks[i]
            i = arv.nearest(p)
            return ks[i] if gs[i].distance(p) <= tol else 0
        return k_de, "polígonos de la Municipalidad"
    except Exception as e:  # plano B: a grade em pixels (~30 m), como o navegador faz
        print(f"temporal: polígonos indisponíveis ({type(e).__name__}: {e}); uso a grade em pixels")
        from PIL import Image
        j = json.loads(GRADE.read_text(encoding="utf-8"))
        im = Image.open(GRADE.with_suffix(".png")).convert("RGB")
        L, (W, H) = j["limites"], im.size

        def k_de(lat, lon):
            x, y = int((lon - L[0]) / (L[2] - L[0]) * W), int((L[3] - lat) / (L[3] - L[1]) * H)
            return im.getpixel((x, y))[1] if 0 <= x < W and 0 <= y < H else 0
        return k_de, "grilla de la Municipalidad en píxeles de 30 m"


def agrupar_arvores(pts, k_de):
    """Marcas a até 50 m viram uma árvore (regra do site). A árvore está levantada se a marca «levantado» mais nova do
    grupo é posterior à última marca de queda; assim a mesma árvore não conta como caída e como levantada."""
    n = len(pts)
    pai = list(range(n))

    def raiz(i):
        while pai[i] != i:
            pai[i] = pai[pai[i]]
            i = pai[i]
        return i
    m_lat, m_lon = 110_800, 100_600  # metros por grau em Asunción
    for i in range(n):
        for j in range(i + 1, n):
            dy, dx = (pts[i]["lat"] - pts[j]["lat"]) * m_lat, (pts[i]["lon"] - pts[j]["lon"]) * m_lon
            if dx * dx + dy * dy <= MESMA_ARVORE_M ** 2:
                pai[raiz(i)] = raiz(j)
    grupos = {}
    for i, p in enumerate(pts):
        grupos.setdefault(raiz(i), []).append(p)
    saida = []
    for g in grupos.values():
        caidas = [p for p in g if not p["levantado"]]
        levs = [p for p in g if p["levantado"]]
        ult_q = max((p["hora"] for p in caidas), default="")
        ult_l = max((p["hora"] for p in levs), default="")
        lev = bool(levs) and ult_l >= ult_q
        base = caidas or g
        lat = sum(p["lat"] for p in base) / len(base)
        lon = sum(p["lon"] for p in base) / len(base)
        saida.append({"lat": round(lat, 4), "lon": round(lon, 4), "k": k_de(lat, lon),
                      "nivel": max((p["nivel"] or 0 for p in caidas), default=0) or None, "levantado": lev,
                      "marcas": len(g), "primera": min(p["hora"] for p in g)})
    return saida


def mapa_emergencia(sem_relatos=False):
    cab = chave()
    ids = nomes_dos_barrios()
    grade = [b["nome"] for b in json.loads(GRADE.read_text(encoding="utf-8"))["barrios"]]
    oficiais = {norm(b): b for b in grade}
    k_de, metodo = poligonos()
    o = {"ok": True, "fonte": "Mapa de Emergencia Gran Asunción", "url": SITIO, "licencia": "CC BY 4.0",
         "credito": CREDITO}
    if not sem_relatos:
        por, lidos, ultimo, primeiro, dias = relatos(cab, ids)
        barrios, fora, sem_bairro = [], {"total": 0, "ult24h": 0}, 0
        ligados, por_dia, prim = set(), {}, None
        for bid, a in sorted(por.items(), key=lambda x: -x[1]["total"]):
            nome, cidade, viv = ids.get(bid, (None, None, None))
            oficial = oficiais.get(norm(nome)) if cidade == "Asunción" else None
            if oficial:
                ligados.add(oficial)
                barrios.append({"barrio": oficial, "k": grade.index(oficial) + 1, "barrio_id": bid, "viviendas_ine": viv, **a})
                for d_, v in dias.get(bid, {}).items():
                    por_dia[d_] = por_dia.get(d_, 0) + v
                prim = min(prim, primeiro[bid]) if prim else primeiro[bid]
            else:
                if cidade == "Asunción":
                    print(f"temporal: AVISO barrio do INE sem par na Municipalidad: {nome!r} ({bid})")
                if bid == "sin_barrio":
                    sem_bairro += a["total"]
                fora["total"] += a["total"]
                fora["ult24h"] += a["ult24h"]
        o.update(lido_em=dt.datetime.now(PY).isoformat(timespec="seconds"),
                 relatos_total=lidos, relatos_ultimo=ultimo.isoformat() if ultimo else None,
                 relatos_primero_asuncion=prim.isoformat() if prim else None,
                 relatos_con_falla_por_dia_asuncion=dict(sorted(por_dia.items())),
                 relatos_por_barrio=barrios, relatos_fuera_de_los_69=fora, relatos_sin_barrio=sem_bairro,
                 barrios_sin_relato=sorted(set(grade) - ligados - set(SEM_INE)), barrios_sin_ine=SEM_INE,
                 nota_relatos="«con_falla» cuenta reportes con luz, agua o señal caída; «total» incluye a quien tiene todo "
                              "funcionando. Un vecino puede reportar varias veces. «arbol_grave»: reportes con árbol que "
                              "corta el paso o está sobre cables (repetidos, no son árboles).")
    pts, origem = arvores(cab)
    for p in pts:
        p.pop("barrio_id", None)
    grupos = agrupar_arvores(pts, k_de)
    o.update(arboles_origen=origem, arboles_marcas_gran_asuncion=len(pts), arboles_ubicacion=metodo,
             arboles_regla=f"marcas a menos de {MESMA_ARVORE_M} m son el mismo árbol; levantado si la última marca del grupo es «levantado»",
             arboles=grupos)
    return o


# ---------------------------------------------------------------- junta, cópia e plano B
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default=str(SAIDA))
    ap.add_argument("--sem-relatos", action="store_true", help="pula a leitura dos ~95 mil relatos (teste rápido)")
    a = ap.parse_args()
    saida = Path(a.saida)
    ant = json.loads(saida.read_text(encoding="utf-8")) if saida.exists() else {}
    agora = dt.datetime.now(PY)
    novo = {"rotulo": "la ciudad después de la tormenta del 8 de diciembre", "temporal": "2026-12-08",
            "aviso": "Datos del temporal del 8/12/2026 (luz, agua, señal, árboles, semáforos), no de la crecida del río.",
            "credito": CREDITO, "licencia_relatos": "CC BY 4.0", "coletado_em": agora.isoformat(timespec="seconds")}
    erros = {}
    k_de = None
    for nome, f in (("semaforos", semaforos), ("mapa_emergencia", lambda: mapa_emergencia(a.sem_relatos))):
        try:
            novo[nome] = f()
        except Exception as e:  # fonte fora: fica a parte da última rodada boa
            erros[nome] = f"{type(e).__name__}: {e}"[:300]
            novo[nome] = dict(ant.get(nome) or {}, ok=False, erro=erros[nome])
            print(f"temporal: AVISO {nome} falhou, ficou a última cópia boa ({ant.get(nome, {}).get('dado_de') or ant.get('coletado_em')}): {erros[nome]}")
    if novo["semaforos"].get("ok") and novo["semaforos"].get("pontos") and "lido_em" not in novo["semaforos"]:
        novo["semaforos"]["lido_em"] = agora.isoformat(timespec="seconds")
        k_de, _ = poligonos()
        for p in novo["semaforos"]["pontos"]:
            p["k"] = k_de(p["lat"], p["lon"]) if p["lat"] is not None else 0
    if a.sem_relatos and "relatos_por_barrio" in (ant.get("mapa_emergencia") or {}) and "mapa_emergencia" not in erros:
        for k in ("relatos_total", "relatos_ultimo", "relatos_por_barrio", "relatos_fuera_de_los_69", "barrios_sin_relato", "nota_relatos",
                  "relatos_primero_asuncion", "relatos_con_falla_por_dia_asuncion", "relatos_sin_barrio", "barrios_sin_ine", "lido_em"):
            novo["mapa_emergencia"].setdefault(k, ant["mapa_emergencia"].get(k))
    novo["ok"] = not erros
    txt = json.dumps(novo, ensure_ascii=False, separators=(",", ":"))
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(txt, encoding="utf-8")
    os.replace(tmp, saida)
    if not erros:
        COPIAS.mkdir(exist_ok=True)
        (COPIAS / f"temporal-{agora:%Y%m%d-%H%M}.json").write_text(txt, encoding="utf-8")
    s, m = novo["semaforos"], novo["mapa_emergencia"]
    print(f"temporal: ok={novo['ok']} semáforos={s.get('total')} {s.get('contagem')} pasta={s.get('pasta')!r} "
          f"relatos={m.get('relatos_total')} bairros={len(m.get('relatos_por_barrio') or [])} "
          f"árvores={len(m.get('arboles') or [])} grupos de {m.get('arboles_marcas_gran_asuncion')} marcas ({m.get('arboles_origen')}) tamanho={len(txt.encode()) // 1024} KB")
    return 0 if novo["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
