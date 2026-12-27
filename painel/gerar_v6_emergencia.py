"""Painel de emergência das chuvas no protótipo v6 do El Nacional (piloto I-014, 15/12/2026).

Escolhas do Davy na rodada de 15/12/2026 (docs/el-nacional/gosto-do-cliente.md; telas em
_opcoes/rodada-el-nacional-emergencia/): E4 (o rio e o bairro primeiro, o minuto a minuto embaixo), R1 + R2 (60 dias com
as cotas e a faixa do normal; 2026 contra 1983, 1992 e 2015), A1 (faixa com nível, ação e validade), L3 (luz e água,
prometido x cumprido, só dado oficial datado) e B1 (mi barrio em frases, com fonte).

Dados: assets/emergencia.json (atualizar_emergencia.py, DMH-DINAC, com plano B) e assets/emergencia-cheias.json (série
histórica da DMH, baixada uma vez em 15/12/2026). O resto é editorial, com fonte e data, tirado de
_opcoes/estudo-emergencia/CONTEXTO.md (pesquisa de 15/12/2026). O que não é dado real está marcado como demonstração.

EMERGENCIA_ATIVA liga e desliga a faixa discreta da capa e de Nacionales (a página continua no ar).

Uso: chamado no fim de gerar_v6_rodada3.py (gerar(G)); sozinho, para ajustar só esta página em segundos:
     py -3.12 prototipos/el-nacional/v6/gerar_v6_emergencia.py   (usa o cabeçalho e o rodapé já gerados)
"""
import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
EMERGENCIA_ATIVA = True   # interruptor: False tira a faixa da capa e de Nacionales na próxima geração
VERSAO = "2512c"
e = html.escape
IC_AL = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>'
IC_OK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>'


def js(o):
    """JSON seguro dentro de <script>: o texto do aviso e do CAP vem de fora (DMH); "</script>" ou "<!--" não fecham nada."""
    return (json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e")
            .replace("&", "\\u0026").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def br(v, n=2):
    return f"{v:.{n}f}".replace(".", ",")


def data_br(iso):
    """Só aceita data AAAA-MM-DD; qualquer outra coisa vinda de fora vira vazio (segurança, 15/12/2026)."""
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)$", str(iso)[:10])
    return f"{m.group(3)}/{m.group(2)}/{m.group(1)}" if m else ""


MES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."]


RECORDE_1983 = {"nivel": 9.01, "data": "1983-05-29"}  # DMH-DINAC, puerto de Asunción


def recorde_rio(D):
    """O recorde sai do dado (25/12/2026: o rio igualou os 9,01 m de 1983). A DMH troca o recorde da tabela quando um
    porto o supera; a série de 60 dias cobre o intervalo até ela trocar. «igualado» = dia em que o rio chegou à mesma
    altura do recorde sem passar dela."""
    r = D["rio"]
    obs = [{"nivel": v, "data": d} for d, v in D.get("serie") or []] + [{"nivel": r["nivel"], "data": r["data"]}]
    rec = dict(RECORDE_1983)
    for x in ([r["recorde"]] if r.get("recorde") else []) + obs:
        if x["nivel"] > rec["nivel"]:
            rec = {"nivel": x["nivel"], "data": x["data"]}
    igual = next((x["data"] for x in obs if x["nivel"] == rec["nivel"] and x["data"] > rec["data"]), None)
    return dict(rec, igualado=igual, novo=rec["nivel"] > RECORDE_1983["nivel"])


def data_curta(iso):
    """Formato único do painel (régua visual, 15/12/2026): "15 dic."; o ano só aparece fora do ano corrente."""
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)", str(iso))
    if not m:
        return ""
    return f"{int(m.group(3))} {MES[int(m.group(2)) - 1]}" + ("" if m.group(1) == str(dt.date.today().year) else f" {m.group(1)}")


def data_hora(iso):
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)", str(iso))
    return f"{m.group(3)}/{m.group(2)}/{m.group(1)}, {m.group(4)}:{m.group(5)}" if m else data_br(iso)


def vigente(iso, agora):
    return bool(iso) and dt.datetime.fromisoformat(iso) > agora


def ler_dados(arquivo=None):
    D = json.loads(Path(arquivo or AQUI / "assets" / "emergencia.json").read_text(encoding="utf-8"))
    CH = json.loads((AQUI / "assets" / "emergencia-cheias.json").read_text(encoding="utf-8"))
    return D, CH


# ------------------------------------------------------------------ A1: faixas (mesma lógica do v6-emergencia.js)
ACAO_TXT = {
    "Salí ahora": "Si vivís en la Chacarita, en los Bañados o en otra zona baja, seguí la orden de evacuación de la Municipalidad y de la SEN.",
    "Prepárate para salir": "Si vivís en la Chacarita, en los Bañados o en otra zona baja, tené listos documentos, remedios y cargador.",
    "Informate": "Seguí los avisos oficiales y esta página.",
}


IC_NUVEM = ('<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 10.1 3.5 3.5 0 0 0 7 17z"/>'
            '<path d="m11 13-2 4h3l-2 4"/></svg>')
IC_CHEV = '<svg class="ic chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
NIVEIS = [("amarilla", "Informate"), ("naranja", "Prepárate para salir"), ("roja", "Salí ahora")]


# Qué hacer (régua visual, 15/12/2026, itens 17 a 20): o cartão do alerta diz o que fazer, não repete o aviso do topo.
# Uma linha de meta («Alerta roja · hasta el 17 dic., 00:00»), os passos à vista (sem abrir) e a fonte numa linha
# miúda. O fundo leve na cor do nível fica: é a cor com significado (V22), não decoração. O v6-emergencia.js monta o
# mesmo desenho quando chega um JSON mais novo.
PASSOS = {
    "Salí ahora": ("Si vivís en la Chacarita, en los Bañados o en otra zona baja:",
                   ["Seguí la orden de evacuación de la Municipalidad y de la SEN.", "Llevá documentos, remedios y cargador.",
                    "Si necesitás traslado a un refugio, llamá al 911."]),
    "Prepárate para salir": ("Si vivís en la Chacarita, en los Bañados o en otra zona baja:",
                             ["Tené listos documentos, remedios y cargador.", "Prepará una mochila por familia, cerca de la puerta.",
                              "Anotá en un papel el 911 y el número de un familiar."]),
    "Informate": ("", ["Seguí los avisos oficiales y esta página."]),
}


# R1 (Davy, 16/12/2026, rodada _opcoes/rodada-el-nacional-emergencia-folha/): o que fazer não é mais um cartão de fundo
# cheio, é uma seção de fio e texto ("Antes de salir" + passos + uma linha de fonte com a validade). O v6-emergencia.js
# monta o mesmo desenho quando chega um JSON mais novo.
# Voseo no texto do leitor: o coletor grava a ação da Municipalidad como vem ("Prepárate para salir"); a página diz
# "Preparate" (Davy, 16/12/2026). A chave de PASSOS continua sendo o texto do coletor.
ACAO_VOS = {"Prepárate para salir": "Preparate para salir", "Salí ahora": "Salí ahora", "Informate": "Informate"}
LEAD_HACER = {
    "Salí ahora": "Si vivís en la Chacarita, los Bañados u otra zona baja, salí ahora: seguí la orden de evacuación.",
    "Prepárate para salir": "Si vivís en la Chacarita, los Bañados u otra zona baja, preparate para salir.",
    "Informate": "Seguí los avisos oficiales y esta página.",
}


def cartao_alerta(cor, rot, titulo, passos, fonte, vence):
    lis = "".join(f"<li>{e(x)}</li>" for x in passos)
    return (f'<section class="em-faixa {cor}" data-vence="{e(vence)}" aria-label="{e(rot)}">'
            f'<h3 class="em-h3">{e(titulo)}</h3><ol class="em-passos">{lis}</ol><p class="em-al-fonte">{e(fonte)}</p></section>')


def faixa_rio(D, agora):
    a = D.get("alerta_rio")
    if not a or not vigente(a["vigente_hasta"], agora) or a["acao"] not in PASSOS:
        return ""
    cor = a["cor"] if a["cor"] in ("roja", "naranja", "amarilla") else "naranja"
    # A1 (Davy, 16/12/2026, rodada _opcoes/rodada-emergencia-alertas/): o nível e a validade moram só no bloco do alto
    # da folha; aqui fica a fonte
    fonte = 'Fuente: Municipalidad de Asunción y Meteorología'
    return cartao_alerta(cor, "Alerta por el río", "Antes de salir", PASSOS[a["acao"]][1], fonte, a["vigente_hasta"])


# Tempestade e enchente repentina (P1, Davy 16/12/2026, rodada _opcoes/rodada-emergencia-prioridade/): antes só dizia
# "seguí los avisos". Passos da SEN e dos Bombeiros (Última Hora, ABC e La Nación, 2026), conferidos em 16/12/2026.
PASSOS_TORMENTA = ["No cruces calles ni arroyos con raudal, ni a pie ni en auto: esperá en un lugar alto.",
                   "Quedate bajo techo hasta que pase la tormenta y desenchufá los aparatos eléctricos.",
                   "Alejate de árboles, carteles y cables. Si ves un cable caído, llamá al 132."]
FONTE_TORMENTA = "Recomendaciones de la Secretaría de Emergencia Nacional y de los Bomberos"


def faixa_aviso(D, agora):
    """Cartão de tempestade em Qué hacer: com o aviso numerado da Meteorologia ou, sem ele, com o alerta CAP em vigor."""
    a, cap = D.get("aviso"), D.get("cap") or {}
    if a and vigente(a["vigente_hasta"], agora):
        onde = f'Tormentas en {a["departamentos"]}' if a.get("departamentos") else (f'Tormentas en {a["zona"]}' if a.get("zona") else "Durante la tormenta")
        fonte = f'Aviso{" N° " + a["numero"] if a.get("numero") else ""} de Meteorología hasta el {data_hora(a["vigente_hasta"])} · {FONTE_TORMENTA}'
        return cartao_alerta("tempo", "Aviso meteorológico", onde, PASSOS_TORMENTA, fonte, a["vigente_hasta"])
    if cap.get("vigente_hasta") and vigente(cap["vigente_hasta"], agora):
        fonte = f'Alerta de tormentas de Meteorología hasta el {data_hora(cap["vigente_hasta"])} · {FONTE_TORMENTA}'
        return cartao_alerta("tempo", "Aviso meteorológico", "Durante la tormenta", PASSOS_TORMENTA, fonte, cap["vigente_hasta"])
    return ""


# ------------------------------------------------------------------ conteúdo editorial (fonte e data em cada item)
TELS = [("911", "Emergencias"), ("132", "Bomberos"), ("141", "Ambulancia"), ("160", "Luz · ANDE"), ("162", "Agua · ESSAP")]

NUMEROS = [
    ("911", "Emergencias: Policía Nacional (Sistema 911)", "Para pedir ayuda, rescate o traslado a un refugio. Si otra línea no responde, llamá al 911."),
    ("132", "Bomberos Voluntarios (CBVP)", "Rescates, árboles caídos sobre casas, cables. En julio de 2026 la línea tuvo cortes: si no atiende, 911."),
    ("141", "Ambulancia: SEME, Ministerio de Salud", "Urgencias médicas."),
    ("160", "ANDE: falta de luz", "También en la app Mi ANDE, con tu NIS."),
    ("0962 160 160", "ANDE por WhatsApp", "Reclamos por falta de luz, con tu NIS."),
    ("0992 286 850", "ANDE: denunciar cobros para reponer la luz", "La reconexión es gratuita. Nadie puede cobrarte."),
    ("162", "ESSAP: falta de agua", "Reclamos por falta de agua o baja presión."),
]

AJUDA_PONTOS = [
    ("Sede central de la Municipalidad, Bloque C", "Mcal. López 5556"), ("Centro Paraguayo Japonés", ""), ("Centro Municipal N° 7 Marangatú", ""),
    ("Centro Municipal N° 5", "Plaza de la Democracia"), ("Manzana de la Rivera", ""), ("Oficinas del SATI", "hasta el 19/12/2026"), ("IMA", ""),
]

# Minuto a minuto: hechos reales con la fecha real (CONTEXTO.md, 15/12/2026). La hora va solo donde la fuente la publica.
TL_FIXO = [
    ("2026-12-15", "", "Suben a 17 los fallecidos por los temporales", "Catorce murieron en el temporal del 08/12; los demás, en otros días.", "Policía Nacional, citada por EFE, 15/12/2026"),
    ("2026-12-15", "", "El Gobierno informa 8.033 familias asistidas", "En Asunción, Central y Presidente Hayes.", "Presidencia de la República, 15/12/2026"),
    ("2026-12-15", "", "Meteorología prevé que el río llegue a 8 m antes de fin de año", "La Municipalidad habla de hasta 8,20 m a fines de diciembre.", "DMH, según Última Hora, 15/12/2026; Municipalidad (DGGRRD), 14/12/2026"),
    ("2026-12-14", "", "Diputados sanciona la ley de emergencia nacional por 30 días", "Pasa al Poder Ejecutivo para su promulgación o veto. Permite adelantar royalties a gobernaciones y municipios.", "Cámara de Diputados, según los diarios Hoy y El Poder, 14/12/2026"),
    ("2026-12-14", "", "La ANDE informa 60.000 usuarios sin luz", "Promete unas 50.000 reconexiones hasta el miércoles 16/12. De 8.000 a 10.000 hogares seguirán sin luz al menos hasta el sábado 19/12.", "ANDE, según Última Hora y ABC, 14/12/2026"),
    ("2026-12-14", "", "La ANDE denuncia ante la Fiscalía cobros para reponer la luz", "Hubo pedidos de G. 400.000 a G. 1.000.000. La reconexión es gratuita; denuncias al WhatsApp 0992 286 850.", "ANDE, según ABC y el diario Hoy, 14/12/2026"),
    ("2026-12-14", "", "6.935 familias desplazadas en Asunción y 94 refugios", "Bañado Sur 3.667, Bañado Norte 2.653, Chacarita 375 y 240 sin zona registrada: 34.675 personas.", "Municipalidad de Asunción (DGGRRD), 14/12/2026"),
    ("2026-12-14", "", "La SEN cuenta 24.300 familias afectadas en el país", "Unas 121.500 personas. Presidente Hayes 3.500; Concepción 3.000; Central, Amambay y Paraguarí 2.500 cada uno.", "SEN, conferencia del 14/12/2026, según RCC"),
    ("2026-12-13", "18:00", "La ANDE informa 68.000 usuarios sin luz", "Cinco días después del temporal.", "ANDE, según ABC, 13/12/2026"),
    ("2026-12-11", "", "La emergencia se amplía a Concepción y San Pedro", "Quedan en emergencia Asunción y siete departamentos.", "Poder Ejecutivo, según EFE, 11/12/2026"),
    ("2026-12-10", "", "Decreto 7320: emergencia por 30 días", "Asunción, Central, Cordillera, Presidente Hayes, Boquerón y Alto Paraguay. Prohíbe descontar el salario a funcionarios que faltaron por el temporal.", "Poder Ejecutivo, según Infobae, 10/12/2026"),
    ("2026-12-08", "", "El río llega a 5,50 m y Asunción entra en alerta roja", "Esa noche, un temporal con ráfagas de 101 km/h golpea Asunción, Central, Cordillera y San Pedro.", "Municipalidad de Asunción; DMH, según Última Hora, 09/12/2026"),
]

