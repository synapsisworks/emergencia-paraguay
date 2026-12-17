"""Junta as fontes novas do painel de emergência num arquivo só para a página: assets/emergencia-previsoes.json.

Entradas (cada uma com o seu coletor e o seu último dado bom):
  emergencia-chuva-prevista.json  atualizar_chuva_prevista.py (ECMWF + GFS), escolha L1/M1/D1 do Davy, 17/12/2026
  emergencia-rio-previsto.json    atualizar_rio_previsto.py (INA), formato P1 e lugar R1
  emergencia-sen.json             atualizar_sen.py (Secretaría de Emergencia Nacional), escolha S1
  emergencia-populacao.json       montar_populacao_ine.py (INE, Censo 2022)

Um arquivo só e pequeno, servido igual a todos (o custo não cresce com a audiência). Cada coletor chama juntar() no
fim; rodar este arquivo sozinho também funciona.
"""
import json
import os
from pathlib import Path

AQUI = Path(__file__).resolve().parent
A = AQUI / "assets"
SAIDA = A / "emergencia-previsoes.json"


def ler(nome):
    p = A / nome
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None
    except ValueError:
        return None


def juntar():
    c, r, s, p = (ler("emergencia-chuva-prevista.json"), ler("emergencia-rio-previsto.json"),
                  ler("emergencia-sen.json"), ler("emergencia-populacao.json"))
    out = {}
    if c and c.get("combinado"):
        pr = c["principal"]
        out["chuva"] = {"ok": c.get("ok"), "dado_de": c.get("dado_de"), "valido_ate": c.get("valido_ate"),
                        "aviso": c.get("aviso"), "rodadas": {x["modelo"]: x["rodada"] for x in (pr, c.get("segunda")) if x},
                        "fonte": " y ".join(f for f in (c.get("fonte"), c.get("fonte_segunda")) if f),
                        "dias": c["combinado"]["dias"], "deptos": c["combinado"]["deptos"]}
    if r and r.get("series"):
        pil = r["series"]["pilcomayo"]
        out["rio"] = {"ok": r.get("ok"), "dado_de": r.get("dado_de"), "valido_ate": r.get("valido_ate"),
                      "corrida": r.get("corrida"), "aviso": r.get("aviso"), "fonte": r.get("fonte"),
                      "subida": pil["subida"], "calibrado": bool((r.get("calibracao") or {}).get("ok")),
                      "calibracao": r.get("calibracao")}
    if s and s.get("cheia"):
        out["sen"] = {k: s.get(k) for k in ("ok", "dado_de", "cheia", "geral", "total_geral", "periodo", "sem_dado",
                                            "fonte", "rotulo_cheia", "rotulo_geral")}
    if p:
        out["populacao"] = {"fonte": p["fonte"], "departamentos": p["departamentos"], "barrios": p["barrios_asuncion"]}
    tmp = SAIDA.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, SAIDA)
    return out


if __name__ == "__main__":
    o = juntar()
    print("previsoes:", ", ".join(o), f"({SAIDA.stat().st_size} bytes)")
