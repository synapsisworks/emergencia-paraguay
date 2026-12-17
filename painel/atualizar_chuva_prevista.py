"""Chuva prevista por departamento para o painel de emergência (El Nacional v6, I-014, fonte F2, 16/12/2026).

Grava assets/emergencia-chuva-prevista.json, um arquivo só, igual para todos os leitores (o custo não cresce com a
audiência). Para cada departamento do Paraguai: a chuva prevista em cada um dos próximos 4 dias inteiros (meia-noite a
meia-noite em Asunción) e no período, como faixa (menor e maior provável, do 20º ao 80º percentil dos pontos da grade dentro do departamento, mais o máximo), para
o texto "Puede llover entre X y Y mm". Quatro dias, e não 72 h: a tempestade avisada para 19 e 20/12 caía fora de 72 h
vista do dia 16. "combinado" junta os pontos dos dois modelos: quando discordam, a faixa abre, e "divergem" marca o dia.

Fontes, nesta ordem (decisão do Davy, 16/12/2026; estudo em _opcoes/fontes-emergencia-2026-12-16/):
  1. ECMWF Open Data, IFS 0,25° (CC BY 4.0, comercial com atribuição "Fuente: ECMWF"). Baixa só o campo "tp" (chuva
     acumulada desde o início da rodada) dos passos que fecham cada dia, por faixa de bytes guiada pelo arquivo .index:
     cerca de 0,5 MB por passo, o globo inteiro. Espelho: o bucket do ECMWF na AWS (mesmo arquivo, outro servidor).
  2. Plano B: NOAA GFS 0,25° (domínio público), recortado no servidor pelo filtro do NOMADS (cerca de 4,5 KB por
     passo). No GFS, cada arquivo traz a chuva das últimas 3 ou 6 h; o acumulado sai da soma de f003 em diante.
     Roda sempre que o ECMWF falha; quando os dois funcionam, o GFS fica como segunda opinião ("los dos modelos").
  3. Sem nenhum dos dois: fica a última previsão boa, com "dado_de" e "ok": false. Previsão com mais de 18 h sai da
     tela (a página confere "valido_ate").

Uma rodada nova sai a cada 6 h: o script só baixa se a rodada mais nova disponível for diferente da gravada, então pode
rodar a cada 30 min junto com o coletor do painel sem gastar nada a mais.

A previsão NUNCA é alerta: o texto da página diz sempre "Es un pronóstico. Las alertas oficiales son de Meteorología y
de la Secretaría de Emergencia Nacional".

Leitor de GRIB: eccodes (pip, conferido por conferir_dependencia_nova.py em 16/12/2026: APROVADO).
Uso: py -3.12 prototipos/el-nacional/v6/atualizar_chuva_prevista.py [--forcar] [--sem-ecmwf] [--sem-gfs] [--saida X]
     --sem-ecmwf prova o plano B; --sem-gfs desliga a segunda opinião.
"""
import argparse
import datetime as dt
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
SAIDA = AQUI / "assets" / "emergencia-chuva-prevista.json"
BASE_MAPA = AQUI / "assets" / "emergencia-mapa-py-base.json"
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
PY = dt.timezone(dt.timedelta(hours=-3))
DIAS = 4  # dias inteiros do Paraguai depois da rodada (cobre o fim de semana visto de quinta)
LIMITE = 8_000_000  # bytes por resposta
BBOX = (-28.0, -19.0, -63.0, -54.0)  # sul, norte, oeste, leste (Paraguai com folga)
ECMWF_ESPELHOS = (
    "https://data.ecmwf.int/forecasts",
    "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com",
)
NOMADS = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl"

if sys.stdout is None or sys.stderr is None:  # pythonw na tarefa agendada
    sys.stdout = sys.stderr = open(AQUI / "coletor.log", "a", encoding="utf-8", buffering=1)


def baixar(url, faixa=None):
    if not url.startswith("https://"):
        raise ValueError("só https")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    if faixa:
        req.add_header("Range", f"bytes={faixa[0]}-{faixa[1]}")
    with urllib.request.urlopen(req, timeout=60) as r:
        dados = r.read(LIMITE + 1)
    if len(dados) > LIMITE:
        raise ValueError("resposta grande demais")
    return dados