# B1: barrio -> zona. Zonas, desplazados y refugios: datos reales de la Municipalidad; la asignación barrio -> zona la hizo
# la redacción para el piloto (demostración); en producción sale del mapa de barrios del INE y del portal municipal.
BARRIOS = {
    "zonas": {
        "sur": {"nome": "Sur (Bañado Sur)", "rio": "Zona en evacuación desde el 02/12/2026. 3.667 familias desplazadas del Bañado Sur.",
                "fonte": "Municipalidad de Asunción, 02/12/2026 y 14/12/2026 (DGGRRD)",
                "refugios": ["RI 2 de Mayo (RI14), Tacumbú: 750 familias", "Club Pablo Rojas: 350 familias", "Cancha Siembra, Republicano bajo: 256 familias"]},
        "norte": {"nome": "Norte (Bañado Norte)", "rio": "Zona en evacuación desde el 02/12/2026. 2.653 familias desplazadas del Bañado Norte.",
                  "fonte": "Municipalidad de Asunción, 02/12/2026 y 14/12/2026 (DGGRRD)",
                  "refugios": ["Ex Copaco, Macropredio: 910 familias", "Parque Mburicao: 300 familias", "Benito Roggio, Bañado Cara Cara: 275 familias", "RC4, Zeballos Cue: 262 familias"]},
        "chacarita": {"nome": "Chacarita", "rio": "Zona en evacuación desde el 02/12/2026. 375 familias desplazadas de la Chacarita.",
                      "fonte": "Municipalidad de Asunción, 02/12/2026 y 14/12/2026 (DGGRRD)",
                      "refugios": ["Autocine, Macropredio: 200 familias", "Gondra: 60 familias", "Maracaná, detrás de la FOPE: 50 familias"]},
    },
    "barrios": [
        {"nome": "Bañado Sur", "zona": "sur", "cidade": "Asunción"}, {"nome": "Tacumbú", "zona": "sur", "cidade": "Asunción",
         "luz": "Vecinos reportaron 3 días o más sin luz.", "fonte_luz": "diario Hoy, 11/12/2026 · la ANDE no publica datos por barrio"},
        {"nome": "Republicano", "zona": "sur", "cidade": "Asunción", "luz": "Vecinos reportaron 3 días o más sin luz.", "fonte_luz": "diario Hoy, 11/12/2026 · la ANDE no publica datos por barrio"},
        {"nome": "San Cayetano", "zona": "sur", "cidade": "Asunción"}, {"nome": "Santa Ana", "zona": "sur", "cidade": "Asunción"},
        {"nome": "Bañado Norte", "zona": "norte", "cidade": "Asunción"}, {"nome": "Zeballos Cue", "zona": "norte", "cidade": "Asunción"},
        {"nome": "Tablada Nueva", "zona": "norte", "cidade": "Asunción", "alias": ["Tablada"]}, {"nome": "Bañado Cara Cara", "zona": "norte", "cidade": "Asunción"},
        {"nome": "Chacarita", "zona": "chacarita", "cidade": "Asunción", "alias": ["Ricardo Brugada"]},
    ] + [{"nome": n, "cidade": "Asunción", "luz": "Vecinos reportaron 3 días o más sin luz.", "fonte_luz": "diario Hoy, 11/12/2026 · la ANDE no publica datos por barrio"}
         for n in ["Sajonia", "Barrio Obrero", "Pinozá", "San Vicente", "Recoleta", "Loma Pytá", "Trinidad", "Pettirossi"]]
      + [{"nome": n, "cidade": c, "luz": "La ANDE lo nombró entre los puntos más críticos de la reposición.", "fonte_luz": "ANDE, 14/12/2026, según Última Hora"}
         for n, c in [("Jara", "Asunción"), ("Mburucuyá", "Asunción"), ("Lambaré", ""), ("Villa Elisa", ""), ("Ñemby", "")]],
    "fora": {
        "rio": "La Municipalidad de Asunción informa solo sus barrios: para esta zona no tenemos datos de evacuación. Si vivís cerca del río o de un arroyo, seguí los avisos de tu municipalidad y de la SEN.",
        "fonte_rio": "Municipalidad de Asunción, 14/12/2026; SEN",
        "refugio": "Los refugios de este panel son de Asunción. Para saber el refugio de tu ciudad o pedir traslado, llamá al 911.",
    },
    "geral": {
        "rio": "No figura entre las zonas con familias desplazadas que informa la Municipalidad (Bañado Sur, Bañado Norte y Chacarita). Si vivís cerca del río, seguí los avisos oficiales.",
        "fonte_rio": "Municipalidad de Asunción, 14/12/2026",
        "refugio": "Los refugios de Asunción están en el mapa (capa Refugios), con las familias de cada uno y el contacto municipal. Para pedir traslado, 911.",
        "fonte_ref": "Portal municipal de emergencia, planilla de refugios del COE",
        "luz": "No figura en las listas públicas de barrios con cortes largos. La ANDE no publica datos por barrio: reclamá al 160 o al WhatsApp 0962 160 160.",
        "fonte_luz": "ANDE, 14/12/2026; diario Hoy, 11/12/2026",
        "agua": "La ESSAP no publica un estado oficial por barrio más nuevo que el del 13/12/2026, 04:25. Reclamos al 162.",
        "fonte_agua": "ESSAP, mapa de emergencia del agua",
        "sem": "Probá con el nombre del barrio o de la ciudad. Para una emergencia, llamá al 911.",
        "demo": "Piloto: la zona de cada barrio la asignó la redacción a partir del portal municipal. En producción sale del mapa de barrios del INE.",
    },
}


def _norm(t):
    import unicodedata
    return " ".join(unicodedata.normalize("NFD", str(t)).encode("ascii", "ignore").decode().lower().replace(".", " ").split())


def completar_barrios(B):
    """Os 68 barrios oficiais de Asunción (Davy, 16/12/2026: "não tem todos os bairros de Asunción"). Quem já tem dado
    (zona evacuada, luz) fica como está e ganha o distrito e os outros nomes; os demais entram só com nome e distrito,
    e a resposta deles usa o texto geral (sem evacuação informada, refúgios, luz e água)."""
    A = json.loads((AQUI / "assets" / "emergencia-barrios-asu.json").read_text(encoding="utf-8"))
    idx = {}
    for b in B["barrios"]:
        for a in [b["nome"]] + b.get("alias", []):
            idx.setdefault(_norm(a), b)
    for o in A["barrios"]:
        nomes = [o["nome"]] + o.get("alias", [])
        b = next((idx[_norm(a)] for a in nomes if _norm(a) in idx), None)
        if b is None:
            b = {"nome": o["nome"], "cidade": "Asunción"}
            B["barrios"].append(b)
        b["distrito"] = o["distrito"]
        b["alias"] = sorted({a for a in b.get("alias", []) + nomes if _norm(a) != _norm(b["nome"])})
        if o.get("centro"):
            b["centro"] = o["centro"]
        for a in nomes:
            idx.setdefault(_norm(a), b)
    # cidades vizinhas e os barrios delas (Davy, 16/12/2026: "acrescentar as vizinhas"). Não há dado de evacuação fora
    # de Asunción: a resposta diz isso ("fora": True) em vez de "Sin evacuación".
    V = A.get("vizinhas", {})
    for c in V.get("cidades", []) + [{"nome": "Itauguá"}]:
        b = idx.get(_norm(c["nome"]))
        if b is None:
            b = {"nome": c["nome"], "cidade": ""}
            B["barrios"].append(b)
            idx[_norm(c["nome"])] = b
        b["fora"] = True
        if c.get("centro"):
            b["centro"] = c["centro"]
    for o in V.get("barrios", []):
        chave = _norm(o["nome"] + " " + o["cidade"])
        if chave in idx:
            continue
        b = {"nome": o["nome"], "cidade": o["cidade"], "fora": True, "alias": [f'{o["nome"]}, {o["cidade"]}']}
        if o.get("centro"):
            b["centro"] = o["centro"]
        B["barrios"].append(b)
        idx[chave] = b
        idx.setdefault(_norm(o["nome"]), b)
    B["fonte_lista"] = A["fonte"]
    return B


completar_barrios(BARRIOS)

# F4 (Davy, 17/12/2026, rodada rodada-f4-normal-e-barrio: B1 e A1): «las partes bajas de X pueden inundarse con el río
# entre A y B m». Estimativa do montar_cota_dos_barrios.py (Copernicus GLO-30 + cota do zero da régua + curvas de nível
# da Municipalidad, pesada pela população Kontur). Só os 68 barrios de Asunción; nomes do OSM casados pelo _norm.
COTA_NOMES = {"barrio obrero": "Obrero", "trinidad": "Santísima Trinidad", "chacarita": "Ricardo Brugada"}
# a lista municipal das famílias atendidas por zona (emergencia-zonas-municipais.json) foi baixada nesta data; o
# «La Municipalidad ya atiende» sai do ar 7 dias depois dela (crítica de 17/12: não deixar o cartão velho no ar)
ZONAS_MUN_DE = "2026-12-15"


def anexar_cota(B):
    arq = AQUI / "assets" / "emergencia-barrios-cota.json"
    if not arq.exists():
        return None
    C = json.loads(arq.read_text(encoding="utf-8"))
    idx = {_norm(k): k for k in C["barrios"]}
    for b in B["barrios"]:
        if b.get("fora"):
            continue
        k = next((idx[_norm(a)] for a in [b["nome"]] + b.get("alias", []) if _norm(a) in idx), None)
        k = k or COTA_NOMES.get(_norm(b["nome"]))
        if not k:
            continue
        v = C["barrios"][k]
        b["cota"] = {"a": v["desde_min"], "b": v["desde_max"], "p9": v["pct_desc"][10]}
        if v.get("zona_municipal"):
            b["cota"]["zm"] = 1
        if v.get("aprox"):
            b["cota"]["aprox"] = 1
    return {"zonas_de": ZONAS_MUN_DE, "fonte": "estimación de El Nacional con el relieve Copernicus GLO-30 (Unión Europea y ESA), "
            "las curvas de nivel de la Municipalidad, el cero de la escala del puerto (54,11 m, CEMIT/UNA, valor provisorio) y la población de Kontur."}


COTA_META = anexar_cota(BARRIOS)


# Número oficial único (pedido do Davy, 15/12/2026). Três contas de famílias circulavam e não batem:
#  - 6.935 desplazadas (DGGRRD, 14/12/2026): a única com data, órgão e definição ("desplazadas"), dividida em 3 zonas;
#    é o número principal da página;
#  - 3.007 nos 95 refúgios municipais em 14/12 (planilha do COE, /api/refugios, lida pelo coletor a cada 30 min): é
#    ocupação de refúgio, sai na linha de baixo;
#  - 3.302 "familias" por Centro Municipal (7 centros), do informe «Fenómeno El Niño» que o portal municipal tem no
#    código do mapa, sem data publicada e sem definição do campo (há "menor" e "mayor" ao lado, também sem descrição).
#    Recorte diferente (7 centros contra 3 zonas) e sem data: não se concilia; a página diz isso em vez de somar.
#  - 7.175 (EFE, 15/12) é a capacidade prevista dos refúgios lida como famílias abrigadas (erro do portal municipal).
CIFRA = {"familias": 6935, "pessoas": 34675, "data": "2026-12-14", "zonas": "Bañado Sur 3.667, Bañado Norte 2.653, Chacarita 375 y 240 sin zona registrada",
         "barrios": "Bañado Sur, Bañado Norte y Chacarita",
         "fonte": "Municipalidad de Asunción (DGGRRD)",
         "url": "https://www.asuncion.gov.py/dggrrd/rio-paraguay-sigue-en-ascenso-y-podria-alcanzar-los-820-metros-a-finales-de-diciembre-en-asuncion"}
INFORME_ZONAS = 3302


def mil(n):
    return f"{n:,}".replace(",", ".")


def bloco_cifra(D):
    # D1 (Davy, 16/12/2026): a ocupação dos refúgios (7.302 no dia 15, contra 6.935 deslocadas) sai da tela até a
    # Municipalidad confirmar a planilha do COE; o coletor continua lendo o número, a página não o mostra
    c, o, a = CIFRA, None, ocup_atual(D)
    ref = ""
    if o:
        velho = "" if o.get("ok") else f' <span class="em-velho">dato del {data_hora(o["dado_de"])}</span>'
        ref = (f'En los {o["refugios"]} refugios municipales había <b>{mil(o["familias"])}</b> familias el {data_br(o["data"])[:5]}, '
               f'según la planilla del COE.{velho} ')
        parc = o.get("parcial")
        parc_txt = f' El {data_br(parc[0])[:5]} la planilla lleva {mil(parc[1])} familias cargadas: el día todavía se está completando.' if parc else ""
        fonte_ref = (f' <b>Refugios:</b> {e(o["fonte"])}, en emergencia.asuncion.gov.py, consultada el {data_hora(o["dado_de"])}.{parc_txt}')
    else:
        fonte_ref = ""
    if a:
        ref = (f'La DGGRRD informó {mil(c["familias"])} familias desplazadas el {data_br(c["data"])} ({e(c["zonas"])}), contando también las que no '
               f'fueron a un refugio. ')
        fonte_ref = f' <b>Refugios:</b> {fonte_familias(D)}'
    cab = (f'<h2 id="em-h-cifra">Familias en refugios de Asunción</h2>\n<p class="em-cifra-n"><b>{mil(a["familias"])}</b><span>familias · unas {mil(a["pessoas"])} personas · conteo hasta el {data_br(a["ate"])}</span></p>'
           if a else f'<h2 id="em-h-cifra">Familias desplazadas en Asunción</h2>\n<p class="em-cifra-n"><b>{mil(c["familias"])}</b><span>familias · {mil(c["pessoas"])} personas · dato del {data_br(c["data"])}</span></p>')
    return f'''<section class="em-cifra" aria-labelledby="em-h-cifra">{cab}
<p class="em-nota">{ref}El mapa usa otro informe municipal, sin fecha publicada, con {mil(INFORME_ZONAS)} familias afectadas por Centro Municipal: cuenta otra cosa y no se suma a estas.</p>
<p class="em-fonte" data-curta="Fuente: Municipalidad de Asunción (DGGRRD) y SEN, 14/12/2026"><b>Fuente:</b> {e(c["fonte"])}, {data_br(c["data"])}: {e(c["zonas"])}.{fonte_ref} <b>Mapa:</b> informe «Fenómeno El Niño» por Centro Municipal, publicado en el código del portal municipal sin fecha ni definición de qué cuenta; no se pudo conciliar con la cifra de la DGGRRD. La cifra de 7.175 familias que circuló el 15/12 es la capacidad prevista de los refugios, no las familias que están en ellos.</p></section>'''


