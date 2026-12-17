"""Previsão do rio Paraguai frente a Asunción para o painel de emergência (El Nacional v6, I-014, fonte F1, 16/12/2026).

Grava assets/emergencia-rio-previsto.json, um arquivo só, igual para todos os leitores.

Fonte: INA (Instituto Nacional del Agua, Argentina), Sistema de Alerta Hidrológico, API pública a5, sem chave:
  /a5/sim/calibrados/312/corridas/last?includeProno=true  (calibrado "tabprono_paraguay", 1 rodada por dia, 8 dias,
  com faixa inferior e superior). Série 1525 = Puerto Pilcomayo (margem argentina, em frente a Asunción); 3127 = Formosa.
  Sem licença escrita no site: citar "Instituto Nacional del Agua (Argentina)".

Formato escolhido pelo Davy (P1, 16/12/2026): "El río frente a Asunción puede subir 1,3 m en 8 días", com a faixa e o
aviso de que não é alerta oficial. Mostra a SUBIDA, não a altura: as réguas de Pilcomayo e de Asunción têm zeros
diferentes (a diferença variou de 0,38 a 0,75 m em 61 dias, de 17/10 a 16/12/2026), então a altura de Pilcomayo não é
a de Asunción. A subida bate: em 53 janelas de 8 dias, a de Pilcomayo menos a de Asunción deu -0,03 m em média
(desvio 0,09, pior caso 0,32 m). Cada rodada refaz essa conferência com a série da DMH (assets/emergencia.json) e o
observado de Pilcomayo (a5, série 55); se o desvio passar de 0,20 m ou o pior caso de 0,50 m, "calibracao.ok" vira
false e a página esconde a frase.

Redundância: se o INA cair, fica a última previsão boa com "dado_de"; previsão com mais de 2 dias sai da tela
("valido_ate"). Não há segunda fonte de previsão do rio em metros (o Google Flood Hub foi recusado pelos termos;
o GloFAS dá vazão, não altura).

Uso: py -3.12 prototipos/el-nacional/v6/atualizar_rio_previsto.py [--saida X] [--base URL]
"""
import argparse
import datetime as dt
import json
import os
import statistics as st
import sys
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
SAIDA = AQUI / "assets" / "emergencia-rio-previsto.json"
EMERG = AQUI / "assets" / "emergencia.json"
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
PY = dt.timezone(dt.timedelta(hours=-3))
BASE = "https://alerta.ina.gob.ar/a5"
SERIES = {1525: "pilcomayo", 3127: "formosa"}
LIMITE = 5_000_000

if sys.stdout is None or sys.stderr is None:  # pythonw na tarefa agendada
    sys.stdout = sys.stderr = open(AQUI / "coletor.log", "a", encoding="utf-8", buffering=1)


def baixar_json(url):
    if not url.startswith("https://"):
        raise ValueError("só https")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
        b = r.read(LIMITE + 1)
    if len(b) > LIMITE:
        raise ValueError("resposta grande demais")
    return json.loads(b.decode("utf-8"))


def dia_py(iso):
    return (dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(PY)).date().isoformat()


def r1(x):
    return round(x + 1e-9, 1)


def ler_previsao(base):
    c = baixar_json(f"{base}/sim/calibrados/312/corridas/last?includeProno=true")
    c = c[0] if isinstance(c, list) else c
    out = {"corrida": c["forecast_date"], "series": {}}
    for s in c["series"]:
        nome = SERIES.get(s["series_id"])
        if not nome:
            continue
        por = {}
        for p in s["pronosticos"]:
            q = p.get("qualifier") or "main"
            por.setdefault(dia_py(p["timestart"]), {})[q] = float(p["valor"])
        dias = sorted(d for d, v in por.items() if {"main", "inferior", "superior"} <= set(v))
        if len(dias) < 3:
            raise ValueError(f"série {nome} curta")
        ini = por[dias[0]]["main"]
        out["series"][nome] = {
            "dias": dias,
            "main": [round(por[d]["main"], 2) for d in dias],
            "inf": [round(por[d]["inferior"], 2) for d in dias],
            "sup": [round(por[d]["superior"], 2) for d in dias],
            "subida": {"central": r1(por[dias[-1]]["main"] - ini), "min": r1(por[dias[-1]]["inferior"] - ini),
                       "max": r1(por[dias[-1]]["superior"] - ini), "dias": len(dias) - 1,
                       "ate": dias[-1]},
        }
    if "pilcomayo" not in out["series"]:
        raise ValueError("sem Puerto Pilcomayo na corrida")
    return out


