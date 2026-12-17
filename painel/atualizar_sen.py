"""Famílias assistidas pela SEN, para o painel de emergência (El Nacional v6, I-014, fonte F1, 16/12/2026).

Grava assets/emergencia-sen.json. Fonte: Secretaría de Emergencia Nacional, página "Familias asistidas por el fenómeno
ENOS" (https://sen.gov.py/familias-asistidas-enos/), que traz os números num <script>:
  var D   = famílias assistidas por departamento, por inundação, tormenta severa E seca (o geral; sem Caazapá);
  var CR  = só a crecida do rio Paraguai, e só para Asunción, Central e Presidente Hayes;
  var TOT = total do geral.
O período vem do título "Familias asistidas por departamento · del 03/11 al 16/12/2026".

Os dois números são diferentes e nunca se somam nem se trocam: o mapa da cheia usa CR; o geral aparece com o rótulo
"por inundación, tormenta y sequía". "Asistidas" (SEN) também não é "desplazadas" (Municipalidad).

O site da SEN cai (caiu na pesquisa de 16/12 e de novo às 21h50 do mesmo dia). Sem resposta, fica o último dado bom,
com "dado_de" e "ok": false. Para começar sem esperar o site, --semente lê a cópia salva em 16/12 (amostras/sen).

Uso: py -3.12 prototipos/el-nacional/v6/atualizar_sen.py [--semente ARQUIVO.html] [--saida X] [--url URL]
"""
import argparse
import datetime as dt
import html as h
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
SAIDA = AQUI / "assets" / "emergencia-sen.json"
URL = "https://sen.gov.py/familias-asistidas-enos/"
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
PY = dt.timezone(dt.timedelta(hours=-3))
LIMITE = 3_000_000
# nomes da SEN (maiúsculas sem acento) -> nomes do mapa do painel
DEPTOS = {"ASUNCION": "Asunción", "CONCEPCION": "Concepción", "SAN PEDRO": "San Pedro", "CORDILLERA": "Cordillera",
          "GUAIRA": "Guairá", "CAAGUAZU": "Caaguazú", "CAAZAPA": "Caazapá", "ITAPUA": "Itapúa", "MISIONES": "Misiones",
          "PARAGUARI": "Paraguarí", "ALTO PARANA": "Alto Paraná", "CENTRAL": "Central", "ÑEEMBUCU": "Ñeembucú",
          "AMAMBAY": "Amambay", "CANINDEYU": "Canindeyú", "PRESIDENTE HAYES": "Presidente Hayes",
          "BOQUERON": "Boquerón", "ALTO PARAGUAY": "Alto Paraguay"}

if sys.stdout is None or sys.stderr is None:  # pythonw na tarefa agendada
    sys.stdout = sys.stderr = open(AQUI / "coletor.log", "a", encoding="utf-8", buffering=1)


def baixar(url):
    if not url.startswith("https://sen.gov.py/"):
        raise ValueError("só o site da SEN")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
        b = r.read(LIMITE + 1)
    if len(b) > LIMITE:
        raise ValueError("resposta grande demais")
    return b.decode("utf-8", "replace")


def objeto(txt, nome):
    m = re.search(r"var\s+" + nome + r"\s*=\s*(\{[^{}]{0,4000}\})", txt)
    if not m:
        raise ValueError(f"sem var {nome}")
    d = json.loads(m.group(1))
    out = {}
    for k, v in d.items():
        if k not in DEPTOS:
            raise ValueError(f"departamento desconhecido: {k[:30]}")
        if not isinstance(v, int) or not 0 <= v < 1_000_000:
            raise ValueError(f"valor fora do esperado em {k}")
        out[DEPTOS[k]] = v
    return out


def ler(txt):
    geral, cheia = objeto(txt, "D"), objeto(txt, "CR")
    m = re.search(r"var\s+TOT\s*=\s*(\d{1,7})", txt)
    tot = int(m.group(1)) if m else sum(geral.values())
    if tot != sum(geral.values()):
        raise ValueError(f"TOT {tot} difere da soma {sum(geral.values())}")
    p = re.search(r"del\s+(\d{2})/(\d{2})\s+al\s+(\d{2})/(\d{2})/(\d{4})", h.unescape(txt))
    periodo = None
    if p:
        d1, m1, d2, m2, a = p.groups()
        a1 = int(a) - (1 if int(m1) > int(m2) else 0)
        periodo = [f"{a1}-{m1}-{d1}", f"{a}-{m2}-{d2}"]
    return {"cheia": cheia, "geral": geral, "total_geral": tot, "periodo": periodo,
            "sem_dado": sorted(set(DEPTOS.values()) - set(geral) - {"Asunción"} | ({"Asunción"} - set(geral)))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default=str(SAIDA))
    ap.add_argument("--url", default=URL)
    ap.add_argument("--semente", help="HTML salvo da página, para começar sem o site no ar")
    a = ap.parse_args()
    saida = Path(a.saida)
    ant = json.loads(saida.read_text(encoding="utf-8")) if saida.exists() else {}
    agora = dt.datetime.now(PY).isoformat(timespec="seconds")
    novo = dict(ant)
    novo.update(coletado_em=agora, fonte="Secretaría de Emergencia Nacional", url=URL,
                rotulo_cheia="Familias asistidas por la crecida del río",
                rotulo_geral="Familias asistidas por inundación, tormenta y sequía")
    try:
        if a.semente:
            txt = Path(a.semente).read_text(encoding="utf-8")
            dado_de = "2026-12-16T14:54:41-03:00"  # "modified" da página no WordPress da SEN, na cópia de 16/12
        else:
            txt, dado_de = baixar(a.url), agora
        novo.update(ler(txt), ok=True, dado_de=dado_de, erro=None)
    except Exception as e:
        novo.update(ok=False, erro=f"{type(e).__name__}: {e}"[:300])  # fica o último dado bom
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(json.dumps(novo, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, saida)
    if saida == SAIDA:  # o arquivo da página junta as fontes novas (juntar_previsoes.py)
        import juntar_previsoes
        juntar_previsoes.juntar()
    print(f"sen: ok={novo['ok']} dado_de={novo.get('dado_de')} cheia={novo.get('cheia')} erro={novo.get('erro')}")
    return 0 if novo["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
