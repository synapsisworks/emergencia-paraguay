/* Painel de emergência das chuvas (piloto I-014, 15/12/2026).
   A página já vem pronta do gerador com o dado da última coleta (funciona sem JavaScript e com sinal fraco). Este script:
   1. busca assets/emergencia.json (o mesmo arquivo para todos os leitores) e, se for mais novo, troca faixas e números;
   2. some com a faixa cujo prazo venceu, mesmo que o coletor tenha parado (nada de alerta velho no ar);
   3. desenha os gráficos navegáveis: mouse por cima ou dedo arrastando lê cada ponto, o número grande vira o ponto lido
      e volta ao soltar; a página segue rolando na vertical (regra "todo gráfico é navegável", 29/11/2026);
   4. responde "mi barrio" em frases, cada uma com a fonte.
   Datas sempre absolutas ("15/12/2026, 14:05"); ao lado da hora da consulta, a idade ("hace 2 h", pedido do Davy em
   15/12/2026) e, se a última consulta tem mais de 2 h (coletor parado ou fonte fora), um aviso ao leitor. */
(function () {
  "use strict";
  var raiz = document.body.dataset.raiz || "../";
  var D = window.EM_DADOS, CH = window.EM_CHEIAS;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var br = function (v, n) { return Number(v).toFixed(n == null ? 2 : n).replace(".", ","); };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  // datas montadas só com dígitos tirados do ISO: nada do JSON entra cru na página
  var MES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];
  function dataCurta(iso) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(iso)); return m ? +m[3] + " " + MES[+m[2] - 1] + (+m[1] === new Date().getFullYear() ? "" : " " + m[1]) : ""; }
  function dataBR(iso) { return dataCurta(iso); } // um formato só no painel (régua visual, 15/12/2026)
  function dataHora(iso) { // hora de Asunción (UTC-3) escrita no próprio ISO: não depende do fuso de quem lê
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(iso));
    return m ? dataCurta(iso) + ", " + m[4] + ":" + m[5] : dataBR(iso);
  }
  function vigente(iso) { return !!iso && new Date(iso).getTime() > Date.now(); }
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* montador de DOM: texto vindo do JSON entra sempre por textContent (createTextNode), nunca por innerHTML */
  function h(tag, at, filhos) {
    var el = document.createElement(tag);
    Object.keys(at || {}).forEach(function (k) { if (at[k] != null) el.setAttribute(k, at[k]); });
    (filhos || []).forEach(function (f) { if (f == null || f === "") return; el.appendChild(typeof f === "string" || typeof f === "number" ? document.createTextNode(String(f)) : f); });
    return el;
  }
  function icAlerta() {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "ic"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    ["M12 3l10 18H2z", "M12 10v5M12 18v.5"].forEach(function (d) { var p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); s.appendChild(p); });
    return s;
  }
  function velhoEl(iso) { return h("span", { "class": "em-velho" }, ["dato del " + dataHora(iso)]); }

  /* ---------------- faixas de alerta (A1) ---------------- */
  // Qué hacer (régua visual, 15/12/2026): o cartão diz o que fazer; uma linha de meta, passos à vista, fonte numa linha
  var PASSOS = {
    "Salí ahora": ["Si vivís en la Chacarita, en los Bañados o en otra zona baja:", ["Seguí la orden de evacuación de la Municipalidad y de la SEN.", "Llevá documentos, remedios y cargador.", "Si necesitás traslado a un refugio, llamá al 911."]],
    "Prepárate para salir": ["Si vivís en la Chacarita, en los Bañados o en otra zona baja:", ["Tené listos documentos, remedios y cargador.", "Prepará una mochila por familia, cerca de la puerta.", "Anotá en un papel el 911 y el número de un familiar."]],
    "Informate": ["", ["Seguí los avisos oficiales y esta página."]]
  };
  var CORES = { roja: 1, naranja: 1, amarilla: 1 };
  function svgIc(paths, cls) {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "ic" + (cls ? " " + cls : "")); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    paths.forEach(function (d) { var p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); s.appendChild(p); });
    return s;
  }
  /* mesmo desenho que o gerador escreve na página (cartao_alerta, R1 de 16/12/2026): seção de fio, sem cartão */
  function cartaoAlerta(cor, rot, titulo, passos, fonte, vence) {
    return h("section", { "class": "em-faixa " + cor, "data-vence": vence, "aria-label": rot }, [
      h("h3", { "class": "em-h3" }, [titulo]),
      h("ol", { "class": "em-passos" }, passos.map(function (x) { return h("li", {}, [x]); })),
      h("p", { "class": "em-al-fonte" }, fonte)]);
  }
  function faixaRio(d) {
    var a = d.alerta_rio, r = d.rio;
    if (!a || !vigente(a.vigente_hasta) || !PASSOS[a.acao]) return null;
    var cor = CORES[a.cor] ? a.cor : "naranja";
    // A1 (Davy, 16/12/2026): nível e validade moram só no bloco do alto da folha; aqui, a fonte
    return cartaoAlerta(cor, "Alerta por el río", "Antes de salir", PASSOS[a.acao][1],
      ["Fuente: Municipalidad de Asunción y Meteorología", r && !r.ok ? " " : "", r && !r.ok ? velhoEl(r.dado_de) : null], a.vigente_hasta);
  }
  // tempestade (P1, Davy 16/12/2026): mesmos passos e fonte do gerador (faixa_aviso), com o aviso ou com o alerta CAP
  var TORMENTA = ["No cruces calles ni arroyos con raudal, ni a pie ni en auto: esperá en un lugar alto.",
    "Quedate bajo techo hasta que pase la tormenta y desenchufá los aparatos eléctricos.",
    "Alejate de árboles, carteles y cables. Si ves un cable caído, llamá al 132."];
  var FONTE_T = "Recomendaciones de la Secretaría de Emergencia Nacional y de los Bomberos";
  function faixaAviso(d) {
    var a = d.aviso, c = d.cap || {};
    if (a && vigente(a.vigente_hasta)) {
      var onde = a.departamentos ? "Tormentas en " + a.departamentos : (a.zona ? "Tormentas en " + a.zona : "Durante la tormenta");
      return cartaoAlerta("tempo", "Aviso meteorológico", onde, TORMENTA,
        ["Aviso" + (a.numero ? " N° " + a.numero : "") + " de Meteorología hasta el " + dataHora(a.vigente_hasta) + " · " + FONTE_T], a.vigente_hasta);
    }
    if (c.vigente_hasta && vigente(c.vigente_hasta))
      return cartaoAlerta("tempo", "Aviso meteorológico", "Durante la tormenta", TORMENTA,
        ["Alerta de tormentas de Meteorología hasta el " + dataHora(c.vigente_hasta) + " · " + FONTE_T], c.vigente_hasta);
    return null;
  }
  // a frase do alto de «Qué hacer» segue a ação em vigor (voseo: "preparate", Davy 16/12/2026)
  var LEAD = { "Salí ahora": "Si vivís en la Chacarita, los Bañados u otra zona baja, salí ahora: seguí la orden de evacuación.",
    "Prepárate para salir": "Si vivís en la Chacarita, los Bañados u otra zona baja, preparate para salir.", "Informate": "Seguí los avisos oficiales y esta página." };
  function lead(d) {
    var el = $("#em-hacer-lead"), a = d && d.alerta_rio; if (!el) return;
    el.textContent = LEAD[a && vigente(a.vigente_hasta) && LEAD[a.acao] ? a.acao : "Informate"];
  }
  function faixas(d) {
    var el = $("#em-faixas"); if (!el) return;
    el.replaceChildren();
    [faixaRio(d), faixaAviso(d)].forEach(function (f) { if (f) el.appendChild(f); });
    lead(d); estado(d);
  }
  // relógio: a faixa vencida some sozinha, também com a página aberta
  setInterval(function () {
    document.querySelectorAll(".em-faixa[data-vence]").forEach(function (f) { if (!vigente(f.dataset.vence)) f.remove(); });
    lead(D); estado(D);
  }, 60000);

  /* ---------------- o rio ---------------- */
  /* faixa de estado (R1): vermelha enquanto o alerta do rio vale, linha cinza quando vence; o estado vem do nível */
  function estadoTxt(n) { return n >= 8 ? "Sobre la cota de evacuación" : n >= 5.5 ? "Sobre la cota crítica" : n >= 4.5 ? "Sobre la alerta amarilla" : "Debajo de las cotas de alerta"; }
  function estado(d) {
    var el = $("#em-estado"); if (!el || !d) return;
    var a = d.alerta_rio; el.dataset.vence = a ? a.vigente_hasta : "";
    el.classList.toggle("vencido", !(a && vigente(a.vigente_hasta)));
    var t = $("#em-er-est"), tl = $("#em-er-est-l");
    if (d.rio) { var tx = estadoTxt(Number(d.rio.nivel)); if (t) t.textContent = tx; if (tl) tl.textContent = tx.charAt(0).toLowerCase() + tx.slice(1); }
    // A1: o alerta do alto da folha segue o JSON novo (nível, ação e validade), no mesmo desenho do gerador
    var at = $("#em-er-al-t"), aq = $("#em-er-al-q");
    if (a && at && aq) {
      at.replaceChildren(document.createTextNode(a.cor === "amarilla" ? "Alerta amarilla" : "Alerta roja"), h("br", {}, []), document.createTextNode(ACAO_VOS[a.acao] || a.acao));
      aq.textContent = "Hasta el " + dataHora(a.vigente_hasta);
    }
  }
  var ACAO_VOS = { "Prepárate para salir": "Preparate para salir", "Salí ahora": "Salí ahora", "Informate": "Informate" };
  function medida(v, un) { return [document.createTextNode(v), h("small", {}, [" " + un])]; }
  function rio(d) {
    var r = d.rio; if (!r) return;
    var n = $("#em-nivel"); if (n) { n.replaceChildren.apply(n, medida(br(r.nivel), "m")); n._orig = null; }
    var an = $("#em-al-nivel"); if (an) an.replaceChildren.apply(an, medida(br(r.nivel), "m"));
    var ai = $("#em-al-imp"), avc = Number(r.variacao_cm) || 0;
    if (ai) ai.textContent = ai.textContent.replace(/^El río (sube|baja) \d+ cm por día\./, "El río " + (avc >= 0 ? "sube" : "baja") + " " + Math.abs(avc) + " cm por día.");
    var v = $("#em-var"); if (v) v.textContent = Math.abs(Number(r.variacao_cm) || 0) + " cm";
    var vh = $("#em-var-h"), vc = Number(r.variacao_cm) || 0;
    if (vh) vh.textContent = (vc >= 0 ? "Sube " : "Baja ") + Math.abs(vc) + " cm por día";
    var hr = $("#em-hora"); if (hr && d.coletado_em) hr.textContent = String(d.coletado_em).slice(11, 16);
    var vb = $("#em-verbo"); if (vb) vb.textContent = r.variacao_cm >= 0 ? "Subió" : "Bajó";
    var l = $("#em-leitura"); if (l) { l.replaceChildren(document.createTextNode("Medición oficial del " + dataCurta(r.data))); if (!r.ok) { l.appendChild(document.createTextNode(" ")); l.appendChild(velhoEl(r.dado_de)); } }
    idade(d); estado(d);
  }
  /* idade do dado: "hace 25 min"; passou de 2 h sem consulta nova, o leitor é avisado (o coletor roda a cada 30 min) */
  function idade(d) {
    var el = $("#em-hace"), av = $("#em-aviso-fonte"); if (!el || !d) return;
    var min = Math.max(0, Math.round((Date.now() - new Date(d.coletado_em).getTime()) / 60000));
    el.textContent = min < 1 ? "hace instantes" : min < 60 ? "hace " + min + " min" : min < 48 * 60 ? "hace " + Math.round(min / 60) + " h" : "hace " + Math.round(min / 1440) + " días";
    var txt = d.aviso_fonte || "";
    if (min > 120) txt = "Nuestra última consulta a Meteorología fue hace " + (min < 48 * 60 ? Math.round(min / 60) + " horas" : Math.round(min / 1440) + " días") + ": puede haber un dato más nuevo en meteorologia.gov.py." + (txt ? " " + txt : "");
    if (av) { av.textContent = txt; av.hidden = !txt; }
  }

  /* ---------------- gráficos (frente C, G1, 15/12/2026): padrão FT/NYT no v6-emergencia-graf.js ----------------
     Uma série forte no marinho, as outras em cinza com o ano no fim da linha; referências num estilo só, com nome;
     leitura num lugar só (o número do cabeçalho e a linha de data). Só desenha o que está visível (abas e «Más»). */
  var G = window.EMGraf;
  function dias(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5); }
  var visivel = function (el) { return el && el.offsetParent !== null; };
  function desenharR1(d) {
    var alvo = $("#em-g1"); if (!G || !visivel(alvo) || !d.serie || !d.serie.length) return;
    var s = d.serie.slice(-61), ini = s[0][0], n = dias(ini, s[s.length - 1][0]), N = d.normal;
    var pts = s.map(function (p) { return [dias(ini, p[0]), p[1], p[0]]; }), meio = s[Math.round(n / 2)] || s[0];
    var per = $("#em-g1-per"); if (per) per.textContent = "Nivel diario en Asunción, últimos " + n + " días. Arrastrá el dedo para ver cada día.";
    G.linha(alvo, {
      h: 190, xmin: 0, xmax: n, ymin: 0, ymax: topoY(pts), yticks: [0, 2, 4, 6, 8, 10].concat(topoY(pts) > 11 ? [12] : []), yun: "m", margemDir: 14, tol: 1,
      aria: "Altura del río Paraguay en Asunción, del " + dataBR(ini) + " al " + dataBR(s[s.length - 1][0]),
      // M1 (Davy, 17/12/2026): o normal é um só na página, a média do dia da DMH (era a faixa P10–P90)
      refs: [{ v: 8, rot: "8,00 · evacuación (SEN, según la prensa)" }, { v: 5.5, rot: "5,50 · cota crítica" }]
        .concat(N && N.media != null ? [{ v: N.media, rot: br(N.media) + " · normal del día", meio: true }] : []),
      xticks: [[0, dataBR(ini)], [dias(ini, meio[0]), dataBR(meio[0])], [n, dataBR(s[s.length - 1][0])]],
      series: [{ pts: pts, forte: true, area: true }],
      num: $("#em-nivel"), sub: $("#em-leitura"),
      ler: function (l) { if (!l.length) return {}; var p = l[0][1]; return { num: esc(br(p[1])) + "<small> m</small>", sub: "Medición oficial del " + esc(dataBR(p[2])) }; }
    });
  }
  /* corrida das cheias (M1, 15/12/2026): na primeira vez que o gráfico entra na tela, as quatro cheias se desenham
     dia a dia em ~5 s; «Ver de nuevo» repete; quem pediu "reduzir movimento" recebe o gráfico pronto */
  var R2 = { feito: false, corrida: null, obs: null, texto: null };
  var semMov = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function correrR2() {
    if (!R2.corrida) return; R2.feito = true;
    var bt = $("#em-g2-de-novo"); if (bt) bt.hidden = true;
    R2.corrida.tocar(function () { if (bt) bt.hidden = false; });
  }
  var CORANO = { "2026": "#2450b8", "2015": "#e0661f", "1992": "#00a0b0", "1983": "#7d3c12" };
  function desenharR2(d, animar) {
    var alvo = $("#em-g2"); if (!G || !visivel(alvo) || !CH) return;
    var lt = $("#em-g2-l"); if (R2.texto == null && lt) R2.texto = lt.innerHTML;
    var anim = !semMov && (animar || !R2.feito) ? 5000 : 0;
    var c0 = CH.cruzou_2026.split("/").reverse().join("-"), C = CH.cheias;
    var p26 = (d.serie || []).map(function (p) { return [dias(c0, p[0]), p[1]]; }).filter(function (p) { return p[0] >= -30; });
    var lim = function (pts) { return pts.filter(function (p) { return p[0] <= 60; }); };
    var pico = function (a, anc) { return C[a].pico_dia <= 60 ? { x: C[a].pico_dia, v: C[a].pico, rot: br(C[a].pico) + " m", anc: anc } : null; };
    var notas = ["1983", "1992", "2015"].filter(function (a) { return C[a].pico_dia > 60; })
      .map(function (a, i) { return { x: 60, v: 10.5 - i * 0.6, rot: a + " llegó a " + br(C[a].pico) + " m el día " + C[a].pico_dia + " →" }; });
    R2.corrida = G.linha(alvo, {
      h: 230, xmin: -30, xmax: 60, ymin: 0, ymax: Math.max(10.8, (D && D.rio ? D.rio.nivel : 0) + 1), yticks: [0, 2, 4, 6, 8, 10], yun: "m", margemDir: 40, tol: 1,
      aria: "Crecidas de 1983, 1992, 2015 y 2026 en Asunción alineadas por el día en que el río pasó 5,50 m",
      refs: [{ v: 5.5, rot: "5,50 · cota crítica", dir: true }],
      xticks: [[-30, "−30"], [0, "0"], [30, "30"], [60, "60"]], xtit: "días desde que el río pasó 5,50 m",
      // cor por ano (Davy, 15/12), validada na skill dataviz: todos os pares, daltonismo ΔE ≥ 18,7, contraste ≥ 3:1
      series: [{ pts: lim(C["1983"].pts), rot: "1983", pico: pico("1983"), cor: CORANO["1983"] }, { pts: lim(C["1992"].pts), rot: "1992", pico: pico("1992"), cor: CORANO["1992"] },
        { pts: lim(C["2015"].pts), rot: "2015", pico: pico("2015", "end"), cor: CORANO["2015"] }, { pts: p26, rot: "2026", forte: true, cor: CORANO["2026"] }],
      xPadrao: p26.length ? p26[p26.length - 1][0] : 0, // parado, a legenda mostra o dia de hoje da cheia de 2026
      cartao: function (x) { // uma linha por ano: bolinha na cor, ano, nível e a data real daquele dia naquela cheia
        var tit = x === 0 ? "El día en que pasó 5,50 m" : Math.abs(x) + (Math.abs(x) === 1 ? " día " : " días ") + (x > 0 ? "después de pasar" : "antes de pasar") + " 5,50 m";
        var lin = [["2026", p26, c0]].concat(["2015", "1992", "1983"].map(function (a) { return [a, C[a].pts, C[a].cruzou.split("/").reverse().join("-")]; }))
          .map(function (q) {
            var pt = null; q[1].forEach(function (p) { if (p[0] === x) pt = p; });
            var dd = new Date(Date.UTC(+q[2].slice(0, 4), +q[2].slice(5, 7) - 1, +q[2].slice(8, 10)) + x * 864e5).toISOString().slice(0, 10);
            var txt = "<b>" + q[0] + "</b>" + (pt ? '<span class="v">' + esc(br(pt[1])) + ' m</span><span class="d">' + esc(dataBR(dd)) + "</span>" : '<span class="v sd">' + (q[0] === "2026" ? "todavía no llegó" : "sin lectura") + "</span>");
            return '<p><i style="background:' + CORANO[q[0]] + '"></i>' + txt + "</p>";
          });
        return '<p class="t">' + tit + "</p>" + lin.join("");
      },
      notas: notas, anim: anim || null, diaRot: anim ? lt : null, diaFim: "",
    });
  }
  function vigiarR2() {
    if (R2.feito || R2.obs || !R2.corrida || !("IntersectionObserver" in window)) { if (R2.corrida && !R2.feito && !("IntersectionObserver" in window)) R2.corrida.pronto(); return; }
    R2.obs = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; }) && !R2.feito) { R2.obs.disconnect(); R2.obs = null; correrR2(); }
    }, { threshold: 0.6 });
    R2.obs.observe($("#em-g2"));
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("#em-g2-de-novo") || !D) return;
    desenharR2(D, true); correrR2();
  });
  function desenharLuz() {
    var alvo = $("#em-g3"); if (!G || !visivel(alvo) || alvo.querySelector("svg")) return;
    G.barras(alvo, { h: 140, aria: "Usuarios de la ANDE sin luz: 550.000 en el pico del 08 y 09/12; 110.000 el 11/12; 68.000 el 13/12; 60.000 el 14/12; meta de unos 10.000 para el 16/12",
      dados: [{ v: 550, rot: "550.000", x: "pico 08/12" }, { v: 110, rot: "110.000", x: "11/12" }, { v: 68, rot: "68.000", x: "13/12" }, { v: 60, rot: "60.000", x: "14/12" }, { v: 10, rot: "~10.000", x: "meta 16/12", meta: true }] });
  }
  /* N1 (Davy, 17/12/2026): o ano do rio contra o promedio de cada mês de 1904 a 2024 (anuário da DMH). A curva do
     promedio liga o meio de cada mês; ao ler, a legenda mostra a data, o nível daquele dia e o promedio do mês. */
  var MESL = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  // o eixo vai a 10 m e cresce sozinho se o rio passar de 9,8 (a curva sairia do gráfico)
  function topoY(pts) { var m = Math.max.apply(null, pts.map(function (p) { return p[1]; })); return m > 9.8 ? Math.ceil(m + 0.5) : 10; }
  function desenharAno() {
    var alvo = $("#em-g4"), A = window.EM_ANO; if (!G || !visivel(alvo) || !A || !A.pts || !A.pts.length) return;
    var ano = A.ano || +A.pts[0][0].slice(0, 4), ini = ano + "-01-01", fimA = dias(ini, ano + "-12-31");
    var meio = function (m) { return dias(ini, ano + "-" + ("0" + (m + 1)).slice(-2) + "-15"); };
    var npts = [[0, (A.normal_mes[11] + A.normal_mes[0]) / 2]].concat(A.normal_mes.map(function (v, m) { return [meio(m), v]; }), [[fimA, (A.normal_mes[11] + A.normal_mes[0]) / 2]]);
    var pts = A.pts.map(function (p) { return [dias(ini, p[0]), p[1], p[0]]; });
    var lt = $("#em-g4-l");
    var legenda = function (x) {
      var p = null; pts.forEach(function (q) { if (!p || Math.abs(q[0] - x) < Math.abs(p[0] - x)) p = q; });
      if (!p) return "";
      var m = +p[2].slice(5, 7) - 1, nm = A.normal_mes[m];
      return "<b>" + esc(dataBR(p[2])) + "</b> · " + esc(br(p[1])) + " m · promedio de " + MESL[m] + ": " + esc(br(nm)) + " m";
    };
    G.linha(alvo, {
      h: 210, xmin: 0, xmax: fimA, ymin: 0, ymax: topoY(pts), yticks: [0, 2, 4, 6, 8, 10].concat(topoY(pts) > 11 ? [12] : []), yun: "m", margemDir: 122, tol: 2,
      aria: "Nivel del río Paraguay en Asunción en " + ano + " y el promedio de cada mes de 1904 a 2024",
      refs: [{ v: A.recorde.nivel, rot: br(A.recorde.nivel) + " · récord, " + MESL[+A.recorde.data.slice(5, 7) - 1] + " de " + A.recorde.data.slice(0, 4) }, { v: 5.5, rot: "5,50 · cota crítica" }],
      xticks: [[0, "ene."], [meio(3), "abr."], [meio(6), "jul."], [meio(9), "oct."], [fimA, "dic."]],
      series: [{ pts: npts, rot: "promedio del mes", tracejado: true }, { pts: pts, forte: true, rot: String(ano) }],
      ler: function (l, x) { if (lt) lt.innerHTML = legenda(x); return {}; }
    });
    if (lt) {
      lt.innerHTML = legenda(pts[pts.length - 1][0]);
      // ao soltar, a legenda volta ao último dia (o gráfico só devolve num/sub; aqui a legenda é própria)
      var sv = alvo.querySelector("svg"), volta = function () { lt.innerHTML = legenda(pts[pts.length - 1][0]); };
      ["pointerleave", "pointercancel", "touchend"].forEach(function (ev) { sv.addEventListener(ev, volta); });
    }
  }
  function graficos() { if (D) { desenharR1(D); desenharAno(); desenharR2(D); vigiarR2(); desenharLuz(); } }

  function aplicar(d) { D = d; faixas(d); rio(d); graficos(); regua(d); if (window.EMMapa && window.EMMapa.chuva) window.EMMapa.chuva(d.chuva); }
  // primeiro, o dado que veio na página (as faixas vencidas saem na hora); depois, o arquivo mais novo
  if (D) { faixas(D); graficos(); idade(D); estado(D); }
  setInterval(function () { idade(D); }, 60000);
  var t = function (d) { return d && d.coletado_em ? new Date(d.coletado_em).getTime() : 0; };
  function buscar() { // devolve true quando chegou dado mais novo que o da tela
    if (!window.fetch) return Promise.resolve(false);
    return fetch(raiz + "assets/emergencia.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.rio && t(d) > t(D)) { aplicar(d); idade(d); return true; } return false; })
      .catch(function () { return false; /* sem rede: fica o dado da tela, já com a data à vista */ });
  }
  buscar();

  /* ---------------- próxima revisão (Davy, 15/12/2026: "uma barra que mostra que daqui a pouco vai ter uma
     atualização"). O coletor revisa as fontes a cada 30 min; o rio a DMH lê uma vez por dia, e o texto não promete
     leitura nova. Ao zerar (com folga), busca o arquivo de novo sem recarregar, só com a aba visível; se a revisão
     atrasa, a contagem some e fica o aviso de dado velho que já existe. Nunca contagem negativa. */
  var CICLO = 30 * 60000, FOLGA = 45000, ESPERA = 10 * 60000;
  var prox = $("#em-prox"), proxTx = $("#em-prox-tx"), proxB = $("#em-prox-b"), tentando = 0, ultimaTent = 0;
  function destacar() {
    [$(".em3 .em-num"), $("#em-meta")].forEach(function (el) {
      if (!el) return; el.classList.remove("em-novo"); void el.offsetWidth; el.classList.add("em-novo");
    });
    if (prox) { prox.classList.add("ok"); proxTx.textContent = "revisado a las " + D.coletado_em.slice(11, 16); }
    setTimeout(function () { if (prox) prox.classList.remove("ok"); }, 4000);
  }
  function relogio() {
    if (!prox || !D) return;
    if (prox.classList.contains("ok")) return;
    var falta = t(D) + CICLO - Date.now();
    if (falta > 0) {
      prox.hidden = false; prox.classList.remove("espera");
      // em minutos, não em mm:ss: "16:16" ao lado de "17:32" lia como um horário (Davy, 16/12/2026)
      var min = Math.ceil(falta / 60000);
      proxTx.replaceChildren(document.createTextNode("Nueva revisión en "), h("b", {}, [min <= 1 ? "1 min" : min + " min"]));
      if (proxB) proxB.style.transform = "scaleX(" + Math.min(1, Math.max(0, 1 - falta / CICLO)).toFixed(4) + ")";
      return;
    }
    if (-falta > ESPERA) { // atrasou: fica o aviso de dado velho (idade), e segue buscando em silêncio a cada 5 min
      prox.hidden = true; proxTx.textContent = "";
      if (!document.hidden && !tentando && Date.now() - ultimaTent >= 5 * 60000) {
        tentando = 1; ultimaTent = Date.now();
        buscar().then(function (novo) { tentando = 0; if (novo) destacar(); });
      }
      return;
    }
    prox.hidden = false; prox.classList.add("espera");
    proxTx.textContent = "Buscando la medición nueva…";
    if (proxB) proxB.style.transform = "scaleX(1)";
    if (document.hidden || tentando || -falta < FOLGA || Date.now() - ultimaTent < 60000) return;
    tentando = 1; ultimaTent = Date.now();
    buscar().then(function (novo) { tentando = 0; if (novo) destacar(); relogio(); });
  }
  relogio();
  setInterval(relogio, 1000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { ultimaTent = 0; relogio(); } });
  window.EMPainel = { // para o teste: volta o relógio do dado da tela, como se a última revisão fosse mais antiga
    envelhecer: function (min) { D = Object.assign({}, D, { coletado_em: new Date(Date.now() - min * 60000).toISOString() }); ultimaTent = 0; relogio(); },
    dado: function () { return D; }
  };
  var larg = window.innerWidth, tm;
  window.addEventListener("resize", function () {
    if (window.innerWidth === larg) return; larg = window.innerWidth;
    clearTimeout(tm); tm = setTimeout(graficos, 150);
  });

  /* ---------------- B1: ¿qué pasa en mi barrio? ---------------- */
  var B = window.EM_BARRIOS;
  var norm = function (t) { return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); };
  var SVG = { rio: ["M3 9c2 0 2-1.5 4.5-1.5S9.5 9 12 9s2-1.5 4.5-1.5S18.5 9 21 9", "M3 14c2 0 2-1.5 4.5-1.5S9.5 14 12 14s2-1.5 4.5-1.5S18.5 14 21 14", "M3 19c2 0 2-1.5 4.5-1.5S9.5 19 12 19s2-1.5 4.5-1.5S18.5 19 21 19"],
    ref: ["M3 11 12 4l9 7", "M5 10v10h14V10", "M10 20v-5h4v5"], luz: ["M13 2 4 14h7l-1 8 9-12h-7z"], agua: ["M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"] };
  /* B1 na frente C: o barrio numa linha de quatro serviços (ícone, nome e estado em cor); tocar num deles mostra a frase
     e a fonte embaixo. Estado só com dado que existe: sem dado é cinza e diz «Sin dato». */
  // datas do texto dos barrios no formato único do painel («2 dic.»), como o gerador faz no HTML
  function datasCurtas(t) { return String(t).replace(/(^|[^\d\/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\d\/])/g, function (m, a, d, me, an) {
    if (+d < 1 || +d > 31 || +me < 1 || +me > 12) return m;
    return a + (+d) + " " + MES[+me - 1] + (an && +an !== new Date().getFullYear() ? " " + an : ""); }).replace(/(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\.\./g, "$1."); }
  // próximo passo depois de escolher o barrio (régua visual, item 21): uma linha no estilo da lista de telefones
  function passo(z) {
    var b = h("button", { type: "button", "class": "em-tel-mas" }, [h("span", { "class": "t" }, [z ? "Qué hacer ahora" : "Teléfonos para reclamar"]), svgIc(["m6 9 6 6 6-6"])]);
    if (z) b.addEventListener("click", function () { abrirAba("hacer"); }); else b.setAttribute("data-abrir", "numeros");
    return b;
  }
  /* B1 e A1 (Davy, 17/12/2026, rodada rodada-f4-normal-e-barrio): a altura do rio a que a parte baixa do barrio pode
     ter água, em faixa, com o aviso completo colado. Regras da crítica de outro olhar (17/12):
     - zona onde a Municipalidad atende famílias e a faixa acima do rio de hoje: o satélite não vê a parte baixa, sem
       número; essa frase sai 7 dias depois da data do dado municipal;
     - faixa acima de 9,5 m: «no vemos» só se, com o desconto do relevo, menos de 1% fica abaixo de 9 m; senão,
       «solo partes muy bajas … como la de 1983»;
     - o cálculo só foi feito até 9 m: com o rio em 9,01 m ou mais (25/12/2026), 1983 deixa de servir de teto, e a frase
       diz até onde o cálculo vale, para não dar segurança falsa. */
  var AVISO_COTA = "Es una estimación con el relieve medido por satélite, que ve techos y árboles: el agua puede llegar antes de lo que dice. No cuenta diques ni desagües. La evacuación la decide la Municipalidad: si te dicen que salgas, salí.";
  var AVISO_CURTO = "La evacuación la decide la Municipalidad: si te dicen que salgas, salí.";
  function cotaBarrio(b) {
    var c = b.cota, M = window.EM_COTA; if (!c || !M || !D || !D.rio) return null;
    var niv = D.rio.nivel, nome = b.nome, f1 = function (v) { return br(v).replace(/0$/, ""); };
    var zmVale = c.zm && M.zonas_de && dias(M.zonas_de, new Date().toISOString().slice(0, 10)) <= 7;
    var pico = (D.serie || []).reduce(function (m, p) { return Math.max(m, p[1]); }, niv); // a crecida em curso, mesmo depois de baixar
    var t, t2, av = AVISO_COTA;
    if (c.zm && c.a > niv) {
      if (zmVale) {
        t = "La Municipalidad ya atiende familias en las partes bajas de " + nome;
        t2 = "El relieve del satélite no alcanza a ver esas partes bajas, así que acá no damos una altura. Dato municipal del " + dataBR(M.zonas_de).replace(/\.$/, "") + ".";
      } else {
        t = "No damos una altura para " + nome;
        t2 = "El relieve del satélite no alcanza a ver sus partes bajas. Seguí los avisos de la Municipalidad.";
      }
      av = AVISO_CURTO;
    } else if (c.a > 9.5 && pico >= 9.01) {
      t = c.p9 < 1 ? "No vemos partes de " + nome + " que se inunden con el río en 9 m" : "Solo partes muy bajas de " + nome + " pueden inundarse con el río en 9 m";
      t2 = "Hoy el río está a " + br(niv) + " m." + (pico > 9.05 ? " Por encima de 9 m no tenemos cálculo: puede haber agua en más partes." : "");
    } else if (c.a > 9.5) {
      if (c.p9 < 1) { t = "No vemos partes de " + nome + " que se inunden con crecidas como las conocidas"; t2 = "La de 1983 llegó a 9,01 m. Hoy el río está a " + br(niv) + " m."; }
      else { t = "Solo partes muy bajas de " + nome + " podrían inundarse con una crecida como la de 1983"; t2 = "Aquella llegó a 9,01 m. Hoy el río está a " + br(niv) + " m."; }
    } else {
      t = "Las partes bajas de " + nome + " pueden inundarse con el río entre " + f1(c.a) + " y " + f1(c.b) + " m";
      t2 = "Hoy el río está a " + br(niv) + " m." + (niv >= c.b ? " Ya pasó esa altura." : "") + (c.zm && zmVale ? " La Municipalidad ya atiende familias de la zona." : "");
    }
    return h("div", { "class": "em-cota" }, [h("p", { "class": "em-cota-t" }, [t]), h("p", { "class": "em-cota-s" }, [t2]),
      h("p", { "class": "em-cota-av" }, [av]), h("small", {}, ["Fuente: " + M.fonte + (c.aprox ? " El límite de este barrio es aproximado." : "")])]);
  }
  function responder(q) {
    var out = $("#em-resp"); if (!out || !B) return;
    var k = norm(q); if (!k) { out.hidden = true; return; }
    var achado = null;
    B.barrios.forEach(function (b) { [b.nome].concat(b.alias || []).forEach(function (a) { if (!achado && (norm(a) === k || (k.length >= 4 && norm(a).indexOf(k) === 0))) achado = b; }); });
    if (!achado) {
      out.replaceChildren(h("p", { "class": "em-resp-tit" }, [q]), h("p", { "class": "em-serv-txt" }, ["Todavía no tenemos datos para este barrio. " + B.geral.sem]), passo(null));
      out.hidden = false; return;
    }
    var z = achado.zona && B.zonas[achado.zona];
    var S = [
      // fora de Asunción não há dado de evacuação: "Sin dato", nunca "Sin evacuación" (Davy, 16/12/2026)
      achado.fora && B.fora ? ["rio", "Río", ["sd", "Sin dato"], B.fora.rio, B.fora.fonte_rio]
        : ["rio", "Río", z ? ["roja", "Evacuación"] : ["ok", "Sin evacuación"], z ? z.rio : B.geral.rio, z ? z.fonte : B.geral.fonte_rio],
      achado.fora && B.fora ? ["ref", "Refugio", ["inf", "Llamá al 911"], B.fora.refugio, B.geral.fonte_ref]
        : ["ref", "Refugio", z && z.refugios ? ["inf", z.refugios.length + " en zona"] : ["inf", "95 en Asunción"], z && z.refugios ? z.refugios.join(". ") + "." : B.geral.refugio, B.geral.fonte_ref],
      // luz e água só entram com dado do bairro (Davy, 16/12/2026: "se não temos dados, o ideal seria retirar")
      achado.luz ? ["luz", "Luz", ["naranja", "Cortes largos"], achado.luz, achado.fonte_luz] : null].filter(Boolean);
    var txt = h("p", { "class": "em-serv-txt", "aria-live": "polite" });
    function mostrar(i) {
      txt.replaceChildren(document.createTextNode(datasCurtas(S[i][3])), h("small", {}, ["Fuente: " + datasCurtas(S[i][4])]));
      [].forEach.call(grade.children, function (b, j) { b.setAttribute("aria-pressed", String(i === j)); });
    }
    var grade = h("div", { "class": "em-servs", role: "group", "aria-label": "Servicios en " + achado.nome }, S.map(function (x, i) {
      var b = h("button", { type: "button", "class": x[2][0], "aria-pressed": "false" }, [svgIc(SVG[x[0]]), x[1], h("small", {}, [x[2][1]])]);
      b.addEventListener("click", function () { mostrar(i); });
      return b;
    }));
    var zn = z ? ", zona " + z.nome : "";
    // população do barrio (Censo 2022, INE): só Asunción, onde o INE publica por barrio
    var POP = ((window.EM_PREV || {}).populacao || {}).barrios || {}, np = !achado.fora && POP[achado.nome];
    var pop = np ? h("p", { "class": "em-pop" }, [Number(np).toLocaleString("es-PY") + " personas vivían en el barrio en 2022 (Censo, Instituto Nacional de Estadística)."]) : null;
    out.replaceChildren.apply(out, [h("p", { "class": "em-resp-tit" }, [achado.nome, h("span", {}, [" · " + (achado.cidade || "Gran Asunción") + (achado.distrito ? ", distrito " + achado.distrito : "") + zn])]), pop, grade, txt, cotaBarrio(achado), passo(z), h("p", { "class": "em-demo" }, [B.geral.demo])].filter(Boolean));
    mostrar(0);
    out.hidden = false;
    try { localStorage.setItem("en-emergencia-barrio", achado.nome); } catch (e) { /* modo privado */ }
  }
  var f = $("#em-busca"), inp = $("#em-barrio");
  if (f && inp) {
    f.addEventListener("submit", function (e) { e.preventDefault(); responder(inp.value); inp.blur(); });
    document.querySelectorAll(".em-sug button").forEach(function (b) { b.addEventListener("click", function () { inp.value = b.textContent; responder(b.textContent); }); });
    document.querySelectorAll(".em-zona").forEach(function (b) { b.addEventListener("click", function () { inp.value = b.dataset.b; responder(b.dataset.b); inp.scrollIntoView({ block: "center", behavior: reduzMov ? "auto" : "smooth" }); }); });
    // sugestões próprias enquanto digita (Davy, 16/12/2026: "não aparece nenhuma opção"): a <datalist> nativa não abre
    // no painel do app e falha em vários Android. Lista própria: começa-com primeiro, depois contém, sem acento.
    var auto = $("#em-auto"), nrm = function (t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); };
    var ROT = {}, NOMES = [].map.call(document.querySelectorAll("#em-barrios-l option"), function (o) { ROT[o.value] = o.dataset.c || "Asunción"; return o.value; });
    function fecharAuto() { if (auto) { auto.hidden = true; auto.replaceChildren(); } inp.setAttribute("aria-expanded", "false"); }
    function escolher(v) { inp.value = v; fecharAuto(); responder(v); inp.blur(); }
    if (auto) {
      inp.addEventListener("input", function () {
        var q = nrm(inp.value); if (q.length < 2) { fecharAuto(); return; }
        var ini = [], meio = [];
        NOMES.forEach(function (n) { var k = nrm(n), i = k.indexOf(q); if (i === 0 || k.indexOf(" " + q) > -1) ini.push(n); else if (i > 0) meio.push(n); });
        var lista = ini.concat(meio).slice(0, 7);
        if (!lista.length) { auto.replaceChildren(h("li", { "class": "vazio" }, ["Sin coincidencias. Probá con otro nombre."])); auto.hidden = false; return; }
        auto.replaceChildren.apply(auto, lista.map(function (n) {
          var nm = n.split(", ")[0], ct = ROT[n], li = h("li", { role: "option", tabindex: "-1", "aria-label": nm + ", " + ct }, [h("b", {}, [nm]), h("span", {}, [ct])]);
          li.addEventListener("pointerdown", function (e) { e.preventDefault(); }); li.addEventListener("click", function () { escolher(n); });
          li.addEventListener("keydown", function (e) { if (e.key === "Enter") escolher(n); });
          return li;
        }));
        auto.hidden = false; inp.setAttribute("aria-expanded", "true");
      });
      inp.addEventListener("keydown", function (e) { if (e.key === "ArrowDown" && !auto.hidden) { var p0 = auto.querySelector("[role=option]"); if (p0) { e.preventDefault(); p0.focus(); } } if (e.key === "Escape") fecharAuto(); });
      auto.addEventListener("keydown", function (e) { var a = document.activeElement; if (e.key === "ArrowDown" && a.nextSibling) { e.preventDefault(); a.nextSibling.focus(); } if (e.key === "ArrowUp") { e.preventDefault(); (a.previousSibling || inp).focus(); } });
      inp.addEventListener("blur", function () { setTimeout(function () { if (!auto.contains(document.activeElement)) fecharAuto(); }, 150); });
      f.addEventListener("submit", fecharAuto);
    }
    try { var salvo = localStorage.getItem("en-emergencia-barrio"); if (salvo) { inp.value = salvo; responder(salvo); } } catch (e) { /* sem armazenamento */ }
  }

  /* ---------------- F1: "Seguir el río" ---------------- */
  // O botão é o Seguir único do portal (v6-site.js grava o tema e mostra o aviso). No protótipo, o aviso de cota ou de
  // alerta novo é simulado com o último evento do arquivo (ultimo_evento), como chegaria no celular de quem segue.
  var TEMA_RIO = "Río Paraguay en Asunción";
  function segueRio() { try { return (JSON.parse(localStorage.getItem("en-temas") || "[]") || []).indexOf(TEMA_RIO) >= 0; } catch (e) { return false; } }
  function avisarEvento(forcar) {
    var ev = D && D.ultimo_evento, C = window.enConta;
    if (!ev || !C || !C.avisar || !segueRio()) return;
    var chave = ev.tipo + ":" + (ev.emitido || ev.data);
    try { if (!forcar && localStorage.getItem("en-emergencia-visto") === chave) return; localStorage.setItem("en-emergencia-visto", chave); } catch (e) { /* sem armazenamento */ }
    C.avisar("Aviso: " + ev.texto, null, null, "sino");
  }
  var bRio = document.querySelector('.em button.seguir[data-tema="' + TEMA_RIO + '"]');
  if (bRio) bRio.addEventListener("click", function () { setTimeout(function () { if (segueRio()) avisarEvento(true); }, 4800); });
  setTimeout(function () { avisarEvento(false); }, 1200);

  /* ---------------- F2: tarjeta del día para WhatsApp ---------------- */
  var wa = $("#em-wa");
  if (wa && wa.dataset.texto) wa.href = "https://wa.me/?text=" + encodeURIComponent(wa.dataset.texto + " " + location.href.split(/[?#]/)[0]);

  /* ---------------- Qué pasa en cada nivel: a água sobe com mola até o nível do dia ---------------- */
  // calibragem igual à do gerador (REGUA): rua em y=452 de 681 px = 5,50 m; 45 px por metro
  var RG = { alt: 681, rua: 452, ruaM: 5.5, pxM: 45 };
  var reduzMov = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function topoRegua(v) { return Math.max(0, Math.min(100, (RG.rua - (v - RG.ruaM) * RG.pxM) / RG.alt * 100)); }
  var regAt = null; // a régua segue o dado do dia quando a página atualiza sozinha
  function regua(d) {
    var fig = $("#em-regua"); if (!fig || !d || !d.rio) return;
    var antes = Number(fig.dataset.hoje);
    fig.dataset.hoje = d.rio.nivel;
    var h = document.querySelector(".em-regua-chips .hoy");
    if (h) { h.dataset.v = d.rio.nivel; h.textContent = "Nivel del " + dataBR(d.rio.data) + ": " + br(d.rio.nivel) + " m"; }
    if (regAt && Math.abs(regAt.valor() - antes) < 0.01) regAt.ir(d.rio.nivel, true);
  }
  (function () {
    var fig = $("#em-regua"), agua = fig && fig.querySelector(".agua"), alca = $("#em-regua-alca"), rot = $("#em-regua-hoje"), diz = $("#em-regua-diz");
    if (!fig || !agua || !alca) return;
    var COT = [].map.call(document.querySelectorAll(".em-cotas li"), function (li) {
      return { v: Number(li.dataset.v), li: li, q: li.querySelector(".q").textContent };
    }).sort(function (a, b) { return b.v - a.v; });
    var chips = [].slice.call(document.querySelectorAll(".em-regua-chips button"));
    var hoje = function () { return Number(fig.dataset.hoje); };
    var v = hoje(), loop = 0;
    var limita = function (x) { return Math.max(1, Math.min(10, Math.round(x * 100) / 100)); };
    function nivelDoPx(y, h) { return RG.ruaM + (RG.rua - y / h * RG.alt) / RG.pxM; }
    function cotaDe(x) { for (var i = 0; i < COT.length; i++) if (x >= COT[i].v) return COT[i]; return null; }
    function rotulo(x) { rot.textContent = br(x) + " m" + (Math.abs(x - hoje()) < 0.005 && D && D.rio ? " · " + dataBR(D.rio.data) : ""); }
    function texto(x) {
      var c = cotaDe(x);
      COT.forEach(function (k) { k.li.classList.toggle("on", k === c); });
      chips.forEach(function (b) { b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.v) - x) < 0.005)); });
      if (diz) diz.textContent = (Math.abs(x - hoje()) < 0.005 && D && D.rio ? "El " + dataBR(D.rio.data) + ", con " : "Con ") + br(x) + " m: " +
        (c ? c.q : "el río sigue debajo de la alerta amarilla y no entra en los barrios.");
      alca.setAttribute("aria-valuenow", String(x)); alca.setAttribute("aria-valuetext", br(x) + " m");
    }
    function acompanhar() { // durante a mola, o número lê a altura real da água, quadro a quadro
      cancelAnimationFrame(loop);
      var fim = performance.now() + 1800;
      (function q(t) {
        var m = new DOMMatrixReadOnly(getComputedStyle(agua).transform), h = fig.clientHeight;
        if (h) rotulo(limita(nivelDoPx(m.m42, h)));
        if (t < fim) loop = requestAnimationFrame(q); else rotulo(v);
      })(performance.now());
    }
    function ir(x, mola) {
      var antes = cotaDe(v); v = limita(x);
      fig.classList.toggle("arrastando", !mola);
      fig.style.setProperty("--topo", topoRegua(v).toFixed(2) + "%");
      texto(v);
      if (mola && !reduzMov) acompanhar(); else rotulo(v);
      if (!mola && cotaDe(v) !== antes && navigator.vibrate) navigator.vibrate(8); // passou de uma cota: toque leve
    }
    regAt = { ir: ir, valor: function () { return v; } };
    texto(v); rotulo(v);
    function sobe() { fig.classList.add("sobe"); if (!reduzMov) acompanhar(); }
    if (reduzMov || !("IntersectionObserver" in window)) fig.classList.add("sobe", "sem-mola");
    else {
      rotulo(1);
      var io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { sobe(); io.disconnect(); } }); }, { threshold: 0.45 });
      io.observe(fig);
    }
    // arrastar: só a alça trava a rolagem (touch-action: none); a água segue o dedo sem mola
    alca.addEventListener("pointerdown", function (ev) {
      fig.classList.add("sobe"); alca.setPointerCapture(ev.pointerId); fig.classList.add("arrastando");
      var r = fig.getBoundingClientRect();
      function mover(e) { ir(nivelDoPx(e.clientY - r.top, r.height), false); }
      function soltar() { alca.removeEventListener("pointermove", mover); fig.classList.remove("arrastando"); }
      alca.addEventListener("pointermove", mover);
      alca.addEventListener("pointerup", soltar, { once: true }); alca.addEventListener("pointercancel", soltar, { once: true });
      mover(ev);
    });
    alca.addEventListener("keydown", function (e) {
      var passo = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1, PageUp: 0.5, PageDown: -0.5 }[e.key];
      if (passo) { e.preventDefault(); ir(v + passo, false); fig.classList.remove("arrastando"); }
      else if (e.key === "Home") { e.preventDefault(); ir(1, true); } else if (e.key === "End") { e.preventDefault(); ir(10, true); }
    });
    chips.forEach(function (b) { b.addEventListener("click", function () { fig.classList.add("sobe"); ir(Number(b.dataset.v), true); }); });
  })();

  /* ---------------- detalhe do ponto do mapa, na folha ---------------- */
  var det = $("#em-detalhe");
  var celular = function () { return !matchMedia("(min-width: 1000px)").matches; };
  function subirFolha() { // no celular a folha volta à altura inicial, com o detalhe à vista sobre o mapa
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: reduzMov ? "auto" : "smooth" });
  }
  /* Ficha do ponto tocado no mapa (Davy, 15/12: "mais moderno, ocupando melhor os espaços"). Molde da ficha de lugar do
     Google Maps e do cartão do Material 3: ícone do tipo + título, o número que importa em destaque, fatos curtos com
     ícone, ações lado a lado e a fonte numa linha miúda. Tudo por textContent. */
  var IC = {
    ref: ["M3 11l9-7 9 7", "M5 10v10h14V10", "M10 20v-6h4v6"],
    por: ["M2 10c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0", "M2 16c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0"],
    saude: ["M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"],
    zona: ["M12 3 2 20h20z", "M12 10v4", "M12 17h.01"],
    sat: ["M4 14c2-1.6 4-1.6 6 0s4 1.6 6 0 3-1.2 4 0", "M4 19c2-1.6 4-1.6 6 0s4 1.6 6 0 3-1.2 4 0", "M13 3l3 3-3 3-3-3z", "M8 4l2 2M16 9l2 2"],
    pin: ["M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z", "M12 10h.01"],
    ok: ["M5 12.5l4.5 4.5L19 7"],
    alerta: ["M12 3 2 20h20z", "M12 10v4", "M12 17h.01"],
    hora: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 7v5l3 2"],
    info: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 11v5", "M12 8h.01"],
    rota: ["M3 11 21 3l-8 18-2-8z"],
    chuva: ["M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z"],
    tel: ["M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"],
    wa: ["M4 20l1.3-4A8 8 0 1 1 8 18.7z", "M9.5 9c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1c-1 0-2-1-2-2l1-1-1-2z"]
  };
  window.EMDetalhe = function (p) {
    if (!det || !p) return;
    var mil = (window.EMMapa && window.EMMapa.mil) || String, c = null;
    var rota = function (o) { return { t: "Cómo llegar", ic: "rota", pri: true, href: "https://www.google.com/maps/dir/?api=1&destination=" + Number(o.lat) + "," + Number(o.lon) }; };
    var tel = function (n, t) { return { t: t, ic: "tel", href: "tel:" + n }; };
    if (p.tipo === "ref" && p.r) {
      // P7 (Davy, 17/12/2026): o último conteo de famílias do refúgio e o contato que a Municipalidad publica
      var R = p.r, temO = R.ocup !== null && R.ocup !== undefined && R.ocup !== "";
      var cont = (typeof R.cont === "string" ? JSON.parse(R.cont || "[]") : (R.cont || []));
      c = { tipo: "Refugio", ic: "ref", nome: R.nome,
        num: temO ? mil(R.ocup) : "", numRot: temO ? "familias en el refugio · conteo del " + dataBR(R.od) : "",
        fatos: (temO ? [] : [["info", "Sin conteo de familias en la planilla municipal" + (R.familias ? " · capacidad prevista: " + mil(R.familias) : "")]])
          .concat(R.zona ? [["pin", "Zona " + R.zona]] : []).concat([(R.ver === 1 || R.georref === "VERIFICAR") ? ["alerta", "Ubicación por verificar (Municipalidad)"] : ["ok", "Ubicación verificada por la Municipalidad"]]),
        cont: cont, acoes: [rota(R), tel("911", "Traslado · 911")],
        fonte: "Municipalidad de Asunción, planilla de refugios del COE" + (cont.length ? "; contacto publicado en el portal municipal de emergencia" : "") };
    } else if (p.tipo === "por" && p.p) {
      c = { tipo: "Puerto del río", ic: "por", nome: p.p.nome, num: br(p.p.nivel) + " m",
        numRot: (p.p.variacao_cm >= 0 ? "+" : "−") + Math.abs(p.p.variacao_cm) + " cm en 24 h",
        fatos: [["hora", "Lectura del " + dataBR(p.p.data)], ["pin", "Posición aproximada: centro de la ciudad"]], acoes: [], fonte: "DMH-DINAC, tabla diaria" };
    } else if (p.tipo === "chuva" && p.e) {
      var E = p.e, C = p.C || {}, ds = C.dias || [], mmF = function (v) { return (v >= 10 ? Math.round(v) : br(v, 1)) + " mm"; };
      var per = p.janela === "72" ? "del " + dataBR(ds[0]) + " al " + dataBR(ds[2])
        : (C.janela24 === "24h" ? "en las últimas 24 h" : "desde ayer a las 00:00");
      c = { tipo: "Estación meteorológica · DMH", ic: "chuva", nome: E.nome, num: mmF(p.janela === "72" ? E.mm72 : E.mm24), numRot: "de lluvia " + per,
        fatos: [["hora", ds.map(function (d, i) { return dataBR(d) + ": " + mmF(E.dias[i] || 0); }).join(" · ")],
          ["pin", [E.cidade, E.depto].filter(Boolean).join(", ")],
          ["info", "Última transmisión de la estación: " + (E.ultima ? dataHora(E.ultima) : "sin dato")]],
        acoes: [], fonte: (C.fonte || "DMH-DINAC, estaciones automáticas") + ", revisado a las " + String(C.dado_de || "").slice(11, 16) + (C.ok === false ? " (la DMH no respondió en la última consulta)" : "") };
    } else if (p.tipo === "zona") {
      c = { tipo: "Zona evacuada", ic: "zona", nome: p.zona + (p.barrio && p.barrio !== p.zona ? " · barrio " + p.barrio : ""),
        num: p.familias ? mil(p.familias) : "", numRot: p.familias ? "familias desplazadas" : "",
        fatos: [["hora", "En evacuación desde el 02/12/2026"]], acoes: [tel("911", "Traslado · 911")], fonte: "Municipalidad de Asunción (DGGRRD), 14/12/2026" };
    } else if (p.tipo === "saude" && p.h) {
      c = { tipo: p.h.tipo === "hospital" ? "Hospital" : "Puesto de salud", ic: "saude", nome: p.h.nome,
        fatos: [["info", "Confirmá la atención por teléfono antes de ir"]], acoes: [rota(p.h), tel("141", "SEME · 141")], fonte: "OpenStreetMap (ODbL), 15/12/2026" };
    } else if (p.tipo === "prev" && p.P && p.P.deptos && p.P.deptos[p.nome]) {
      // L1+M1+D1 (Davy, 17/12/2026): faixa única dos dois modelos, dia por dia, e o aviso de que não é alerta
      var PV = p.P, dp = PV.deptos[p.nome], ds2 = PV.dias || [], SEMA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
      var nomeDia = function (iso) { return SEMA[new Date(iso + "T12:00:00-03:00").getDay()] + " " + Number(iso.slice(8, 10)); };
      var faixa = function (a) { return a[1] < 1 ? "sin lluvia" : (a[0] === a[1] ? a[1] + " mm" : a[0] + " a " + a[1] + " mm"); };
      var a0 = dp.dias[p.dia] || [0, 0, 0];
      // o dia mais chuvoso: com empate, os dois dias (crítica da rodada)
      var topo = Math.max.apply(null, dp.dias.map(function (a) { return a[1]; }));
      var piores = ds2.filter(function (d, i) { return dp.dias[i] && dp.dias[i][1] === topo && topo >= 1; }).map(nomeDia);
      var fatos = [];
      if (dp.divergem && dp.divergem[p.dia]) fatos.push(["info", "El rango es amplio porque los dos modelos no coinciden."]);
      if (a0[2] > a0[1]) fatos.push(["chuva", "Hasta " + a0[2] + " mm en algunas zonas del departamento."]);
      fatos.push(["hora", ds2.map(function (d, i) { return nomeDia(d) + ": " + faixa(dp.dias[i]); }).join(" · ")]);
      if (piores.length) fatos.push(["chuva", "El día más lluvioso: " + piores.join(" y ") + "."]);
      fatos.push(["alerta", PV.aviso || "Es un pronóstico. Las alertas oficiales son de Meteorología y de la Secretaría de Emergencia Nacional."]);
      // hora da corrida em Asunción (UTC-3), sem sigla para o leitor
      var rodLocal = function (iso) { var d = new Date(String(iso).replace(/Z$/, ":00Z")); if (isNaN(d)) return "";
        var l = new Date(d.getTime() - 3 * 3600000).toISOString(); return dataBR(l.slice(0, 10)) + ", " + l.slice(11, 16); };
      var rods = PV.rodadas || {}, rodTx = Object.keys(rods).map(function (k) { return (k === "ECMWF" ? "modelo europeo" : "modelo estadounidense") + " del " + rodLocal(rods[k]); }).join(" y ");
      c = { tipo: "Pronóstico de lluvia · " + nomeDia(ds2[p.dia] || ""), ic: "chuva", nome: p.nome,
        num: a0[1] < 1 ? "Sin lluvia" : (a0[0] === a0[1] ? a0[1] + " mm" : a0[0] + " a " + a0[1] + " mm"), numRot: a0[1] < 1 ? "prevista para ese día" : "puede llover ese día",
        fatos: fatos, acoes: [], fonte: "Centro Europeo de Previsiones Meteorológicas, con el Servicio Meteorológico Nacional de Estados Unidos de respaldo" + (rodTx ? " · " + rodTx : "") };
    } else if (p.tipo === "dep" && p.d) {
      // S1 (Davy, 17/12/2026): os dois números da SEN, cada um com o que conta
      var S = p.S || {}, d0 = p.d, per = S.periodo || [];
      var fat = [];
      if (d0.fam > 0 && d0.geral > 0) fat.push(["info", mil(d0.geral) + " familias asistidas por inundación, tormenta y sequía"]);
      if (d0.pop) fat.push(["pin", mil(d0.pop) + " personas vivían en el departamento en 2022"]);
      if (per.length === 2) fat.push(["hora", "Familias asistidas del " + dataBR(per[0]) + " al " + dataBR(per[1])]);
      if (S.ok === false) fat.push(["alerta", "El sitio de la Secretaría no respondió en la última consulta: es el último dato publicado"]);
      c = { tipo: "Departamento", ic: "zona", nome: d0.nome,
        num: d0.fam > 0 ? mil(d0.fam) : (d0.geral > 0 ? mil(d0.geral) : ""),
        numRot: d0.fam > 0 ? "familias asistidas por la crecida del río" : (d0.geral > 0 ? "familias asistidas por inundación, tormenta y sequía" : ""),
        fatos: fat, acoes: [], fonte: "Secretaría de Emergencia Nacional, actualizado el " + (S.dado_de ? dataHora(S.dado_de) : "sin fecha") + (d0.pop ? " · población: Instituto Nacional de Estadística, Censo 2022" : "") };
    } else if (p.tipo === "sat" && p.s) {
      // A1/B1 (Davy, 17/12/2026): área e data da mancha no departamento tocado; sem número de pessoas
      var SS = p.S || {}, s0 = p.s, idd = Math.round((Date.now() - new Date(s0.data + "T12:00:00-03:00").getTime()) / 86400000);
      var km = s0.km2 >= 10 ? Math.round(s0.km2) : String(Math.round(s0.km2 * 10) / 10).replace(".", ",");
      c = { tipo: "Agua vista por satélite", ic: "sat", nome: s0.depto || "Paraguay", num: "Unos " + km + " km²", numRot: "con agua donde normalmente no hay",
        fatos: [["hora", "Imagen del satélite del " + dataBR(s0.data) + " (hace " + idd + (idd === 1 ? " día)" : " días)")],
          ["info", "El satélite casi no ve el agua entre casas: en los barrios inundados la mancha queda corta. En Asunción, mirá las zonas de la Municipalidad (capa Familias)."],
          ["alerta", SS.aviso || "Es lo que vio el satélite hace unos días, no un pronóstico ni una alerta."]],
        acoes: [], fonte: "Satélite Sentinel-1, servicio de emergencias Copernicus (Unión Europea). " + (SS.atribuicao || "Contains modified Copernicus Emergency Management Service information 2026.") };
    } else if (p.tipo === "cap" && p.tit) {
      // T (Davy, 18/12/2026): o selo do mapa mostra só «Tormentas extremas»; a validade e a fonte ficam nesta ficha
      c = { tipo: "Alerta de tormentas · DMH", ic: "alerta", nome: p.tit,
        fatos: (p.vence ? [["hora", "Vigente hasta el " + dataHora(p.vence)]] : []).concat([["pin", "Zona marcada en el mapa"]]).concat(TORMENTA.slice(0, 1).map(function (t) { return ["info", t]; })),
        acoes: [], fonte: "Dirección de Meteorología e Hidrología (DMH-DINAC), alerta oficial" };
    } else if (p.tipo === "zonam" && p.z) {
      c = { tipo: "Zona afectada · Centro Municipal N° " + p.z.id, ic: "zona", nome: p.z.nome, num: mil(p.z.familias), numRot: "familias afectadas",
        fatos: [["info", "Cuenta familias de toda la zona del centro municipal: no dice dónde llegó el agua"], ["info", "Informe municipal sin fecha: no se suma a las 6.935 desplazadas del 14/12"]].concat(p.z.barrios && p.z.barrios.length ? [["pin", p.z.barrios.join(", ")]] : []),
        acoes: [tel("911", "Traslado · 911")], fonte: "Municipalidad de Asunción, informe «Fenómeno El Niño»; zona aproximada" };
    } else return;
    var fechar = h("button", { type: "button", "class": "em-det-x", "aria-label": "Cerrar" }, [svgIc(["M6 6l12 12M18 6 6 18"])]);
    var filhos = [h("div", { "class": "em-det-cab" }, [h("span", { "class": "em-det-ic" }, [svgIc(IC[c.ic])]),
      h("div", { "class": "em-det-tit" }, [h("p", { "class": "tp" }, [c.tipo]), h("h3", {}, [c.nome])]), fechar])];
    if (c.num) filhos.push(h("p", { "class": "em-det-num" }, [h("b", {}, [c.num]), h("span", {}, [c.numRot])]));
    filhos.push(h("ul", { "class": "em-det-fatos" }, c.fatos.map(function (f) { return h("li", {}, [svgIc(IC[f[0]]), h("span", {}, [f[1]])]); })));
    if (c.cont && c.cont.length) filhos.push(h("div", { "class": "em-det-cont" }, [h("p", { "class": "tp" }, ["Contacto municipal"])].concat(c.cont.map(function (k) {
      var d = String(k[2]), fmt = d.slice(0, 4) + " " + d.slice(4, 7) + " " + d.slice(7), cel = /^09/.test(d);
      return h("a", { "class": "em-det-k", href: cel ? "https://wa.me/595" + d.slice(1) : "tel:" + d, rel: "noopener", target: cel ? "_blank" : null,
        "aria-label": (cel ? "WhatsApp de " : "Llamar a ") + k[1] + ", " + fmt }, [svgIc(IC[cel ? "wa" : "tel"]), h("span", {}, [h("b", {}, [k[1]]), h("small", {}, [(k[0] === "SEN" ? "SEN · " : "Municipalidad · ") + fmt])])]);
    }))));
    if (c.acoes.length) filhos.push(h("div", { "class": "em-det-acoes" }, c.acoes.map(function (a) {
      return h("a", { "class": "em-det-bt" + (a.pri ? " pri" : ""), href: a.href, rel: a.pri ? "noopener" : null, target: a.pri ? "_blank" : null }, [svgIc(IC[a.ic]), a.t]);
    })));
    filhos.push(h("p", { "class": "em-det-fonte" }, ["Fuente: " + c.fonte]));
    det.replaceChildren.apply(det, filhos);
    det.dataset.tipo = p.tipo; det.hidden = false;
    fechar.addEventListener("click", function () { det.hidden = true; });
    // Esc fecha a ficha (17/12/2026: com o contato municipal ela cresceu e, no celular, cobre o item seguinte da lista)
    if (!det.dataset.esc) { det.dataset.esc = "1"; document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !det.hidden) det.hidden = true; }); }
    // celular (auditoria de 16/12/2026, crítico 2): a ficha é uma folha própria presa ao pé, por cima da folha das abas,
    // com nome, número e ações à vista sem rolar; no computador segue dentro do painel
    if (!celular()) det.scrollIntoView({ block: "nearest", behavior: reduzMov ? "auto" : "smooth" });
    else { subirFolha(); fechar.focus({ preventScroll: true }); } // a folha das abas desce: o mapa fica à vista atrás da ficha
  };
  /* «Adónde ir» (auditoria de 16/12/2026, crítico 5): "para onde vou?" levava ~6 ações. Um toque pede a localização e
     lista os 3 refúgios mais perto, cada um com «Cómo llegar» e «Ver en el mapa». A posição não sai do aparelho. */
  var pBt = $("#em-perto-bt"), pSt = $("#em-perto-st"), pL = $("#em-perto-l"), pAlt = $("#em-perto-alt"), pSel = $("#em-perto-sel"), pMapa = $("#em-perto-mapa");
  // toda resposta fica visível: mesmo texto de novo pisca, para o segundo toque não parecer "não aconteceu nada"
  var st = function (t) { pSt.hidden = false; pSt.textContent = t; pSt.classList.remove("em-novo"); void pSt.offsetWidth; pSt.classList.add("em-novo"); };
  // a resposta sobe para a área visível (no celular ela nascia no pé da tela, atrás das barras do site)
  var mostrarResp = function (el) { if (el && !el.hidden) el.scrollIntoView({ block: "nearest", behavior: reduzMov ? "auto" : "smooth" }); };
  var refsJa = function () { return (window.EMMapa && window.EMMapa.refugios && window.EMMapa.refugios()) || []; };
  function listar(la, lo, origem) {
    var refs = refsJa();
    if (!refs.length) { st("El mapa todavía está cargando. Probá de nuevo en unos segundos."); return; }
    var R = 6371, rad = Math.PI / 180;
    var dist = function (c) { var dLa = (c[1] - la) * rad, dLo = (c[0] - lo) * rad;
      var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la * rad) * Math.cos(c[1] * rad) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
      return 2 * R * Math.asin(Math.sqrt(a)); };
    var top = refs.map(function (f) { return { f: f, d: dist(f.geometry.coordinates) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3);
    if (top[0].d > 40) st("No hay refugios municipales cerca: la lista es de Asunción.");
    else if (origem) st(origem); else pSt.hidden = true;
    pL.replaceChildren.apply(pL, top.map(function (t) {
      var p = t.f.properties, c = t.f.geometry.coordinates;
      var m50 = Math.round(t.d * 1000 / 50) * 50, km = m50 < 1000 ? m50 + " m" : br(Math.max(t.d, 1), 1) + " km";
      var ver = h("button", { type: "button", "class": "em-perto-ver" }, ["Ver en el mapa"]);
      ver.addEventListener("click", function () { if (window.EMMapa) { window.EMMapa.ligar(["refugios"]); window.EMMapa.irPara(p.id); } window.scrollTo({ top: 0, behavior: reduzMov ? "auto" : "smooth" }); });
      return h("li", {}, [h("div", { "class": "em-perto-tx" }, [h("b", {}, [p.nome]), h("span", {}, [km + " en línea recta" + (p.zona ? " · zona " + p.zona : "") + (p.ocup !== null && p.ocup !== undefined && p.ocup !== "" ? " · " + Number(p.ocup).toLocaleString("es-PY") + " familias" : "")])]),
        h("div", { "class": "em-perto-acoes" }, [h("a", { "class": "em-det-bt pri", href: "https://www.google.com/maps/dir/?api=1&destination=" + Number(c[1]) + "," + Number(c[0]), target: "_blank", rel: "noopener" }, [svgIc(IC.rota), "Cómo llegar"]), ver])]);
    }));
    pL.hidden = false; mostrarResp(pL);
  }
  // sem localização (negada, sem GPS ou no painel do app), o botão continua útil: escolher o barrio (o centro dele
  // vira o ponto de partida) ou ver todos os refúgios no mapa (Davy, 16/12/2026: "quando clico no botão não acontece nada")
  var COM_CENTRO = (B && B.barrios ? B.barrios : []).filter(function (b) { return b.centro; });
  /* com barrio já escolhido, a lista vem dele e a frase dizia só «Desde el centro de X»: o segundo toque sem localização
     mostrava a tela igual e parecia não responder (teste de 17/12/2026). A primeira frase curta da tentativa entra antes. */
  var motivoSemLocal = "";
  function semLocal(t, curto) {
    st(t); motivoSemLocal = curto || "";
    if (!pAlt) return;
    if (!pSel.options.length) {
      pSel.appendChild(h("option", { value: "" }, ["Elegí tu barrio"]));
      var grupos = {};
      COM_CENTRO.forEach(function (b, i) { var c = b.fora ? "Alrededores" : "Asunción"; (grupos[c] = grupos[c] || []).push(h("option", { value: String(i) }, [b.nome + (b.cidade ? ", " + b.cidade : "")])); });
      ["Asunción", "Alrededores"].forEach(function (c) { if (grupos[c]) pSel.appendChild(h("optgroup", { label: c }, grupos[c])); });
      try { var salvo = localStorage.getItem("en-emergencia-barrio"); COM_CENTRO.forEach(function (b, i) { if (b.nome === salvo) pSel.value = String(i); }); } catch (e) { /* sem armazenamento */ }
    }
    pAlt.hidden = false;
    if (pSel.value) pSel.dispatchEvent(new Event("change")); else mostrarResp(pAlt);
  }
  if (pSel) pSel.addEventListener("change", function () {
    var b = COM_CENTRO[+pSel.value]; if (!pSel.value || !b) { pL.hidden = true; return; }
    listar(b.centro[1], b.centro[0], (motivoSemLocal ? motivoSemLocal + " Refugios desde el centro de " : "Desde el centro de ") + b.nome + ".");
    motivoSemLocal = "";
  });
  if (pMapa) pMapa.addEventListener("click", function () {
    if (window.EMMapa) window.EMMapa.ligar(["refugios"]);
    if (celular()) { var fo = $(".em-folha"); if (fo) fo.scrollTo({ top: 0, behavior: reduzMov ? "auto" : "smooth" }); }
    window.scrollTo({ top: 0, behavior: reduzMov ? "auto" : "smooth" });
    st("Refugios activados en el mapa.");
  });
  // o segundo toque nunca repete a mesma tela: com a localização negada, diz como permitir e leva ao campo do barrio;
  // com a localização, refaz a lista e diz que atualizou (Davy, 16/12/2026: "quando clico de novo não acontece nada")
  var negadas = 0, achadas = 0, pBtTx = pBt && pBt.querySelector("span");
  if (pBt) pBt.addEventListener("click", function () {
    if (!refsJa().length) { st("El mapa todavía está cargando. Probá de nuevo en unos segundos."); return; }
    if (!navigator.geolocation) { semLocal("Tu navegador no comparte la ubicación. Elegí tu barrio o mirá todos en el mapa."); if (pSel) pSel.focus(); return; }
    st("Buscando tu ubicación…"); pBt.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      pBt.disabled = false; if (pAlt) pAlt.hidden = true; negadas = 0;
      listar(pos.coords.latitude, pos.coords.longitude, achadas++ ? "Lista actualizada con tu ubicación." : "");
      if (pBtTx) pBtTx.textContent = "Actualizar con mi ubicación";
    }, function () {
      pBt.disabled = false;
      var otra = negadas++;
      semLocal(otra ? "Tu teléfono sigue sin compartir la ubicación. Permitila en los ajustes del navegador, o elegí tu barrio acá abajo."
        : "No pudimos ver tu ubicación. Elegí tu barrio o mirá todos los refugios en el mapa.",
        otra ? "Tu teléfono sigue sin compartir la ubicación." : "No pudimos ver tu ubicación.");
      if (negadas > 1 && pSel) pSel.focus({ preventScroll: true });
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });

  document.querySelectorAll(".em-ref").forEach(function (b) {
    b.addEventListener("click", function () {
      if (window.EMMapa && window.EMMapa.irPara) window.EMMapa.irPara(b.dataset.id);
      if (!celular()) window.scrollTo({ top: 0, behavior: reduzMov ? "auto" : "smooth" });
    });
  });

  /* ---------------- fonte num toque (T1) e minuto a minuto com «Ver los anteriores» ---------------- */
  document.querySelectorAll(".em-fonte-bt").forEach(function (b) {
    var p = b.nextElementSibling;
    b.addEventListener("click", function () { var on = p.hidden; p.hidden = !on; b.setAttribute("aria-expanded", String(on)); });
  });
  document.querySelectorAll(".em-mais-tl").forEach(function (b) {
    b.addEventListener("click", function () {
      var ol = b.previousElementSibling; if (ol) ol.querySelectorAll("li[hidden]").forEach(function (li) { li.hidden = false; });
      b.remove();
    });
  });

  /* ---------------- alça da folha (celular): alterna as duas alturas pela própria rolagem da página ---------------- */
  var alca = $("#em-alca"), folha = $("#em-folha");
  if (alca && folha) alca.addEventListener("click", function () {
    var alvo = folha.getBoundingClientRect().top + window.scrollY - 8;
    window.scrollTo({ top: window.scrollY > alvo / 2 ? 0 : alvo, behavior: reduzMov ? "auto" : "smooth" });
  });

  /* ---------------- abas da folha (P3, 15/12/2026): uma por vez; setas do teclado trocam de aba ---------------- */
  var abas = [].slice.call(document.querySelectorAll(".em-abas [role=tab]"));
  // a aba aberta mora no endereço (?aba=asuncion), para o F5 não tirar a pessoa do lugar (CLAUDE.md do projeto, 18/12/2026);
  // a primeira aba («Ahora») não escreve nada, e os outros parâmetros (capas=, ver=…) ficam como estão
  function gravarAba(id) {
    try { var u = new URL(location.href); if (!abas.length || id === abas[0].dataset.a) u.searchParams.delete("aba"); else u.searchParams.set("aba", id);
      // o estado do mapa de Asunción (ver=, serie=, b=, q=) só vale dentro da aba dele: fora dela, sai do endereço
      if (id !== "asuncion") ["ver", "serie", "b", "q"].forEach(function (k) { u.searchParams.delete(k); });
      if (u.href !== location.href) history.replaceState(history.state, "", u.href); } catch (_) {}
    // de volta à aba de Asunción, o mapa grava de novo o estado em que ficou (o temporal aberto sobrevive ao F5)
    if (id === "asuncion" && typeof window.F5VEndereco === "function") try { window.F5VEndereco(); } catch (_) {}
  }
  function abrirAba(id, foco) {
    gravarAba(id);
    abas.forEach(function (b) { var on = b.dataset.a === id; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on && foco) b.focus(); });
    document.querySelectorAll(".em-aba").forEach(function (s) { s.hidden = s.dataset.a !== id; });
    // a barra de abas é fixa: se a aba nova começa escondida sob ela (quem trocou estava no meio de uma aba longa),
    // a página volta até o começo da aba, logo abaixo da barra (régua visual, item 19)
    var sec = $("#em-a-" + id), barra = $(".em-abas");
    if (sec && barra) { var fundo = barra.getBoundingClientRect().bottom, topo = sec.getBoundingClientRect().top; if (topo < fundo - 1) window.scrollBy(0, topo - fundo); }
    // R1: em «Qué hacer», o 911 e o «Adónde ir» ficam à vista sem rolar; no celular a folha sobe o que faltar
    var fixo = sec && celular() && sec.querySelector("[data-sem-rolar]");
    if (fixo) { var falta = fixo.getBoundingClientRect().bottom - (innerHeight - 16); if (falta > 0) window.scrollBy({ top: falta, behavior: reduzMov ? "auto" : "smooth" }); }
    graficos();
  }
  abas.forEach(function (b, i) {
    b.addEventListener("click", function () {
      // tocar na aba que já está aberta leva ao começo dela, com a barra colada no topo (como no iPhone; pedido da
      // publicação, 17/12/2026: na página solta, com a barra no meio da tela, o toque não fazia nada)
      if (b.getAttribute("aria-selected") === "true") {
        var sec = $("#em-a-" + b.dataset.a), barra = $(".em-abas");
        if (sec && barra) {
          var alvo = window.scrollY + sec.getBoundingClientRect().top - barra.getBoundingClientRect().height;
          if (Math.abs(alvo - window.scrollY) > 1) window.scrollTo({ top: Math.max(0, alvo), behavior: reduzMov ? "auto" : "smooth" });
        }
        return;
      }
      abrirAba(b.dataset.a);
    });
    b.addEventListener("keydown", function (e) {
      var j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: abas.length - 1 }[e.key];
      if (j == null) return; e.preventDefault(); abrirAba(abas[(j + abas.length) % abas.length].dataset.a, true);
    });
  });
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-abrir]"); if (!b) return;
    var d = $("#em-m-" + b.dataset.abrir), s = d && d.closest(".em-aba"); abrirAba(s ? s.dataset.a : "mas");
    if (d) { d.open = true; d.scrollIntoView({ block: "start", behavior: reduzMov ? "auto" : "smooth" }); }
  });
  document.querySelectorAll(".em-mais-i").forEach(function (d) { d.addEventListener("toggle", function () { if (d.open) graficos(); }); });
  window.EMAbrirAba = abrirAba;
  // F5 ou link com ?aba=: abre a aba guardada; sem o parâmetro, continua «Ahora»
  var abaUrl = new URLSearchParams(location.search).get("aba");
  if (abaUrl && abas.some(function (b) { return b.dataset.a === abaUrl && b.getAttribute("aria-selected") !== "true"; })) abrirAba(abaUrl);
  // F5 devolve também a rolagem (CLAUDE.md do projeto, «tela não tira a pessoa do lugar», 18/12/2026): a posição fica no
  // sessionStorage, por aba; na volta, espera a aba montar (o mapa de Asunción e a lista do temporal chegam depois) e
  // insiste até 6 s, porque a página ainda cresce enquanto os dados chegam. Rolar à mão no meio cancela a volta.
  (function () {
    var CH = "em-rolagem", restaurando = true, tRol = 0;
    try { history.scrollRestoration = "manual"; } catch (_) {}
    function abaAtual() { var b = abas.filter(function (x) { return x.getAttribute("aria-selected") === "true"; })[0]; return b ? b.dataset.a : ""; }
    function guardar() { if (restaurando) return; try { sessionStorage.setItem(CH, JSON.stringify({ a: abaAtual(), y: Math.round(window.scrollY), u: location.pathname })); } catch (_) {} }
    window.addEventListener("scroll", function () { clearTimeout(tRol); tRol = setTimeout(guardar, 150); }, { passive: true });
    window.addEventListener("pagehide", guardar);
    var r = null; try { r = JSON.parse(sessionStorage.getItem(CH) || "null"); } catch (_) {}
    if (!r || r.u !== location.pathname || r.a !== abaAtual() || !(r.y > 0)) { restaurando = false; return; }
    var sec = $("#em-a-" + r.a), inicio = Date.now(), certo = 0;
    function largar() { restaurando = false; ["wheel", "touchstart", "keydown"].forEach(function (t) { window.removeEventListener(t, largar); }); }
    ["wheel", "touchstart", "keydown"].forEach(function (t) { window.addEventListener(t, largar, { passive: true }); });
    (function tentar() {
      if (!restaurando) return;
      var montada = !sec || r.a !== "asuncion" || sec.dataset.pronto === "1";
      if (montada) { window.scrollTo(0, r.y); certo = Math.abs(window.scrollY - r.y) < 2 ? certo + 1 : 0; }
      if (certo >= 3 || Date.now() - inicio > (montada ? 6000 : 25000)) { largar(); return; }
      setTimeout(tentar, 150);
    })();
  })();
  graficos();
})();