def estado_rio(nivel):
    """Estado pelo nível (o mesmo cálculo no v6-emergencia.js): vale com ou sem alerta em vigor."""
    return ("Sobre la cota de evacuación" if nivel >= 8 else "Sobre la cota crítica" if nivel >= 5.5
            else "Sobre la alerta amarilla" if nivel >= 4.5 else "Debajo de las cotas de alerta")


def bloco_estado(D, agora):
    """A1 (Davy, 16/12/2026, rodada _opcoes/rodada-emergencia-alertas/): um bloco só no alto da folha, em todas as abas.
    Com o alerta do rio em vigor, diz o alerta (nível e ação), onde, até quando e quem avisa, e embaixo o rio; o cartão
    que ficava sobre o mapa saiu (cada dado uma vez, um vermelho só na tela). Quando o alerta vence (o relógio do
    v6-emergencia.js troca a classe sem recarregar), vira uma linha cinza com o estado do rio. O horário é uma linha só:
    a data da medição oficial (que vira a data do ponto lido no gráfico) e a contagem da próxima revisão."""
    r, a = D["rio"], D.get("alerta_rio")
    on = bool(a and vigente(a["vigente_hasta"], agora))
    vc = r["variacao_cm"]
    velho = f' <span class="em-velho">dato del {data_hora(r["dado_de"])}</span>' if not r.get("ok") else ""
    est = estado_rio(r["nivel"])
    if a:
        nivel = "Alerta amarilla" if a["cor"] == "amarilla" else "Alerta roja"
        # E1 (Davy, 17/12/2026, rodada _opcoes/rodada-emergencia-cartao-alerta-2026-12-17/): a faixa vermelha fica só com a
        # ordem (nível e ação em duas linhas, onde, quem avisa e até quando) e o 911 ao lado; o rio vai para o fundo branco
        al = (f'<span class="em-er-al"><b class="em-er-al-t" id="em-er-al-t">{nivel}<br>{e(ACAO_VOS.get(a["acao"], a["acao"]))}</b>'
              f'<span class="em-er-al-q">Bañados y Chacarita · Municipalidad</span>'
              f'<span class="em-er-al-q" id="em-er-al-q">Hasta el {data_hora(a["vigente_hasta"])}</span></span>')
    else:
        al = ""
    # P7 (Davy, 17/12/2026): o 911 colado ao alerta, no primeiro quadro do celular (antes eram 2 toques: aba e botão)
    return f'''<section class="em-estado-rio{"" if on else " vencido"}" id="em-estado" data-vence="{e(a["vigente_hasta"]) if a else ""}" aria-label="Alerta y río ahora">
<div class="em-er-topo"><p class="em-er-t">{al}<span class="em-er-rio"><span class="em-er-sem">Sin alerta vigente · </span><span id="em-er-est">{est}</span> · Río Paraguay en Asunción</span></p><a class="em-er-911" href="tel:911" aria-label="Llamá al 911">{ic3("tel")}911</a></div>
<p class="em-er-rot">Río Paraguay en Asunción</p>
<div class="em-num"><p class="val" id="em-nivel" aria-live="polite">{br(r["nivel"])}<small> m</small></p><span class="em-er-lin"><span id="em-er-est-l">{est[0].lower() + est[1:]}</span></span><span class="em-var-h"><span id="em-var-h">{"Sube" if vc >= 0 else "Baja"} {abs(vc)} cm por día</span></span></div>
<div class="em-meta" id="em-meta"><span id="em-leitura">Medición oficial del {data_curta(r["data"])}{velho}</span><span class="em-hace-w" hidden>actualizado <span id="em-hace">hace instantes</span> (<span id="em-hora">{D["coletado_em"][11:16]}</span>)</span><span class="em-prox" id="em-prox" hidden aria-live="off"><span class="em-prox-tx" id="em-prox-tx"></span><i class="em-prox-barra" aria-hidden="true"><i id="em-prox-b"></i></i></span></div>
</section>'''


# Régua do rio: ilustração aprovada (regua-v1, ChatGPT, 15/12/2026), preparada por preparar_regua_emergencia.py.
# Calibragem no recorte de 1265 x 681 px: a rua em y=452 é 5,50 m e cada metro vale 45 px (7,10 m = janelas do térreo).
REGUA = {"alt": 681, "rua": 452, "rua_m": 5.5, "px_m": 45}
COTAS_REGUA = [
    (9.01, "rec", "9,01 m", "Récord, 29/05/1983", "El agua llega a los techos de las casas bajas."),
    (8.0, "roja", "8,00 m", "Evacuación total (SEN, según la prensa)", "Salí ahora: la Municipalidad y la SEN ordenan dejar las casas de la Chacarita y los Bañados."),
    (5.5, "naranja", "5,50 m", "Cota crítica, alerta roja municipal", "El agua entra en las calles de las zonas bajas. Prepárate para salir: documentos, remedios y cargador."),
    (4.5, "amarilla", "4,50 m", "Alerta amarilla", "El río sube, pero no entra en los barrios. Informate y seguí los avisos oficiales."),
]


def y_regua(v):
    return REGUA["rua"] - (v - REGUA["rua_m"]) * REGUA["px_m"]


def cotas_regua(D):
    """A cota de 1983 continua na régua; o nome dela diz se ainda é o recorde."""
    rec = recorde_rio(D)
    nome = ("Récord anterior, 29/05/1983" if rec["novo"] else f'Récord, 29/05/1983, igualado el {data_br(rec["igualado"])}' if rec["igualado"]
            else "Récord, 29/05/1983")
    return [(v, c, rot, nome if c == "rec" else n, txt) for v, c, rot, n, txt in COTAS_REGUA]


def bloco_regua(D):
    """Régua animada (pedido do Davy em 15/12/2026, R1 nativa): a água sobe com mola até o nível do dia quando a seção
    aparece, a superfície ondula, e a alça da direita arrasta a água (ou as fichas de cada cota a levam) para ver o que
    acontece em cada altura. Só a alça trava a rolagem; o resto da ilustração deixa a página rolar."""
    r, COTAS_REGUA = D["rio"], cotas_regua(D)
    pct = lambda v: f"{max(0.0, min(100.0, y_regua(v) / REGUA['alt'] * 100)):.2f}%"
    linhas = "".join(f'<div class="cota {c}" style="top:{pct(v)}"><span>{e(rot)}</span></div>' for v, c, rot, _, _ in COTAS_REGUA)
    lista = "".join(f'<li class="{c}" data-v="{v}"><span class="t">{e(rot)} · {e(nome)}</span><span class="q">{e(txt)}</span></li>' for v, c, rot, nome, txt in COTAS_REGUA)
    chips = (f'<button type="button" class="hoy" data-v="{r["nivel"]}" aria-pressed="true">Nivel del {data_br(r["data"])[:5]}: {br(r["nivel"])} m</button>'
             + "".join(f'<button type="button" class="{c}" data-v="{v}" aria-pressed="false">{e(rot)}</button>' for v, c, rot, _, _ in reversed(COTAS_REGUA)))
    onda = ('<svg class="onda" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true">'
            '<path d="M0 5 Q 7.5 0 15 5 T 30 5 T 45 5 T 60 5 T 75 5 T 90 5 T 105 5 T 120 5 V10 H0Z"/></svg>')
    return f'''<section class="em-bloco" aria-labelledby="em-h-regua" id="em-niveles"><h2 id="em-h-regua">Qué pasa en cada nivel</h2>
{heroi(br(abs(8 - r["nivel"])) + " m", ("faltan para los 8 m, la cota de evacuación total" if r["nivel"] < 8 else "sobre los 8 m de la evacuación total") + f", con el río en {br(r['nivel'])} m")}
<figure class="em-regua" id="em-regua" data-nivel="{r["nivel"]}" data-hoje="{r["nivel"]}" style="--topo:{pct(r["nivel"])}">
<img src="../assets/emergencia-regua.webp?v={VERSAO}" width="1265" height="681" alt="Ilustración de un barrio ribereño de Asunción con casas bajas y una capilla, con las cotas del río marcadas." loading="lazy" decoding="async">
<div class="agua" aria-hidden="true">{onda}</div>
{linhas}
<div class="alca-agua" id="em-regua-alca" role="slider" tabindex="0" aria-label="Altura del río en la ilustración" aria-valuemin="1" aria-valuemax="10" aria-valuenow="{r["nivel"]}" aria-valuetext="{br(r["nivel"])} m, nivel del {data_br(r["data"])[:5]}"><span class="hoje" id="em-regua-hoje">{br(r["nivel"])} m · {data_br(r["data"])[:5]}</span><i aria-hidden="true"></i></div>
</figure>
<div class="em-regua-chips" role="group" aria-label="Ver cada cota">{chips}</div>
<p class="em-regua-diz" id="em-regua-diz" aria-live="polite"></p>
{ver_mais("Qué pasa en cada cota", f'<ul class="em-cotas">{lista}</ul>')}
<p class="em-fonte" data-curta="Fuente: Municipalidad de Asunción; 8 m y récord: SEN y DMH"><b>Cotas:</b> {e(D["fonte_cotas"])}. <b>Récord:</b> DMH-DINAC. La ilustración es aproximada: muestra la relación entre las cotas y una casa baja típica, no la altura de un barrio en particular.</p></section>'''


# Kit de emergência: ilustração aprovada em 15/12/2026 (imagens-gpt/kit-v1.png, 9 itens, sem texto, vermelho só no
# botiquín). preparar_kit() converte para assets/emergencia-kit.webp; a lista abaixo segue a ordem da ilustração
# (da esquerda para a direita, de cima para baixo), para quem lê e para o leitor de tela.
KIT = [("Mochila", "una por familia, cerca de la puerta"), ("Documentos", "cédula y papeles de la casa, en una bolsa plástica cerrada"),
       ("Remedios", "los de uso diario y las recetas"), ("Celular y batería externa", "cargados, con el cargador"),
       ("Agua", "al menos 2 litros por persona"), ("Linterna", "con pilas de repuesto"), ("Radio a pilas", "para seguir los avisos si no hay luz"),
       ("Abrigo", "una muda de ropa y una campera"), ("Botiquín", "de primeros auxilios")]
KIT_ORIGEM = AQUI.parents[2] / "_opcoes" / "rodada-el-nacional-emergencia-visual" / "imagens-gpt"
KIT_SAIDA = AQUI / "assets" / "emergencia-kit.webp"


def preparar_kit():
    if KIT_SAIDA.exists():
        return True
    for nome in ("kit-v1.webp", "kit-v1.png"):
        if (KIT_ORIGEM / nome).exists():
            from PIL import Image
            im = Image.open(KIT_ORIGEM / nome).convert("RGB")
            im.thumbnail((900, 900))
            im.save(KIT_SAIDA, "WEBP", quality=80, method=6)
            return True
    return False


def bloco_kit():
    lis = "".join(f'<li><span class="t">{e(t)}</span><span class="q">{e(q)}</span></li>' for t, q in KIT)
    fig = ('<img class="em-kit-img" src="../assets/emergencia-kit.webp" alt="" width="1254" height="1254" loading="lazy" decoding="async">'
           if preparar_kit() else "")
    return f'''<section class="em-bloco" aria-labelledby="em-h-kit" id="em-kit"><h2 id="em-h-kit">Prepárate para salir</h2>
<p class="em-lead em-leve">Una mochila lista por familia, cerca de la puerta. Anotá en un papel el 911, el 132, el 141 y el número de un familiar.</p>
<div class="em-kit{" con-img" if fig else ""}">{fig}<ul class="em-lista em-kit-lista">{lis}</ul></div>
<p class="em-fonte" data-curta="Lista de la redacción para el piloto">Lista de la redacción para el piloto, a partir de las recomendaciones habituales de protección civil; se confirma con la SEN antes de publicar.</p></section>'''


def bloco_refugios(R, fonte):
    com = sorted([r for r in R if r.get("lat")], key=lambda r: -(r.get("ocup") or 0))
    lis = "".join(f'<li><button type="button" class="em-ref" data-id="{e(r["id"])}"><span class="t">{e(r["nome"])}</span>'
                  f'<span class="q">{e(" · ".join(x for x in (r.get("zona"), "conteo del " + data_curta(r["ocup_data"]) if r.get("ocup_data") else "sin conteo", "ubicación por verificar" if "VERIFICAR" == r.get("georref") else "") if x))}</span>'
                  f'<span class="n">{mil(r["ocup"]) if r.get("ocup") is not None else "s/d"}<small>familias</small></span></button></li>' for r in com[:8])
    return f'''<section class="em-bloco" aria-labelledby="em-h-ref" id="em-refugios"><h2 id="em-h-ref">Refugios con ubicación</h2>
<p class="em-lead em-leve">{len(com)} de los {len(R)} refugios de la Municipalidad tienen ubicación. Tocá uno para verlo en el mapa.</p>
<p class="em-graf-sub">{len(com)} de los {len(R)} refugios de la Municipalidad tienen ubicación. Tocá uno para verlo en el mapa.</p>
<ul class="em-refs">{lis}</ul>
<p class="em-fonte" data-curta="Fuente: Municipalidad de Asunción, planilla de refugios"><b>Fuente:</b> Municipalidad de Asunción, planilla de refugios del COE (emergencia.asuncion.gov.py). Ubicación: la matriz municipal verificada y las coordenadas que publica el portal municipal de emergencia, solo las que caen dentro de Asunción; los demás refugios quedan sin ubicación hasta que la Municipalidad la publique. Familias: último conteo de cada refugio en la planilla del COE, que la Municipalidad actualiza a mano; revisamos cada 30 minutos. Contactos: los que publica el portal municipal de emergencia.</p></section>'''


