"""Mancha de enchente vista pelo satélite (F3): Copernicus GFM, Sentinel-1, cruzada com a população do Kontur.

O GFM (Global Flood Monitoring, serviço de emergência do Copernicus) publica, a cada passagem do Sentinel-1, a água que
está fora do leito normal (ensemble_flood_extent: 0 seco, 1 enchente, 255 sem leitura), em mosaicos de 300 km a 20 m,
EPSG:27707. Este coletor:
1. busca no catálogo STAC as passagens dos últimos DIAS dias sobre o Paraguai;
2. em cada mosaico, parte da passagem mais nova e completa o que ela não viu com as anteriores (cada pedaço guarda a
   data da passagem que o viu);
3. lê na visão reduzida de 80 m (a sobreposição pronta do COG, um pedido por arquivo), vetoriza, passa para graus,
   simplifica e recorta no Paraguai;
4. conta as pessoas dentro: cada hexágono do Kontur (~0,7 km²) entra com a fração de 7 pontos dele que caem na
   enchente, somado por departamento.

Atribuição obrigatória (termos do GFM, conferidos em 16/12/2026): vetorizar e recortar é modificar, então o aviso é
"Contains modified Copernicus Emergency Management Service information 2026"; o serviço diz que o dado é só
informativo e não é alerta antecipado (só órgãos nacionais alertam). O painel diz isso em espanhol.

Plano B: sem catálogo ou sem nenhum mosaico lido, fica o último arquivo bom com ok=false e o erro anotado.
Uso: py -3.12 atualizar_mancha_enchente.py [--dias 6] [--saida caminho]
"""
import argparse
import datetime as dt
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import rasterio
from rasterio import features, warp
from rasterio.enums import Resampling
import shapely
from shapely.geometry import shape, mapping

AQUI = Path(__file__).resolve().parent
SAIDA = AQUI / "assets" / "emergencia-mancha.json"
BASE = AQUI / "assets" / "emergencia-mapa-py-base.json"
KONTUR = AQUI / "dados" / "kontur-hex-py.npz"
STAC = "https://stac.eodc.eu/api/v1/search"
BBOX = (-62.7, -27.7, -54.2, -19.2)
FATOR = 4            # 20 m -> 80 m (sobreposição 4 do COG)
SIMPL = 0.0006       # ~60 m em graus
UA = {"User-Agent": "painel-emergencia/1.0"}
ATRIB = ("Contains modified Copernicus Emergency Management Service information 2026. "
         "Datos solo informativos: no son una alerta temprana, que solo emiten los organismos nacionales.")
AVISO = ("Es lo que vio el satélite hace unos días, no un pronóstico ni una alerta. "
         "Las alertas oficiales son de Meteorología y de la Secretaría de Emergencia Nacional.")


def agora():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).replace(microsecond=0)


def buscar_itens(dias):
    fim = dt.datetime.now(dt.timezone.utc)
    ini = fim - dt.timedelta(days=dias)
    q = {"collections": "GFM", "bbox": ",".join(map(str, BBOX)), "limit": "200",
         "datetime": ini.strftime("%Y-%m-%dT%H:%M:%SZ") + "/" + fim.strftime("%Y-%m-%dT%H:%M:%SZ")}
    url = STAC + "?" + urllib.parse.urlencode(q)
    itens = []
    while url and len(itens) < 1000:
        if not url.startswith("https://stac.eodc.eu/"):
            raise ValueError("link de página fora do catálogo")
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            d = json.load(r)
        itens += d.get("features", [])
        url = next((l["href"] for l in d.get("links", []) if l.get("rel") == "next"), None)
    return itens


def mosaico(item):
    return item["id"].rsplit("_", 1)[-1]  # E075N042T3


def ler(href):
    if not href.startswith("https://data.eodc.eu/"):
        raise ValueError("arquivo fora do servidor do GFM")
    with rasterio.open(href) as s:
        h, w = s.height // FATOR, s.width // FATOR
        a = s.read(1, out_shape=(h, w), resampling=Resampling.nearest)
        t = s.transform * s.transform.scale(s.width / w, s.height / h)
        return a, t, s.crs


