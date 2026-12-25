"""Coletor do painel de emergência das chuvas (El Nacional v6, piloto I-014, 15/12/2026).

Baixa da DMH-DINAC o que o painel mostra e grava assets/emergencia.json, um arquivo só, servido igual a todos os
leitores (cache): o custo não cresce com a audiência. Estudo dos endereços: _opcoes/estudo-dmh/RELATORIO.md.

Fontes, nesta ordem (13 requisições por rodada, com pausa de 1,5 s, User-Agent genérico):
  1. nivel-rio/indexconvencional.php ... altura do dia em Asunción, variação, recorde (tabela HTML)
  2. vermas_convencional.php?page=1..5 . série diária dos últimos 60+ dias (JSON dentro do HTML)
  3. ysyry api/get_ubicaciones/1..4 .... faixa do normal do dia (P10 e P90) de Asunción, Alberdi, Bahía Negra e Concepción
  4. admin-ajax.php?action=dmh_avisos .. aviso meteorológico vigente (o mais rápido)
  5. CAP da DMH (S3, fora do servidor da DMH) ... segunda fonte do aviso, com validade ("expires")
  6. Municipalidad de Asunción, /api/nivel ...... segunda fonte da altura (outro servidor, outro órgão; 15/12/2026)
  7. Municipalidad de Asunción, /api/refugios ... famílias nos refúgios por dia (soma da planilha do COE; os contatos
     pessoais da planilha nunca são lidos para o arquivo)

Redundância (regra do Davy, 21/11/2026):
  - cada fonte que falha mantém o último dado bom do arquivo anterior, marcado com "dado_de" (data e hora da coleta
    boa) e "ok": false; a página mostra "dato del 15/12/2026, 14:05" em vez do número parecer novo;
  - sem a tabela do dia, a altura sai do último ponto da série (fonte 2); sem as duas, da Municipalidad (fonte 6);
    sem as três, fica a última leitura boa. Com DMH e Municipalidad no ar, as duas se conferem: diferença acima de
    5 cm no mesmo dia vai para "divergencia" e a página mostra a da DMH com o aviso;
  - sem o aviso do site, o aviso vem do CAP; o aviso tem validade ("vigente_hasta") e a faixa some sozinha quando
    vence, mesmo que o coletor pare: nada de alerta velho no ar;
  - o arquivo é gravado de forma atômica (nunca fica pela metade) e conta as falhas seguidas; a partir de 2, avisa
    (no ar, o aviso vai ao celular pelo ntfy, como a checagem diária).

Uso: py -3.12 prototipos/el-nacional/v6/atualizar_emergencia.py [--base-dmh URL] [--base-asu URL] [--saida arquivo.json]
     --base-dmh e --base-asu servem para provar o plano B (ex.: http://127.0.0.1:9, que recusa a conexão).
Agendado neste PC (15/12/2026): tarefa do Windows "El Nacional - painel de emergencia", a cada 30 min
(agendar_coletor_emergencia.ps1). Cada execução deixa uma linha em logs/atualizar_emergencia.log (fora do git).
No ar: a cada 15 min (o aviso muda a qualquer hora; a altura, uma vez por dia, de manhã).
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request
try:  # XML de fora (CAP): defusedxml barra entidade externa e "billion laughs"
    import defusedxml.ElementTree as ET
except ImportError:  # expat >= 2.4.1 já barra as duas; o stdlib fica de reserva
    import xml.etree.ElementTree as ET
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

# Tarefa agendada roda com pythonw, que não tem console: sys.stdout e sys.stderr são None, e o primeiro print() dentro
# do gerador da tarjeta e da página quebrava calado. A tarjeta ficou presa em 7,10 m de 15/12 enquanto o rio já estava
# em 7,30 (achado em 16/12/2026). Sem console, tudo vai para coletor.log (fora do git, *.log), cortado em 1 MB.
if sys.stdout is None or sys.stderr is None:
    _log = AQUI / "coletor.log"
    if _log.exists() and _log.stat().st_size > 1_000_000:
        _log.write_text("", encoding="utf-8")
    sys.stdout = sys.stderr = open(_log, "a", encoding="utf-8", buffering=1)
    print(f"--- {time.strftime('%Y-%m-%d %H:%M:%S')}")
SAIDA = AQUI / "assets" / "emergencia.json"
PY = dt.timezone(dt.timedelta(hours=-3))  # Paraguai: UTC-3 o ano todo desde 2024
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
PAUSA = 1.5
COD_ASU = "2000086218"
CAP_RSS = "https://cap-sources.s3.amazonaws.com/py-dmh-es/rss.xml"
LOG = AQUI / "logs" / "atualizar_emergencia.log"
# Cotas (15/12/2026). 4,50 e 5,50 m: oficiais, publicadas pela Municipalidad de Asunción no Portal Municipal de
# Emergencia (monitor do rio: "Alerta Amarilla (≥ 4,50 m)" e "Alerta Roja / Crítico (≥ 5,50 m)", consultado em
# 15/12/2026). 8 m: só na imprensa citando a SEN (Última Hora). A DMH e a SEN não publicam tabela de cotas por estação:
# procurado no site e nas APIs da DMH (tabela convencional, Ysyry, avisos, CAP), em sen.gov.py (bloqueia robô) e na
# imprensa; ver _opcoes/estudo-dmh/RELATORIO.md §1.5 e docs/el-nacional/cotas-do-rio.md.
COTAS = [
    {"v": 8.0, "cor": "roja", "rot": "Evacuación total de las zonas bajas", "acao": "Salí ahora", "oficial": False},
    {"v": 5.5, "cor": "naranja", "rot": "Cota crítica (alerta roja municipal)", "acao": "Prepárate para salir", "oficial": True},
    {"v": 4.5, "cor": "amarilla", "rot": "Alerta amarilla", "acao": "Informate", "oficial": True},
]
FONTE_COTAS = ("4,50 y 5,50 m: Municipalidad de Asunción, Portal Municipal de Emergencia (emergencia.asuncion.gov.py), "
               "consultado el 15/12/2026. 8 m: SEN, según la prensa (Última Hora); la DMH y la SEN no publican una tabla oficial de cotas")
URL_COTAS = "https://emergencia.asuncion.gov.py/"


def agora():
    return dt.datetime.now(PY).replace(microsecond=0)


INICIO = time.monotonic()
ORCAMENTO_S = 240  # a rodada inteira não passa disso: servidor lento vira falha da fonte (plano B), não coletor travado


MAX_BYTES = 5_000_000
CAP_PREFIXO = "https://cap-sources.s3.amazonaws.com/py-dmh-es/"


def baixar(url, n=[0], orcamento=True, folga=0):
    """orcamento=False para o CAP: está em outro servidor (S3) e é justamente o plano B quando a DMH fica lenta."""
    if orcamento and time.monotonic() - INICIO > ORCAMENTO_S + folga:
        raise TimeoutError(f"orçamento de {ORCAMENTO_S} s da rodada esgotado")
    if n[0]:
        time.sleep(PAUSA)
    n[0] += 1
    if not url.startswith(("https://", "http://www.meteorologia.gov.py/", "http://meteorologia.gov.py/")):
        raise ValueError(f"endereço recusado: {url[:80]}")  # nunca file://, ftp:// ou outro esquema (segurança, 15/12/2026)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "es"})
    with urllib.request.urlopen(req, timeout=25) as r:
        corpo = r.read(MAX_BYTES + 1)
    if len(corpo) > MAX_BYTES:
        raise ValueError(f"resposta acima de {MAX_BYTES} bytes: {url[:80]}")
    return corpo.decode("utf-8", "replace")


def num(t):
    return float(t.replace(",", ".").strip())


def _linha(nome, corpo):
    cel = [re.sub(r"<[^>]+>", " ", c) for c in re.findall(r"<td[^>]*>(.*?)</td>", corpo, re.S)]
    cel = [" ".join(html.unescape(c).split()) for c in cel]
    md = re.fullmatch(r"(\d\d)-(\d\d)-(\d{4})", cel[0])
    if not md:  # data fora do formato: a linha não entra (segurança, 15/12/2026)
        raise ValueError(f"data inválida na tabela do rio: {cel[0][:30]}")
    d, mth, a = md.groups()
    sobe = "arrow-down" not in corpo
    mv = re.search(r"(\d+)\s*cm", cel[2])
    var = int(mv.group(1)) if mv else 0
    mx = re.match(r"([-\d.]+)m\s*-->\s*(\d\d)-(\d\d)-(\d{4})", cel[4])
    mn = re.match(r"([-\d.]+)m\s*-->\s*(\d\d)-(\d\d)-(\d{4})", cel[3])
    return {"nome": nome, "nivel": num(cel[1].replace("m", "")), "data": f"{a}-{mth}-{d}", "variacao_cm": var if sobe else -var,
            "recorde": {"nivel": num(mx.group(1)), "data": f"{mx.group(4)}-{mx.group(3)}-{mx.group(2)}"} if mx else None,
            "minimo": {"nivel": num(mn.group(1)), "data": f"{mn.group(4)}-{mn.group(3)}-{mn.group(2)}"} if mn else None}


def ler_tabela(base):
    """Tabela das estações convencionais: Asunción e os outros portos (rio Paraguai, Paraná e afluentes)."""
    s = baixar(f"{base}/nivel-rio/indexconvencional.php")
    portos = []
    for sec in re.split(r"<h3>", s)[1:]:
        rio = " ".join(re.sub(r"<[^>]+>", " ", sec.split("</h3>", 1)[0]).split()).title().replace("Rio ", "Río ").replace("Parana", "Paraná")
        for nome, corpo in re.findall(r"<tr><td><span>([^<]+)</span></td>(.*?)</tr>", sec, re.S):
            try:
                x = _linha(" ".join(html.unescape(nome).split()), corpo)
            except (ValueError, IndexError, AttributeError):
                continue  # linha sem leitura: fica de fora, não derruba as outras
            x["rio"] = rio
            portos.append(x)
    asu = next((x for x in portos if x["nome"].startswith("Asunci")), None)
    if not asu:
        raise ValueError("linha de Asunción não encontrada (a página mudou?)")
    return asu, portos


def ler_serie(base, paginas=5):
    pts = {}
    for p in range(1, paginas + 1):
        s = baixar(f"{base}/nivel-rio/vermas_convencional.php?code={COD_ASU}&page={p}")
        m = re.search(r"var php_vars = (\{.*?\});", s, re.S)
        if not m:
            raise ValueError(f"série: php_vars ausente na página {p}")
        j = json.loads(m.group(1))
        for c, v in zip(j["categories"], j["data"]):
            if v is not None:
                d, mth, a = c.split("-")
                pts[f"{a}-{mth}-{d}"] = float(v)
    if len(pts) < 30:
        raise ValueError(f"série curta demais ({len(pts)} dias)")
    return [[k, pts[k]] for k in sorted(pts)][-61:]


YSYRY = {1: "Asunción", 2: "Alberdi", 3: "Bahía Negra", 4: "Concepción"}


def ler_normais(base_ysyry):
    """Climatologia do dia (P10, média, P90) das 4 estações do projeto Ysyry; o nível delas atrasa 1 dia e não é usado."""
    out = {}
    for i, nome in YSYRY.items():
        j = json.loads(baixar(f"{base_ysyry}/api/get_ubicaciones/{i}"))
        out[nome] = {"p10": j["percentil10_diario"], "p90": j["percentil90_diario"], "media": j["promedio_diario"],
                     "dia": f'{int(j["dia"]):02d}/{int(j["mes"]):02d}'}
    return out


def limpar(t, rotulo):
    t = " ".join((t or "").split())
    return re.sub(rf"^{rotulo}\s*:?\s*", "", t, flags=re.I).rstrip(". ").strip()


def ler_aviso(base):
    j = json.loads(baixar(f"{base}/wp-admin/admin-ajax.php?action=dmh_avisos"))
    d = j.get("data") or {}
    if not j.get("success") or not d.get("numero_aviso"):
        return None  # sem aviso vigente
    quando = dt.datetime.fromisoformat(f'{d["fecha"]}T{d["hora_local"]}:00').replace(tzinfo=PY)
    return {"via": "aviso del sitio de la DMH", "numero": (re.search(r"\d+/\d{4}", d["numero_aviso"]) or re.search(r".+", d["numero_aviso"])).group(0),
            "titulo": limpar(d.get("fenomenos_esperados"), "Fen[oó]meno esperado"), "detalhe": limpar(d.get("descripcion"), ""),
            "zona": limpar(d.get("zona_cobertura"), "Zona de cobertura"), "departamentos": limpar(d.get("departamentos_afectados"), "Departamentos afectados"),
            "emitido": quando.isoformat(), "vigente_hasta": (quando + dt.timedelta(hours=24)).isoformat(),
            "validade_regra": "24 h desde la emisión; la DMH no indica fin", "mapa": d.get("link")}


def data_iso_ou_vazio(v):
    """Data ou data-hora ISO válida, ou vazio: dado de fora nunca entra no HTML sem passar por aqui (15/12/2026)."""
    v = (v or "").strip()
    try:
        (dt.datetime.fromisoformat(v) if "T" in v else dt.date.fromisoformat(v))
        return v
    except ValueError:
        return ""


def ler_cap():
    rss = ET.fromstring(baixar(CAP_RSS, orcamento=False))
    itens = rss.findall("./channel/item")
    if not itens:
        return None
    link = (itens[0].findtext("link") or "").strip()
    if not link.startswith(CAP_PREFIXO):  # o link vem de fora: só se segue se for do próprio feed da DMH (segurança, 15/12/2026)
        raise ValueError(f"link do CAP fora do feed da DMH: {link[:80]}")
    x = ET.fromstring(baixar(link, orcamento=False))
    ns = {"c": "urn:oasis:names:tc:emergency:cap:1.2"}
    info = x.find("c:info", ns)
    g = lambda k: (info.findtext(f"c:{k}", default="", namespaces=ns) or "").strip()
    sev = {"Extreme": "Extrema", "Severe": "Severa", "Moderate": "Moderada", "Minor": "Menor"}.get(g("severity"), g("severity"))
    if not data_iso_ou_vazio(g("expires")):
        return None
    return {"via": "alerta CAP de la DMH", "numero": "", "titulo": g("headline") or g("event"), "evento": g("event"),
            "detalhe": " ".join(g("description").replace("•", " ").split()), "severidade": sev,
            "zona": "", "departamentos": "", "emitido": data_iso_ou_vazio(x.findtext("c:sent", namespaces=ns)),
            "vigente_hasta": g("expires"), "validade_regra": "Fin indicado por la DMH en la alerta CAP", "link": link,
            "areas": areas_cap(info, ns)}


def areas_cap(info, ns):
    """Área do alerta para o mapa (15/12/2026): cada <polygon> do CAP vem como "lat,lon lat,lon ...". Vira GeoJSON
    [lon, lat], só com números dentro do Paraguai e arredores; polígono estranho é descartado, não quebra a coleta."""
    feats = []
    for a in info.findall("c:area", ns):
        nome = (a.findtext("c:areaDesc", default="", namespaces=ns) or "").strip()[:80]
        for pol in a.findall("c:polygon", ns):
            pts = []
            for par in (pol.text or "").split():
                try:
                    la, lo = (float(v) for v in par.split(","))
                except ValueError:
                    pts = []
                    break
                if not (-32 < la < -17 and -66 < lo < -50):
                    pts = []
                    break
                pts.append([round(lo, 4), round(la, 4)])
            if len(pts) >= 4:
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                feats.append({"type": "Feature", "properties": {"area": nome}, "geometry": {"type": "Polygon", "coordinates": [pts]}})
    return {"type": "FeatureCollection", "features": feats}


def ler_nivel_asu(base):
    """Altura do rio pela Municipalidad (outro servidor e outro órgão que a DMH): {"fecha":"15-12-2026","nivel":7.1,...}."""
    j = json.loads(baixar(f"{base}/api/nivel"))
    md = re.fullmatch(r"(\d\d)-(\d\d)-(\d{4})", str(j.get("fecha", "")))
    v = float(j["nivel"])
    if not md or not -2 < v < 12:
        raise ValueError(f"leitura municipal fora do formato: {str(j)[:80]}")
    d, mth, a = md.groups()
    serie = []
    for x in j.get("serie") or []:
        m2 = re.fullmatch(r"(\d\d)-(\d\d)-(\d{4})", str(x.get("fecha", "")))
        if m2 and isinstance(x.get("nivel"), (int, float)):
            serie.append([f"{m2.group(3)}-{m2.group(2)}-{m2.group(1)}", float(x["nivel"])])
    return {"nivel": v, "data": f"{a}-{mth}-{d}", "serie": serie}


def data_da_coluna(c, hoje):
    """«22/12» vira 2026-12-22. A planilha não traz o ano: um dia mais de um mês à frente é do ano passado."""
    if not re.fullmatch(r"\d\d/\d\d", c):
        return None
    try:
        d = dt.date(hoje.year, int(c[3:5]), int(c[0:2]))
    except ValueError:
        return None
    return (d.replace(year=hoje.year - 1) if d > hoje + dt.timedelta(days=31) else d).isoformat()


FAMILIAS_TETO = 5000  # num refúgio só; o maior conteo até 25/12/2026 foi 1.375. Acima disso é erro de digitação


def dias_divergentes(cols, totais, soma, essenciais, absurdos=()):
    """A planilha traz o total de cada dia na linha acima do cabeçalho. O dia em que a nossa soma não bate sai da conta;
    a planilha inteira só é recusada se o dia divergente é essencial (o mais recente ou o último completo).
    Em 17/12/2026, um total errado de 11/12 (3025, soma 3033) parou a coleta por 8 dias."""
    fora = []
    for i, c in cols:
        if c in absurdos:
            if c in essenciais:
                raise ValueError(f"{c}: refúgio com mais de {FAMILIAS_TETO} famílias")
            fora.append(c)
        elif i < len(totais) and totais[i].strip().isdigit() and int(totais[i]) != soma[c]:
            if c in essenciais:
                raise ValueError(f"soma de {c} ({soma[c]}) não bate com o total da planilha ({totais[i]})")
            fora.append(c)
    return fora


def ler_ocupacao_refugios(base):
    """Famílias nos refúgios de Asunción, por dia, somadas da planilha do COE (/api/refugios, CSV).
    Desde 17/12/2026 (P7) sai também cada refúgio, com o último conteo e o contato que o portal municipal publica."""
    import csv
    import io
    linhas = list(csv.reader(io.StringIO(baixar(f"{base}/api/refugios"))))
    cab_i = next(i for i, l in enumerate(linhas[:15]) if l and l[0].strip().upper() == "ID")
    cab = linhas[cab_i]
    cols = [(i, c.strip()) for i, c in enumerate(cab) if data_da_coluna(c.strip(), agora().date())]  # «31/02» não entra
    i_cap = next(i for i, c in enumerate(cab) if c.strip().lower().startswith("cantidad de familias"))
    if not cols:
        raise ValueError("planilha de refúgios sem colunas de dia")
    hoje = agora().date()
    iso = {c: data_da_coluna(c, hoje) for _, c in cols}
    soma, conta, n_ref, cap, absurdos = {c: 0 for _, c in cols}, {c: 0 for _, c in cols}, 0, 0, set()
    for l in linhas[cab_i + 1:]:
        if len(l) <= i_cap or not l[2].strip():  # linha de refúgio = tem nome (há refúgios ainda sem ID "REF-")
            continue
        n_ref += 1
        cap += int(l[i_cap]) if l[i_cap].strip().isdigit() else 0
        for i, c in cols:
            if i < len(l) and l[i].strip().isdigit():
                soma[c] += int(l[i])
                conta[c] += 1
                absurdos |= {c} if int(l[i]) > FAMILIAS_TETO else set()
    # coluna sem nenhum refúgio contado é dia que ainda não foi preenchido (23/12/2026 veio vazio, com total 0)
    cheias = [(i, c) for i, c in cols if conta[c]]
    if not cheias:
        raise ValueError("planilha de refúgios sem nenhum conteo")
    # o dia em curso chega aos poucos (22/12/2026: 108 refúgios, contra 152 na véspera): está completo o último dia com
    # ao menos 90% dos refúgios do dia mais contado até ali
    completo = next(c for k, (_, c) in reversed(list(enumerate(cheias))) if conta[c] >= 0.9 * max(conta[x] for _, x in cheias[:k + 1]))
    fora = dias_divergentes(cheias, linhas[cab_i - 1] if cab_i else [], soma, {cheias[-1][1], completo}, absurdos)
    serie = [[iso[c], soma[c]] for _, c in cheias if c not in fora]
    ult = [iso[completo], soma[completo]]
    parcial = serie[-1] if serie[-1][0] > ult[0] else None
    por, atual = refugios_um_a_um(linhas, cab_i, cols, iso, fora)
    por_coords(por, base)
    return {"data": ult[0], "familias": ult[1], "serie": serie, "parcial": parcial, "refugios": n_ref, "capacidade": cap,
            "atual": atual, "por_refugio": por, "dias_descartados": [iso[c] for c in fora],
            "fonte": "Municipalidad de Asunción, planilla de refugios del COE (SAT-Asunción), actualizada a mano"}


# Contato publicado pela Municipalidad na lista de refúgios (P7, Davy, 17/12/2026: "mostrar o que a própria
# Municipalidad publica"). Só as colunas CONTACTO MUN ASU e CONTACTO SEN, que o portal mostra a qualquer visitante, e
# delas só os pares nome + telefone; nome sem telefone e qualquer outra coluna da planilha não entram.
RE_CONTATO = re.compile(r"([A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .]*?)\s*:?\s*\(?(0\d{2,3})\)?[\s.-]*(\d{3})[\s.-]*(\d{3,4})(?!\d)")


def ler_contatos(txt, rot):
    out = []
    for m in RE_CONTATO.finditer(txt or ""):
        nome = re.sub(r"\s+", " ", m.group(1)).strip(" .-")
        nome = re.sub(r"^(Mun|SEN)\.?\s+", "", nome)
        tel = m.group(2) + m.group(3) + m.group(4)
        if len(tel) != 10 or not nome or any(c["tel"] == tel for c in out):
            continue
        out.append({"rot": rot, "nome": nome, "tel": tel})
    return out


COORDS_CACHE = AQUI / "assets" / "emergencia-refugios-coords.json"


def ler_coords_portal(base):
    """Coordenadas que o portal municipal publica no código da página (COORDS_FALLBACK, 75 refúgios em 17/12/2026),
    por nome do refúgio. Guardadas em cache: se a página cair, vale a última lida."""
    try:
        t = baixar(base + "/")
        i = t.index("{", t.index("COORDS_FALLBACK"))
        d = 0
        for j in range(i, len(t)):
            d += {"{": 1, "}": -1}.get(t[j], 0)
            if d == 0:
                break
        C = {str(k): [float(v[0]), float(v[1])] for k, v in json.loads(t[i:j + 1]).items()
             if isinstance(v, list) and len(v) == 2}
        if len(C) >= 20:
            COORDS_CACHE.write_text(json.dumps({"lido_em": agora().isoformat(), "fonte": base, "coords": C}, ensure_ascii=False, indent=0), encoding="utf-8")
            return C
    except Exception as ex:
        print(f"aviso: coordenadas do portal municipal não lidas ({ex}); uso o cache", file=sys.stderr)
    return json.loads(COORDS_CACHE.read_text(encoding="utf-8"))["coords"] if COORDS_CACHE.exists() else {}


def _n(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _dentro_de_asuncion():
    """Área de Asunción: o contorno dos centros dos 68 barrios, com folga de 2 km (beira do rio e divisa com Lambaré).
    Ponto fora dela não é de refúgio de Asunción: vira «sin ubicación», nunca é chutado."""
    from shapely.geometry import MultiPoint
    B = json.loads((AQUI / "assets" / "emergencia-barrios-asu.json").read_text(encoding="utf-8"))["barrios"]
    return MultiPoint([tuple(b["centro"]) for b in B if b.get("centro")]).convex_hull.buffer(0.018)


def por_coords(por, base):
    """Cada refúgio ganha lat/lon: primeiro a coordenada já verificada do nosso arquivo (por ID), depois a do portal
    municipal pelo nome (igual, ou o nome do portal como começo do nome da planilha, com 10 letras ou mais)."""
    from shapely.geometry import Point
    area = _dentro_de_asuncion()
    est = json.loads((AQUI / "assets" / "emergencia-refugios.json").read_text(encoding="utf-8"))["refugios"]
    por_id = {r["id"]: r for r in est if r.get("id") and r.get("lat")}
    C = {_n(k): v for k, v in ler_coords_portal(base).items()}
    for x in por:
        lat = lon = None
        fonte = ""
        if x["id"] in por_id:
            lat, lon, fonte = por_id[x["id"]]["lat"], por_id[x["id"]]["lon"], "matriz"
        else:
            nx = _n(x["nome"])
            v = C.get(nx) or next((c for k, c in C.items() if len(k) >= 10 and (nx.startswith(k) or k.startswith(nx) and len(nx) >= 10)), None)
            if v:
                lat, lon, fonte = v[0], v[1], "portal"
        if lat is not None and not area.contains(Point(lon, lat)):
            x["fora"] = [lat, lon]
            lat = lon = None
            fonte = ""
        x.update(lat=lat, lon=lon, coord=fonte)


def refugios_um_a_um(linhas, cab_i, cols, iso, fora=()):
    """Cada refúgio com o último conteo do dia (a coluna do dia mais recente que tem número) e a data dele. A coluna
    «Cantidad de Familias» é a capacidade prevista (a planilha diz «Capacidad prevista (no ocupación)»): não vira
    ocupação. O portal municipal usa a capacidade quando o refúgio não tem conteo; a soma dele sai à parte, para a nota.
    Conteo de dia descartado (fora) não entra no nosso número, mas entra na soma do portal, que não descarta dia."""
    cab = [c.strip().lower() for c in linhas[cab_i]]
    i_mun = next((i for i, c in enumerate(cab) if c.startswith("contacto mun")), None)
    i_sen = next((i for i, c in enumerate(cab) if c == "contacto sen"), None)
    i_cap = next(i for i, c in enumerate(cab) if c.startswith("cantidad de familias"))
    i_zona = next((i for i, c in enumerate(cab) if c == "zona"), None)
    i_geo = next((i for i, c in enumerate(cab) if c.startswith("estado georref")), None)
    pega = lambda l, i: l[i].strip() if i is not None and i < len(l) else ""
    por, soma, soma_muni, sem, datas = [], 0, 0, 0, []
    for l in linhas[cab_i + 1:]:
        if len(l) <= i_cap or not l[2].strip():
            continue
        fam = data = fam_muni = None
        for i, c in reversed(cols):
            if i < len(l) and l[i].strip().isdigit():
                fam_muni = int(l[i]) if fam_muni is None else fam_muni
                if c not in fora:
                    fam, data = int(l[i]), iso[c]
                    break
        cap = int(l[i_cap]) if l[i_cap].strip().isdigit() else None
        if fam is None:
            sem += 1
        else:
            soma += fam
            datas.append(data)
        soma_muni += fam_muni if fam_muni is not None else (cap or 0)
        cont = (ler_contatos(l[i_mun], "Mun.") if i_mun is not None and i_mun < len(l) else []) + \
               (ler_contatos(l[i_sen], "SEN") if i_sen is not None and i_sen < len(l) else [])
        por.append({"id": l[0].strip(), "nome": l[2].strip(), "familias": fam, "data": data, "contatos": cont[:4],
                    "capacidade": cap, "zona": pega(l, i_zona), "georref": pega(l, i_geo).upper()})
    atual = {"familias": soma, "pessoas": soma * 5, "refugios": len(por), "sem_conteo": sem,
             "desde": min(datas) if datas else None, "ate": max(datas) if datas else None, "muni_familias": soma_muni}
    return por, atual


CHUVA_HIST = AQUI / "logs" / "chuva-leituras.json"  # leituras do acumulado do dia, a cada rodada (fora do git)


def transmitiu(v, t0, horas=3):
    try:
        idade = t0 - dt.datetime.fromisoformat(v["ultima_observacion"]["fecha"]["local"])
        return dt.timedelta(minutes=-15) <= idade <= dt.timedelta(hours=horas)
    except (KeyError, TypeError, ValueError):
        return False


def conferir_chuva(com_chuva, com_coord, vivas, chovendo=0):
    """O data.php só lista a estação em que choveu: 44 em 14/12/2026, 3 em 24/12, com 49 transmitindo. Pouca estação é
    tempo seco, não falha, desde que a rede esteja transmitindo; sem essa prova, vale a regra antiga (mínimo de 10)."""
    if not com_chuva and chovendo:
        raise ValueError(f"lista de chuva vazia com {chovendo} estações medindo chuva agora")
    if com_coord < com_chuva / 2:
        raise ValueError(f"só {com_coord} de {com_chuva} estações com chuva têm coordenada")
    if com_coord < 10 and (vivas is None or vivas < 10):
        raise ValueError(f"{com_coord} estações com chuva e {'emas/data.json sem resposta' if vivas is None else f'só {vivas} transmitindo'}")


def ler_chuva(base, anterior_chuva):
    """C1/H1 do Davy (15/12/2026): chuva por estação automática da DMH, últimas 24 h e 72 h.
    A DMH só publica o acumulado por DIA (precipitacion-automatica/data.php?fecha=, 00:00 a 24:00 de Asunción), sem
    coordenada; a coordenada vem do emas/data.json (mesma DMH), casada pelo código da estação. As 24 h de verdade
    saem das leituras que o próprio coletor guarda: hoje até agora + (total de ontem − o que ontem tinha às mesmas
    horas). Sem essa leitura de 24 h atrás (primeiro dia), vale "desde ayer 00:00" e a página diz isso."""
    t0 = agora(); hoje = t0.date()
    dias = [hoje - dt.timedelta(days=i) for i in (2, 1, 0)]
    por_dia = []
    for d in dias:
        js = json.loads(baixar(f"{base}/precipitacion-automatica/data.php?fecha={d.isoformat()}", folga=90))  # folga própria: 4 arquivos pequenos
        if js.get("status") != "success" or not isinstance(js.get("data"), list):
            raise ValueError(f"data.php {d}: resposta inesperada")
        por_dia.append({x["dmh_code"]: x for x in js["data"] if x.get("dmh_code")})
    # coordenadas: emas/data.json; se falhar, as da última rodada boa (estação não muda de lugar)
    coord = {e["cod"]: (e["lat"], e["lon"], e.get("cidade")) for e in (anterior_chuva or {}).get("estacoes", [])}
    chovendo = 0
    vivas = None  # estações que transmitiram nas últimas 3 h; None = emas/data.json não respondeu
    try:
        em = json.loads(baixar(f"{base}/emas/data.json", folga=90))["estaciones"]
        ativas = [v for v in em.values() if transmitiu(v, t0)]
        vivas = len(ativas)
        chovendo = sum(1 for v in ativas if ((v["ultima_observacion"].get("precipitacion") or {}).get("valor") or 0) > 0)
        for cod, v in em.items():
            m = v.get("metadatos") or {}
            la, lo = m.get("latitud"), m.get("longitud")
            if isinstance(la, (int, float)) and isinstance(lo, (int, float)) and -28 <= la <= -19 and -63 <= lo <= -54:
                coord[str(m.get("codigo") or cod)] = (round(la, 5), round(lo, 5), (m.get("ciudad") or "").strip() or None)
    except Exception:  # noqa: BLE001 — fica a coordenada anterior
        if not coord:
            raise
    # histórico do acumulado de hoje (para as 24 h móveis)
    try:
        hist = json.loads(CHUVA_HIST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        hist = []
    hist = [h for h in hist if dt.datetime.fromisoformat(h["em"]) > t0 - dt.timedelta(hours=30)]
    hist.append({"em": t0.isoformat(), "dia": hoje.isoformat(), "acc": {c: x.get("value") or 0 for c, x in por_dia[2].items()}})
    CHUVA_HIST.parent.mkdir(exist_ok=True)
    CHUVA_HIST.write_text(json.dumps(hist, ensure_ascii=False), encoding="utf-8")
    alvo = t0 - dt.timedelta(hours=24)
    ontem_h = [h for h in hist if h["dia"] == dias[1].isoformat() and abs((dt.datetime.fromisoformat(h["em"]) - alvo).total_seconds()) <= 50 * 60]
    snap = min(ontem_h, key=lambda h: abs((dt.datetime.fromisoformat(h["em"]) - alvo).total_seconds())) if ontem_h else None
    estacoes = []
    for cod in set().union(*[set(d) for d in por_dia]):
        if cod not in coord:
            continue
        x = next(d[cod] for d in reversed(por_dia) if cod in d)
        v = [round((d.get(cod) or {}).get("value") or 0, 1) for d in por_dia]
        mm24 = v[2] + max(0, v[1] - (snap["acc"].get(cod, 0) if snap else 0))
        la, lo, cid = coord[cod]
        estacoes.append({"cod": cod, "nome": x.get("station_name", "").strip(), "depto": x.get("department_name"), "cidade": cid,
                         "lat": la, "lon": lo, "dias": v, "mm24": round(mm24, 1), "mm72": round(sum(v), 1),
                         "ultima": x.get("last_observed"), "transmissao": x.get("tx_status")})
    conferir_chuva(len(set().union(*por_dia)), len(estacoes), vivas, chovendo)
    estacoes.sort(key=lambda e: -e["mm72"])
    return {"dado_de": t0.isoformat(), "dias": [d.isoformat() for d in dias], "janela24": "24h" if snap else "desde_ayer",
            "fonte": "DMH-DINAC, precipitación de las estaciones automáticas (acumulado por día)", "estacoes": estacoes}


def nivel_de_cota(v):
    for c in COTAS:
        if v >= c["v"]:
            return c
    return None


def coletar(base, base_ysyry, anterior, base_asu="https://emergencia.asuncion.gov.py"):
    t0 = agora()
    out = {"versao": 1, "coletado_em": t0.isoformat(), "fontes": {}, "cotas": COTAS, "fonte_cotas": FONTE_COTAS, "url_cotas": URL_COTAS}
    F = out["fontes"]
    ant_f = anterior.get("fontes", {})

    def tentar(nome, fn):
        try:
            r = fn()
            F[nome] = {"ok": True, "em": t0.isoformat()}
            return r, True
        except Exception as ex:  # noqa: BLE001 — qualquer falha vira plano B, nunca derruba o arquivo
            ult = (ant_f.get(nome) or {})
            F[nome] = {"ok": False, "erro": f"{type(ex).__name__}: {str(ex)[:140]}",
                       "ultimo_bom": ult.get("em") if ult.get("ok") else ult.get("ultimo_bom"),
                       "falhas_seguidas": (ult.get("falhas_seguidas") or 0) + 1}
            return None, False

    # o aviso primeiro (muda a qualquer hora); a altura e a série mudam uma vez por dia
    aviso_site, ok_av = tentar("aviso_dmh", lambda: ler_aviso(base))
    cap, ok_cap = tentar("cap_dmh", ler_cap)
    tab_tudo, ok_tab = tentar("altura_do_dia", lambda: ler_tabela(base))
    tab = tab_tudo[0] if ok_tab else None
    serie, ok_serie = tentar("serie_60_dias", lambda: ler_serie(base))
    normais, ok_normal = tentar("normal_do_dia", lambda: ler_normais(base_ysyry))
    asu, ok_asu = tentar("altura_municipal", lambda: ler_nivel_asu(base_asu))
    ocup, ok_ocup = tentar("refugios_ocupacao", lambda: ler_ocupacao_refugios(base_asu))
    chuva, ok_chuva = tentar("chuva_estacoes", lambda: ler_chuva(base, anterior.get("chuva")))
    # plano B: a última chuva boa, marcada ok=False (a página mostra a hora do dado e o aviso de dado velho)
    out["chuva"] = dict(chuva, ok=True) if ok_chuva else (dict(anterior["chuva"], ok=False) if anterior.get("chuva") else None)
    out["refugios_ocupacao"] = dict(ocup, dado_de=t0.isoformat(), ok=True) if ok_ocup else (
        dict(anterior["refugios_ocupacao"], ok=False) if anterior.get("refugios_ocupacao") else None)
    normal = dict(normais["Asunción"], fonte="DMH-DINAC, climatología diaria (Ysyry)") if ok_normal else None

    # série
    out["serie"] = serie if ok_serie else anterior.get("serie", [])
    out["serie_dado_de"] = t0.isoformat() if ok_serie else anterior.get("serie_dado_de")
    # rio: tabela > último ponto da série > última leitura boa
    rio_ant = anterior.get("rio") or {}
    if ok_tab:
        rio = dict(tab, via="tabla diaria de la DMH", ok=True, dado_de=t0.isoformat())
        rio.pop("nome", None)
    elif ok_serie and out["serie"]:
        d, v = out["serie"][-1]
        v0 = out["serie"][-2][1] if len(out["serie"]) > 1 else v
        rio = {"nivel": v, "data": d, "variacao_cm": round((v - v0) * 100), "recorde": rio_ant.get("recorde"), "minimo": rio_ant.get("minimo"),
               "via": "serie diaria de la DMH (la tabla del día no respondió)", "ok": True, "dado_de": t0.isoformat()}
    elif ok_asu:
        s_a = asu["serie"]
        v0 = s_a[-2][1] if len(s_a) > 1 and s_a[-1][0] == asu["data"] else asu["nivel"]
        rio = {"nivel": asu["nivel"], "data": asu["data"], "variacao_cm": round((asu["nivel"] - v0) * 100),
               "recorde": rio_ant.get("recorde"), "minimo": rio_ant.get("minimo"),
               "via": "Municipalidad de Asunción (la DMH no respondió)", "ok": True, "dado_de": t0.isoformat(), "plano_b": True}
    elif rio_ant:
        rio = dict(rio_ant, ok=False)
    else:
        rio = None
    if rio:
        rio.update({"estacao": "Asunción (puerto)", "fonte": "Municipalidad de Asunción (dato de la DMH, la ANNP y la Armada)" if rio.get("plano_b") else "DMH-DINAC (Armada y ANNP)"})
        # conferência cruzada DMH x Municipalidad no mesmo dia
        if ok_asu and not rio.get("plano_b") and asu["data"] == rio["data"]:
            dif = round((asu["nivel"] - rio["nivel"]) * 100)
            out["conferencia"] = {"municipal": asu["nivel"], "data": asu["data"], "diferenca_cm": dif, "ok": abs(dif) <= 5}
        # sinal da variação conferido pela série (a tabela da DMH traz a seta, mas o estudo achou sinal trocado na Ysyry)
        s = out["serie"]
        if s and s[-1][0] == rio["data"] and len(s) > 1:
            rio["variacao_cm"] = round((s[-1][1] - s[-2][1]) * 100)
        # desde quando sobe: primeiro dia da sequência de altas
        if s:
            i = len(s) - 1
            while i > 0 and s[i][1] >= s[i - 1][1]:
                i -= 1
            rio["sobe_desde"] = s[i][0]
    out["rio"] = rio
    out["normal"] = normal if ok_normal else anterior.get("normal")
    if out["normal"] is not None:
        out["normal"]["dado_de"] = t0.isoformat() if ok_normal else (anterior.get("normal") or {}).get("dado_de")

    # F3, outros portos: o que a tabela do dia traz; sem cota inventada (só a de Concepción, publicada pela imprensa)
    if ok_tab:
        nm = normais if ok_normal else (anterior.get("normais_portos") or {})
        for x in tab_tudo[1]:
            n = nm.get(x["nome"])
            if n:
                x["normal"] = n
        out["portos"], out["portos_dado_de"] = tab_tudo[1], t0.isoformat()
    else:
        out["portos"], out["portos_dado_de"] = anterior.get("portos", []), anterior.get("portos_dado_de")
    out["normais_portos"] = normais if ok_normal else anterior.get("normais_portos")
    out["fonte_portos"] = "DMH-DINAC, tabla diaria de estaciones convencionales (datos de la Armada, la ANNP, el MADES, el MOPC y la DMH)"

    # alerta do rio (cotas) — vale até o fim do dia seguinte à leitura; se a leitura envelhece, a faixa some sozinha
    if rio:
        c = nivel_de_cota(rio["nivel"])
        dleit = dt.date.fromisoformat(rio["data"])
        out["alerta_rio"] = None if not c else {
            "cor": c["cor"], "acao": c["acao"], "cota": c["v"], "rotulo": c["rot"], "nivel": rio["nivel"], "leitura": rio["data"],
            "vigente_hasta": dt.datetime.combine(dleit + dt.timedelta(days=2), dt.time(0, 0), PY).isoformat(),
            "validade_regra": "Hasta la próxima lectura diaria de la DMH (máximo 48 h desde la lectura)"}
    else:
        out["alerta_rio"] = None

    # aviso do tempo: site da DMH > CAP > último bom (só se ainda vigente)
    out["cap"] = cap if ok_cap else anterior.get("cap")
    if ok_av and aviso_site:
        aviso = aviso_site
    elif ok_av and aviso_site is None:
        aviso = None  # a DMH respondeu que não há aviso: não ressuscitar o antigo
    elif out["cap"]:
        aviso = dict(out["cap"])
    else:
        aviso = anterior.get("aviso")
    if aviso:
        aviso["fonte"] = "DMH-DINAC"
        if dt.datetime.fromisoformat(aviso["vigente_hasta"]) <= t0:
            aviso = None  # vencido: a faixa não aparece
    out["aviso"] = aviso

    # F1, "Seguir el río": o último evento que dispararia aviso a quem segue (cota cruzada na série ou aviso novo da DMH)
    ev = None
    s_ = out["serie"]
    for (d0, v0), (d1, v1) in zip(s_, s_[1:]):
        for c in COTAS:
            if (v0 < c["v"] <= v1) or (v1 < c["v"] <= v0):
                ev = {"tipo": "cota", "cota": c["v"], "sentido": "subió" if v1 > v0 else "bajó", "data": d1, "nivel": v1,
                      "texto": f'El río Paraguay en Asunción {"pasó" if v1 > v0 else "bajó de"} {c["v"]:.2f} m el {d1[8:10]}/{d1[5:7]}/{d1[:4]}'.replace(".", ",", 1)}
    if out.get("aviso") and out["aviso"].get("emitido", "")[:10] >= (ev or {}).get("data", ""):
        a_ = out["aviso"]
        ev = {"tipo": "aviso", "data": a_["emitido"][:10], "emitido": a_["emitido"],
              "texto": f'Aviso de la DMH{" N° " + a_["numero"] if a_.get("numero") else ""}: {a_["titulo"]}'}
    out["ultimo_evento"] = ev

    falhas = [k for k, v in F.items() if not v["ok"]]
    out["falhas"] = falhas
    out["falhas_seguidas_max"] = max([F[k].get("falhas_seguidas", 0) for k in falhas] or [0])
    # o que a página diz ao leitor quando uma fonte falha (a hora do dado já aparece ao lado do número)
    if rio and not rio.get("ok"):
        out["aviso_fonte"] = "Ni la DMH ni la Municipalidad respondieron en la última consulta: mostramos la última lectura buena."
    elif rio and rio.get("plano_b"):
        out["aviso_fonte"] = "La DMH no respondió en la última consulta: la altura viene de la Municipalidad de Asunción."
    elif out.get("conferencia") and not out["conferencia"]["ok"]:
        c_ = out["conferencia"]
        out["aviso_fonte"] = (f'La Municipalidad informa {c_["municipal"]:.2f} m para el mismo día, {abs(c_["diferenca_cm"])} cm '
                              f'{"más" if c_["diferenca_cm"] > 0 else "menos"} que la DMH. Mostramos la DMH, la fuente primaria.').replace(".", ",", 1)
    else:
        out["aviso_fonte"] = None
    return out


def registrar(linha):
    """Uma linha por execução em logs/atualizar_emergencia.log (fora do git): é a prova de que a tarefa agendada rodou."""
    try:
        LOG.parent.mkdir(exist_ok=True)
        with LOG.open("a", encoding="utf-8") as f:
            f.write(f"{agora().isoformat()} {linha}\n")
    except OSError:
        pass


def gravar(dados, saida):
    tmp = saida.with_suffix(".tmp")
    tmp.write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, saida)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-dmh", default="https://www.meteorologia.gov.py")
    ap.add_argument("--base-ysyry", default="https://ysyry.meteorologia.gov.py")
    ap.add_argument("--base-asu", default="https://emergencia.asuncion.gov.py")
    ap.add_argument("--saida", default=str(SAIDA))
    a = ap.parse_args()
    saida = Path(a.saida)
    try:
        anterior = json.loads(saida.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        anterior = {}
    d = coletar(a.base_dmh.rstrip("/"), a.base_ysyry.rstrip("/"), anterior, a.base_asu.rstrip("/"))
    if not d.get("rio"):
        registrar("ERRO: nenhuma leitura do rio, nem anterior; arquivo não gravado")
        print("ERRO: nenhuma leitura do rio, nem anterior; arquivo não gravado", file=sys.stderr)
        sys.exit(2)
    gravar(d, saida)
    # F2: tarjeta del día para WhatsApp (1080 x 1350). Se falhar, fica a última boa: o JSON já está gravado.
    if saida == SAIDA:
        try:
            import gerar_tarjeta_emergencia
            gerar_tarjeta_emergencia.gerar(d)
        except Exception as ex:  # noqa: BLE001
            print(f"tarjeta não refeita ({type(ex).__name__}: {ex}); fica a anterior", file=sys.stderr)
        try:  # a página estática do painel é refeita com o dado novo (segundos; o resto do site não muda)
            import gerar_v6_emergencia
            gerar_v6_emergencia.gerar_sozinho()
        except Exception as ex:  # noqa: BLE001
            print(f"página não refeita ({type(ex).__name__}: {ex}); o JavaScript da página lê o JSON novo", file=sys.stderr)
    r = d["rio"]
    linha = (f"rio {r['nivel']:.2f} m ({r['data']}, via {r.get('via')}) | conferência {d.get('conferencia')} | "
             f"refúgios {(d.get('refugios_ocupacao') or {}).get('familias')} fam. ({(d.get('refugios_ocupacao') or {}).get('data')}) | "
             f"dias descartados: {', '.join((d.get('refugios_ocupacao') or {}).get('dias_descartados') or []) or 'nenhum'} | "
             f"falhas: {', '.join(d['falhas']) or 'nenhuma'} | {time.monotonic() - INICIO:.0f} s")
    registrar(linha if saida == SAIDA else f"[{saida.name}] {linha}")
    if d["falhas_seguidas_max"] == 2 and saida == SAIDA:  # avisa uma vez, na segunda falha seguida (não a cada 30 min)
        try:
            sys.path.insert(0, "C:/dev/caixa-de-ferramentas/ferramentas")
            from avisar_no_celular import avisar
            avisar("Painel de emergência sem fonte", f"Falhou 2 vezes seguidas: {', '.join(d['falhas'])}. A página mostra o último dado bom.",
                   empresa="synapsis")
        except Exception as ex:  # noqa: BLE001
            print(f"aviso ao celular não enviado ({type(ex).__name__})", file=sys.stderr)
    print(f"rio {r['nivel']:.2f} m ({r['data']}, {r['variacao_cm']:+d} cm, {'novo' if r['ok'] else 'dato del ' + r['dado_de']})"
          f" | série {len(d['serie'])} dias | aviso: {d['aviso']['via'] + ' ' + d['aviso']['numero'] if d['aviso'] else 'nenhum vigente'}"
          f" | falhas: {', '.join(d['falhas']) or 'nenhuma'}")
    if d["falhas_seguidas_max"] >= 2:
        print(f"ATENÇÃO: fonte falhou {d['falhas_seguidas_max']} vezes seguidas (no ar, aviso ao celular pelo ntfy)", file=sys.stderr)
    if saida == SAIDA:
        temporal_se_velho()


def temporal_se_velho(horas=3, teto_ciclo_s=440):
    """Temporal de 8/12 (modo Tormenta do mapa de Asunción), no mesmo ciclo de 30 min, mas só a cada 3 horas.

    A leitura completa leva ~140 s (95 mil relatos, medido em 18/12/2026), e o dado de um temporal passado muda devagar.
    Roda em processo separado, depois do rio já gravado, com limite de tempo: se travar ou falhar, o rio não espera
    nem cai, e o arquivo anterior continua servindo (atualizar_temporal.py só troca o arquivo inteiro no fim).
    A tarefa do Windows mata o ciclo aos 8 min (480 s): o temporal só usa o que sobra até 440 s e, se sobrar menos de
    3 min, fica para o ciclo seguinte."""
    import subprocess
    alvo = SAIDA.parent / "emergencia-temporal.json"
    try:
        ult = dt.datetime.fromisoformat(json.loads(alvo.read_text(encoding="utf-8"))["coletado_em"])
        idade_h = (dt.datetime.now(ult.tzinfo) - ult).total_seconds() / 3600
    except (OSError, ValueError, KeyError, TypeError):
        idade_h = 99.0
    if idade_h < horas:
        return
    limite_s = teto_ciclo_s - (time.monotonic() - INICIO)
    if limite_s < 180:
        registrar(f"temporal adiado: o ciclo já usou {time.monotonic() - INICIO:.0f} s (dado de {idade_h:.1f} h)")
        return
    try:
        r = subprocess.run([sys.executable, str(Path(__file__).with_name("atualizar_temporal.py"))], capture_output=True,
                           text=True, encoding="utf-8", errors="replace", timeout=limite_s)
        fim = (r.stdout.strip().splitlines() or ["(sem saída)"])[-1]
        registrar(f"temporal (dado de {idade_h:.1f} h): código {r.returncode} | {fim[:240]}")
    except subprocess.TimeoutExpired:
        registrar(f"temporal: passou de {limite_s:.0f} s e foi interrompido; fica o arquivo anterior")
    except Exception as ex:  # noqa: BLE001
        registrar(f"temporal não rodou ({type(ex).__name__}: {ex}); fica o arquivo anterior")


if __name__ == "__main__":
    main()