PRIORIDADE = ["Concepción", "Pilar", "Alberdi", "Villeta", "Vallemi", "Humaitá"]
# única cota por porto que a imprensa publicou (El Nacional, 14/12/2026); nenhum outro porto ganha cota inventada
COTA_PUBLICADA = {"Concepción": (7.13, "cota de desastre", "monitoreo publicado por El Nacional el 14/12/2026")}


def estado_porto(x):
    """Relação com o normal da estação, só com dado que existe: P90 do dia (Ysyry), cota publicada ou recorde."""
    if x["nome"] in COTA_PUBLICADA and x["nivel"] >= COTA_PUBLICADA[x["nome"]][0]:
        c = COTA_PUBLICADA[x["nome"]]
        return "roja", f"Sobre la {c[1]} de {br(c[0])} m", c[2]
    n = x.get("normal")
    # M1 (Davy, 17/12/2026): o número «sobre lo normal» mede contra a média do dia da DMH, o mesmo em toda a página;
    # a cor laranja continua ligada ao topo do normal (P90), que é quando o nível deixa de ser comum
    if n and x["nivel"] > n["p90"]:
        ref = n.get("media", n["p90"])
        return "naranja", f"{br(x['nivel'] - ref)} m sobre lo normal del día ({br(ref)} m)", "climatología DMH (Ysyry)"
    if n:
        return "normal", f"Dentro de lo normal del día ({br(n['p10'])} a {br(n['p90'])} m)", "climatología DMH (Ysyry)"
    r = x.get("recorde")
    if r and x["nivel"] >= r["nivel"]:
        # a DMH troca a data do recorde no dia; até lá, o recorde da tabela é o antigo, já igualado ou superado
        txt = ("Récord histórico de la estación" if r["data"] == x.get("data") else "Igualó el récord de la estación" if x["nivel"] == r["nivel"]
               else f"Superó el récord de la estación, de {br(r['nivel'])} m")
        return "roja", f"{txt} ({data_br(r['data'])})", "DMH-DINAC"
    if r:
        return "", f"A {br(r['nivel'] - x['nivel'])} m del récord ({br(r['nivel'])} m, {r['data'][:4]})", "DMH-DINAC"
    return "", "", ""


def cartao_porto(x, hoje):
    cor, txt, fonte = estado_porto(x)
    var = x["variacao_cm"]
    velho = "" if x["data"] >= hoje else f' <span class="em-velho">dato del {data_br(x["data"])}</span>'
    rio = "" if x["rio"] == "Río Paraguay" else f'<span class="q">{e(x["rio"])}{velho}</span>'
    if not rio and velho:
        rio = f'<span class="q">{velho.strip()}</span>'
    return (f'<li class="em-porto"><span class="t">{e(x["nome"])}</span><span class="m">{br(x["nivel"])} m</span><span class="v">{"+" if var >= 0 else "−"}{abs(var)} cm</span>'
            f'{rio}'
            + (f'<span class="em-estado {cor}">{e(txt)}</span><span class="q f">{e(fonte)}</span>' if txt else "") + "</li>")


def bloco_portos(D):
    P = [x for x in D.get("portos", []) if not x["nome"].startswith("Asunci") and "Brasil" not in x["nome"]]
    if not P:
        return ""
    hoje = D["rio"]["data"]
    pri = [x for n in PRIORIDADE for x in P if x["nome"] == n]
    resto = [x for x in P if x not in pri]
    velho = "" if D["fontes"].get("altura_do_dia", {}).get("ok") else f' <span class="em-velho">dato del {data_hora(D["portos_dado_de"])}</span>'
    return f'''<section class="em-bloco" aria-labelledby="em-h-portos" id="em-portos"><h2 id="em-h-portos">Otros puertos</h2>
<p class="em-lead em-leve">Altura de hoy en los puertos que mide Meteorología, con la comparación que cada estación permite.{velho}</p>
<p class="em-graf-sub">Altura del {data_curta(hoje)} y cambio en 24 h. Todos en el río Paraguay, salvo que se indique.</p>
<ul class="em-portos">{"".join(cartao_porto(x, hoje) for x in pri)}</ul>
<ul class="em-portos" id="em-portos-resto" hidden>{"".join(cartao_porto(x, hoje) for x in resto)}</ul>
<button type="button" class="em-tel-mas" data-mostrar="em-portos-resto" aria-expanded="false" aria-controls="em-portos-resto"><span class="t">Ver los otros {len(resto)} puertos</span>{ic3("chev")}</button>
<p class="em-fonte" data-curta="Fuente: DMH-DINAC, tabla diaria de los puertos"><b>Fuente:</b> {e(D.get("fonte_portos", "DMH-DINAC"))}, consultada el {data_hora(D["coletado_em"])}. Lo normal del día existe solo para Asunción, Alberdi, Bahía Negra y Concepción (climatología DMH, Ysyry). No hay cotas oficiales publicadas por puerto: solo se cita la de Concepción que publicó la prensa.</p></section>'''


def bloco_tarjeta(D):
    r = D["rio"]
    nome = f'el-nacional-rio-paraguay-{r["data"]}.png'
    txt = f'Río Paraguay en Asunción: {br(r["nivel"])} m ({"+" if r["variacao_cm"] >= 0 else "−"}{abs(r["variacao_cm"])} cm en 24 h), lectura del {data_br(r["data"])}. Fuente: DMH-DINAC. El Nacional:'
    from urllib.parse import quote
    return f'''<section class="em-bloco" aria-labelledby="em-h-tarjeta" id="em-tarjeta"><h2 id="em-h-tarjeta">Compartí el dato del día</h2>
<p class="em-lead em-leve">Una tarjeta con la altura del río y la fuente, para mandar por WhatsApp sin pasar rumores.</p>
<img class="em-tarjeta" src="../assets/emergencia-tarjeta.png?v={e(D["coletado_em"][:16].replace(":", ""))}" alt="Tarjeta de El Nacional: río Paraguay en Asunción, {br(r["nivel"])} m, lectura del {data_br(r["data"])}. Fuente: DMH-DINAC." width="1080" height="1350" loading="lazy">
<div class="em-acoes"><a class="em-bt" id="em-wa" href="https://wa.me/?text={quote(txt + " https://elnacional.com.py/emergencia/")}" data-texto="{e(txt)}" rel="noopener">Compartir en WhatsApp</a>
<a class="em-bt sec" href="../assets/emergencia-tarjeta.png" download="{nome}">Descargar</a></div></section>'''


def bloco_barrio():
    sug = "".join(f'<button type="button">{n}</button>' for n in ["Tacumbú", "Chacarita", "Bañado Norte", "Sajonia", "Lambaré"])
    return f'''<section class="em-bloco em-barrio" aria-labelledby="em-h-barrio"><h2 id="em-h-barrio">¿Qué pasa en mi barrio?</h2>
<p class="em-lead em-leve">Río, refugios, luz y agua, en una respuesta. Cada frase con su fuente.</p>
<form class="em-busca" id="em-busca" role="search"><label for="em-barrio" class="sr">Tu barrio o ciudad</label><input id="em-barrio" name="barrio" type="search" autocomplete="off" placeholder="Escribí tu barrio" enterkeyhint="search"><button class="em-bt" type="submit">Buscar</button></form>
<div class="em-sug" aria-label="Barrios con datos">{sug}</div>
<div class="em-resp" id="em-resp" hidden aria-live="polite"></div>
<p class="em-fonte">Guardamos tu barrio solo en este teléfono, para mostrarlo primero la próxima vez.</p></section>'''


def bloco_luz():
    luz = [("550.000", 100, "pico<br>08–09/12"), ("110.000", 20, "11/12"), ("68.000", 12.4, "13/12<br>18:00"), ("60.000", 10.9, "14/12"), ("~10.000", 1.8, "meta<br>16/12")]
    barras = "".join(f'<div class="{"meta" if "meta" in r else ""}" style="height:{max(h, 3)}%"><span>{v}</span></div>' for v, h, r in luz)
    eixo = "".join(f"<span>{r}</span>" for _, _, r in luz)
    return f'''<section class="em-bloco" aria-labelledby="em-h-luz"><h2 id="em-h-luz">Luz y agua: lo prometido y lo cumplido</h2>
<p class="em-graf-sub">Usuarios de la ANDE sin luz en Asunción y Central, según la propia ANDE.</p>
<div class="em-luz" role="img" aria-label="Usuarios sin luz: 550.000 en el pico del 08 y 09/12; 110.000 el 11/12; 68.000 el 13/12; 60.000 el 14/12; meta de unos 10.000 para el 16/12">{barras}</div><div class="em-eixo-luz" aria-hidden="true">{eixo}</div>
<ul class="em-prom">
<li><span class="p">Prometió 90% de reposición para el jueves 10/12</span><span class="r nao">Logró 75%</span><span class="q">ANDE, 11/12/2026, según el diario Hoy</span></li>
<li><span class="p">Prometió 495.000 reconexiones para el sábado 12/12</span><span class="r nao">No cumplió</span><span class="q">ANDE; ABC, 13/12/2026</span></li>
<li><span class="p">Promete unas 50.000 reconexiones para el miércoles 16/12</span><span class="r esp">Se verifica el 16/12</span><span class="q">ANDE, 14/12/2026, según Última Hora</span></li>
<li><span class="p">De 8.000 a 10.000 hogares, sin luz al menos hasta el sábado 19/12</span><span class="r esp">Sin fecha</span><span class="q">ANDE, en la misma conferencia del 14/12/2026</span></li></ul>
<h3 class="em-sub">Agua</h3>
<ul class="em-prom">
<li><span class="p">ESSAP: unos 204.000 usuarios sin agua en el pico</span><span class="r">60% del total</span><span class="q">ESSAP, según Última Hora, 09/12/2026</span></li>
<li><span class="p">ESSAP: 89% del servicio restablecido; unos 26.920 usuarios sin agua</span><span class="r">10/12</span><span class="q">ESSAP, según el diario Hoy, 10/12/2026 · no hay dato público más nuevo</span></li></ul>
<button type="button" class="em-tel-mas" data-abrir="numeros"><span class="t">Teléfonos para reclamar</span>{ic3("chev")}</button>
<p class="em-fonte" data-curta="Fuente: ANDE y ESSAP, según la prensa"><b>Fuente:</b> ANDE y ESSAP, en sus comunicados y conferencias, según ABC, Última Hora, el diario Hoy y Reuters. Meta del 16/12: 60.000 menos las 50.000 reconexiones prometidas (cálculo de la redacción). Ni la ANDE ni la ESSAP publican datos por calle.</p></section>'''


def bloco_minuto(D):
    itens = []
    a = D.get("aviso")
    if a:
        itens.append((a["emitido"][:10], a["emitido"][11:16], f'Meteorología emite un aviso de tormentas{" (N° " + a["numero"] + ")" if a.get("numero") else ""}',
                      f'{a["titulo"]}. {("Departamentos: " + a["departamentos"] + ".") if a.get("departamentos") else ""}', f'DMH-DINAC, {data_hora(a["emitido"])}'))
    r, rec = D["rio"], recorde_rio(D)
    rec_txt = (f'Es un nuevo récord: el de 1983 era de {br(RECORDE_1983["nivel"])} m.' if rec["novo"] and rec["data"] == r["data"]
               else f'Igualó el récord de {br(rec["nivel"])} m, del {data_br(rec["data"])}.' if rec["igualado"] == r["data"]
               else f'El récord es de {br(rec["nivel"])} m ({data_br(rec["data"])}).')
    itens.append((r["data"], "", f'El río Paraguay llega a {br(r["nivel"])} m en Asunción', f'{"Subió" if r["variacao_cm"] >= 0 else "Bajó"} {abs(r["variacao_cm"])} cm en un día. {rec_txt}',
                  f'DMH-DINAC, lectura del {data_br(r["data"])}'))
    itens += TL_FIXO
    itens.sort(key=lambda x: (x[0], x[1] or "00:00"), reverse=True)
    li = "".join(f'<li><div class="h"><b>{data_br(d)}{", " + h if h else ""}</b></div>'
                 f'<h3>{e(t)}</h3><p>{e(p)}</p><p class="src">Fuente: {e(s)}</p></li>' for d, h, t, p, s in itens)
    return f'''<section class="em-bloco" aria-labelledby="em-h-min"><h2 id="em-h-min">Minuto a minuto</h2>
<p class="em-lead em-leve">Cada dato con la fecha, la fuente oficial y la firma de la redacción. La hora aparece cuando la fuente la publica.</p>
<p class="em-graf-sub em-tl-selo">{IC_OK}Cada hecho, verificado por la redacción.</p>
<ol class="em-tl">{li}</ol>
<p class="em-fonte" data-curta="Piloto con hechos reales del 08 al 15/12/2026">Piloto: hechos, fechas y fuentes reales de publicaciones del 08 al 15/12/2026. La marca de verificación muestra cómo se verá la firma de la redacción.</p></section>'''


def tel(num, nome, nota=""):
    """Um componente só para telefone (régua visual, item 16): a linha inteira é o link, nome à esquerda e número à
    direita no mesmo tamanho e peso em todo o painel; WhatsApp abre o wa.me."""
    dig = num.replace(" ", "")
    href = f"https://wa.me/595{dig[1:]}" if "WhatsApp" in nome else f"tel:{dig}"
    q = f'<span class="q">{e(nota)}</span>' if nota else ""
    return f'<li><a class="em-tel" href="{href}"><span class="t">{e(nome)}</span><span class="n">{num}</span>{q}</a></li>'


def bloco_numeros():
    li = "".join(tel(n, t, q) for n, t, q in NUMEROS)
    return f'''<section class="em-bloco" aria-labelledby="em-h-num" id="numeros"><h2 id="em-h-num">Números de emergencia</h2>
<ul class="em-tels">{li}</ul>
<p class="em-fonte" data-curta="Tu ubicación no sale del teléfono. Números conferidos el 15/12/2026">Tu ubicación no sale del teléfono. Números conferidos el 15/12/2026 en fuentes oficiales y en la prensa (ANDE, ESSAP, Sistema 911, CBVP). Avisos de la SEN en sen.gov.py; refugios en emergencia.asuncion.gov.py.</p></section>'''