def campos_grib(dados):
    """Lê cada mensagem GRIB da memória (sem arquivo temporário): (stepRange, lats, lons, valores 2D em mm)."""
    import eccodes
    out, i = [], 0
    while True:
        i = dados.find(b"GRIB", i)
        if i < 0:
            break
        tam = int.from_bytes(dados[i + 8:i + 16], "big")  # seção 0 do GRIB2: tamanho total da mensagem
        if dados[i + 7] != 2 or tam <= 16 or i + tam > len(dados):
            raise ValueError("GRIB2 inválido")
        g = eccodes.codes_new_from_message(dados[i:i + tam])
        i += tam
        try:
            ni, nj = eccodes.codes_get(g, "Ni"), eccodes.codes_get(g, "Nj")
            la1 = eccodes.codes_get(g, "latitudeOfFirstGridPointInDegrees")
            lo1 = eccodes.codes_get(g, "longitudeOfFirstGridPointInDegrees")
            dx = eccodes.codes_get(g, "iDirectionIncrementInDegrees")
            dy = eccodes.codes_get(g, "jDirectionIncrementInDegrees")
            neg = eccodes.codes_get(g, "jScansPositively") == 0
            v = eccodes.codes_get_values(g).reshape(nj, ni)
            if eccodes.codes_get(g, "units") == "m":
                v = v * 1000.0
            lats = la1 - dy * np.arange(nj) if neg else la1 + dy * np.arange(nj)
            lons = ((lo1 + dx * np.arange(ni)) + 180) % 360 - 180
            out.append((eccodes.codes_get(g, "stepRange"), lats, lons, v))
        finally:
            eccodes.codes_release(g)
    if not out:
        raise ValueError("sem mensagem GRIB")
    return out


def recortar(lats, lons, v):
    s, n, o, l = BBOX
    mi = (lats >= s) & (lats <= n)
    mj = (lons >= o) & (lons <= l)
    return lats[mi], lons[mj], v[np.ix_(mi, mj)]


# ---------- ECMWF ----------
def rodadas_candidatas(agora):
    """Rodadas de 6 em 6 h, da mais nova para trás; a rodada sai ~7 h depois da hora nominal."""
    h = agora - dt.timedelta(hours=7)
    h = h.replace(hour=h.hour - h.hour % 6, minute=0, second=0, microsecond=0)
    return [h - dt.timedelta(hours=6 * k) for k in range(5)]


def url_ecmwf(base, rodada, passo, ext):
    d = rodada.strftime("%Y%m%d")
    hh = rodada.strftime("%H")
    stream = "oper"  # desde 2025 as rodadas 06 e 18 também saem como "oper" (conferido em 16/12/2026)
    return f"{base}/{d}/{hh}z/ifs/0p25/{stream}/{d}{hh}0000-{passo}h-{stream}-fc.{ext}"