// "Ver los otros puertos": um link que mostra o resto da lista, no lugar de um abre-fecha dentro de outro (régua: um estilo por peça)
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-mostrar]");
  if (!b) return;
  const alvo = document.getElementById(b.dataset.mostrar);
  if (!alvo) return;
  alvo.hidden = false;
  b.setAttribute("aria-expanded", "true");
  b.hidden = true;
});

// alertas no alto do mapa: cada linha some sozinha quando vence, mesmo que o coletor pare (nada de alerta velho no ar)
(function () {
  function vencer() {
    var p = document.querySelector(".em-pilula"); if (!p) return;
    var vivas = 0;
    p.querySelectorAll(".lin[data-vence]").forEach(function (l) {
      var ok = new Date(l.dataset.vence).getTime() > Date.now(); l.hidden = !ok; if (ok) vivas++;
    });
    p.hidden = !vivas;
  }
  function vencerSelo() { // C1: o selo do celular some junto com a linha
    document.querySelectorAll(".em-selo[data-vence]").forEach(function (s) { s.hidden = !(new Date(s.dataset.vence).getTime() > Date.now()); });
  }
  vencer(); vencerSelo(); setInterval(function () { vencer(); vencerSelo(); }, 60000);
})();

/* previsões (chuva por departamento e subida do rio): o bloco do rio some quando a corrida vence; o arquivo novo chega a
   cada 30 min sem recarregar e passa para o mapa (window.EMMapa.prev). Previsão velha nunca fica na tela. */
(function () {
  var raiz = document.body.dataset.raiz || "../";
  function vencerPrev() {
    document.querySelectorAll(".em-prev-rio[data-vence]").forEach(function (b) { b.hidden = !(new Date(b.dataset.vence).getTime() > Date.now()); });
  }
  function buscarPrev() {
    if (!window.fetch) return;
    fetch(raiz + "assets/emergencia-previsoes.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (p) { if (!p) return; window.EM_PREV = p; if (window.EMMapa && window.EMMapa.prev) window.EMMapa.prev(p); vencerPrev(); })
      .catch(function () { /* sem rede: fica o que está na tela, e o bloco vencido some pelo relógio */ });
  }
  vencerPrev(); setInterval(vencerPrev, 60000); setInterval(buscarPrev, 30 * 60000);
})();