def bloco_ajuda():
    pts = "".join(f'<li>{e(n)}{"<small>" + e(q) + "</small>" if q else ""}</li>' for n, q in AJUDA_PONTOS)
    return f'''<section class="em-bloco" aria-labelledby="em-h-ajuda"><h2 id="em-h-ajuda">Cómo ayudar</h2>
<p class="em-aviso-golpe"><b>La Municipalidad no recibe dinero.</b> Desconfiá de cuentas o alias que circulan por mensajes.</p>
<p class="em-graf-sub">Puntos oficiales para donar en especie:</p>
<ul class="em-pontos">{pts}</ul>
{ver_mais("Qué se necesita y dónde donar dinero", '<p class="em-vm-p"><b>Qué se necesita:</b> agua, alimentos no perecederos, leche en polvo, ropa, calzados, frazadas, pañales, toallas higiénicas, productos de limpieza, chapas, lonas, puntales y guantes.</p><p>Para donar dinero, indica organizaciones autorizadas: ADRA, Fe y Alegría, Hábitat para la Humanidad, Pastoral Social, TECHO y UNICEF. Para ser voluntario: sección «Quiero ser voluntario» de emergencia.asuncion.gov.py.</p>')}
<p class="em-fonte"><b>Fuente:</b> Municipalidad de Asunción, lista oficial publicada por ABC el 14/12/2026.</p></section>'''


# Portos: posição aproximada (centro da cidade do porto), marcada "aprox." no mapa. Fonte das coordenadas: OpenStreetMap.
PORTO_COORD = {"Bahía Negra": (-20.23, -58.17), "Fuerte Olimpo": (-21.04, -57.87), "Isla Margarita": (-21.66, -57.91), "Vallemi": (-22.15, -57.95),
               "Concepción": (-23.41, -57.44), "Puerto Antequera": (-24.08, -57.2), "Rosario": (-24.45, -57.12), "Asunción": (-25.281, -57.637),
               "Ita Enramada": (-25.37, -57.64), "Villeta": (-25.5, -57.56), "Alberdi": (-26.19, -58.15), "Pilar": (-26.86, -58.3), "Humaitá": (-27.07, -58.52)}
# Rótulos dos barrios afetados (posição aproximada do nome; a hachura vem dos limites de barrio do OSM).
ROTULOS = [("Bañado Norte", -25.252, -57.598), ("Chacarita", -25.279, -57.630), ("Tacumbú", -25.306, -57.633), ("Bañado Sur", -25.322, -57.645)]
FAMILIAS_ZONA = {"Bañado Norte": 2653, "Chacarita": 375, "Bañado Sur": 3667}


def ler_refugios():
    R = json.loads((AQUI / "assets" / "emergencia-refugios.json").read_text(encoding="utf-8"))
    return R["refugios"], R["fonte"]


def juntar_ocupacao(R, D):
    """P7 (Davy, 17/12/2026): cada refúgio do mapa ganha o último conteo de famílias da planilha do COE e o contato que
    o portal municipal publica (lidos pelo coletor a cada 30 min). Casa pelo ID e, sem ID, pelo nome."""
    O = D.get("refugios_ocupacao") or {}
    por = O.get("por_refugio") or []
    # desde 17/12/2026 a lista inteira vem da planilha ao vivo (103 refúgios), com as coordenadas que o coletor achou
    # (matriz verificada e portal municipal, só dentro de Asunción); refúgio sem ID ganha um a partir do nome
    if por and any("lat" in x for x in por):
        out = []
        for k, x in enumerate(por):
            rid = x.get("id") or "SN-" + re.sub(r"[^a-z0-9]+", "-", _norm(x["nome"])).strip("-")[:40]
            out.append({"id": rid, "nome": x["nome"], "familias": x.get("capacidade"), "zona": x.get("zona") or "",
                        "georref": x.get("georref") or "", "lat": x.get("lat"), "lon": x.get("lon"),
                        "ocup": x.get("familias"), "ocup_data": x.get("data"), "contatos": x.get("contatos") or [], "ocup_ok": True})
        return out
    ids = {x["id"]: x for x in por if x.get("id")}
    nomes = {_norm(x["nome"]): x for x in por}
    out = []
    for r in R:
        x = ids.get(r.get("id")) or nomes.get(_norm(r["nome"]))
        out.append(dict(r, ocup=x["familias"] if x else None, ocup_data=x["data"] if x else None,
                        contatos=x["contatos"] if x else [], ocup_ok=bool(x)))
    return out


def ocup_atual(D):
    O = D.get("refugios_ocupacao") or {}
    a = O.get("atual")
    return dict(a, dado_de=O.get("dado_de"), ok=O.get("ok", True)) if a and a.get("familias") else None


def tel_br(t):
    return f"{t[:4]} {t[4:7]} {t[7:]}" if len(t) == 10 else t


def dados_mapa(D, R):
    portos = [{"nome": x["nome"], "lat": PORTO_COORD[x["nome"]][0], "lon": PORTO_COORD[x["nome"]][1], "nivel": x["nivel"],
               "variacao_cm": x["variacao_cm"], "data": x["data"]} for x in D.get("portos", []) if x["nome"] in PORTO_COORD]
    if not any(p["nome"] == "Asunción" for p in portos):
        r = D["rio"]
        portos.append({"nome": "Asunción", "lat": -25.281, "lon": -57.637, "nivel": r["nivel"], "variacao_cm": r["variacao_cm"], "data": r["data"]})
    refs = [{k: r[k] for k in ("id", "nome", "familias", "zona", "georref", "lat", "lon")} for r in R if r.get("lat")]
    return {"refugios": refs, "portos": portos, "rotulos": ROTULOS, "familias_zona": FAMILIAS_ZONA}


# T1 «Fuente en un toque» (escolha do Davy, rodada de 15/12/2026): cada seção fica com título, o visual e uma linha.
# Sai a frase de apoio sob o título; a fonte vira um botão com o nome curto da fonte, que abre o método ali mesmo;
# o minuto a minuto mostra 4 fatos e um botão para os anteriores.
RE_LEVE = re.compile(r'<p class="em-lead em-leve"[^>]*>.*?</p>\n?', re.S)
RE_FONTE = re.compile(r'<p class="em-fonte"(?: data-curta="([^"]*)")?>(.*?)</p>', re.S)


def fonte_curta(htm):
    t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", htm)).strip()
    t = re.sub(r"^(Fuente|Cotas):\s*", "", t)
    t = re.split(r", | \(", t.split(". ")[0].split(" · ")[0])[0]
    return t if len(t) <= 70 else t[:68].rsplit(" ", 1)[0] + "…"


RE_DATA_TX = re.compile(r"(?<![\d/])(\d{1,2})/(\d{1,2})(?:/(\d{4}))?(?![\d/])")


def datas_curtas(htm):
    """Um formato de data no painel inteiro (régua visual, 15/12/2026): "15 dic.", com o ano só se não for o corrente.
    Mexe só no texto visível, nunca em atributo, script ou estilo."""
    ano = str(dt.date.today().year)

    def um(m):
        d, mes, a = int(m.group(1)), int(m.group(2)), m.group(3)
        if not (1 <= d <= 31 and 1 <= mes <= 12):
            return m.group(0)
        return f"{d} {MES[mes - 1]}" + (f" {a}" if a and a != ano else "")
    partes = re.split(r"(<script\b.*?</script>|<style\b.*?</style>|<[^>]+>)", htm, flags=re.S)
    # a abreviatura do mês já tem ponto: «19/12.» não vira «19 dic..»
    um_texto = lambda x: re.sub(r"(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\.\.", r"\1.", RE_DATA_TX.sub(um, x))
    return "".join(x if i % 2 else um_texto(x) for i, x in enumerate(partes))


def enxugar(htm):
    htm = RE_LEVE.sub("", htm)
    htm = re.sub(r'<p class="em-fonte">Guardamos tu barrio.*?</p>', "", htm, flags=re.S)

    def bt(m):
        # régua visual, item 25: a fonte é uma linha miúda no pé da seção (data-curta, escrita à mão em cada bloco);
        # tocar na linha abre o método inteiro ali mesmo. Sem pílula e sem rótulo repetido em cada seção.
        curta, texto = m.group(1), m.group(2)
        if not curta:
            return f'<p class="em-fonte-lin">{texto}</p>'
        return (f'<button type="button" class="em-fonte-lin em-fonte-bt" aria-expanded="false">{curta}. {ic3("chev")}</button>'
                f'<p class="em-fonte aberta" hidden>{texto}</p>')
    htm = RE_FONTE.sub(bt, htm)

    def tl(m):
        itens = m.group(1).split("</li>")[:-1]
        if len(itens) <= 4:
            return m.group(0)
        resto = [i.replace("<li>", "<li hidden>", 1) for i in itens[4:]]
        return (f'<ol class="em-tl">{"</li>".join(itens[:4] + resto)}</li></ol>'
                f'<button type="button" class="em-tel-mas em-mais-tl"><span class="t">Ver los {len(resto)} anteriores</span>{ic3("chev")}</button>')
    return datas_curtas(re.sub(r'<ol class="em-tl">(.*?)</ol>', tl, htm, flags=re.S))


# ------------------------------------------------------------------ frente C (rodada de 15/12/2026, escolha do Davy)
# P3 «Mapa primero com abas» + G1 (gráfico comparativo até 60 dias): o mapa de crise M3 (MapLibre + PMTiles do Paraguai)
# abre a página; a folha tem um título, um «Seguir» só e quatro abas (Ahora, Qué hacer, Mi barrio, Más). Tudo o que era
# bloco solto (régua, portos, luz, minuto a minuto, kit, ajuda, tarjeta, números, fontes) vai recolhido em «Más», numa
# lista de um estilo só. Página no celular: 11.033 px antes; medida depois no teste. Rodada em
# _opcoes/rodada-el-nacional-emergencia-enxuta/ (fora do git).
# mapa do Paraguai no R2 da Synapsis (bucket mapas-base, OK do Davy em 15/12/2026); CORS só para localhost:5199 e synapsisworks.com
PMTILES_URL = "https://mapas.synapsisworks.com/paraguai/paraguai-20261012-z14.pmtiles"
IC3 = {
    "rio": '<path d="M3 9c2 0 2-1.5 4.5-1.5S9.5 9 12 9s2-1.5 4.5-1.5S18.5 9 21 9M3 14c2 0 2-1.5 4.5-1.5S9.5 14 12 14s2-1.5 4.5-1.5S18.5 14 21 14M3 19c2 0 2-1.5 4.5-1.5S9.5 19 12 19s2-1.5 4.5-1.5S18.5 19 21 19"/>',
    "lupa": '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    "chev": '<path d="m6 9 6 6 6-6"/>',
    "pin": '<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    "tel": '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
}


IC_CAMADA = {  # traço de 24 px, o mesmo desenho dos ícones do painel
    "lluvia": '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    "rios": '<path d="M2 9c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0M2 15c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0"/>',
    "refugios": '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    "familias": '<circle cx="9" cy="8" r="3"/><path d="M3 20c.8-3.5 3.2-5.5 6-5.5s5.2 2 6 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.6c2.6.2 4.4 2 5 5.4"/>',
    "alerta": '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    "satelite": '<path d="M4 14c2-1.6 4-1.6 6 0s4 1.6 6 0 3-1.2 4 0"/><path d="M4 19c2-1.6 4-1.6 6 0s4 1.6 6 0 3-1.2 4 0"/><path d="M13 3l3 3-3 3-3-3z"/><path d="M8 4l2 2M16 9l2 2"/>',
}


def ic3(n):
    return f'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">{IC3[n]}</svg>'


def ler_previsoes():
    """Fontes novas (17/12/2026): chuva prevista (ECMWF + GFS), rio previsto (INA), famílias da SEN e população do INE,
    juntas por juntar_previsoes.py em assets/emergencia-previsoes.json. Sem o arquivo, o painel segue como antes."""
    p = AQUI / "assets" / "emergencia-previsoes.json"
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    except ValueError:
        return {}


MESES_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
            "noviembre", "diciembre"]
AVISO_PREV = "Es un pronóstico. Las alertas oficiales son de Meteorología y de la Secretaría de Emergencia Nacional."
IC_INFO = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'


def bloco_rio_previsto(P, agora):
    """R1 (Davy, 17/12/2026, rodada _opcoes/rodada-chuva-prevista-2026-12-16/): a previsão do INA fica logo no começo
    da aba Ahora, em branco e fora do vermelho (o vermelho é só do alerta oficial), no formato P1: a SUBIDA prevista,
    nunca a altura (os zeros das réguas de Pilcomayo e de Asunción diferem). Só aparece com a calibração das réguas em
    dia e antes de "valido_ate"; o v6-emergencia.js esconde quando vence sem recarregar."""
    r = (P or {}).get("rio")
    if not r or not r.get("subida") or not r.get("calibrado") or not vigente(r.get("valido_ate", ""), agora):
        return ""
    sb = r["subida"]
    ate = f'{int(sb["ate"][8:10])} de {MESES_ES[int(sb["ate"][5:7]) - 1]}'
    verbo = "subir" if sb["central"] >= 0 else "bajar"
    corr = r.get("corrida") or ""
    return (f'<section class="em-prev-rio" id="em-prev-rio" data-vence="{e(r["valido_ate"])}" aria-label="Pronóstico del río">'
            f'<h3 class="em-h3">El río frente a Asunción puede {verbo} {br(abs(sb["central"]), 1)} m en {sb["dias"]} días</h3>'
            f'<p class="em-prev-faixa">Puede {verbo} entre {br(sb["min"], 1)} y {br(sb["max"], 1)} m hasta el {ate}.</p>'
            f'<p class="em-prev-avi">{IC_INFO}<span>{AVISO_PREV}</span></p>'
            f'<p class="em-prev-fte">{e(r.get("fonte", ""))} · corrida del {corr[8:10]}/{corr[5:7]}</p></section>')


