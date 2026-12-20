"""Uma rodada do painel de emergência no ar (N1, 16/12/2026): coleta, gera a página solta, publica e prova.

Roda fora do PC do Davy, a cada 30 min (GitHub Actions, .github/workflows/painel-emergencia.yml no repositório da
página). Também roda à mão neste PC (--sem-publicar para só gerar). Cada passo que falha deixa o anterior no ar:

  1. estado: baixa do próprio site o emergencia.json publicado (o "último dado bom", que o coletor usa como plano B
     fonte por fonte) e o histórico da chuva (estado/chuva-leituras.json, para as 24 h móveis). O servidor que roda
     não guarda nada entre rodadas: o estado mora na página publicada. Sem site (primeira vez), usa o do repositório.
  2. coleta: atualizar_emergencia.py, sem alteração, com --saida numa pasta de trabalho (fora do protótipo).
     Sem leitura do rio, nem anterior: para aqui, nada é publicado, e o site continua com a última página boa.
  2b. previsões (fontes F1/F2, 17/12/2026): atualizar_chuva_prevista.py, atualizar_rio_previsto.py e atualizar_sen.py,
     sem alteração. Cada um guarda o último dado bom quando a fonte cai e chama juntar_previsoes.py, que monta
     assets/emergencia-previsoes.json. O estado deles também mora no site (estado/<arquivo>). Falha aqui não para a
     rodada: a página mostra a previsão anterior com a data, ou esconde depois de valido_ate.
  3. página: gerar_painel_solto.py (confere cada troca de marca; se falhar, nada é publicado).
  4. publicação: wrangler deploy (Worker só com arquivos estáticos, a Pages nova), conta da Synapsis, emergencia-paraguay.
  5. prova: lê de novo o emergencia.json no ar e confere que a hora da coleta é a desta rodada.

Aviso ao celular (ntfy, canal em NTFY_TOPICO, nunca impresso), uma vez por problema, não a cada 30 min:
  - fonte falhando 2 rodadas seguidas (a página já mostra "dato del ..." sozinha);
  - publicação ou prova que falha fica com o vigia (abaixo), para não avisar a cada rodada; a página fica com a
    última versão boa e mostra sozinha a idade do dado.
O vigia (vigia/, Worker com Cron Trigger da Cloudflare) é o plano B do agendador: se a página passar de 75 min sem
coleta nova, ele avisa e dispara esta rodada de novo pelo GitHub.

Uso: py -3.12 prototipos/el-nacional/v6/solta/publicar_painel.py [--sem-publicar] [--url https://...]
Ambiente no ar: CLOUDFLARE_API_TOKEN (só Workers Scripts: Edit, conta da Synapsis), CLOUDFLARE_ACCOUNT_ID, NTFY_TOPICO.
"""
import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

SOLTA = Path(__file__).resolve().parent
V6 = SOLTA.parent
sys.path.insert(0, str(SOLTA))
sys.path.insert(0, str(V6))
import gerar_painel_solto as GS  # noqa: E402

PROJETO = "emergencia-paraguay"
TRABALHO = SOLTA / "_trabalho"
DIST = SOLTA / "dist"
CHUVA = V6 / "logs" / "chuva-leituras.json"  # onde o coletor lê e grava o histórico da chuva
UA = "Mozilla/5.0 (compatible; lector-de-datos-publicos/1.0)"
for _f in (sys.stdout, sys.stderr):  # console do Windows (cp1252) não quebra com acento
    try:
        _f.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass


def avisar(titulo, texto, detalhe="", urgente=False):
    """Nunca derruba a rodada. Usa a cópia local (repositório da página) ou a da caixa de ferramentas (PC)."""
    for p in (SOLTA, Path("C:/dev/caixa-de-ferramentas/ferramentas"), Path("D:/dev/caixa-de-ferramentas/ferramentas")):
        if (p / "avisar_no_celular.py").exists():
            sys.path.insert(0, str(p))
            break
    try:
        from avisar_no_celular import avisar as av
        return av(titulo, texto, detalhe=detalhe, empresa="synapsis", urgente=urgente, link=GS.URL)
    except Exception as ex:  # noqa: BLE001
        print(f"aviso ao celular não enviado ({type(ex).__name__})", file=sys.stderr)
        return False