def paraguai():
    B = json.loads(BASE.read_text(encoding="utf-8"))
    deptos = {f["properties"]["nome"]: shapely.make_valid(shape(f["geometry"])) for f in B["deptos"]["features"]}
    return deptos, shapely.union_all(list(deptos.values()))


def pontos_hex():
    z = np.load(KONTUR)
    lon, lat, pop = z["lon"].astype("f8"), z["lat"].astype("f8"), z["pop"].astype("f8")
    # 7 pontos por hexágono: o centro e seis a ~300 m (o raio do H3 de resolução 8 é ~460 m)
    dl = 0.3 / 111.0
    ang = np.radians(np.arange(0, 360, 60))
    ox = np.concatenate([[0], np.cos(ang)]) * dl
    oy = np.concatenate([[0], np.sin(ang)]) * dl
    px = (lon[:, None] + ox[None, :] / np.cos(np.radians(lat))[:, None]).ravel()
    py_ = (lat[:, None] + oy[None, :]).ravel()
    return lon, lat, pop, px, py_


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dias", type=int, default=6)
    ap.add_argument("--saida", default=str(SAIDA))
    a = ap.parse_args()
    saida = Path(a.saida)
    antigo = json.loads(saida.read_text(encoding="utf-8")) if saida.exists() else None
    erros = {}
    t0 = time.time()
    try:
        itens = buscar_itens(a.dias)
    except Exception as ex:  # catálogo fora: fica o último bom
        itens, erros["catalogo"] = [], f"{type(ex).__name__}: {ex}"[:200]
    por = {}
    for it in itens:
        if "ensemble_flood_extent" in (it.get("assets") or {}):
            por.setdefault(mosaico(it), []).append(it)

    deptos, py = paraguai()
    lon, lat, pop, px, py_ = pontos_hex()
    dentro = np.zeros(px.size, bool)
    pedacos, passagens, lidos = [], {}, 0
    for m, its in sorted(por.items()):
        its.sort(key=lambda i: i["properties"]["datetime"], reverse=True)
        cheio, quem, T, crs = None, None, None, None
        for k, it in enumerate(its):
            try:
                arr, t, c = ler(it["assets"]["ensemble_flood_extent"]["href"])
            except Exception as ex:
                erros[it["id"]] = f"{type(ex).__name__}: {ex}"[:160]
                continue
            lidos += 1
            if cheio is None:
                cheio, quem, T, crs = arr.copy(), np.full(arr.shape, -1, "i2"), t, c
            novo = (cheio == 255) & (arr != 255)
            cheio[novo] = arr[novo]
            quem[novo] = k
            quem[(quem == -1) & (arr != 255)] = k
            if not (cheio == 255).any():
                break
        if cheio is None:
            continue
        # pessoas: só os pontos dos hexágonos dentro do retângulo do mosaico vão ao sistema dele (os 672 mil de uma vez
        # levavam minutos por mosaico)
        b0 = its[0].get("bbox") or BBOX
        perto = np.nonzero((px >= b0[0]) & (px <= b0[2]) & (py_ >= b0[1]) & (py_ <= b0[3]))[0]
        if perto.size and (cheio == 1).any():
            xs, ys = warp.transform("EPSG:4326", crs, px[perto].tolist(), py_[perto].tolist())
            cols, rows = ~T * (np.array(xs), np.array(ys))
            cols, rows = np.floor(cols).astype(int), np.floor(rows).astype(int)
            ok = (rows >= 0) & (rows < cheio.shape[0]) & (cols >= 0) & (cols < cheio.shape[1])
            dentro[perto[ok]] |= cheio[rows[ok], cols[ok]] == 1
        # manchas, cada uma com a data da passagem que a viu
        for k in np.unique(quem[cheio == 1]):
            msk = ((cheio == 1) & (quem == k)).astype("uint8")
            data = its[int(k)]["properties"]["datetime"]
            passagens.setdefault(data[:10], set()).add(m)
            geoms = [warp.transform_geom(crs, "EPSG:4326", g) for g, v in features.shapes(msk, mask=msk.astype(bool), transform=T) if v == 1]
            if geoms:
                pedacos.append((data, shapely.union_all([shapely.make_valid(shape(g)) for g in geoms])))

    if not lidos:
        erros.setdefault("mosaicos", "nenhum mosaico lido")
        if antigo:
            antigo.update(ok=False, erros=erros)
            escrever(saida, antigo)
            print("mancha: ok=False, ficou o último dado bom", erros)
            return
    # recorte no Paraguai, simplificação e área
    feats, por_data = [], {}
    for data, g in pedacos:
        g = shapely.intersection(g.simplify(SIMPL, preserve_topology=True), py)
        # manchas de menos de 0,05 km² (uns 8 pixels de 80 m) saem do desenho: no mapa do país não se veem e pesavam
        # o arquivo; a área total é a do que se desenha (por isso o painel escreve «unos N km²»)
        partes = [x for x in getattr(g, "geoms", [g]) if x.geom_type == "Polygon" and area_km2(x) >= 0.05]
        if not partes:
            continue
        g = shapely.MultiPolygon(partes) if len(partes) > 1 else partes[0]
        por_data.setdefault(data[:10], []).append(g)
    area_total = 0.0
    feats, area_dep = por_departamento({d: shapely.union_all(gs) for d, gs in por_data.items()}, deptos)
    area_total = sum(area_dep.values())  # área do que se desenha (sem as manchas mínimas)
    # pessoas por departamento: fração de pontos de cada hexágono dentro da enchente
    frac = dentro.reshape(-1, 7).mean(axis=1)
    pes = pop * frac
    sel = pes > 0
    por_dep = {}
    for nome, g in deptos.items():
        m = shapely.contains_xy(g, lon[sel], lat[sel])
        v = float(pes[sel][m].sum())
        if v >= 1:
            por_dep[nome] = int(round(v, -1)) if v >= 100 else int(round(v))
    datas = sorted(passagens)
    o = {"ok": not erros or bool(lidos), "dado_de": agora().isoformat(), "passagens": datas,
         "mosaicos": len(por), "mosaicos_lidos": lidos,
         "area_km2": round(area_total, 1), "area_por_depto": {k: round(v, 1) for k, v in area_dep.items()}, "pessoas": int(round(sum(por_dep.values()), -1)), "pessoas_por_depto": por_dep,
         "aviso": AVISO, "atribuicao": ATRIB, "metodo": f"Sentinel-1 (GFM, ensemble_flood_extent) leído a {20 * FATOR} m; "
         "población Kontur (hexágonos H3), fracción de 7 puntos por hexágono dentro de la mancha.",
         "erros": erros, "segundos": round(time.time() - t0),
         "mancha": {"type": "FeatureCollection", "features": feats}}
    escrever(saida, o)
    print(f"mancha: ok={o['ok']} passagens={datas} mosaicos={lidos}/{len(por)} área={o['area_km2']} km² "
          f"pessoas={o['pessoas']} {por_dep} erros={len(erros)} {o['segundos']} s")