def aba_ahora(D, P=None, agora=None):
    """R1 · Ahora: o trio e a idade moram na faixa de estado (alto da folha). Aqui: uma frase com a comparação e a
    previsão datada, o gráfico de 60 dias com título que conclui, a cifra de famílias (D1: só as 6.935 deslocadas) e a
    fonte num toque, com as ressalvas dentro."""
    r, N = D["rio"], D.get("normal")
    # M1 (Davy, 17/12/2026): contra a média do dia da DMH, o mesmo número do porto e da linha do gráfico
    acima = (f'Está {br(r["nivel"] - N["media"])} m por encima de lo normal para el {data_curta(r["data"])} ({br(N["media"])} m). '
             if N and N.get("media") is not None and r["nivel"] > N["media"] else "")
    s = D["serie"]
    sub30 = r["nivel"] - s[-31][1] if len(s) > 31 else 0
    tit = f"Subió más de {int(sub30)} m en un mes" if sub30 >= 1 else ("Bajó en el último mes" if sub30 <= -1 else "Nivel de los últimos 60 días")
    c = CIFRA
    return f'''<section class="em-aba" data-a="ahora" id="em-a-ahora" role="tabpanel" aria-labelledby="em-t-ahora">
<h2 class="sr">El río ahora</h2>
<p class="em-aviso-fonte" id="em-aviso-fonte"{"" if D.get("aviso_fonte") else " hidden"}>{e(D.get("aviso_fonte") or "")}</p>
{f'<p class="em-frase">{acima.strip()}</p>' if acima else ""}
{bloco_rio_previsto(P, agora or dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))))}
<div class="em-graf"><h3 class="em-h3">{tit}</h3><p class="em-graf-sub" id="em-g1-per">Nivel diario en Asunción, últimos 60 días. Arrastrá el dedo para ver cada día.</p><div class="em-g" id="em-g1"></div></div>
{linha_familias(D)}
<p class="em-fonte" data-curta="Fuente: DMH-DINAC y Municipalidad de Asunción"><b>Río:</b> DMH-DINAC, tabla diaria del puerto de Asunción. Lo normal para la fecha es el promedio de ese día en la climatología diaria de la DMH (Ysyry). <b>Cotas:</b> 5,50 m, cota crítica y alerta roja de la Municipalidad; 8 m, evacuación total según la SEN, citada por la prensa (no hay resolución publicada). <b>Familias:</b> {fonte_familias(D)}</p>
</section>'''


def fonte_familias(D):
    a, c = ocup_atual(D), CIFRA
    if not a:
        return f'{e(c["fonte"])}, {data_br(c["data"])}: {e(c["zonas"])}.'
    sem = f' {a["sem_conteo"]} refugios no tienen conteo; el portal municipal muestra {mil(a["muni_familias"])} porque para ellos suma la capacidad prevista.' if a["sem_conteo"] else ""
    return (f'planilla de refugios del COE (Municipalidad de Asunción), último conteo de cada uno de los {a["refugios"]} refugios, '
            f'del {data_curta(a["desde"])} al {data_curta(a["ate"])}; personas estimadas con 5 por familia, como la Municipalidad.{sem} '
            f'La DGGRRD informó {mil(c["familias"])} familias desplazadas el {data_br(c["data"])}, contando también las que no fueron a un refugio.')


def linha_familias(D):
    """P7 (Davy, 17/12/2026): o número ao vivo da Municipalidad (famílias nos refúgios, último conteo de cada um) no lugar
    das 6.935 deslocadas de 14/12, que ficam no «Cómo contamos». Sem o dado ao vivo, volta a linha antiga."""
    a, c = ocup_atual(D), CIFRA
    if not a:
        return f'<ul class="em-linhas"><li class="em-linha"><span class="t">Familias desplazadas<small>Asunción, {data_curta(c["data"])}</small></span><b class="v">{mil(c["familias"])}</b></li></ul>'
    velho = "" if a.get("ok") else f' · dato del {data_hora(a["dado_de"])}'
    return (f'<ul class="em-linhas"><li class="em-linha"><span class="t">Familias en refugios de Asunción<small>Unas {mil(a["pessoas"])} personas · '
            f'conteo hasta el {data_curta(a["ate"])}{velho}</small></span><b class="v">{mil(a["familias"])}</b></li></ul>')


def aba_hacer(D, agora):
    """R1 · Qué hacer: a ordem em uma frase, o 911 cheio e o «Adónde ir» antes de rolar (a folha sobe sozinha ao abrir
    a aba no celular, v6-emergencia.js); depois os passos com a validade, os outros números e a lista completa."""
    a = D.get("alerta_rio")
    acao = a["acao"] if a and vigente(a["vigente_hasta"], agora) and a["acao"] in LEAD_HACER else "Informate"
    # uma lista só, sem repetir número (Davy, 16/12/2026: "poderia ser mais organizada"): os principais à vista, com uma
    # linha do que resolver em cada um; o 911 já é o botão grande; o resto da ANDE fica no "Más números"
    curtos = {n for n, _ in TELS}
    curto = dict(TELS)
    tels = "".join(tel(n, curto[n], q if n != "132" else "Rescates, árboles caídos y cables. Si no atiende, llamá al 911.")
                   for n, t, q in NUMEROS if n in curtos and n != "911")
    todos = "".join(tel(n, t, q) for n, t, q in NUMEROS if n not in curtos)
    return f'''<section class="em-aba" data-a="hacer" id="em-a-hacer" role="tabpanel" aria-labelledby="em-t-hacer" hidden>
<h2 class="sr">Qué hacer</h2>
<p class="em-lead" id="em-hacer-lead">{e(LEAD_HACER[acao])}</p>
<a class="em-911" href="tel:911">{ic3("tel")}Llamá al 911</a>
<h3 class="em-h3">Adónde ir</h3>
<p class="em-graf-sub">Los 3 más cerca de donde estás.</p>
<div class="em-perto" id="em-perto"><button type="button" class="em-perto-bt" id="em-perto-bt" data-sem-rolar>{ic3("pin")}<span>Ver los 3 refugios más cerca</span></button>
<p class="em-perto-st" id="em-perto-st" aria-live="polite" hidden></p>
<div class="em-perto-alt" id="em-perto-alt" hidden><label class="sr" for="em-perto-sel">Tu barrio</label><select id="em-perto-sel" class="em-perto-sel"></select><button type="button" class="em-perto-mapa" id="em-perto-mapa"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">{IC_CAMADA["refugios"]}</svg><span>Ver todos en el mapa</span></button></div>
<ol class="em-perto-l" id="em-perto-l" hidden></ol></div>
<div class="em-faixas" id="em-faixas">{faixa_rio(D, agora)}{faixa_aviso(D, agora)}</div>
<h3 class="em-h3">Otros números</h3>
<ul class="em-tels" aria-label="Teléfonos de emergencia">{tels}</ul>
<details class="em-mais-i em-todos" id="em-m-numeros"><summary><span>Más números de la ANDE<small>WhatsApp y denuncias de cobro</small></span><span aria-hidden="true"></span>{ic3("chev")}</summary>
<div class="dentro"><ul class="em-tels">{todos}</ul></div></details>
<p class="em-fonte" data-curta="Fuente: Municipalidad de Asunción y Sistema 911">Refugios: planilla municipal de refugios, con el último conteo de familias de cada uno y el contacto que publica la Municipalidad. Tu ubicación no sale del teléfono. Números conferidos el 15/12/2026 en fuentes oficiales y en la prensa (ANDE, ESSAP, Sistema 911, CBVP). Lista de la redacción para el piloto, a partir de las recomendaciones habituales de protección civil.</p>
</section>'''


def aba_barrio():
    sug = "".join(f'<button type="button">{n}</button>' for n in ["Tacumbú", "Sajonia", "Jara", "Lambaré", "Villa Elisa", "Ñemby"])  # Chacarita e Bañados: nas linhas por zona, logo abaixo (R1, cada dado uma vez)
    zonas = [("Bañado Sur", 3667), ("Bañado Norte", 2653), ("Chacarita", 375)]
    lis = "".join(f'<li><button type="button" class="em-linha em-zona" data-b="{e(n)}"><span class="t">{e(n)}</span><b class="v">{mil(v)}</b>{ic3("chev")}</button></li>' for n, v in zonas)
    lis += f'<li class="em-linha"><span class="t">Sin zona registrada</span><b class="v">{mil(240)}</b></li>'
    return f'''<section class="em-aba em-barrio" data-a="barrio" id="em-a-barrio" role="tabpanel" aria-labelledby="em-t-barrio" hidden>
<h2 class="sr">¿Qué pasa en mi barrio?</h2>
<form class="em-busca" id="em-busca" role="search"><label for="em-barrio" class="em-busca-rot">Buscá tu barrio o ciudad</label><span class="em-busca-campo">{ic3("lupa")}<input id="em-barrio" name="barrio" type="search" role="combobox" aria-autocomplete="list" aria-controls="em-auto" aria-expanded="false" autocomplete="off" placeholder="Ej.: Tacumbú, Lambaré" enterkeyhint="search"></span><ul class="em-auto" id="em-auto" role="listbox" aria-label="Barrios y ciudades" hidden></ul></form>
<div class="em-sug" aria-label="Barrios con datos">{sug}</div>
<datalist id="em-barrios-l">{"".join(f'<option value="{e(b["nome"] + (", " + b["cidade"] if b.get("fora") and b.get("cidade") else ""))}" data-c="{e(b["cidade"] if b.get("fora") and b.get("cidade") else ("Ciudad" if b.get("fora") else "Asunción"))}">' for b in sorted(BARRIOS["barrios"], key=lambda b: (bool(b.get("fora") and b.get("cidade")), _norm(b["nome"]))))}</datalist>
<div class="em-resp" id="em-resp" hidden aria-live="polite"></div>
<h3 class="em-h3">Familias desplazadas por zona</h3>
<p class="em-graf-sub">Asunción, {data_curta(CIFRA["data"])}</p>
<ul class="em-linhas">{lis}</ul>
<p class="em-fonte" data-curta="Fuente: Municipalidad de Asunción (DGGRRD)">{e(CIFRA["fonte"])}, {data_br(CIFRA["data"])}. La zona de cada barrio la asignó la redacción a partir del portal municipal; en producción sale del mapa de barrios del INE. Guardamos tu barrio solo en este teléfono, para mostrarlo primero la próxima vez.</p>
</section>'''



def aba_asuncion():
    """Modo Asunción, V2 «Claro de ponta a ponta» com as cores C1 (Davy, 18/12/2026; régua F5-1 de 17/12): a altura do
    rio que a pessoa arrasta redesenha a água em Asunción, com a faixa de incerteza, o histórico desde 1904, os barrios
    e a bajante. v6-emergencia-asuncion.js monta tudo na primeira vez que a aba abre; no computador, o mapa cobre o mapa
    do país enquanto a aba está aberta. A fonte é a linha «Fuente» da própria tela, que abre o «Cómo se calculó»."""
    return '''<section class="em-aba em-asu" data-a="asuncion" id="em-a-asuncion" role="tabpanel" aria-labelledby="em-t-asuncion" hidden>
<h2 class="sr">El río y Asunción: hasta dónde llega el agua</h2>
<div data-f5v><p class="em-fonte">Cargando el mapa de Asunción…</p></div>
</section>'''


def mais_item(id_, tit, sub, htm, aberto=False, valor=""):
    """M1 «Lista que já diz o número» (escolha do Davy, rodada de 15/12/2026): a linha mostra o dado à direita antes de
    abrir; aberta, a seção começa pelo número ou pelo gráfico."""
    v = f'<b class="em-mais-v">{valor}</b>' if valor else '<span aria-hidden="true"></span>'
    return (f'<li><details class="em-mais-i" id="em-m-{id_}"{" open" if aberto else ""}><summary><span>{tit}<small>{sub}</small></span>{v}{ic3("chev")}</summary>'
            f'<div class="dentro">{htm}</div></details></li>')


def heroi(num, ctx):
    return f'<p class="em-cifra-n"><b>{num}</b><span>{ctx}</span></p>'


def ver_mais(rot, htm):
    """O texto longo da seção fica atrás de «Ver más», no mesmo lugar (régua visual, item 24)."""
    return f'<details class="em-vermas"><summary>{rot}{ic3("chev")}</summary><div>{htm}</div></details>'


def bloco_cmp(CH, D):
    """G1: 2026 forte no marinho; 1983, 1992 e 2015 em cinza com o ano no fim da linha; uma anotação por cheia, no pico;
    eixo de 0 a 10 m e de -30 a 60 dias (1983 chega ao pico no dia 188: nota no canto). Título com a conclusão."""
    r = D["rio"]
    d7 = (dt.date.fromisoformat(r["data"]) - dt.date.fromisoformat("-".join(reversed(CH["cruzou_2026"].split("/"))))).days
    p15 = {p[0]: p[1] for p in CH["cheias"]["2015"]["pts"]}.get(d7)
    mais = all(r["nivel"] > ({p[0]: p[1] for p in c["pts"]}.get(d7) or 99) for c in CH["cheias"].values())
    tit = "Sube más rápido que en las tres grandes crecidas" if mais else "Cómo va contra las tres grandes crecidas"
    # R1: o 7,30 m já está na faixa de estado; aqui só a diferença (cada dado uma vez)
    sub = (f'{d7} días después de pasar 5,50 m: {round(abs(r["nivel"] - p15) * 100)} cm {"más" if r["nivel"] >= p15 else "menos"} que en 2015 ({br(p15)} m).'
           if p15 else f'{d7} días después de pasar 5,50 m.')
    return (f'<p class="em-graf-tit">{tit}</p><p class="em-graf-sub">{sub}</p>'
            f'<p class="em-graf-lei em-g2-dia" id="em-g2-l"></p><div class="em-g" id="em-g2"></div>'
            f'<p class="em-graf-sub">En 2026 el río pasó 5,50 m el {e(CH["cruzou_2026"])}; la crecida de 1983 empezó en noviembre de 1982. <button type="button" class="em-link em-de-novo" id="em-g2-de-novo" hidden>Ver de nuevo</button></p>'
            f'<p class="em-fonte" data-curta="Fuente: DMH-DINAC, serie diaria de Asunción, 1982 a 2026"><b>Fuente:</b> serie diaria de la DMH-DINAC para el puerto de Asunción, de 1982 a 2026, descargada el 15/12/2026. El pico de 2026 todavía no llegó: por eso cada crecida se alinea por el día en que pasó la cota crítica.</p>')


def sem_cabeca(htm):
    """Os blocos antigos entram em «Más» sem o próprio <section>/<h2> (o título é o do item da lista)."""
    htm = re.sub(r'^<section[^>]*>(?:<div class="em-linha-tit">)?<h2[^>]*>.*?</h2>(?:</div>)?', "", htm.strip(), flags=re.S)
    return re.sub(r"</section>$", "", htm)


ANO = json.loads((AQUI / "assets" / "emergencia-ano.json").read_text(encoding="utf-8")) if (AQUI / "assets" / "emergencia-ano.json").exists() else None
NORMAL_ANO = json.loads((AQUI / "assets" / "emergencia-normal-ano.json").read_text(encoding="utf-8"))


