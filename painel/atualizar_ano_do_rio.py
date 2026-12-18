"""F4 (17/12/2026): o nível do rio em Asunción dia a dia no ano corrente, para a curva «este año × un año normal».

Não baixa nada no ciclo normal: junta a série de 61 dias que o atualizar_emergencia.py já trouxe (assets/emergencia.json)
ao arquivo do ano (assets/emergencia-ano.json). Só quando há buraco (arquivo novo, virada de ano, coletor parado mais de
60 dias) busca as páginas que faltam da série da DMH (vermas_convencional.php, 15 dias por página), no máximo 26.
Uso: py -3.12 atualizar_ano_do_rio.py    (depois do atualizar_emergencia.py, no mesmo ciclo)
"""
import datetime as dt
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
EMERG = AQUI / "assets" / "emergencia.json"
ANO = AQUI / "assets" / "emergencia-ano.json"
URL = "https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php?code=2000086218&page={}"
UA = "ElNacional-PanelEmergencia/1.0 (Synapsis Works)"
MAX_PAGINAS = 26


def baixar_pagina(p):
    req = urllib.request.Request(URL.format(p), headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        s = r.read(2_000_000).decode("utf-8", "replace")
    m = re.search(r"var php_vars = (\{.*?\});", s, re.S)
    if not m:
        raise ValueError(f"página {p} sem php_vars")
    j = json.loads(m.group(1))
    out = {}
    for c, v in zip(j["categories"], j["data"]):
        md = re.fullmatch(r"(\d\d)-(\d\d)-(\d{4})", c)
        if md and v is not None and -5 < float(v) < 15:  # data e altura plausíveis (dado de fora nunca entra cru)
            d, mm, a = md.groups()
            out[f"{a}-{mm}-{d}"] = float(v)
    return out


def main():
    hoje = dt.date.today()
    ano = str(hoje.year)
    atual = json.loads(ANO.read_text(encoding="utf-8")) if ANO.exists() else {}
    pts = {d: v for d, v in atual.get("pts", []) if d.startswith(ano)}
    serie = json.loads(EMERG.read_text(encoding="utf-8")).get("serie") or []
    for d, v in serie:
        if d.startswith(ano):
            pts[d] = v
    ini_serie = min((d for d, _ in serie), default=hoje.isoformat())
    # buraco: falta 1º de janeiro, ou falta algum dia entre o último guardado e o começo da série de 61 dias
    falta = f"{ano}-01-01" not in pts or any(
        (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days > 3 for a, b in zip(sorted(pts), sorted(pts)[1:]))
    if falta and hoje.timetuple().tm_yday > 1:
        for p in range(1, MAX_PAGINAS + 1):
            try:
                novos = baixar_pagina(p)
            except Exception as ex:  # a série do ano é extra: falha não derruba o ciclo
                print(f"página {p}: {ex}", file=sys.stderr)
                break
            for d, v in novos.items():
                if d.startswith(ano):
                    pts.setdefault(d, v)
            if not novos or min(novos) <= f"{ano}-01-01":
                break
            time.sleep(1)
    res = {"fonte": "DMH-DINAC, nivel diario del puerto de Asunción (vermas_convencional, código 2000086218)",
           "ano": int(ano), "atualizado_em": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
           "pts": [[d, pts[d]] for d in sorted(pts)]}
    ANO.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(pts)} dias de {ano} (serie a partir de {ini_serie})")


if __name__ == "__main__":
    main()