def por_departamento(por_data, deptos):
    """Uma feição por data e departamento (A1, Davy 17/12/2026): o toque mostra a área e a data da mancha no
    departamento tocado, não o total do país."""
    feats, area = [], {}
    for d, g in sorted(por_data.items()):
        for nome, gd in deptos.items():
            i = shapely.intersection(g, gd)
            partes = [x for x in getattr(i, "geoms", [i]) if x.geom_type == "Polygon" and not x.is_empty]
            if not partes:
                continue
            i = shapely.MultiPolygon(partes) if len(partes) > 1 else partes[0]
            km2 = area_km2(i)
            area[nome] = area.get(nome, 0.0) + km2
            feats.append({"type": "Feature", "geometry": arred(mapping(i)), "properties": {"data": d, "depto": nome, "km2": round(km2, 1)}})
    return feats, area


def area_km2(g):
    # área aproximada em projeção equivalente local (Paraguai: latitude ~ -24)
    if g.is_empty:
        return 0.0
    k = np.cos(np.radians(g.centroid.y))
    return shapely.area(shapely.transform(g, lambda xy: xy * np.array([111.32 * k, 110.57])))


def arred(geo):
    def r(c):
        return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 5), round(c[1], 5)]
    return {"type": geo["type"], "coordinates": r(geo["coordinates"])}


def escrever(saida, o):
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, saida)
    if saida == SAIDA:
        sys.path.insert(0, str(AQUI))
        import juntar_previsoes
        juntar_previsoes.juntar()


if __name__ == "__main__":
    main()
