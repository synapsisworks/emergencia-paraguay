"""Dados da subida histórica do rio em Asunción para o painel simples: assets/emergencia-simple-rio.json.
Junta o histórico diário da DMH (1904 a 17/12/2026) com a série de 60 dias da coleta. Lacuna fica lacuna, nunca vira zero."""
import datetime as dt
import json
from pathlib import Path

A = Path(__file__).resolve().parent / "assets"
CHEIAS = {1905: (1905, 1905), 1983: (1983, 1983), 1992: (1992, 1992), 2015: (2015, 2016)}  # ano: janela onde está o pico
COTA = 5.5  # a partir daqui a DMH chama de nível crítico: é o dia zero da comparação
DIAS = 60
NOME = "emergencia-simple-rio.json"


def inicio_da_cheia(S, d):
    """Volta até o primeiro dia seguido em 5,50 m ou mais. Até 3 dias sem leitura não partem a cheia em duas."""
    while True:
        a = next((d - dt.timedelta(k) for k in range(1, 5) if d - dt.timedelta(k) in S), None)
        if a is None or S[a] < COTA:
            return d
        d = a


def montar(D, previo=None):
    """previo: o emergencia-simple-rio.json da rodada anterior. A coleta só traz 60 dias, e o histórico parou em 17/12/2026:
    os dias da cheia que saem dessa janela continuam vindo do que já foi publicado."""
    H = json.loads((A / "emergencia-historico.json").read_text(encoding="utf-8"))
    b = dt.date.fromisoformat(H["inicio"])
    S = {b + dt.timedelta(i): v / 100 for i, v in enumerate(H["cm"]) if v is not None}
    for serie in ((previo or {}).get("crecida", {}).get("serie", []), D["serie"]):
        S.update({dt.date.fromisoformat(d): v for d, v in serie if v is not None})
    r = D["rio"]
    S[dt.date.fromisoformat(r["data"])] = r["nivel"]
    if r.get("recorde"):
        S.setdefault(dt.date.fromisoformat(r["recorde"]["data"]), r["recorde"]["nivel"])
    hoje = max(S)

    def corrida(ini, fim):
        """Do dia em que passou 5,50 m, na subida que levou ao pico, até 60 dias depois."""
        jan = [d for d in S if ini <= d.year <= fim]
        pico = max(jan, key=lambda d: (S[d], -d.toordinal()))
        d = pico
        d = inicio_da_cheia(S, d)
        return {"de": d.isoformat(), "v": [S.get(d + dt.timedelta(i)) for i in range(min(DIAS, (hoje - d).days) + 1)], "pico": [S[pico], pico.isoformat()]}

    return {"dado_de": hoje.isoformat(), "crecida": crecida(S, hoje),
            "cheias": {a: corrida(*j) for a, j in {**CHEIAS, 2026: (2026, 2027)}.items()}}


def crecida(S, hoje):
    """A cheia atual, pelo rio e não pelo ano civil: do mínimo antes de passar 5,50 m até hoje. O récord anterior é o maior
    nível antes dela, então a frase continua certa quando o rio baixa e quando vira o ano."""
    alto = max((d for d in S if S[d] >= COTA), default=hoje)
    ini = inicio_da_cheia(S, alto)
    m = d = ini  # volta até o ponto em que esta subida começou; 30 cm acima do mínimo já é outra oscilação
    while (d := d - dt.timedelta(1)) > ini - dt.timedelta(240):
        if d not in S:
            continue
        if S[d] > S[m] + .3:
            break
        if S[d] < S[m]:
            m = d
    dentro = [d for d in S if d >= ini]
    pico = max(dentro, key=lambda d: (S[d], -d.toordinal()))
    ant = max((d for d in S if d < ini), key=lambda d: (S[d], -d.toordinal()))
    de = m - dt.timedelta(20)
    return {"serie": [[(de + dt.timedelta(i)).isoformat(), S.get(de + dt.timedelta(i))] for i in range((hoje - de).days + 1)],
            "min": [m.isoformat(), S[m]], "pico": [pico.isoformat(), S[pico]], "anterior": [ant.isoformat(), S[ant]], "cota": COTA}


def gravar(D, pasta=A):
    """Se algo falhar, vale o arquivo anterior: o gráfico do rio nunca derruba a lista nem o alerta."""
    ant, sai = A / NOME, Path(pasta) / NOME
    previo = None
    try:
        previo = json.loads(ant.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    try:
        P = montar(D, previo)
    except Exception as ex:  # noqa: BLE001
        print(f"rio histórico: fica o anterior ({type(ex).__name__}: {ex})")
        P = previo
    if P:
        sai.write_text(json.dumps(P, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return P


if __name__ == "__main__":
    P = gravar(json.loads((A / "emergencia.json").read_text(encoding="utf-8")))
    print({k: v for k, v in P["crecida"].items() if k != "serie"}, len(P["crecida"]["serie"]), "dias")