def calibrar(base):
    """Confere se a subida de Pilcomayo acompanha a de Asunción (DMH) em janelas de 8 dias."""
    serie = dict(json.loads(EMERG.read_text(encoding="utf-8")).get("serie") or [])
    hoje = dt.datetime.now(PY).date()
    obs = baixar_json(f"{base}/obs/puntual/series/55/observaciones?timestart={hoje - dt.timedelta(days=75)}"
                      f"&timeend={hoje + dt.timedelta(days=1)}")
    pil = {dia_py(o["timestart"]): float(o["valor"]) for o in obs}
    dias = sorted(set(pil) & set(serie))
    erros, dif = [], [pil[d] - serie[d] for d in dias]
    for i, a in enumerate(dias):
        b = (dt.date.fromisoformat(a) + dt.timedelta(days=8)).isoformat()
        if b in pil and b in serie:
            erros.append((pil[b] - pil[a]) - (serie[b] - serie[a]))
    if len(erros) < 15:
        return {"ok": False, "motivo": f"só {len(erros)} janelas comuns", "janelas": len(erros)}
    sd, pior = st.pstdev(erros), max(map(abs, erros))
    return {"ok": sd <= 0.20 and pior <= 0.50, "janelas": len(erros), "dias_comuns": len(dias),
            "erro_medio_m": round(st.mean(erros), 2), "desvio_m": round(sd, 2), "pior_m": round(pior, 2),
            "diferenca_das_reguas_m": [round(min(dif), 2), round(max(dif), 2)], "de": dias[0], "ate": dias[-1]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default=str(SAIDA))
    ap.add_argument("--base", default=BASE)
    a = ap.parse_args()
    saida = Path(a.saida)
    ant = json.loads(saida.read_text(encoding="utf-8")) if saida.exists() else {}
    agora = dt.datetime.now(PY)
    novo = dict(ant)
    novo.update(coletado_em=agora.isoformat(timespec="seconds"),
                aviso="Es un pronóstico. Las alertas oficiales son de Meteorología y de la Secretaría de Emergencia Nacional.",
                fonte="Instituto Nacional del Agua (Argentina), estación Puerto Pilcomayo, frente a Asunción")
    erros = {}
    try:
        p = ler_previsao(a.base)
        novo.update(ok=True, dado_de=novo["coletado_em"], **p,
                    valido_ate=(dt.datetime.fromisoformat(p["corrida"].replace("Z", "+00:00"))
                                + dt.timedelta(days=2)).astimezone(PY).isoformat())
    except Exception as e:
        novo["ok"] = False
        erros["previsao"] = f"{type(e).__name__}: {e}"[:300]
    try:
        novo["calibracao"] = calibrar(a.base)
    except Exception as e:  # sem conferência nova: vale a última, mas marcada
        erros["calibracao"] = f"{type(e).__name__}: {e}"[:300]
        if novo.get("calibracao"):
            novo["calibracao"]["velha"] = True
    novo["erros"] = erros
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(json.dumps(novo, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, saida)
    if saida == SAIDA:  # o arquivo da página junta as fontes novas (juntar_previsoes.py)
        import juntar_previsoes
        juntar_previsoes.juntar()
    s = (novo.get("series") or {}).get("pilcomayo", {}).get("subida")
    print(f"rio previsto: ok={novo.get('ok')} corrida={novo.get('corrida')} subida={s} "
          f"calibracao={(novo.get('calibracao') or {}).get('ok')} erros={erros}")
    return 0 if novo.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