def passos_dos_dias(rodada):
    """Passos (h) que fecham cada dia do Paraguai (meia-noite local = 03 UTC) depois da rodada: DIAS dias inteiros."""
    t = rodada.replace(hour=3)
    if t <= rodada:
        t += dt.timedelta(days=1)
    return [int((t + dt.timedelta(days=k) - rodada).total_seconds() // 3600) for k in range(DIAS + 1)]


def ecmwf(agora):
    erros = []
    for rodada in rodadas_candidatas(agora):
        for base in ECMWF_ESPELHOS:
            try:
                acc = {}
                for passo in passos_dos_dias(rodada):
                    idx = baixar(url_ecmwf(base, rodada, passo, "index")).decode("utf-8")
                    linha = next(json.loads(x) for x in idx.splitlines() if x.strip() and json.loads(x).get("param") == "tp")
                    ini = int(linha["_offset"])
                    g = baixar(url_ecmwf(base, rodada, passo, "grib2"), (ini, ini + int(linha["_length"]) - 1))
                    (_, la, lo, v), = campos_grib(g)
                    acc[passo] = recortar(la, lo, v)
                return {"modelo": "ECMWF", "rodada": rodada, "servidor": base, "acc": acc}
            except Exception as e:  # rodada ainda não publicada ou servidor fora: tenta o próximo
                erros.append(f"{rodada:%d/%H}z {base.split('/')[2]}: {type(e).__name__} {e}"[:140])
    raise RuntimeError("; ".join(erros[-4:]))


# ---------- GFS ----------
def gfs(agora):
    """No GFS, o arquivo f com f múltiplo de 6 traz a chuva de f-6 a f; com f ímpar de 3, a de f-3 a f.
    O acumulado em f sai da soma: acc(f) = acc(f-6 ou f-3) + janela."""
    erros = []
    for rodada in rodadas_candidatas(agora + dt.timedelta(hours=2)):  # o GFS sai ~4-5 h depois
        try:
            alvo = passos_dos_dias(rodada)
            tot, acc = {0: 0.0}, {}
            for f in range(3, alvo[-1] + 1, 3):
                q = (f"?dir=%2Fgfs.{rodada:%Y%m%d}%2F{rodada:%H}%2Fatmos&file=gfs.t{rodada:%H}z.pgrb2.0p25.f{f:03d}"
                     "&var_APCP=on&lev_surface=on&subregion=&toplat=-19&leftlon=-63&rightlon=-54&bottomlat=-28")
                ini = f - (6 if f % 6 == 0 else 3)
                msgs = [m for m in campos_grib(baixar(NOMADS + q)) if m[0] == f"{ini}-{f}"]
                if not msgs:
                    raise ValueError(f"f{f:03d} sem a janela {ini}-{f}")
                _, la, lo, v = msgs[0]
                tot[f] = tot[ini] + v
                if f in alvo:
                    acc[f] = recortar(la, lo, tot[f])
                time.sleep(0.4)
            return {"modelo": "GFS", "rodada": rodada, "servidor": "nomads.ncep.noaa.gov", "acc": acc}
        except Exception as e:
            erros.append(f"{rodada:%d/%H}z: {type(e).__name__} {e}"[:120])
    raise RuntimeError("; ".join(erros[-3:]))


# ---------- departamentos ----------
def dentro(px, py, anel):
    x, y = np.asarray(anel)[:, 0], np.asarray(anel)[:, 1]
    res = np.zeros(px.shape, bool)
    j = len(x) - 1
    for i in range(len(x)):
        c = ((y[i] > py) != (y[j] > py)) & (px < (x[j] - x[i]) * (py - y[i]) / (y[j] - y[i] + 1e-12) + x[i])
        res ^= c
        j = i
    return res


def mascaras(lats, lons):
    base = json.loads(BASE_MAPA.read_text(encoding="utf-8"))
    LO, LA = np.meshgrid(lons, lats)
    out = {}
    for f in base["deptos"]["features"]:
        geo = f["geometry"]
        polis = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
        m = np.zeros(LA.shape, bool)
        for p in polis:
            m |= dentro(LO, LA, p[0])
        if m.sum() < 3:  # departamento menor que a grade (Asunción): os 4 pontos mais perto do centro
            anel = np.asarray(polis[0][0])
            cx, cy = anel[:, 0].mean(), anel[:, 1].mean()
            d = (LO - cx) ** 2 + (LA - cy) ** 2
            m = np.zeros(LA.shape, bool)
            m.flat[np.argsort(d, axis=None)[:4]] = True
        out[f["properties"]["nome"]] = m
    return out


def arred(x):
    """Sem falsa precisão: até 10 mm, inteiro; acima, de 5 em 5."""
    x = float(x)
    return int(round(x)) if x < 10 else int(5 * round(x / 5))


def faixa(vals):
    """[provável baixo, provável alto, máximo]: 20º e 80º percentis dos pontos (o "entre X y Y" sem o ponto mais
    extremo, que passaria a impressão errada) e o máximo, para "hasta Z mm en algunas zonas"."""
    v = np.clip(np.asarray(vals, float), 0, None)
    return [arred(np.percentile(v, 20)), arred(np.percentile(v, 80)), arred(v.max())]


def resumir(res):
    """Resumo por departamento; "_pontos" (os valores de cada ponto, por dia) fica só na memória, para combinar."""
    r = res["rodada"]
    ps = passos_dos_dias(r)
    la, lo, _ = res["acc"][ps[0]]
    ms = mascaras(la, lo)
    dias = [(r + dt.timedelta(hours=ps[k])).astimezone(PY).date().isoformat() for k in range(DIAS)]
    campos = [res["acc"][ps[k + 1]][2] - res["acc"][ps[k]][2] for k in range(DIAS)]
    total = res["acc"][ps[-1]][2] - res["acc"][ps[0]][2]
    pontos = {n: {"dias": [c[m] for c in campos], "total": total[m]} for n, m in ms.items()}
    deptos = {n: {"dias": [faixa(x) for x in v["dias"]], "total": faixa(v["total"])} for n, v in pontos.items()}
    return {"modelo": res["modelo"], "servidor": res["servidor"], "rodada": r.strftime("%Y-%m-%dT%H:00Z"),
            "dias": dias, "pontos_por_depto": {n: int(m.sum()) for n, m in ms.items()}, "deptos": deptos,
            "_pontos": pontos}


def combinar(a, b):
    """Os pontos dos dois modelos num conjunto só, por data, e a mesma faixa (20º a 80º percentil, e o máximo).
    "divergem": as faixas dos dois modelos não se tocam (e algum passa de 10 mm): só aí a página diz
    "los dos modelos no coinciden"."""
    if not b:
        return {"dias": a["dias"], "deptos": a["deptos"], "modelos": [a["modelo"]]}
    dias = [d for d in a["dias"] if d in b["dias"]]
    out = {}
    for n, pa in a["_pontos"].items():
        pb = b["_pontos"].get(n)
        if pb is None:
            continue
        ia = [a["dias"].index(d) for d in dias]
        ib = [b["dias"].index(d) for d in dias]
        fx = [faixa(np.concatenate([pa["dias"][i], pb["dias"][j]])) for i, j in zip(ia, ib)]
        div = []
        for i, j in zip(ia, ib):
            fa, fb = a["deptos"][n]["dias"][i], b["deptos"][n]["dias"][j]
            div.append(bool((fa[1] < fb[0] or fb[1] < fa[0]) and max(fa[1], fb[1]) >= 10))
        out[n] = {"dias": fx, "divergem": div, "total": faixa(np.concatenate([pa["total"], pb["total"]]))}
    return {"dias": dias, "deptos": out, "modelos": [a["modelo"], b["modelo"]]}


ATRIB = {"ECMWF": "Centro Europeo de Previsiones Meteorológicas (ECMWF), datos abiertos CC BY 4.0",
         "GFS": "Servicio Meteorológico Nacional de Estados Unidos (NOAA, modelo GFS), dominio público"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default=str(SAIDA))
    ap.add_argument("--forcar", action="store_true")
    ap.add_argument("--sem-ecmwf", action="store_true")
    ap.add_argument("--sem-gfs", action="store_true")
    a = ap.parse_args()
    saida = Path(a.saida)
    ant = json.loads(saida.read_text(encoding="utf-8")) if saida.exists() else {}
    agora = dt.datetime.now(dt.timezone.utc)
    novo = dict(ant)
    novo["coletado_em"] = agora.astimezone(PY).isoformat(timespec="seconds")
    novo["aviso"] = ("Es un pronóstico. Las alertas oficiales son de Meteorología y de la Secretaría de "
                     "Emergencia Nacional.")

    # pular se a rodada mais nova já está gravada (só olha o ECMWF, que é a principal)
    ja = (ant.get("principal") or {}).get("rodada")
    alvo = rodadas_candidatas(agora)[0].strftime("%Y-%m-%dT%H:00Z")
    if ja == alvo and not a.forcar and ant.get("ok"):
        print(f"chuva prevista: rodada {alvo} já gravada")
        return 0

    principal = segunda = None
    erros = {}
    if not a.sem_ecmwf:
        try:
            principal = resumir(ecmwf(agora))
        except Exception as e:
            erros["ecmwf"] = str(e)[:300]
    if not a.sem_gfs or principal is None:
        try:
            g = resumir(gfs(agora))
            if principal is None:
                principal = g
            else:
                segunda = g
        except Exception as e:
            erros["gfs"] = str(e)[:300]

    if principal:
        comb = combinar(principal, segunda)
        for x in (principal, segunda):
            if x:
                x.pop("_pontos", None)
        novo.update(ok=True, dado_de=novo["coletado_em"], principal=principal, segunda=segunda,
                    combinado=comb,
                    fonte=ATRIB[principal["modelo"]],
                    fonte_segunda=ATRIB[segunda["modelo"]] if segunda else None,
                    valido_ate=(dt.datetime.fromisoformat(principal["rodada"].replace("Z", "+00:00"))
                                + dt.timedelta(hours=24)).astimezone(PY).isoformat())
    else:
        novo["ok"] = False  # fica a última previsão boa, com dado_de; a página esconde depois de valido_ate
    novo["erros"] = erros
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(json.dumps(novo, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, saida)
    if saida == SAIDA:  # o arquivo da página junta as fontes novas (juntar_previsoes.py)
        import juntar_previsoes
        juntar_previsoes.juntar()
    p = novo.get("principal") or {}
    print(f"chuva prevista: ok={novo['ok']} modelo={p.get('modelo')} rodada={p.get('rodada')} erros={erros}")
    return 0 if novo["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