def baixar(url, destino):
    try:
        req = urllib.request.Request(url + f"?t={int(time.time())}", headers={"User-Agent": UA, "Cache-Control": "no-cache"})
        with urllib.request.urlopen(req, timeout=20) as r:
            corpo = r.read(20_000_000)
        json.loads(corpo)  # só aceita JSON válido como estado
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(corpo)
        return True
    except Exception as ex:  # noqa: BLE001
        print(f"estado não baixado de {url} ({type(ex).__name__})", file=sys.stderr)
        return False


def estado(url, dados):
    if not baixar(url + "assets/emergencia.json", dados):
        shutil.copy2(V6 / "assets" / "emergencia.json", dados)  # primeira vez: o do repositório
        print("estado: emergencia.json do repositório (site sem arquivo)")
    baixar(url + "estado/chuva-leituras.json", CHUVA)  # sem ele, a chuva vale "desde ayer 00:00" e a página diz isso
    for nome in PREVISOES:  # o do site só entra se for mais novo que o local (no PC, não pisa no que a sessão do painel gerou)
        no_ar, local = TRABALHO / ("no-ar-" + nome), V6 / "assets" / nome
        if baixar(url + "estado/" + nome, no_ar) and _coletado(no_ar) > _coletado(local):
            shutil.copy2(no_ar, local)


# a mancha de enchente (F3, satélite) muda uma vez por dia, na rotina diária (--mancha); a de 30 min só a republica
PREVISOES = ["emergencia-chuva-prevista.json", "emergencia-rio-previsto.json", "emergencia-sen.json", "emergencia-mancha.json",
             "emergencia-ano.json",  # F4 (17/12/2026): o ano do rio acumula dia a dia; mora no site como as previsões
             "emergencia-temporal.json"]  # T1 (18/12/2026): temporal de 3 em 3 h, o do site passa de uma rodada à outra


def _coletado(p):
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
        return d.get("coletado_em") or d.get("dado_de") or d.get("atualizado_em") or ""
    except (OSError, ValueError):
        return ""


def mancha():
    """Rotina diária (F3, 17/12/2026): água vista pelo satélite (Copernicus GFM). ~10 min; se o catálogo cair, o
    coletor mantém o arquivo anterior com ok=false."""
    try:
        r = subprocess.run([sys.executable, str(V6 / "atualizar_mancha_enchente.py")], cwd=V6, stdin=subprocess.DEVNULL,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=18 * 60, env=SEM_CHAVES)
        print((r.stdout.strip() or f"saída {r.returncode}")[-800:])
        if r.returncode not in (0, 1):
            print(r.stderr.strip()[-1500:], file=sys.stderr)
    except subprocess.TimeoutExpired:
        print("mancha: passou de 18 min, fica a última", file=sys.stderr)


def previsoes(dados):
    """Os três coletores das previsões, sem chaves no ambiente. O do rio previsto confere a régua com a série desta
    rodada (dados), não com a cópia do repositório."""
    rio = ("import sys, pathlib; sys.path.insert(0, sys.argv[1]); import atualizar_rio_previsto as m; "
           "m.EMERG = pathlib.Path(sys.argv[2]); sys.argv = sys.argv[:1]; sys.exit(m.main())")
    for cmd in ([sys.executable, str(V6 / "atualizar_chuva_prevista.py")],
                [sys.executable, "-c", rio, str(V6), str(dados)],
                [sys.executable, str(V6 / "atualizar_sen.py")]):
        try:
            r = subprocess.run(cmd, cwd=V6, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=4 * 60, env=SEM_CHAVES)
            print((r.stdout.strip() or f"saída {r.returncode}")[-600:])
            if r.returncode not in (0, 1):  # 1 = fonte fora, fica o último dado bom; outro código é erro do script
                print(r.stderr.strip()[-1500:], file=sys.stderr)
        except subprocess.TimeoutExpired:
            print(f"previsão: {cmd[-1] if len(cmd) == 2 else 'rio previsto'} passou de 4 min, fica o último dado bom", file=sys.stderr)


