// Vigia do painel de emergência (emergencia.synapsisworks.com, 16/12/2026): plano B do agendador.
// Worker com Cron Trigger na conta Cloudflare da Synapsis, a cada 30 min, sem rota pública.
// 1. Lê o emergencia.json publicado e calcula a idade da coleta.
// 2. Com 75 min ou mais sem coleta nova, dispara a rodada de novo pelo GitHub (workflow_dispatch). Outro fornecedor
//    (Cloudflare) acordando o primeiro (GitHub): se o agendador do GitHub atrasar ou pular, a rodada sai mesmo assim.
// 3. Avisa no celular (ntfy) uma vez por faixa de idade, sem guardar estado: só na rodada em que a idade cai entre
//    75 e 105 min, e de novo entre 6 h e 6 h 30. Página fora do ar: aviso nas rodadas das horas pares.
// Segredos (wrangler secret put): NTFY_TOPICO, GITHUB_TOKEN (fine-grained, só Actions: write no repositório da página).
// Variáveis (wrangler.toml): PAINEL_URL, GITHUB_REPO, GITHUB_WORKFLOW.

const MIN = 60000;

export async function idadeDaColeta(env, agora = Date.now()) {
  try {
    const r = await fetch(env.PAINEL_URL + "assets/emergencia.json?t=" + agora, { headers: { "cache-control": "no-cache" } });
    if (!r.ok) return { fora: true, status: r.status };
    const d = await r.json();
    const t = Date.parse(d.coletado_em);
    if (!Number.isFinite(t)) return { fora: true, status: "sem coletado_em" };
    return { fora: false, min: Math.round((agora - t) / MIN), coletado_em: d.coletado_em };
  } catch (e) {
    return { fora: true, status: String(e && e.name) };
  }
}

export function decidir(estado, agora = new Date()) {
  if (estado.fora) {
    const avisa = agora.getUTCHours() % 2 === 0 && agora.getUTCMinutes() < 30;
    return { disparar: true, aviso: avisa ? ["Painel de emergência fora do ar", "A página não respondeu. Estou tentando publicar de novo."] : null };
  }
  const m = estado.min;
  // 17/12/2026: o agendador do GitHub não disparou nenhuma rodada no primeiro dia; o vigia passa a ser o agendador
  // principal (a cada 30 min, se a coleta tem 28 min ou mais) e o cron do GitHub fica de reserva
  const disparar = m >= 28;
  let aviso = null;
  if (m >= 75 && m < 105) aviso = ["Painel de emergência atrasado", `Sem coleta nova há ${m} min. Disparei a rodada de novo; a página mostra a hora do dado.`];
  else if (m >= 360 && m < 390) aviso = ["Painel de emergência parado há 6 h", "As rodadas não estão publicando. A página mostra o último dado com a hora."];
  return { disparar, aviso };
}

async function ntfy(env, titulo, texto) {
  if (!env.NTFY_TOPICO) return false;
  const topico = env.NTFY_TOPICO.replace(/^https?:\/\/ntfy\.sh\//, "");
  const r = await fetch("https://ntfy.sh/", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ topic: topico, title: titulo, message: texto, priority: 4, click: env.PAINEL_URL }),
  });
  return r.ok;
}

async function dispararGitHub(env) {
  if (!env.GITHUB_TOKEN) return false;
  const base = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${env.GITHUB_WORKFLOW}`;
  const headers = { authorization: "Bearer " + env.GITHUB_TOKEN, accept: "application/vnd.github+json", "user-agent": "vigia-painel-emergencia", "x-github-api-version": "2022-11-28" };
  // o GitHub desliga o agendamento depois de 60 dias sem commit (repositório público) e, desligado, o disparo
  // também falha: o vigia religa antes (auditoria de infra, 16/12/2026). Ligado, responde 204 e não muda nada.
  const e = await fetch(base + "/enable", { method: "PUT", headers });
  const r = await fetch(base + "/dispatches", { method: "POST", headers, body: JSON.stringify({ ref: "main" }) });
  if (r.status !== 204) console.log(JSON.stringify({ enable: e.status, dispatch: r.status, corpo: (await r.text()).slice(0, 300) }));
  return r.status === 204;
}

export default {
  async scheduled(_evento, env, ctx) {
    ctx.waitUntil((async () => {
      const est = await idadeDaColeta(env);
      const d = decidir(est);
      const disparou = d.disparar ? await dispararGitHub(env) : false;
      if (d.aviso) await ntfy(env, d.aviso[0], d.aviso[1] + (d.disparar && !disparou ? " O disparo pelo GitHub falhou." : ""));
      console.log(JSON.stringify({ ...est, disparou, avisou: !!d.aviso }));
    })());
  },
  async fetch() {
    return new Response("", { status: 404 });
  },
};