def bloco_ano(D):
    """N1 (Davy, 17/12/2026): 2026 dia a dia contra o promedio de cada mês de 1904 a 2024 (Anuario Hidrológico 2024 da
    DMH, tabla 3.7), com o récord de 1983. Navegável (v6-emergencia.js, desenharAno)."""
    rec = recorde_rio(D)
    maior = (f'El {data_br(rec["igualado"])} el río igualó la mayor crecida registrada: {br(rec["nivel"])} m, del {data_br(rec["data"])}.' if rec["igualado"]
             else f'La mayor crecida registrada llegó a {br(rec["nivel"])} m el {data_br(rec["data"])}.')
    return (f'<p class="em-graf-tit">Este año el río subió justo cuando suele bajar</p>'
            f'<p class="em-graf-sub">Nivel diario en Asunción en {ANO["ano"] if ANO else 2026} y el promedio de cada mes de 1904 a 2024. Arrastrá el dedo para ver cada día.</p>'
            f'<p class="em-graf-lei" id="em-g4-l"></p><div class="em-g" id="em-g4"></div>'
            f'<p class="em-graf-sub">{maior}</p>'
            f'<p class="em-fonte" data-curta="Fuente: DMH-DINAC"><b>Fuente:</b> nivel diario de la DMH-DINAC (puerto de Asunción). Promedio de cada mes de 1904 a 2024: Anuario Hidrológico 2024 de la DMH, tabla 3.7. {br(rec["nivel"])} m: récord del {data_br(rec["data"])} (DMH).</p>')


def aba_mas(D, CH, R, fonte_ref):
    """R1 · Más: oito linhas de um estilo só, com o valor à direita só quando é dado real. O que era linha própria e
    não é leitura (números, fontes, como contamos) mora onde a pessoa procura: os números em «Qué hacer», as fontes e
    o método no pé desta aba, numa linha de fonte que abre."""
    luz = bloco_luz().replace(re.search(r'<div class="em-luz".*?</div><div class="em-eixo-luz".*?</div>', bloco_luz(), re.S).group(0),
                              '<div class="em-g" id="em-g3"></div>')
    conc = next((x for x in D.get("portos", []) if x["nome"] == "Concepción"), None)
    ult = max(TL_FIXO, key=lambda x: x[0])
    ajuda = mais_item("ayuda", "Cómo ayudar", "La Municipalidad no recibe dinero", sem_cabeca(bloco_ajuda()), valor=f"{len(AJUDA_PONTOS)} puntos")
    seguir = ('<div class="em-seguir"><p>Te avisamos cuando el río pase los 8 m o cuando haya una alerta nueva.</p>'
              '<button class="seguir sb-seguir" type="button" aria-pressed="false" data-tema="Río Paraguay en Asunción" data-curto="1"><span>Seguir el río</span></button></div>')
    itens = [
        mais_item("ano", "El año del río", "2026 contra el promedio de cada mes", bloco_ano(D),
                  valor=f'+{br(D["rio"]["nivel"] - (D.get("normal") or {}).get("media", 0))} m' if (D.get("normal") or {}).get("media") is not None else ""),
        mais_item("cmp", "Comparado con 1983, 1992 y 2015", "Desde el día en que pasó 5,50 m", bloco_cmp(CH, D), True),
        mais_item("niveles", "Qué pasa en cada nivel", "Evacuación total", sem_cabeca(bloco_regua(D)), valor="8 m"),
        mais_item("portos", "Otros puertos", f'Concepción, {"+" if conc["variacao_cm"] >= 0 else "−"}{abs(conc["variacao_cm"])} cm en 24 h' if conc else "Altura de hoy",
                  sem_cabeca(bloco_portos(D)), valor=f'{br(conc["nivel"])} m' if conc else ""),
        mais_item("luz", "Luz y agua", "Usuarios sin luz · ANDE, 14/12/2026", sem_cabeca(luz), valor="60.000"),
        mais_item("minuto", "Minuto a minuto", f"Hechos verificados, del 08/12 al {data_br(ult[0])[:5]}", sem_cabeca(bloco_minuto(D))),
        mais_item("refugios", "Todos los refugios", "Familias en cada uno y contacto municipal", sem_cabeca(bloco_refugios(R, fonte_ref)),
                  valor=mil(len([r for r in R if r.get("lat")]))),
        mais_item("kit", "Kit y cómo ayudar", "Qué llevar y dónde donar", sem_cabeca(bloco_kit()) + f'<ul class="em-mais-l em-aninhado">{ajuda}</ul>'),
        mais_item("tarjeta", "Seguir y compartir el río", "Aviso al pasar 8 m · tarjeta para WhatsApp", seguir + sem_cabeca(bloco_tarjeta(D))),
    ]
    fontes = ('<p>Revisamos las fuentes cada 30 minutos. El nivel del río lo publica la Dirección de Meteorología e Hidrología (DMH) una vez al día; la lluvia de las estaciones automáticas, varias veces por hora.</p>'
              '<p>Fuera de Asunción el mapa muestra los puertos (DMH), la lluvia de las estaciones (DMH), el aviso de tormenta (DMH) las familias asistidas por departamento (Secretaría de Emergencia Nacional; el número va sobre el departamento, sin pintarlo, porque la SEN no dice en qué parte están: en naranja, por la crecida del río; en gris, por inundación, tormenta y sequía juntas) y el pronóstico de lluvia (Centro Europeo de Previsiones Meteorológicas, con el modelo estadounidense de respaldo; no es una alerta). El agua vista por satélite viene de las imágenes de radar del Sentinel-1 procesadas por el servicio de emergencias Copernicus de la Unión Europea; entre casas el radar casi no ve el agua (Contains modified Copernicus Emergency Management Service information 2026; solo informativo, no es una alerta temprana). La población es del Censo 2022 (Instituto Nacional de Estadística). Las zonas y los refugios de Asunción son de la Municipalidad (DGGRRD).</p>'
              '<p>El promedio de cada mes del río es del Anuario Hidrológico 2024 de la DMH (tabla 3.7, 1904 a 2024). La altura a la que el agua puede llegar a cada barrio de Asunción es una estimación de El Nacional: el relieve medido por satélite (Copernicus GLO-30, Unión Europea y ESA) ve techos y árboles, así que lo corregimos con las curvas de nivel de la Municipalidad (unos 1,7 m) y lo referimos al cero de la escala del puerto (54,11 m sobre el nivel del mar, CEMIT/UNA, valor provisorio). Cada punto pesa según la gente que vive ahí (Kontur). Lo conferimos con las 7 zonas donde la Municipalidad atiende familias: con el río a 7,50 m, el cálculo pone agua en 4 de ellas; en las otras, la zona municipal también incluye partes altas. Los límites de los barrios son de OpenStreetMap; donde no hay, son aproximados.</p>'
              '<p>Mapa: © OpenStreetMap (ODbL) · Protomaps. Redacción El Nacional.</p>'
              + f'<ul class="em-mais-l em-aninhado">{mais_item("cifras", "Cómo contamos a las familias", "Desplazadas en Asunción y otros informes", sem_cabeca(bloco_cifra(D)))}</ul>')
    return (f'<section class="em-aba" data-a="mas" id="em-a-mas" role="tabpanel" aria-labelledby="em-t-mas" hidden><h2 class="sr">Más datos</h2>'
            f'<ul class="em-mais-l">{"".join(itens)}</ul>'
            f'<details class="em-fontes" id="em-m-fuentes"><summary class="em-fonte-lin">Fuentes del panel y cómo contamos {ic3("chev")}</summary><div class="dentro">{fontes}</div></details></section>')



def deptos_sen(B, P):
    """S1 (Davy, 17/12/2026): o mapa dos departamentos usa só a Secretaría de Emergencia Nacional, com os dois números
    separados: "cheia" (só a crecida do rio, Asunción, Central e Presidente Hayes) e "geral" (inundação, tempestade e
    seca, os outros). A imprensa saiu do mapa. Sem o dado da SEN, fica o mapa base de antes (com "según la prensa")."""
    sen, pop = (P or {}).get("sen"), ((P or {}).get("populacao") or {}).get("departamentos", {})
    if not sen or not sen.get("cheia"):
        return B["deptos"], B["deptos_pt"], None
    def com(f):
        n = f["properties"]["nome"]
        ch, ge = sen["cheia"].get(n, 0), sen["geral"].get(n, 0)
        pr = {"nome": n, "fam": ch, "geral": 0 if ch else ge, "pop": pop.get(n, 0)}
        pr["rot"] = (f"{n}\n{mil(ch)} familias\npor la crecida" if ch else
                     f"{n}\n{mil(ge)} familias" if ge else f"{n}\nsin datos")
        return {"type": "Feature", "geometry": f["geometry"], "properties": pr}
    per = sen.get("periodo") or ["", ""]
    # A1 (Davy, 17/12/2026): Asunción no mapa com o número da SEN pela cheia, a mesma conta do Central e de Pdte. Hayes
    meta = {"dado_de": sen.get("dado_de"), "ok": sen.get("ok"), "periodo": per, "rot_cheia": sen.get("rotulo_cheia"),
            "asu_cheia": sen["cheia"].get("Asunción"),
            "rot_geral": sen.get("rotulo_geral"), "fonte_pop": (P.get("populacao") or {}).get("fonte")}
    return ({"type": "FeatureCollection", "features": [com(f) for f in B["deptos"]["features"]]},
            {"type": "FeatureCollection", "features": [com(f) for f in B["deptos_pt"]["features"]]}, meta)


def mapa_py(D, R, P=None):
    """Dado do mapa de crise M3 (MapLibre): portos com a altura do dia, departamentos com famílias (SEN, «según la prensa»),
    área do alerta CAP enquanto vigente, zonas municipais de Asunción com a mancha de calor (pontos com peso para a camada
    heatmap nativa) e refúgios com coordenada. Gravado em assets/emergencia-mapa-py.json, lido pelo v6-emergencia-mapa3.js."""
    B = json.loads((AQUI / "assets" / "emergencia-mapa-py-base.json").read_text(encoding="utf-8"))
    pt = lambda lon, lat, pr: {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]}, "properties": pr}
    fc = lambda f: {"type": "FeatureCollection", "features": f}
    portos = []
    for x in D.get("portos", []):
        c = B["portos_coord"].get(x["nome"])
        if not c:
            continue
        cor = estado_porto(dict(x, normal=(D.get("normais_portos") or {}).get(x["nome"])))[0]
        portos.append(pt(c[0], c[1], {"nome": x["nome"], "nivel": x["nivel"], "var": x["variacao_cm"], "data": x["data"],
                                      "rot": f'{x["nome"]} {br(x["nivel"])} m', "var_rot": f'{"+" if x["variacao_cm"] >= 0 else "-"}{abs(x["variacao_cm"])} cm en 24 h',
                                      # sd = a DMH não publica o normal desta estação: não é "normal", é sem referência
                                      "est": "acima" if cor in ("roja", "naranja") else "normal" if cor == "normal" else "sd"}))
    Z = json.loads((AQUI / "assets" / "emergencia-zonas-municipais.json").read_text(encoding="utf-8"))["zonas"]
    zonas, calor = [], []
    for z in Z:
        anel = z["poly"][0]
        lats, lons = [p[0] for p in anel], [p[1] for p in anel]
        zonas.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[p[1], p[0]] for p in anel]]},
                      "properties": {"id": z["id"], "nome": z["nome"], "familias": z["familias"], "barrios": z.get("barrios", []),
                                     "rot": f'{z["nome"]}\n{mil(z["familias"])} familias afectadas'}})
        # grade de ~220 m dentro da zona (era 110 m até 16/12/2026: 520 KB só de calor; a mancha do heatmap fica igual);
        # cada ponto leva as famílias da zona divididas pelos pontos (densidade)
        pts, passo = [], 0.002
        la = min(lats)
        while la <= max(lats):
            lo = min(lons)
            while lo <= max(lons):
                dentro, j = False, len(anel) - 1
                for i in range(len(anel)):
                    yi, xi, yj, xj = anel[i][0], anel[i][1], anel[j][0], anel[j][1]
                    if (yi > la) != (yj > la) and lo < (xj - xi) * (la - yi) / (yj - yi) + xi:
                        dentro = not dentro
                    j = i
                if dentro:
                    pts.append((lo, la))
                lo += passo
            la += passo
        for lo, la in pts:
            calor.append(pt(round(lo, 4), round(la, 4), {"w": round(z["familias"] / max(1, len(pts)), 3)}))
    refs = [pt(r["lon"], r["lat"], {"id": r["id"], "nome": r["nome"], "familias": r.get("familias") or 0, "zona": r.get("zona", ""),
                                    "ver": 1 if r.get("georref") == "VERIFICAR" else 0, "ocup": r.get("ocup"), "od": r.get("ocup_data") or "",
                                    "cont": [[c["rot"], c["nome"], c["tel"]] for c in r.get("contatos") or []]}) for r in R if r.get("lat")]
    cap = D.get("cap") or {}
    dep, dep_pt, sen = deptos_sen(B, P)
    o = {"coleta": D["coletado_em"], "portos": fc(portos), "deptos": dep, "deptos_pt": dep_pt, "sen": sen,
         "cap": (cap.get("areas") if (cap.get("areas") or {}).get("features") else B["cap"]), "cap_vence": cap.get("vigente_hasta") or "", "cap_rot": f'{cap.get("titulo", "Aviso")} · DMH, hasta el {data_hora(cap.get("vigente_hasta", ""))}',
         "zonas": fc(zonas), "calor": fc(calor), "refugios": fc(refs),
         "asu": {"familias": CIFRA["familias"], "data": data_br(CIFRA["data"])}, "pmtiles": PMTILES_URL}
    (AQUI / "assets" / "emergencia-mapa-py.json").write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return o