# o coletor lê páginas de fora: roda sem a chave da Cloudflare e sem o canal do ntfy (auditoria de segurança, 16/12/2026)
SEM_CHAVES = {k: v for k, v in os.environ.items() if not k.startswith(("CLOUDFLARE_", "NTFY_", "GITHUB_TOKEN"))} | {"PYTHONIOENCODING": "utf-8"}


def ano_do_rio(dados):
    """F4: junta a série desta coleta ao arquivo do ano (só baixa da DMH se faltar dia). Falha não para a rodada: fica o ano de antes."""
    cod = "import atualizar_ano_do_rio as m, pathlib, sys; m.EMERG = pathlib.Path(sys.argv[1]); m.main()"
    try:
        r = subprocess.run([sys.executable, "-c", cod, str(dados)], cwd=V6, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=4 * 60, env=SEM_CHAVES)
        print(("ano do rio: " + (r.stdout.strip() or r.stderr.strip()))[-600:])
    except subprocess.TimeoutExpired:
        print("ano do rio: passou de 4 min, fica o ano de antes", file=sys.stderr)
    arq = V6 / "assets" / "emergencia-ano.json"
    if arq.exists():  # o gerador leu o arquivo ao ser importado; entrega a versão desta rodada
        GS.GE.ANO = json.loads(arq.read_text(encoding="utf-8"))


def temporal(horas=3):
    """T1 (Davy, 18/12/2026): luz, água, sinal e árvores do temporal (site dos voluntários e Municipalidad). Leva ~140 s,
    por isso roda só quando o dado tem 3 h ou mais; falha não para a rodada: fica o temporal de antes."""
    arq = V6 / "assets" / "emergencia-temporal.json"
    try:
        idade = (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(_coletado(arq))).total_seconds() / 3600
    except (TypeError, ValueError):
        idade = 99
    if idade < horas:
        print(f"temporal: dado de {idade:.1f} h, fica para a próxima rodada")
        return
    try:
        r = subprocess.run([sys.executable, str(V6 / "atualizar_temporal.py")], cwd=V6, stdin=subprocess.DEVNULL, capture_output=True,
                           text=True, encoding="utf-8", errors="replace", timeout=4 * 60, env=SEM_CHAVES)
        print(f"temporal (dado de {idade:.1f} h): código {r.returncode} | " + (r.stdout.strip() or r.stderr.strip())[-400:])
    except subprocess.TimeoutExpired:
        print("temporal: passou de 4 min, fica o de antes", file=sys.stderr)


def coletar(dados, extra=()):
    r = subprocess.run([sys.executable, str(V6 / "atualizar_emergencia.py"), "--saida", str(dados), *extra], stdin=subprocess.DEVNULL,
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=8 * 60,
                       env=SEM_CHAVES)
    print(r.stdout.strip()[-2000:])
    if r.stderr.strip():
        print(r.stderr.strip()[-2000:], file=sys.stderr)
    return r.returncode


def chave_da_ponte():
    """No PC (ponte até o GitHub), a chave vem do arquivo que o Davy preenche; nunca é impressa."""
    if os.environ.get("CLOUDFLARE_API_TOKEN"):
        return {}
    arq = Path.home() / ".segredos" / "synapsis" / "cloudflare-deploy-emergencia.txt"
    t = arq.read_text(encoding="utf-8").strip() if arq.exists() else ""
    return {"CLOUDFLARE_API_TOKEN": t, "CLOUDFLARE_ACCOUNT_ID": os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")} if t else {}


def publicar(pasta):
    # a Pages nova é um Worker só com arquivos estáticos (16/12/2026): wrangler deploy com solta/wrangler.jsonc
    cmd = ["npx", "--yes", "wrangler@4.175.0", "deploy", "--config", str(SOLTA / "wrangler.jsonc"), "--message", "coleta automatica"]
    # sem console (tarefa agendada, pythonw): stdin fechado. Sem CI=1 de propósito: com ele o wrangler recusa o login
    # salvo deste PC (a ponte); no GitHub o CI já vem ligado e a chave vem em CLOUDFLARE_API_TOKEN
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10 * 60, shell=os.name == "nt",
                       stdin=subprocess.DEVNULL, env={**os.environ, **{k: v for k, v in chave_da_ponte().items() if v}, "WRANGLER_SEND_METRICS": "false"})
    saida = (r.stdout + r.stderr)
    if r.returncode != 0:  # sem console (tarefa agendada) o erro só fica neste arquivo (fora do git)
        (V6 / "logs").mkdir(exist_ok=True)
        (V6 / "logs" / "publicar-erro.log").write_text(f"{time.strftime('%Y-%m-%d %H:%M:%S')} saída {r.returncode}\n{saida[-6000:]}", encoding="utf-8")
    print("\n".join(l for l in saida.splitlines() if "Deployment complete" in l or "Uploaded" in l or "ERROR" in l or "✘" in l)[-1500:])
    return r.returncode == 0


def provar(url, coletado_em, tentativas=6):
    """A Pages troca a versão em segundos; confere a hora da coleta no arquivo servido."""
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url + f"assets/emergencia.json?t={int(time.time())}", headers={"User-Agent": UA, "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=20) as r:
                no_ar = json.loads(r.read())["coletado_em"]
            if no_ar == coletado_em:
                print(f"prova: {url} serve a coleta {no_ar}")
                return True
            print(f"prova: ainda {no_ar}, esperando {coletado_em}")
        except Exception as ex:  # noqa: BLE001
            print(f"prova: {type(ex).__name__}", file=sys.stderr)
        time.sleep(10)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=os.environ.get("PAINEL_URL", GS.URL))
    ap.add_argument("--sem-publicar", action="store_true")
    ap.add_argument("--local", action="store_true", help="mapa pelo PMTiles local (só para prova no localhost)")
    ap.add_argument("--mancha", action="store_true", help="rotina diária: também a mancha de enchente do satélite (~10 min)")
    ap.add_argument("--fontes-fora", action="store_true", help="prova do plano B: DMH e Municipalidad num endereço que recusa")
    a = ap.parse_args()
    url = a.url.rstrip("/") + "/"
    TRABALHO.mkdir(exist_ok=True)
    dados = TRABALHO / "emergencia.json"
    estado(url, dados)
    cod = coletar(dados, ["--base-dmh", "http://127.0.0.1:9", "--base-ysyry", "http://127.0.0.1:9", "--base-asu", "http://127.0.0.1:9"] if a.fontes_fora else [])
    if cod != 0:
        avisar("Painel de emergência sem dado do rio", "A coleta não achou nenhuma leitura. O site segue com a última página boa.",
               detalhe=f"atualizar_emergencia.py saiu com {cod}", urgente=True)
        sys.exit(cod)
    D = json.loads(dados.read_text(encoding="utf-8"))
    if D.get("falhas_seguidas_max") == 2:  # uma vez, na segunda falha seguida da mesma fonte
        avisar("Painel de emergência sem fonte", "Uma fonte falhou 2 vezes seguidas. A página mostra o último dado bom.",
               detalhe="Fontes: " + ", ".join(D.get("falhas") or []))
    if a.mancha:
        mancha()
    previsoes(dados)
    ano_do_rio(dados)
    temporal()
    shutil.rmtree(DIST, ignore_errors=True)
    GS.gerar(dados=dados, saida=DIST, local=a.local)
    (DIST / "estado").mkdir(exist_ok=True)
    for p in [CHUVA] + [V6 / "assets" / n for n in PREVISOES]:
        if p.exists():
            shutil.copy2(p, DIST / "estado" / p.name)
    if a.sem_publicar:
        print(f"gerado em {DIST} (sem publicar)")
        return
    # publicação ou prova que falha não avisa daqui (avisaria a cada 30 min): o vigia avisa uma vez, quando a página
    # passa de 75 min sem coleta nova, e o GitHub manda e-mail da rodada vermelha
    if not publicar(DIST):
        sys.exit(3)
    if not provar(url, D["coletado_em"]):
        sys.exit(4)


if __name__ == "__main__":
    main()