def corpo(D, CH, agora=None):
    agora = agora or dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    R, fonte_ref = ler_refugios()
    R = juntar_ocupacao(R, D)
    P = ler_previsoes()
    mapa_py(D, R, P)
    a = D.get("alerta_rio")
    # alertas em vigor no alto do mapa (15/12/2026): o do rio (Municipalidad) e o da DMH (CAP). O da DMH cobre quase o
    # país e, sem estar escrito, o mapa de Itapúa parecia dizer "nada acontece". Cada linha some sozinha ao vencer (JS).
    lin = []
    # A1 (Davy, 16/12/2026): o alerta do rio saiu do mapa e mora só no bloco do alto da folha (bloco_estado); no mapa
    # fica a linha do alerta de tormentas da DMH, que cobre quase o país e não tem outro lugar
    cap = D.get("cap")
    if cap and vigente(cap.get("vigente_hasta", ""), agora):
        v = cap["vigente_hasta"]
        tit = cap.get("titulo") or "Alerta"
        if "torment" in (tit + " " + cap.get("evento", "")).lower():  # "Tormentas severas", como a pessoa fala
            sev = (cap.get("severidade") or "").lower()
            tit = "Tormentas" + (f" {sev}s" if sev in ("severa", "extrema", "moderada") else "")
        # T (Davy, 18/12/2026): «poderia ficar só tormentas extremas para ocupar menos espaço»; a validade fica na ficha
        lin.append(f'<span class="lin dmh" data-vence="{e(v)}" title="{e(tit)} hasta las {v[11:16]} del {v[8:10]}/{v[5:7]}"><b>{e(tit)}</b></span>')
        # C1 (Davy, 17/12/2026): no celular o aviso vira um selo; tocar liga a área do alerta no mapa.
        # W1 (Davy, 18/12/2026): só «Tormentas extremas», numa linha; a validade fica na ficha que o toque abre
        mes = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sept.", "oct.", "nov.", "dic."][int(v[5:7]) - 1]
        selo = (f'<button type="button" class="em-selo" data-vence="{e(v)}" data-cam-selo="alerta" '
                f'aria-label="{e(tit)} hasta el {int(v[8:10])} {mes}, {v[11:16]}. Ver en el mapa"><i aria-hidden="true"></i>'
                f'<span aria-hidden="true"><b>{e(tit)}</b></span>'
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>')
    else:
        selo = ""
    pil = (f'<p class="em-pilula">{"".join(lin)}</p>' if lin else "") + selo
    sem_js = {"aviso_fonte": D.get("aviso_fonte"), "rio": D["rio"], "serie": D["serie"], "normal": D.get("normal"), "alerta_rio": D.get("alerta_rio"), "aviso": D.get("aviso"),
              "coletado_em": D["coletado_em"], "fonte_cotas": D["fonte_cotas"], "ultimo_evento": D.get("ultimo_evento"), "chuva": D.get("chuva")}
    abas = "".join(f'<button type="button" role="tab" id="em-t-{i}" aria-controls="em-a-{i}" data-a="{i}" aria-selected="{"true" if i == "ahora" else "false"}"{"" if i == "ahora" else " tabindex=\"-1\""}>{t}</button>'
                   for i, t in [("ahora", "Ahora"), ("hacer", "Qué hacer"), ("barrio", "Mi barrio"), ("asuncion", "Asunción"), ("mas", "Más")])
    # C1 (Davy, 15/12/2026): sem atalhos de região; o enquadramento vem da camada ligada
    # camadas do mapa (Davy, 15/12/2026: "fica muita informação misturada… filtros para a pessoa ir ativando")
    CAMADAS = [("lluvia", "Lluvia", "k-chu"), ("rios", "Ríos y puertos", "k-por"), ("refugios", "Refugios", "k-ref"),
               ("familias", "Familias afectadas", "k-zon"), ("alerta", "Alerta de tormentas", "k-cap"),
               # A1 (Davy, 17/12/2026): água vista pelo satélite, no fim do seletor e desligada ao abrir
               ("satelite", "Satélite", "k-sat")]
    # C1 (Davy, 17/12/2026, ref. Google Maps): no celular os botões moram numa lista que sobe de baixo, aberta pelo botão
    # «Capas» do pé do mapa; no computador seguem como chips sobre o mapa. São os mesmos botões nos dois.
    DESC = {"lluvia": "Estaciones de la DMH y pronóstico, que no es una alerta", "rios": "Altura de hoy en cada puerto", "refugios": "Refugios de la Municipalidad",
            "familias": "Cuántas son, no dónde llegó el agua", "alerta": "Aviso de tormenta de la DMH", "satelite": "Agua vista por el Sentinel-1"}
    cam = ('<div class="em-capas" id="em-capas" role="group" aria-label="Capas del mapa">'
           '<div class="em-capas-cab"><h2 id="em-capas-tit">Capas del mapa</h2><button type="button" class="em-capas-listo">Listo</button></div>'
           + "".join(f'<button type="button" data-cam="{k}" aria-pressed="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">{IC_CAMADA[k]}</svg>'
                     f'<span class="cp-tx"><b>{t}</b><small>{DESC[k]}</small></span><span class="cp-sw" aria-hidden="true"></span></button>' for k, t, c in CAMADAS)
           + '</div><div class="em-capas-veu" hidden></div>')
    # Períodos da chuva (Davy, 18/12/2026, «nunca» tela poluída): 24 h, 72 h e os dias do pronóstico numa fileira só,
    # rolável na horizontal, no pé do mapa; o JS monta os botões. A caixa branca com seletor, aviso e legenda em duas
    # linhas deixou de existir: a legenda é a linha única, e «no es una alerta» mora na descrição da camada, no «Capas».
    # S1 (Davy, 17/12/2026): com o dado da SEN, a legenda separa a crecida do número geral
    sen = (P or {}).get("sen") or {}
    # M1 (Davy, 17/12/2026): nenhum departamento pintado; a cor é a do número. As áreas são só as zonas de Asunción.
    leg_fam = ('<span data-cam="familias" class="em-leg-txt"><b class="k-txt k-txt-cheia">Naranja</b>familias por la crecida (SEN)</span>'
               '<span data-cam="familias" class="em-leg-ger em-leg-txt"><b class="k-txt k-txt-ger">Gris</b>inundación, tormenta y sequía</span>') if sen.get("cheia") else \
              ('<span data-cam="familias" class="em-leg-txt"><b class="k-txt k-txt-cheia">Naranja</b>familias según la prensa</span>')
    # a legenda nasce só com as camadas padrão (rios + famílias): antes de o mapa carregar, no 3G, o leitor via de relance
    # todos os itens em três linhas (18/12/2026, regra «nunca» tela poluída); o JS acerta para o ?capas= da pessoa
    return enxugar(f'''<main id="conteudo" class="em em3" data-coleta="{e(D["coletado_em"])}" data-modo-capas="varios" data-capas="rios,familias">
<div class="em-palco">
<div class="em-mapa-caixa"><div id="em-mapa" class="em-mapa" role="region" aria-label="Mapa del Paraguay con puertos, zonas afectadas, refugios y el aviso de tormenta"></div><div class="em-topo">{pil}{cam}</div>
<div class="em-pe-mapa"><div class="em-pe-lin"><button type="button" class="em-capas-abrir" aria-expanded="false" aria-controls="em-capas"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 8l10 5 10-5z"/><path d="M2 13l10 5 10-5"/></svg>Capas<em class="em-capas-n" aria-label="activas">0</em></button><button type="button" class="em-ver-py" id="em-ver-py" aria-pressed="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.2 9.2L5.1 3.3L10.7 2.5L12.6 3.8L13.3 6.3L13.0 8.9L17.4 9.4L18.4 13.2L20.8 13.4L19.7 19.3L16.3 21.5L11.7 20.9L13.8 16.9L13.5 16.0L6.6 12.8z"/></svg><span>Ver todo Paraguay</span></button></div><div class="em-periodos" role="group" aria-label="Período de la lluvia" hidden></div><div class="em-legenda" id="em-legenda" role="group" aria-label="Leyenda del mapa">{leg_fam}<span data-cam="refugios" hidden><i class="k-ref"></i>refugio</span><span data-cam="rios"><i class="k-por"></i><span class="em-so-pc">puerto </span>sobre lo normal</span><span data-cam="rios"><i class="k-psd"></i><span class="em-so-pc">puerto </span>sin referencia</span><span id="em-leg-chuva" data-cam="lluvia" hidden><i class="k-chu"></i><b>lluvia en 24 h</b><span class="em-leg-velho"></span><span class="em-leg-esc"></span></span><span data-cam="alerta" hidden><i class="k-cap"></i>alerta de tormentas</span><span data-cam="satelite" id="em-leg-sat" hidden><i class="k-sat"></i><b>agua vista por satélite</b></span><span class="em-leg-nada" data-cam="nada" hidden>Activá una capa para ver datos en el mapa</span></div></div>
<p class="em-mapa-off" id="em-mapa-off" hidden>El mapa no cargó. La lista de refugios y de puertos está en «Más».</p></div>
<div class="em-folha" id="em-folha">
<div class="em-alca"><button type="button" id="em-alca" aria-label="Subir o bajar el panel"></button></div>
<div class="em-tit"><h1>Emergencia por lluvias</h1></div>
{bloco_estado(D, agora)}
<section class="em-detalhe" id="em-detalhe" hidden aria-live="polite" aria-label="Punto del mapa"></section>
<div class="em-abas" role="tablist" aria-label="Secciones del panel">{abas}</div>
{aba_ahora(D, P, agora)}
{aba_hacer(D, agora)}
{aba_barrio()}
{aba_asuncion()}
{aba_mas(D, CH, R, fonte_ref)}
</div></div>
<script>window.EM_PREV={js(P)}</script><script>window.EM_DADOS={js(sem_js)};window.EM_CHEIAS={js(CH)};window.EM_BARRIOS={js(BARRIOS)};window.EM_COTA={js(COTA_META)};window.EM_ANO={js({"pts": (ANO or {}).get("pts", []), "ano": (ANO or {}).get("ano"), "normal_mes": NORMAL_ANO["normal_mes"], "recorde": recorde_rio(D)})};</script>
</main>''')


# MapLibre 6.22.0 (ESM, servido do próprio protótipo; a 4.7.1 tem CVE crítica), pmtiles 3.2.1 e @protomaps/basemaps 5.1.0.
CSS = (f'<link rel="stylesheet" href="../assets/mapa-lib/maplibre-6.22.0/maplibre-gl.css">'
       f'<link rel="stylesheet" href="../assets/v6-emergencia.css?v={VERSAO}">'
       f'<link rel="stylesheet" href="../assets/v6-emergencia-asuncion.css?v={VERSAO}">')
JS = (f'<script src="../assets/v6-emergencia-graf.js?v={VERSAO}"></script><script src="../assets/v6-emergencia.js?v={VERSAO}"></script>'
      f'<script src="../assets/mapa-lib/pmtiles-3.2.1.js"></script><script src="../assets/mapa-lib/protomaps-basemaps-5.1.0.js"></script>'
      f'<script type="module" src="../assets/v6-emergencia-mapa3.js?v={VERSAO}"></script>'
      f'<script src="../assets/v6-emergencia-asuncion.js?v={VERSAO}" defer></script>')
TITULO = "Emergencia por lluvias · El Nacional"


DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]


def so_ferramenta(s, agora=None):
    """Auditoria de 16/12/2026, críticos 1 e 4: numa emergência a página é ferramenta, não vitrine. Sai a faixa da
    newsletter (subia por cima do 911), o aviso do app e a barra inferior do site (cobriam a ficha e o "Cómo llegar");
    os cookies viram uma linha no pé (CSS, body.em-pagina). A data do cabeçalho é a de hoje, não a da edição das notas
    ("Domingo, 06/12/2026" numa página de 16/12)."""
    agora = agora or dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    s = re.sub(r'<aside class="faixa-news".*?</aside>\n?', "", s, count=1, flags=re.S)
    s = re.sub(r'<script>/\* reserva o lugar da faixa do app.*?</script>', "", s, count=1, flags=re.S)
    s = s.replace('<body data-raiz="../">', '<body data-raiz="../" class="em-pagina">', 1)
    s = re.sub(r'(<span class="ed-data[^"]*">)[^<]*', lambda m: m.group(1) + f"{DIAS_SEMANA[agora.weekday()]}, {agora:%d/%m/%Y}", s, count=1)
    return s


def escrever_pagina(cab, pe, D, CH, pasta="emergencia"):
    p = AQUI / pasta / "index.html"
    p.parent.mkdir(exist_ok=True)
    p.write_text(so_ferramenta(cab + corpo(D, CH) + pe), encoding="utf-8")
    print(f"ok {pasta}/index.html")


# ------------------------------------------------------------------ faixa discreta na capa e em Nacionales
RE_FAIXA = re.compile(r'<aside class="em-capa".*?</aside>\n?', re.S)
RE_CSS = re.compile(r'<link rel="stylesheet" href="(?:\.\./)?assets/v6-emergencia\.css[^"]*">\n?')


def faixa_capa(D, raiz):
    r = D["rio"]
    velho = "" if r.get("ok") else f' (dato del {data_hora(r["dado_de"])})'
    return (f'<aside class="em-capa" aria-label="Emergencia por lluvias"><a href="{raiz}emergencia/"><span class="r">Emergencia por lluvias</span>'
            f'<span class="x">Río Paraguay en Asunción: {br(r["nivel"])} m{velho}</span><span class="q">DMH-DINAC, lectura del {data_br(r["data"])}</span>'
            f'<span class="ir">Ver el panel: el río, tu barrio y a quién llamar</span></a></aside>\n')


def faixas_no_portal(D, ativa=EMERGENCIA_ATIVA):
    for pasta, raiz in (("", ""), ("nacionales", "../")):
        p = AQUI / pasta / "index.html"
        if not p.exists():
            continue
        s = p.read_text(encoding="utf-8")
        s = RE_CSS.sub("", RE_FAIXA.sub("", s))
        if ativa:
            s = s.replace("</head>", f'<link rel="stylesheet" href="{raiz}assets/v6-emergencia.css?v={VERSAO}">\n</head>', 1)
            s = s.replace("</header>\n", "</header>\n" + faixa_capa(D, raiz), 1)
        p.write_text(s, encoding="utf-8")
        print("ok faixa de emergência", "ligada" if ativa else "desligada", f"em {pasta or 'capa'}")


def gerar(G):
    D, CH = ler_dados()
    escrever_pagina(G.cabeca(TITULO, "../", '<link rel="stylesheet" href="../assets/pecas-sb.css">' + CSS), G.rodape("../", JS), D, CH)
    faixas_no_portal(D)


def gerar_sozinho(arquivo=None, pasta="emergencia", portal=True):
    """Sem regerar o site: usa o cabeçalho e o rodapé de uma página já pronta (cotizaciones), troca título e assets.
    arquivo/pasta/portal=False servem ao teste (JSON de entrada com aviso malicioso, página numa pasta temporária)."""
    D, CH = ler_dados(arquivo)
    s = (AQUI / "cotizaciones" / "index.html").read_text(encoding="utf-8")
    cab, pe = s.split('<main id="conteudo"', 1)[0], "</main>".join([""] + s.split("</main>")[1:])[len("</main>"):]
    cab = re.sub(r"<title>.*?</title>", f"<title>{e(TITULO)}</title>", cab, count=1)
    cab = RE_CSS.sub("", cab).replace("</head>", CSS + "\n</head>", 1)
    pe = re.sub(r'<script src="\.\./assets/v6-emergencia\.js[^"]*"></script>', "", pe).replace("</body>", JS + "\n</body>", 1)
    escrever_pagina(cab, pe, D, CH, pasta)
    if portal:
        faixas_no_portal(D)


if __name__ == "__main__":
    sys.path.insert(0, str(AQUI))
    gerar_sozinho()
