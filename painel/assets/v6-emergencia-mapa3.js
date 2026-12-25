/* Mapa de crise M3 do painel de emergência (El Nacional v6, I-014). Escolha do Davy em 15/12/2026 (rodada do mapa de
   todo o Paraguai): fundo cinza do OpenStreetMap (Protomaps, recorte do Paraguai até o zoom 14, PMTiles) com só a água
   em azul; a cor forte é só do dado. Substitui o Leaflet e os quatro scripts antigos (mapa, calor, portos, detalhe).
   Tudo o que é rótulo ou ícone é camada «symbol» do MapLibre: a colisão nativa garante que nada se sobreponha, nem aos
   nomes do mapa de fundo (o que não cabe some e volta ao aproximar). O detalhe por zoom vem do próprio fundo (barrios,
   ruas e nomes de rua) mais os hospitais do OSM a partir do zoom 13.
   Fora de Asunción só há o que existe: portos da DMH, a área do alerta CAP enquanto vigente e as famílias por
   departamento da SEN, marcadas «según la prensa». Asunción: as 7 zonas do informe municipal (C2, nome e famílias) com a
   mancha de calor (heatmap nativo, esmaece ao aproximar) e os refúgios agrupados.
   MapLibre 6.22.0 ESM (a 4.7.1 tem CVE crítica), pmtiles 3.2.1 e @protomaps/basemaps 5.1.0, servidos do protótipo.
   Segurança: o dado entra só como propriedade de feição (o MapLibre desenha texto, não HTML); o detalhe vai para a folha
   pelo window.EMDetalhe, que monta com textContent. Plano B: sem WebGL ou sem o arquivo do mapa, aparece o aviso e as
   listas de refúgios e portos continuam em «Más». */
import * as maplibregl from "./mapa-lib/maplibre-6.22.0/maplibre-gl.mjs";

const caixa = document.getElementById("em-mapa"), off = document.getElementById("em-mapa-off");
const raiz = document.body.dataset.raiz || "../";
const reduz = matchMedia("(prefers-reduced-motion: reduce)");
const mil = n => Number(n).toLocaleString("es-PY");
const falhou = () => { if (off) off.hidden = false; };
const QUADROS = { asu: [[-57.665, -25.33], [-57.575, -25.24]], py: [[-62.65, -27.6], [-54.25, -19.3]],
  // região de Asunción (Central e arredores): o pronóstico em tela baixa, onde o país inteiro não cabe na faixa livre
  central: [[-58.35, -26.05], [-56.85, -24.55]] };
// a folha cobre a parte de baixo do mapa no celular (--em-espia): o enquadramento desconta essa faixa
const cel = () => !matchMedia("(min-width: 1000px)").matches;
const MARGEM = () => { const cel = !matchMedia("(min-width: 1000px)").matches, f = document.getElementById("em-folha");
  const cobre = cel && f ? Math.max(0, innerHeight - f.getBoundingClientRect().top) : 0;
  const topo = document.querySelector(".em-topo");
  // o pé do mapa (Capas, períodos e legenda) também cobre o mapa no celular: o enquadramento desconta (18/12/2026, revisor de tela)
  const peM = cel ? document.querySelector(".em-pe-mapa") : null, pe = peM && peM.offsetHeight ? Math.round(peM.getBoundingClientRect().height) + 8 : 0;
  const top = topo ? Math.round(topo.getBoundingClientRect().height) + 24 : 104;
  let t = top, b = Math.max(16, Math.min(cobre + 16 + pe, caixa.clientHeight - top - 80));
  // tela baixa (390 × 520): a faixa livre entre o selo e o pé é menor do que o país cabe no zoom mínimo, e o mapa ia parar
  // em Buenos Aires; o quadro passa a usar pelo menos 140 px, e o selo e o pé cobrem a borda (revisor de tela, 18/12/2026)
  let falta = 140 - (caixa.clientHeight - t - b);
  if (falta > 0) { const d = Math.min(falta, Math.max(0, t - 16)); t -= d; falta -= d; if (falta > 0) b = Math.max(16, b - falta); }
  return { top: t, bottom: b, left: 16, right: cel ? 16 : 56, apertado: falta + (top - t) > 0, real: { top, bottom: Math.max(16, cobre + 16 + pe) } }; };
const COR = { dado: "#c0392b", noite: "#1f2c66", zona: "#d35400", prensa: "#7a2e12" };
const CORES_ZONA = ["#f9e3b4", "#f3b25f", "#e2702a", "#c8102e", "#7d0a1d"]; // C2, as mesmas do mapa anterior

async function iniciar() {
  if (!caixa || !window.pmtiles || !window.basemaps) return falhou();
  let M;
  try { M = await (await fetch(raiz + "assets/emergencia-mapa-py.json?v=" + (document.querySelector("main.em")?.dataset.coleta || "").slice(0, 16), { cache: "no-cache" })).json(); }
  catch (e) { return falhou(); }
  const proto = new pmtiles.Protocol();
  maplibregl.addProtocol("pmtiles", proto.tile);
  const flavor = Object.assign({}, basemaps.namedFlavor("grayscale"), { water: "#c3d0e6", earth: "#f2f2f0", background: "#f2f2f0", boundaries: "#9b9b9b" });
  const fundo = basemaps.layers("protomaps", flavor, { lang: "es" }).filter(l => !["pois", "address_label", "landcover"].includes(l.id));
  let mapa;
  try {
    mapa = new maplibregl.Map({
      container: caixa, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: false,
      bounds: QUADROS.asu, fitBoundsOptions: { padding: MARGEM() }, maxZoom: 17, minZoom: 4.5,
      // folga larga ao sul: no celular a folha cobre metade da tela, e o limite antigo (30° S) prendia o sul do Paraguai
      // embaixo dela (Davy, 15/12: "não dá para literalmente descer o mapa")
      maxBounds: [[-72, -42], [-44, -10]],
      style: { version: 8, glyphs: new URL(raiz + "assets/mapa-lib/glifos/{fontstack}/{range}.pbf", location.href).href.replace("%7Bfontstack%7D", "{fontstack}").replace("%7Brange%7D", "{range}"),
        sources: { protomaps: { type: "vector", url: "pmtiles://" + new URL(M.pmtiles || raiz + "assets/mapa-lib/paraguai-20261012-z14.pmtiles", location.href).href,
          attribution: "© OpenStreetMap (ODbL) · Protomaps" } }, layers: fundo },
    });
  } catch (e) { return falhou(); }
  mapa.touchZoomRotate.disableRotation();
  mapa.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  mapa.on("styleimagemissing", e => { if (!mapa.hasImage(e.id)) mapa.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  mapa.on("error", e => { if (e && e.sourceId === "protomaps" && !mapa.loaded()) falhou(); });

  function circulo(cor, r, borda, vazio) { // ícone desenhado no canvas: entra na colisão junto com os rótulos
    const px = 2, t = (r + borda) * 2 * px, c = document.createElement("canvas"); c.width = c.height = t;
    const g = c.getContext("2d"); g.beginPath(); g.arc(t / 2, t / 2, r * px, 0, 7); g.fillStyle = vazio ? "#fff" : cor; g.fill();
    g.lineWidth = borda * px; g.strokeStyle = vazio ? cor : "#fff"; g.stroke();
    return { width: t, height: t, data: g.getImageData(0, 0, t, t).data };
  }
  // R2-A (Davy, 19/12/2026): «ao invés de uma bola, um ícone de nuvem com chuva, trovoada»: a nuvem na cor da escala de
  // mm, gotas que aumentam com a chuva e raio a partir de 100 mm; sem chuva (menos de 1 mm), só o contorno da nuvem
  function nuvem(cor, nivel, vazio) {
    const px = 2, W = 32 * px, c = document.createElement("canvas"); c.width = c.height = W;
    const g = c.getContext("2d"); g.scale(px, px); g.lineJoin = "round"; g.lineCap = "round";
    g.beginPath(); g.arc(11, 14, 6, Math.PI * 0.5, Math.PI * 1.5); g.arc(17, 10, 7.5, Math.PI * 1.05, Math.PI * 1.95);
    g.arc(23, 15, 5, Math.PI * 1.5, Math.PI * 0.5); g.closePath();
    g.fillStyle = vazio ? "#fff" : cor; g.fill(); g.lineWidth = 2; g.strokeStyle = vazio ? cor : "#fff"; g.stroke();
    if (vazio) return { width: W, height: W, data: g.getImageData(0, 0, W, W).data };
    if (nivel >= 3) { // trovoada: raio amarelo com borda escura, por baixo da nuvem
      g.beginPath(); g.moveTo(18, 19); g.lineTo(13, 26); g.lineTo(17, 26); g.lineTo(14, 31.5); g.lineTo(21.5, 23.5); g.lineTo(17.5, 23.5); g.lineTo(20.5, 19); g.closePath();
      g.fillStyle = "#f9ab00"; g.fill(); g.lineWidth = 1.2; g.strokeStyle = "#5a3d00"; g.stroke();
    } else [[16], [12, 20], [10, 16, 22]][nivel].forEach(x => { // gotas
      g.beginPath(); g.moveTo(x, 21.5); g.lineTo(x - 1.5, 27.5); g.lineWidth = 4.2; g.strokeStyle = "#fff"; g.stroke();
      g.lineWidth = 2.2; g.strokeStyle = cor; g.stroke(); });
    return { width: W, height: W, data: g.getImageData(0, 0, W, W).data };
  }
  const ROT = { "text-font": ["Noto Sans Medium"], "text-size": 12, "text-optional": false, "icon-allow-overlap": false, "text-allow-overlap": false, "text-padding": 3, "icon-padding": 2 };
  const HALO = { "text-color": "#1b1f2a", "text-halo-color": "#ffffff", "text-halo-width": 1.6 };
  const vigente = M.cap_vence && new Date(M.cap_vence).getTime() > Date.now();

  // ---- chuva: o dado vem do emergencia.json (window.EM_DADOS e, depois, a revisão sem recarregar) ----
  /* ---- camadas (Davy, 15/12/2026): a pessoa liga o que quer ver; legenda, seletor de chuva e enquadramento seguem.
     Estado na URL (?capas=lluvia,rios): compartilha e sobrevive ao F5. MODO "uno" = uma camada por vez; "varios" = combinar. */
  const GRUPOS = { lluvia: ["chu-t"], rios: ["porto", "porto-asu"], refugios: ["ref-c", "ref-p", "hosp"],
    familias: ["fam-t", "fam-ta", "zon-f", "zon-l", "zon-t", "calor"], alerta: ["cap-f", "cap-l", "cap-t"], satelite: ["sat-f", "sat-l", "sat-t"] };
  let verAsu = () => {}; // total de Asunción na legenda (camada Familias, zoom da cidade); montado no load
  const NOMES = Object.keys(GRUPOS), qs = new URLSearchParams(location.search), mainEl = document.querySelector("main.em");
  const MODO = qs.get("modo") || (mainEl && mainEl.dataset.modoCapas) || "varios"; // A1 (Davy, 15/12/2026): chips que se combinam
  const PADRAO = ((mainEl && mainEl.dataset.capas) || "rios,familias").split(","); // B1 (Davy, 15/12/2026): abre no rio e nas famílias de Asunción
  let ATIVAS = new Set((qs.has("capas") ? qs.get("capas").split(",") : PADRAO).filter(k => GRUPOS[k]));
  /* alerta vencido (16/12/2026): sem área no mapa, o botão "Alerta DMH" ligava e não mostrava nada. Sai o botão e a
     legenda; volta sozinho quando o coletor trouxer um alerta novo e a página for regenerada. */
  if (!vigente) { ATIVAS.delete("alerta"); document.querySelectorAll('.em-capas [data-cam="alerta"], #em-legenda [data-cam="alerta"], .em-selo').forEach(n => n.remove()); }
  /* A1/V1/B1/C1 (Davy, 17/12/2026): água vista pelo satélite (Copernicus GFM, Sentinel-1). Arquivo próprio de ~600 KB,
     baixado só quando a pessoa liga a camada. Sem número de pessoas (o radar não vê água entre casas e subestimava muito
     na cidade); azul-petróleo, e a Lluvia sai enquanto ela estiver ligada, para os dois azuis não se confundirem.
     Imagem com mais de 10 dias: o botão some (não é mais o estado da enchente). */
  let SAT = null, satPedido = false;
  const SAT_MAX_DIAS = 10;
  const satIdade = iso => Math.round((Date.now() - new Date(iso + "T12:00:00-03:00").getTime()) / 86400000);
  function satCarregar() {
    if (satPedido) return;
    if (!mapa.getLayer("dep-l")) { mapa.once("load", () => { if (ATIVAS.has("satelite")) satCarregar(); }); return; } // mapa ainda montando
    satPedido = true;
    fetch(raiz + "assets/emergencia-mancha.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).then(o => {
      if (!o || !o.mancha) { satPedido = false; return; }
      SAT = o; const datas = o.mancha.features.map(f => f.properties.data).sort();
      if (!datas.length || satIdade(datas[datas.length - 1]) > SAT_MAX_DIAS) { ATIVAS.delete("satelite"); document.querySelectorAll('[data-cam="satelite"]').forEach(n => n.hidden = true); camadas(); return; }
      SAT.d0 = datas[0]; SAT.d1 = datas[datas.length - 1];
      if (mapa.getSource("sat")) mapa.getSource("sat").setData(o.mancha);
      else { mapa.addSource("sat", { type: "geojson", data: o.mancha });
        const antesS = mapa.getLayer("roads_labels_minor") ? "roads_labels_minor" : undefined;
        mapa.addLayer({ id: "sat-f", type: "fill", source: "sat", paint: { "fill-color": "#0b6e99", "fill-opacity": 0.55 } }, antesS);
        // V1: no mapa do país a mancha é fina demais para se ver; o rótulo por departamento (a partir de 50 km², abaixo
        // disso pode ser engano do radar) diz onde está a água, e some ao aproximar, quando a mancha já aparece
        const AP = o.area_por_depto || {};
        mapa.addSource("sat_pt", { type: "geojson", data: { type: "FeatureCollection", features: ((M.deptos_pt || {}).features || [])
          .filter(f => (AP[f.properties.nome] || 0) >= 50).map(f => ({ type: "Feature", geometry: f.geometry,
            properties: { rot: f.properties.nome + "\n" + Math.round(AP[f.properties.nome]) + " km² de agua", km: AP[f.properties.nome] } })) } });
        mapa.addLayer({ id: "sat-t", type: "symbol", source: "sat_pt", maxzoom: 8,
          layout: { ...ROT, "text-field": ["get", "rot"], "text-size": 13, "symbol-sort-key": ["-", 0, ["get", "km"]] },
          paint: { ...HALO, "text-color": "#0b4f6e" } });
        mapa.addLayer({ id: "sat-l", type: "line", source: "sat", paint: { "line-color": "#0b6e99", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 10, 1] } }, antesS);
        mapa.on("click", "sat-f", e => { if (porCimaG(e)) return; const p = e.features[0].properties;
          if (window.EMDetalhe) window.EMDetalhe({ tipo: "sat", s: { depto: p.depto, data: p.data, km2: (SAT.area_por_depto || {})[p.depto] || p.km2 }, S: SAT }); });
        mapa.on("mouseenter", "sat-f", () => { mapa.getCanvas().style.cursor = "pointer"; });
        mapa.on("mouseleave", "sat-f", () => { mapa.getCanvas().style.cursor = ""; }); }
      camadas(); legenda();
    }).catch(() => { satPedido = false; });
  }
  let porCimaG = () => false;
  let CHUVA = (window.EMPainel && window.EMPainel.dado && window.EMPainel.dado().chuva) || (window.EM_DADOS || {}).chuva || null, JAN = "24";
  /* L1 (Davy, 17/12/2026): pronóstico de lluvia por departamento como terceira posição do seletor da chuva, dia por dia
     (D1), na mesma escala de azul das estações. ECMWF com GFS de reserva, faixa única dos dois modelos (M1). Nunca parece
     alerta: a ficha leva o aviso de que as alertas oficiais são da DMH e da SEN. Some sozinho quando a corrida vence. */
  let PREV = (window.EM_PREV || {}).chuva || null, DIA = 0;
  { const per = new URLSearchParams(location.search).get("chuva") || ""; // F5: o período escolhido volta
    if (/^p\d$/.test(per)) { JAN = "prev"; DIA = +per.slice(1); } }
  // R2 (Davy, 18/12/2026): «não precisa desse botão de 24 e 72 horas». A fileira só tem os dias do pronóstico.
  // a: as estações (últimas 24 h) ficam sempre no mapa e o dia tocado pinta os departamentos por baixo (tocar de novo tira);
  // b: a camada da chuva é só o pronóstico, sempre com um dia marcado. Rodada em _opcoes/r2 (?r2=b)
  const R2 = new URLSearchParams(location.search).get("r2") === "b" ? "b" : "a";
  if (R2 === "b") JAN = "prev";
  const prevVale = () => !!(PREV && PREV.deptos && PREV.valido_ate && new Date(PREV.valido_ate).getTime() > Date.now());
  const SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const diaCurto = iso => SEM[new Date(iso + "T12:00:00-03:00").getDay()] + " " + +iso.slice(8, 10);
  function prevFC(fonte) {
    return { type: "FeatureCollection", features: ((M[fonte] || {}).features || []).map(f => {
      const d = PREV && PREV.deptos && PREV.deptos[f.properties.nome], a = d ? d.dias[DIA] : null;
      return { type: "Feature", geometry: f.geometry, properties: { nome: f.properties.nome, lo: a ? a[0] : -1, hi: a ? a[1] : -1, mx: a ? a[2] : -1,
        rot: a ? a[1] + " mm" : "" } }; }) };
  }
  const MES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];
  const dm = iso => +iso.slice(8, 10) + " " + MES[+iso.slice(5, 7) - 1]; // um formato de data no painel (15/12/2026)
  const mmRot = v => (v >= 10 ? Math.round(v) : Number(v).toFixed(1).replace(".", ",")) + " mm";
  function chuvaFC() {
    const est = (CHUVA && CHUVA.estacoes) || [];
    return { type: "FeatureCollection", features: est.map(e => { const mm = JAN === "72" ? e.mm72 : e.mm24;
      return { type: "Feature", geometry: { type: "Point", coordinates: [e.lon, e.lat] },
        properties: { cod: e.cod, nome: e.nome, cidade: e.cidade, depto: e.depto, mm, rot: mmRot(mm), mm24: e.mm24, mm72: e.mm72, dias: JSON.stringify(e.dias), ultima: e.ultima,
          // duas estações a menos de 2 km (as do aeroporto de Encarnación): fica a de mais chuva, a outra não se repete
          dup: est.some(o => o !== e && (JAN === "72" ? o.mm72 : o.mm24) > mm && Math.hypot((o.lat - e.lat) * 111, (o.lon - e.lon) * 100) < 2) ? 1 : 0 } }; }) };
  }
  function periodo() {
    if (!CHUVA) return "";
    // lista vazia = nenhuma estação registrou chuva (a DMH só publica onde choveu): a legenda fica e diz isso
    if (!CHUVA.estacoes.length) return "sin lluvia medida desde el " + dm(CHUVA.dias[0]);
    if (JAN === "72") return "lluvia del " + dm(CHUVA.dias[0]) + " al " + dm(CHUVA.dias[2]);
    return CHUVA.janela24 === "24h" ? "lluvia en las últimas 24 h" : "lluvia desde ayer 00:00";
  }
  function legenda() { // período e hora do dado; velho (plano B ou mais de 2 h) fica em laranja com "dato de las HH:MM"
    const l = document.getElementById("em-leg-chuva"), g = document.querySelector(".em-periodos");
    if (!l || !g) return;
    if (JAN === "prev" && !prevVale()) JAN = "24";
    const ePrev = JAN === "prev" && prevVale();
    const tem = (ePrev || !!(CHUVA && CHUVA.estacoes)) && ATIVAS.has("lluvia") && !ATIVAS.has("satelite"); l.hidden = g.hidden = !tem;
    // celular (Davy, 18/12/2026): com a chuva ligada, a linha da legenda mostra só a escala de mm da chuva
    const lg = document.getElementById("em-legenda"); if (lg) lg.classList.toggle("em-leg-so-chuva", tem);
    periodos();
    const ls = document.getElementById("em-leg-sat");
    if (ls && SAT && SAT.d0) { const dd = d => +d.slice(8, 10), ii = [satIdade(SAT.d1), satIdade(SAT.d0)];
      ls.querySelector("b").textContent = "agua vista por satélite, " + (SAT.d0 === SAT.d1 ? dm(SAT.d1) : dd(SAT.d0) + " al " + dm(SAT.d1))
        + " (hace " + (ii[0] === ii[1] ? ii[0] : ii[0] + " a " + ii[1]) + " días)"; }
    if (!tem) return;
    // a escala é a das cores do mapa: departamentos do pronóstico ou bolhas das estações (cada cor a partir de N mm)
    const ESC = ePrev ? [["#cfe2f3", "1"], ["#9ec5e8", "10"], ["#5b8fd1", "50"], ["#2b5fb0", "100"], ["#173f86", "200"]]
      : [["#9ec5e8", "1"], ["#5b8fd1", "10"], ["#2b5fb0", "50"], ["#173f86", "100"], ["#0b2a63", "200"]];
    const esc = l.querySelector(".em-leg-esc");
    if (esc && esc.dataset.k !== String(ePrev)) { esc.dataset.k = String(ePrev);
      esc.innerHTML = (ePrev ? "mm previstos " : "mm ") + ESC.map(([c, t]) => '<i style="background:' + c + '"></i>' + t).join(" ") + "+"; }
    const lv = l.querySelector(".em-leg-velho");
    if (ePrev) { l.classList.remove("velho"); l.querySelector("b").textContent = "pronóstico, no es una alerta"; if (lv) lv.textContent = ""; return; }
    const idadeMin = (Date.now() - new Date(CHUVA.dado_de).getTime()) / 60000, velho = CHUVA.ok === false || idadeMin > 120;
    const hh = CHUVA.dado_de.slice(11, 16);
    l.classList.toggle("velho", velho);
    l.querySelector("b").textContent = periodo() + (velho ? " · dato de las " + hh + " del " + dm(CHUVA.dado_de) + ", la DMH no respondió después" : " · DMH, " + hh);
    if (lv) lv.textContent = velho ? "atrasado " + hh : ""; // celular: o aviso curto, na mesma linha
  }
  function quadroDe(k) { // onde a camada tem dado: é para lá que o mapa vai quando ela é ligada
    const pts = [];
    const junta = c => { if (typeof c[0] === "number") pts.push(c); else c.forEach(junta); };
    if (k === "lluvia" && JAN === "prev" && prevVale()) return MARGEM().apertado ? QUADROS.central : QUADROS.py;
    if (k === "lluvia" && CHUVA) { const est = CHUVA.estacoes, mx = Math.max(...est.map(e => JAN === "72" ? e.mm72 : e.mm24));
      est.filter(e => (JAN === "72" ? e.mm72 : e.mm24) >= Math.max(10, mx * 0.25)).forEach(e => pts.push([e.lon, e.lat])); }
    if (k === "rios") M.portos.features.forEach(f => pts.push(f.geometry.coordinates));
    if (k === "refugios") return QUADROS.asu;
    if (k === "familias" || k === "satelite") return QUADROS.py;
    if (k === "alerta" && M.cap && M.cap.features) M.cap.features.forEach(f => junta(f.geometry.coordinates));
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return [[Math.min(...xs) - 0.3, Math.min(...ys) - 0.3], [Math.max(...xs) + 0.3, Math.max(...ys) + 0.3]];
  }
  // a camada se vê quando a caixa dela ocupa ao menos 4% da parte livre do mapa (acima da folha, abaixo do topo)
  function seVe(b) {
    const m = MARGEM(), W = caixa.clientWidth, H = caixa.clientHeight;
    const r = { x0: m.left, x1: W - m.right, y0: m.top, y1: H - m.bottom };
    const p0 = mapa.project(b[0]), p1 = mapa.project(b[1]);
    const x0 = Math.max(r.x0, Math.min(p0.x, p1.x)), x1 = Math.min(r.x1, Math.max(p0.x, p1.x));
    const y0 = Math.max(r.y0, Math.min(p0.y, p1.y)), y1 = Math.min(r.y1, Math.max(p0.y, p1.y));
    if (x1 <= x0 || y1 <= y0) return false;
    return (x1 - x0) * (y1 - y0) >= 0.04 * (r.x1 - r.x0) * (r.y1 - r.y0);
  }
  const recortaPY = q => [[Math.max(q[0][0], QUADROS.py[0][0]), Math.max(q[0][1], QUADROS.py[0][1])],
    [Math.min(q[1][0], QUADROS.py[1][0]), Math.min(q[1][1], QUADROS.py[1][1])]];
  // mola criticamente amortecida (sem repique), a mesma régua do resto do painel
  const mola = t => 1 - (1 + 9 * t) * Math.exp(-9 * t);
  // Enquadra o quadro q. Em tela baixa (faixa livre menor que 140 px), o fitBounds deslocava o centro pela diferença entre a
  // folga do topo e a do pé e mandava o país para fora da tela (revisor de tela, 18/12/2026): aí o centro do quadro vai para o
  // meio da faixa livre de verdade, no zoom que couber (ou no mínimo do mapa), e Asunción nunca sai da faixa.
  function enquadrarQ(q, pad, op) {
    if (!pad.apertado) return mapa.fitBounds(q, Object.assign({ padding: pad }, op));
    const real = Object.assign({}, pad, pad.real); delete real.real; delete real.apertado;
    const H = caixa.clientHeight, livre = Math.max(20, H - real.top - real.bottom); if (H - real.top - real.bottom < 20) real.bottom = Math.max(0, H - real.top - 20);
    const cam = mapa.cameraForBounds(q, { padding: { top: pad.top, bottom: pad.bottom, left: pad.left, right: pad.right } });
    const z = Math.max(mapa.getMinZoom(), Math.min(cam && cam.zoom != null ? cam.zoom : mapa.getMinZoom(), op.maxZoom || 22));
    const M_ = maplibregl.MercatorCoordinate, c = M_.fromLngLat([(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]), a = M_.fromLngLat([-57.63, -25.28]);
    const mundo = 512 * Math.pow(2, z), meia = livre / 2 - 14; let dy = (a.y - c.y) * mundo;
    if (Math.abs(dy) > meia) c.y = a.y - Math.sign(dy) * Math.max(0, meia) / mundo;
    // offset, não padding: o padding do easeTo fica gravado no mapa e o enquadramento seguinte (cameraForBounds) passava da
    // altura e caía no zoom mínimo; «Volver a Asunción» não voltava (revisor de tela, 3ª leitura, 18/12/2026)
    mapa.easeTo({ center: new M_(c.x, c.y, 0).toLngLat(), zoom: z, offset: [(real.left - real.right) / 2, real.top + livre / 2 - H / 2],
      duration: op.duration, easing: op.easing });
  }
  function camadas(enquadrar) {
    NOMES.forEach(k => GRUPOS[k].forEach(l => { if (mapa.getLayer(l)) mapa.setLayoutProperty(l, "visibility", ATIVAS.has(k) ? "visible" : "none"); }));
    // pronóstico ligado: um departamento nunca tem duas cores (a das famílias sai enquanto ele estiver ligado)
    const ePrev = ATIVAS.has("lluvia") && JAN === "prev" && prevVale();
    ["prev-f", "prev-l", "prev-t"].forEach(l => { if (mapa.getLayer(l)) mapa.setLayoutProperty(l, "visibility", ePrev ? "visible" : "none"); });
    if (ATIVAS.has("satelite")) { satCarregar(); ["chu-t", "prev-f", "prev-l", "prev-t"].forEach(l => { if (mapa.getLayer(l)) mapa.setLayoutProperty(l, "visibility", "none"); }); }
    if (R2 === "b" && mapa.getLayer("chu-t")) mapa.setLayoutProperty("chu-t", "visibility", "none");
    if (ePrev) (R2 === "a" ? ["fam-t", "fam-ta"] : ["chu-t", "fam-t", "fam-ta"]).forEach(l => { if (mapa.getLayer(l)) mapa.setLayoutProperty(l, "visibility", "none"); });
    document.querySelectorAll(".em-capas button[data-cam]").forEach(b => b.setAttribute("aria-pressed", String(ATIVAS.has(b.dataset.cam))));
    document.querySelectorAll(".em-capas-n").forEach(n => { n.textContent = ATIVAS.size; }); // C1: quantas estão ligadas, no botão «Capas»
    document.querySelectorAll("#em-legenda [data-cam]").forEach(sp => { if (sp.id !== "em-leg-chuva" && !sp.classList.contains("em-leg-asu")) sp.hidden = sp.dataset.cam === "nada" ? ATIVAS.size > 0 : !ATIVAS.has(sp.dataset.cam); }); verAsu();
    legenda();
    const u = new URL(location.href); u.searchParams.set("capas", [...ATIVAS].join(",") || "ninguna");
    // o período da chuva também sobrevive ao F5 (revisor de tela, 18/12/2026): 72 ou p<dia>; 24 h é o padrão e não escreve
    const per = ATIVAS.has("lluvia") && JAN !== "24" ? (JAN === "prev" ? "p" + DIA : JAN) : ""; if (per) u.searchParams.set("chuva", per); else u.searchParams.delete("chuva");
    history.replaceState(history.state, "", u);
    if (!enquadrar || !ATIVAS.size) return;
    // P7 (Davy, 17/12/2026): ligar uma camada não muda o enquadramento. O mapa só anda quando a camada ligada agora não
    // aparece na parte livre acima da folha (fora dela ou pequena demais para ver), e então enquadra só ela, nessa parte.
    // Antes juntava todas as ligadas, e a chuva (estações até no Brasil) levava o celular a São Paulo.
    const so = typeof enquadrar === "string" && GRUPOS[enquadrar] ? enquadrar : null;
    const qs_ = (so ? [so] : [...ATIVAS]).map(quadroDe).filter(Boolean).map(recortaPY); if (!qs_.length) return;
    const b = [[Math.min(...qs_.map(q => q[0][0])), Math.min(...qs_.map(q => q[0][1]))], [Math.max(...qs_.map(q => q[1][0])), Math.max(...qs_.map(q => q[1][1]))]];
    if (so && seVe(b)) return;
    // o nome do porto sai à direita do ponto ("Encarnación 10,35 m"): sem essa folga, o do canto leste ficava cortado
    const pad = Object.assign({}, MARGEM()); if (ATIVAS.has("rios") && typeof pad.right === "number") pad.right += 130;
    if ((ATIVAS.has("rios") || ATIVAS.has("familias")) && typeof pad.left === "number") pad.left += 100; // "Asunción · río 7,10 m" sai à esquerda do ponto
    // a folga dos rótulos encolhe na tela estreita: a 320 px ela somava 262 px e o país saía da tela (revisor de tela, 18/12/2026)
    const larg = caixa.clientWidth, sobra = pad.left + pad.right - larg * 0.35;
    if (sobra > 0) { const extra = pad.left + pad.right - 32 - (cel() ? 0 : 40), f = extra > 0 ? Math.max(0, 1 - sobra / extra) : 1;
      pad.left = 16 + (pad.left - 16) * f; pad.right = (cel() ? 16 : 56) + (pad.right - (cel() ? 16 : 56)) * f; }
    enquadrarQ(b, pad, { maxZoom: ATIVAS.size === 1 && ATIVAS.has("refugios") ? 13 : 9, duration: reduz.matches || enquadrar === "ja" ? 0 : 900, easing: mola });
  }
  document.querySelectorAll(".em-capas button[data-cam]").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.cam;
    if (MODO === "uno") ATIVAS = new Set([k]);
    else if (ATIVAS.has(k)) ATIVAS.delete(k); else ATIVAS.add(k);
    // os dois azuis não convivem: ligar o Satélite desliga a Lluvia, e o contrário
    if (ATIVAS.has(k) && k === "satelite") ATIVAS.delete("lluvia"); if (ATIVAS.has(k) && k === "lluvia") ATIVAS.delete("satelite");
    camadas(ATIVAS.has(k) ? k : false);
  }));
  /* C1 (Davy, 17/12/2026, ref. Google Maps): no celular as camadas moram numa lista que sobe de baixo. Abre pelo
     «Capas» do pé do mapa; fecha no «Listo», no véu, no Esc e no voltar do celular (o toque fora não muda camada). */
  const abrirCapas = document.querySelector(".em-capas-abrir"), listaCapas = document.getElementById("em-capas"), veuCapas = document.querySelector(".em-capas-veu");
  if (abrirCapas && listaCapas && mainEl) {
    const aberta = () => mainEl.classList.contains("capas-aberta");
    const pos = sim => {
      if (sim === aberta()) return;
      mainEl.classList.toggle("capas-aberta", sim); abrirCapas.setAttribute("aria-expanded", String(sim)); if (veuCapas) veuCapas.hidden = !sim;
      if (sim) { listaCapas.setAttribute("role", "dialog"); listaCapas.setAttribute("aria-modal", "true"); listaCapas.setAttribute("aria-labelledby", "em-capas-tit");
        history.pushState(Object.assign({}, history.state, { emCapas: 1 }), ""); const b1 = listaCapas.querySelector("button[data-cam]"); if (b1) b1.focus({ preventScroll: true }); }
      else { listaCapas.setAttribute("role", "group"); listaCapas.removeAttribute("aria-modal"); listaCapas.removeAttribute("aria-labelledby"); abrirCapas.focus({ preventScroll: true }); }
    };
    const fechar = () => { if (!aberta()) return; if (history.state && history.state.emCapas) history.back(); else pos(false); };
    abrirCapas.addEventListener("click", () => pos(true));
    listaCapas.querySelector(".em-capas-listo").addEventListener("click", fechar);
    if (veuCapas) veuCapas.addEventListener("click", fechar);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && aberta()) fechar(); });
    // o voltar devolve a entrada de antes de abrir, com as camadas daquela hora no endereço: regrava as de agora (F5)
    addEventListener("popstate", () => { if (!aberta()) return; pos(false);
      const u = new URL(location.href); u.searchParams.set("capas", [...ATIVAS].join(",") || "ninguna"); history.replaceState(history.state, "", u); });
    matchMedia("(min-width: 1000px)").addEventListener("change", e => { if (e.matches && aberta()) pos(false); });
  }
  // C1: o selo do aviso de tormenta liga a área do alerta e leva o mapa até ela
  const selo = document.querySelector(".em-selo");
  if (selo) selo.addEventListener("click", () => { ATIVAS.add("alerta"); camadas("alerta");
    if (window.EMDetalhe) window.EMDetalhe({ tipo: "cap", tit: selo.textContent.trim(), vence: selo.dataset.vence }); });
  legenda();
  // Períodos (Davy, 18/12/2026): 24 h, 72 h e os dias do pronóstico numa fileira só, rolável na horizontal; substitui o
  // seletor que ficava dentro da legenda e a fileira dos dias, que juntos viravam uma caixa por cima do mapa
  function periodos() {
    const g = document.querySelector(".em-periodos"); if (!g) return;
    const itens = [];
    if (R2 === "b" && JAN !== "prev" && prevVale()) JAN = "prev";
    if (PREV && PREV.dias && prevVale()) { if (DIA >= PREV.dias.length) DIA = 0; PREV.dias.forEach((d, i) => itens.push(["p" + i, diaCurto(d)])); }
    const chave = itens.map(x => x[0]).join();
    if (g.dataset.k !== chave) { g.dataset.k = chave;
      g.replaceChildren(...itens.map(([k, t]) => { const b = document.createElement("button"); b.type = "button"; b.dataset.per = k; b.textContent = t;
        if (k[0] === "p") b.setAttribute("aria-label", "Pronóstico, " + t); return b; })); }
    const atual = JAN === "prev" ? "p" + DIA : JAN;
    g.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.per === atual)));
    alinhar(g);
    bordas();
  }
  // W1 (Davy, 18/12/2026): a fileira nunca para com um botão cortado na borda esquerda (abria «4 h» no lugar de
  // «24 h»). Rola até o início de um botão, o mais à esquerda possível, deixando o marcado inteiro à vista.
  function alinhar(g) {
    if (!g || g.hidden || g.scrollWidth <= g.clientWidth + 1) return;
    const bs = [...g.querySelectorAll("button")], s = bs.findIndex(b => b.getAttribute("aria-pressed") === "true");
    if (s < 0) return;
    const fim = bs[s].offsetLeft + bs[s].offsetWidth, ini = bs.map(b => b.offsetLeft - bs[0].offsetLeft);
    const visto = bs[s].offsetLeft - bs[0].offsetLeft >= g.scrollLeft && fim - bs[0].offsetLeft <= g.scrollLeft + g.clientWidth;
    const F = 10; // largura do esmaecimento da esquerda: ele cai no vão vazio do botão anterior, nunca no marcado
    if (visto && ini.some(x => Math.abs(x - g.scrollLeft) < 2 || Math.abs(x - F - g.scrollLeft) < 2)) return;
    let i = 0; while (i < s && fim - bs[0].offsetLeft - ini[i] + F > g.clientWidth - 2) i++;
    g.scrollLeft = i ? ini[i] - F : 0;
  }
  // a fileira que não cabe esmaece na borda onde há mais botões (a 320 px só cabem uns 100 px dela): mostra que rola
  function bordas() { const g = document.querySelector(".em-periodos"); if (!g) return;
    g.classList.toggle("mais-dir", g.scrollLeft + g.clientWidth < g.scrollWidth - 2); g.classList.toggle("mais-esq", g.scrollLeft > 2); }
  const gPer = document.querySelector(".em-periodos");
  if (gPer) { gPer.addEventListener("scroll", bordas, { passive: true }); window.addEventListener("resize", () => { alinhar(gPer); bordas(); }); }
  if (gPer) gPer.addEventListener("click", ev => {
    const b = ev.target.closest("button[data-per]"); if (!b) return;
    const k = b.dataset.per, eraPrev = JAN === "prev";
    if (R2 === "a" && JAN === "prev" && DIA === +k.slice(1)) JAN = "24"; // R2-A: tocar o dia marcado volta só às estações
    else if (k[0] === "p") { JAN = "prev"; DIA = +k.slice(1); ["prev", "prev_pt"].forEach(n => mapa.getSource(n) && mapa.getSource(n).setData(prevFC(n === "prev" ? "deptos" : "deptos_pt"))); }
    else JAN = k;
    if (mapa.getSource("chuva")) mapa.getSource("chuva").setData(chuvaFC());
    camadas(JAN === "prev" && !eraPrev ? "lluvia" : null); // enquadra só a chuva, e só se ela não estiver à vista
    // o botão tocado fica inteiro à vista, com a borda esquerda no começo de um botão (só a fileira rola)
    alinhar(gPer); bordas();
  });
  periodos();

  mapa.on("load", () => {
    mapa.addImage("porto", circulo(COR.noite, 6, 2), { pixelRatio: 2 });
    mapa.addImage("porto-alto", circulo(COR.dado, 6, 2), { pixelRatio: 2 });
    mapa.addImage("porto-sd", circulo("#8c8c8c", 5, 2, true), { pixelRatio: 2 }); // sem referência de normal: vazado e cinza
    mapa.addImage("ref", circulo(COR.noite, 5, 1.5), { pixelRatio: 2 });
    mapa.addImage("ref-ver", circulo(COR.noite, 4.5, 2, true), { pixelRatio: 2 });
    mapa.addImage("ref-g", circulo(COR.noite, 10, 2), { pixelRatio: 2 });
    mapa.addImage("hosp", circulo("#c5221f", 4.5, 1.5), { pixelRatio: 2 });
    ["deptos", "deptos_pt", "zonas", "calor", "portos"].forEach(k => mapa.addSource(k, { type: "geojson", data: M[k] }));
    if (vigente) mapa.addSource("cap", { type: "geojson", data: M.cap });
    mapa.addSource("refugios", { type: "geojson", data: M.refugios, cluster: true, clusterRadius: 32, clusterMaxZoom: 15 });
    const antes = mapa.getLayer("roads_labels_minor") ? "roads_labels_minor" : undefined; // dado por baixo dos nomes de rua
    // fora de Asunción: famílias por departamento (SEN). M1 + A1 (Davy, 17/12/2026, rodada da camada Familias: "está
    // destacando locais que não estão alagados ... quando dou zoom, o mapa muda ... tem que ter um padrão"): nenhum
    // departamento é pintado, porque a SEN dá o número do departamento e não o lugar (o Central laranja cobria Luque e
    // Itauguá). Fica o nome e o número, laranja para a cheia e cinza para inundação, tormenta e seca juntas, do país à
    // cidade. Asunción é Distrito Capital, não é parte do Central: «Central (sin Asunción)» e «Asunción (capital)», com o
    // número da SEN (a mesma conta dos outros). Sem a SEN, os números da imprensa, com «según la prensa».
    const GER = ["coalesce", ["get", "geral"], 0];
    mapa.addLayer({ id: "dep-l", type: "line", source: "deptos", maxzoom: 9.5, paint: { "line-color": "#8a8f9f", "line-width": 0.7, "line-dasharray": [2, 2] } }, antes);
    const ZASU = 10.5; // a partir daqui a cidade enche a tela: o total de Asunción sai do mapa e vira o 1º item da legenda
    const asuN = (M.sen && M.sen.asu_cheia) || M.asu.familias, porQue = M.sen ? " por la crecida" : " según la prensa";
    const famPts = M.deptos_pt.features.filter(f => f.properties.nome !== "Asunción").map(f => {
      const p = f.properties, v = p.fam || p.geral || 0, t = p.fam ? "cheia" : p.geral ? "geral" : "sd";
      return { type: "Feature", geometry: f.geometry, properties: { nome: p.nome, fam: p.fam || 0, geral: p.geral || 0, pop: p.pop || 0, v, t,
        pri: p.nome === "Central" ? 2 : t === "cheia" ? 1 : 0,
        rot: (p.nome === "Central" ? "Central (sin Asunción)" : p.nome) + "\n" + (t === "cheia" ? mil(v) + " familias" + porQue : t === "geral" ? mil(v) + " familias por otras emergencias" : "sin datos") } }; });
    // Asunción: rótulo à esquerda da cidade (sobre o rio), para não tampar as zonas nem marcar um bairro
    famPts.push({ type: "Feature", geometry: { type: "Point", coordinates: [-57.655, -25.285] },
      properties: { nome: "Asunción", v: asuN, t: "cheia", pri: 3, rot: "Asunción (capital)\n" + mil(asuN) + " familias" + (M.sen && M.sen.asu_cheia ? " por la crecida" : " desplazadas") } });
    mapa.addSource("fam_pt", { type: "geojson", data: { type: "FeatureCollection", features: famPts } });
    const FT = ["get", "t"];
    mapa.addLayer({ id: "fam-t", type: "symbol", source: "fam_pt", filter: ["!=", ["get", "nome"], "Asunción"],
      layout: { ...ROT, "text-field": ["get", "rot"], "text-size": ["match", FT, "cheia", 12, 11],
        "text-variable-anchor": ["center", "top", "bottom", "left", "right"], "text-radial-offset": 0.6, "text-justify": "auto",
        "symbol-sort-key": ["-", 0, ["+", ["*", 100000, ["get", "pri"]], ["get", "v"]]] },
      paint: { ...HALO, "text-color": ["match", FT, "cheia", COR.prensa, "sd", "#6b6b6b", "#4a4f5a"] } });
    mapa.addLayer({ id: "fam-ta", type: "symbol", source: "fam_pt", filter: ["==", ["get", "nome"], "Asunción"], maxzoom: ZASU,
      layout: { ...ROT, "text-field": ["get", "rot"], "text-size": 12, "text-variable-anchor": ["right", "bottom", "top", "left"], "text-justify": "auto",
        "text-radial-offset": 0.3 }, paint: { ...HALO, "text-color": COR.prensa } });
    {
      // no zoom da cidade, um rótulo de 8.830 cairia dentro de uma zona e se leria como o número dela (crítica de 17/12)
      const leg = document.getElementById("em-legenda");
      // o total de Asunción saiu da legenda (Davy, 18/12: «tirar a parte Asunción 8.830 familias»); no zoom da cidade
      // só o item cinza sai, para a legenda caber
      if (leg) { const ver = verAsu = () => leg.classList.toggle("em-leg-cidade", mapa.getZoom() >= ZASU);
        mapa.on("zoom", ver); mapa.on("idle", ver); }
    }
    // limites dos 68 barrios de Asunción (L1, escolha do Davy, 16/12/2026): só ao aproximar, em cinza fino, para a
    // pessoa achar o próprio bairro sem competir com a cor das zonas afetadas. OpenStreetMap (ODbL).
    mapa.addSource("barrios", { type: "geojson", data: raiz + "assets/emergencia-barrios-linhas.json" });
    mapa.addLayer({ id: "bar-l", type: "line", source: "barrios", minzoom: 12, filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#6b7080", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 15, 1.2],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 12.6, 0.55] } }, antes);
    mapa.addLayer({ id: "bar-t", type: "symbol", source: "barrios", minzoom: 13, filter: ["==", ["geometry-type"], "Point"],
      layout: { "text-field": ["get", "nome"], "text-font": ["Noto Sans Medium"], "text-size": 11, "text-max-width": 7,
        "text-transform": "uppercase", "text-letter-spacing": 0.06, "symbol-sort-key": 10 },
      paint: { "text-color": "#5c6069", "text-halo-color": "#ffffff", "text-halo-width": 1.4,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 13.4, 1] } }, antes);
    if (vigente) {
      mapa.addLayer({ id: "cap-f", type: "fill", source: "cap", paint: { "fill-color": "#f9ab00", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.16, 10, 0.06] } }, antes);
      mapa.addLayer({ id: "cap-l", type: "line", source: "cap", paint: { "line-color": "#d97a00", "line-width": 2.5, "line-dasharray": [2, 1] } }, antes);
    }
    // Asunción: as 7 zonas (C2) com a mancha de calor por cima, que esmaece ao aproximar
    const max = Math.max(...M.zonas.features.map(f => f.properties.familias));
    const passo = CORES_ZONA.flatMap((c, i) => i ? [Math.round(max * (i / CORES_ZONA.length) ** 2), c] : [c]);
    // Davy, 15/12: sem zoom, Asunción parecia "tranquila" por ficar mais clara que os departamentos. As zonas aparecem
    // desde o país inteiro, mais fortes quanto mais longe, para Asunción ser sempre a mancha mais escura do mapa.
    mapa.addLayer({ id: "zon-f", type: "fill", source: "zonas",
      paint: { "fill-color": ["step", ["get", "familias"], ...passo], "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.95, 9.5, 0.7, 12, 0.5, 15, 0.2] } }, antes);
    mapa.addLayer({ id: "zon-l", type: "line", source: "zonas", minzoom: 9.5, paint: { "line-color": "#fff", "line-width": 1.2 } }, antes);
    mapa.addLayer({ id: "calor", type: "heatmap", source: "calor", minzoom: 10, maxzoom: 16,
      paint: { "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 0, 0, 12, 1], "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 14, 1.2],
        "heatmap-radius": ["interpolate", ["exponential", 2], ["zoom"], 10, 8, 15, 80],
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(249,227,180,0)", 0.3, "rgba(243,178,95,.5)", 0.6, "rgba(226,112,42,.7)", 1, "rgba(200,16,46,.8)"],
        "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.75, 15, 0.15] } }, antes);
    // rótulos (todos symbol, na mesma colisão)
    if (vigente) mapa.addLayer({ id: "cap-t", type: "symbol", source: "cap", minzoom: 5, maxzoom: 11,
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": "Alerta de tormentas", "text-font": ["Noto Sans Medium"],
        "text-size": 11, "text-keep-upright": true, "text-allow-overlap": false, "text-padding": 4 },
      paint: { "text-color": "#9a5200", "text-halo-color": "#fff", "text-halo-width": 1.6 } });
    mapa.addLayer({ id: "zon-t", type: "symbol", source: "zonas", minzoom: 11, maxzoom: 15,
      layout: { ...ROT, "text-field": ["get", "rot"], "text-size": 11, "text-font": ["Noto Sans Italic"] }, paint: { ...HALO, "text-color": "#1f2c66" } });
    mapa.addLayer({ id: "ref-c", type: "symbol", source: "refugios", filter: ["has", "point_count"], minzoom: 10,
      layout: { ...ROT, "icon-image": "ref-g", "text-field": ["get", "point_count_abbreviated"], "text-size": 11 }, paint: { "text-color": "#fff" } });
    mapa.addLayer({ id: "ref-p", type: "symbol", source: "refugios", filter: ["!", ["has", "point_count"]], minzoom: 10,
      layout: { ...ROT, "icon-image": ["case", ["==", ["get", "ver"], 1], "ref-ver", "ref"], "text-field": ["step", ["zoom"], "", 14, ["get", "nome"]],
        "text-anchor": "left", "text-offset": [0.8, 0], "text-optional": true, "text-size": 11 }, paint: { ...HALO } });
    mapa.addLayer({ id: "hosp", type: "symbol", source: "protomaps", "source-layer": "pois", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["hospital", "clinic"]]],
      layout: { ...ROT, "icon-image": "hosp", "text-field": ["step", ["zoom"], "", 15, ["coalesce", ["get", "name:es"], ["get", "name"]]], "text-anchor": "left", "text-offset": [0.7, 0], "text-optional": true, "text-size": 11 },
      paint: { ...HALO, "text-color": "#8c1d18" } });
    // o porto de Asunción só aparece ao aproximar; no zoom do país, o rótulo da cidade já leva o nível do rio
    const PORTO = { type: "symbol", source: "portos",
      layout: { ...ROT, "icon-image": ["match", ["get", "est"], "acima", "porto-alto", "normal", "porto", "porto-sd"],
        // nível e, embaixo, a variação em 24 h: sem referência de normal, a subida é o que diz se o rio está crescendo
        "text-field": ["format", ["get", "rot"], {}, "\n", {}, ["coalesce", ["get", "var_rot"], ""], { "font-scale": 0.85 }], "text-justify": "left",
        "text-anchor": "left", "text-offset": [0.8, 0], "symbol-sort-key": ["-", 0, ["get", "nivel"]] },
      paint: { ...HALO, "text-color": ["match", ["get", "est"], "acima", COR.noite, "normal", COR.noite, "#4a4a4a"] } };
    const ehAsu = ["==", ["slice", ["get", "nome"], 0, 4], "Asun"];
    // pronóstico por departamento (L1): por baixo dos portos e da chuva medida, na escala AZ das estações
    mapa.addSource("prev", { type: "geojson", data: prevFC("deptos") });
    mapa.addSource("prev_pt", { type: "geojson", data: prevFC("deptos_pt") });
    const HI = ["get", "hi"];
    mapa.addLayer({ id: "prev-f", type: "fill", source: "prev", filter: [">=", HI, 0], layout: { visibility: "none" },
      paint: { "fill-color": ["step", HI, "#f1f2f4", 1, "#cfe2f3", 10, "#9ec5e8", 50, "#5b8fd1", 100, "#2b5fb0", 200, "#173f86"], "fill-opacity": 0.85 } }, antes);
    mapa.addLayer({ id: "prev-l", type: "line", source: "prev", layout: { visibility: "none" }, paint: { "line-color": "#ffffff", "line-width": 1 } }, antes);
    // número só onde a chuva prevista chega a 100 mm (crítica da rodada: com todos, os rótulos se encostavam)
    mapa.addLayer({ id: "prev-t", type: "symbol", source: "prev_pt", filter: [">=", HI, 100], layout: { ...ROT, visibility: "none", "text-field": ["get", "rot"], "text-size": 12 },
      paint: { "text-color": "#ffffff", "text-halo-color": "#173f86", "text-halo-width": 1.2 } });
    mapa.addLayer({ ...PORTO, id: "porto", filter: ["!", ehAsu] });
    mapa.addLayer({ ...PORTO, id: "porto-asu", filter: ehAsu, minzoom: 8.5 });
    // chuva por estação da DMH (C1/H1 do Davy, 15/12/2026): círculo maior e mais escuro quanto mais chuva, os mm ao
    // lado; o nome da cidade entra a partir do zoom 8. Vem depois dos portos: na colisão a chuva ganha
    // (a de Encarnación, 286 mm, é a notícia); o porto vizinho volta ao aproximar.
    mapa.addSource("chuva", { type: "geojson", data: chuvaFC() });
    const MM = ["get", "mm"], AZ = ["#9ec5e8", "#5b8fd1", "#2b5fb0", "#173f86", "#0b2a63"];
    AZ.forEach((c, i) => mapa.addImage("chu-" + i, nuvem(c, Math.min(i, 3)), { pixelRatio: 2 }));
    mapa.addImage("chu-z", nuvem("#8c8c8c", 0, true), { pixelRatio: 2 });
    // bolha e número no MESMO símbolo: entram juntos na colisão (nada sobreposto; o que não cabe volta ao aproximar)
    const TAM = ["interpolate", ["exponential", 0.5], MM, 1, 0.6, 50, 0.78, 300, 1]; // nuvem legível mesmo com pouca chuva
    mapa.addLayer({ id: "chu-t", type: "symbol", source: "chuva", filter: ["!=", ["get", "dup"], 1],
      layout: { ...ROT, "icon-image": ["case", ["<", MM, 1], "chu-z", ["step", MM, "chu-0", 10, "chu-1", 50, "chu-2", 100, "chu-3", 200, "chu-4"]],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, ["*", 0.8, TAM], 10, ["*", 1.25, TAM]],
        "text-field": ["step", ["zoom"], ["case", ["<", MM, 1], ["format", "", {}], ["format", ["get", "rot"], {}]], 8.5,
          ["case", ["<", MM, 1], ["format", "", {}], ["format", ["coalesce", ["get", "cidade"], ["get", "nome"]], { "font-scale": 0.85 }, "\n", {}, ["get", "rot"], {}]]],
        "text-size": 11.5, "text-variable-anchor": ["right", "left", "top", "bottom"], "text-justify": "auto",
        "text-radial-offset": ["interpolate", ["linear"], ["zoom"], 5, ["interpolate", ["exponential", 0.5], MM, 1, 0.55, 300, 1.15], 10, ["interpolate", ["exponential", 0.5], MM, 1, 0.75, 300, 1.6]],
        // folga de 6 px em volta do círculo (16/12/2026): na visão do país, estações vizinhas se encostavam; fica a que
        // choveu mais (sort-key), a outra volta ao aproximar
        "icon-padding": 6, "symbol-sort-key": ["-", 0, MM] },
      paint: { ...HALO, "text-color": "#173f86" } });
    // o porto de Asunción fica em todo zoom (o rótulo «Asunción · río» com a mancha saiu com a M1, 17/12/2026);
    // o total de Asunción vai para o alto da pilha, para ser colocado antes dos outros rótulos
    mapa.setLayerZoomRange("porto-asu", 0, 24); mapa.moveLayer("fam-ta");

    // W1 (Davy, 18/12/2026; regra de 15/12, nada sobreposto no mapa): nenhum nome passa por trás de botão, selo ou
    // legenda. Cada peça por cima do mapa vira um símbolo invisível do mesmo tamanho, no alto da pilha, que entra na
    // colisão: o rótulo vizinho troca de lado (text-variable-anchor) ou some, e volta quando a peça sai de cima.
    mapa.addSource("bloqueio", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    mapa.addLayer({ id: "bloqueio", type: "symbol", source: "bloqueio",
      layout: { "icon-image": ["get", "img"], "icon-allow-overlap": true, "icon-ignore-placement": false,
        "icon-rotation-alignment": "viewport", "icon-pitch-alignment": "viewport" }, paint: { "icon-opacity": 0 } });
    const PECAS = ".em-topo > *:not(.em-capas):not(.em-capas-veu), .em-pe-mapa > *, .em-pe-lin > *";
    let quadroBq = 0;
    const bloquear = () => { quadroBq = 0; if (!mapa.getSource("bloqueio")) return;
      const c = mapa.getCanvas().getBoundingClientRect(), fs = [];
      document.querySelectorAll(PECAS).forEach(n => {
        if (n.classList.contains("em-pe-lin") || n.hidden || getComputedStyle(n).display === "none") return;
        const r = n.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return;
        const x0 = Math.max(r.left, c.left) - 3, x1 = Math.min(r.right, c.right) + 3, y0 = Math.max(r.top, c.top) - 3, y1 = Math.min(r.bottom, c.bottom) + 3;
        if (x1 - x0 < 4 || y1 - y0 < 4) return;
        const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0), img = "bq-" + w + "x" + h;
        if (!mapa.hasImage(img)) mapa.addImage(img, { width: w, height: h, data: new Uint8Array(w * h * 4) });
        const ll = mapa.unproject([(x0 + x1) / 2 - c.left, (y0 + y1) / 2 - c.top]);
        fs.push({ type: "Feature", properties: { img }, geometry: { type: "Point", coordinates: [ll.lng, ll.lat] } });
      });
      mapa.getSource("bloqueio").setData({ type: "FeatureCollection", features: fs });
    };
    const pedirBq = () => { if (!quadroBq) quadroBq = requestAnimationFrame(bloquear); };
    mapa.on("move", pedirBq); mapa.on("resize", pedirBq); addEventListener("resize", pedirBq);
    if (window.ResizeObserver) { const ro = new ResizeObserver(pedirBq); document.querySelectorAll(".em-topo, .em-pe-mapa").forEach(n => ro.observe(n)); }
    new MutationObserver(pedirBq).observe(caixa.parentNode, { subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
    bloquear();

    // toque: o detalhe abre na folha (window.EMDetalhe, montado com textContent)
    const abrir = p => { if (window.EMDetalhe) window.EMDetalhe(p); };
    mapa.on("click", "ref-c", async e => {
      const f = e.features[0], z = await mapa.getSource("refugios").getClusterExpansionZoom(f.properties.cluster_id);
      mapa.easeTo({ center: f.geometry.coordinates, zoom: z + 0.2, duration: reduz.matches ? 0 : 600 });
    });
    mapa.on("click", "ref-p", e => { const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "ref", r: { nome: p.nome, familias: p.familias, zona: p.zona, georref: p.ver ? "VERIFICAR" : "", lat: c[1], lon: c[0], ocup: p.ocup, od: p.od, cont: p.cont } }); });
    ["chu-t"].forEach(l => mapa.on("click", l, e => {
      const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "chuva", e: Object.assign({}, p, { dias: JSON.parse(p.dias), lat: c[1], lon: c[0] }), janela: JAN, C: CHUVA });
    }));
    ["porto", "porto-asu"].forEach(l => mapa.on("click", l, e => { const p = e.features[0].properties; abrir({ tipo: "por", p: { nome: p.nome, nivel: p.nivel, variacao_cm: p.var, data: p.data } }); }));
    mapa.on("click", "hosp", e => { const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "saude", h: { nome: p["name:es"] || p.name || "Centro de salud", tipo: p.kind === "hospital" ? "hospital" : "saude", lat: c[1], lon: c[0] } }); });
    const PONTOS = ["ref-c", "ref-p", "porto", "porto-asu", "hosp", "chu-t"];
    const porCima = e => mapa.queryRenderedFeatures(e.point, { layers: PONTOS.filter(l => mapa.getLayer(l)) }).length > 0;
    porCimaG = porCima;
    mapa.on("click", "prev-f", e => { if (porCima(e)) return; const n = e.features[0].properties.nome;
      abrir({ tipo: "prev", nome: n, dia: DIA, P: PREV }); });
    mapa.on("click", "fam-t", e => { if (porCima(e)) return;
      const p = e.features[0].properties; abrir({ tipo: "dep", d: { nome: p.nome, fam: p.fam, geral: p.geral || 0, pop: p.pop || 0 }, S: M.sen }); });
    mapa.on("click", "zon-f", e => {
      if (porCima(e)) return; // o ponto por cima ganha
      const p = e.features[0].properties;
      abrir({ tipo: "zonam", z: { id: p.id, nome: p.nome, familias: p.familias, barrios: typeof p.barrios === "string" ? JSON.parse(p.barrios) : p.barrios } });
    });
    ["ref-c", "ref-p", "porto", "porto-asu", "hosp", "zon-f", "chu-t", "prev-f", "fam-t"].filter(l => mapa.getLayer(l)).forEach(l => {
      mapa.on("mouseenter", l, () => { mapa.getCanvas().style.cursor = "pointer"; });
      mapa.on("mouseleave", l, () => { mapa.getCanvas().style.cursor = ""; });
    });
    // ao abrir: com ?capas= no endereço, já no enquadramento dessas camadas; sem ele (B1, 15/12/2026), fica em Asunción
    // V1 (Davy, 16/12/2026): abre SEMPRE em Asunción, onde estão os dados, mesmo com ?capas= no endereço (o endereço
    // guarda as camadas a cada toque, e reabrir caía no país inteiro, cheio de departamentos sem dado)
    camadas(null);
    const vpy = document.getElementById("em-ver-py");
    if (vpy) vpy.addEventListener("click", () => {
      const py = vpy.getAttribute("aria-pressed") !== "true";
      vpy.setAttribute("aria-pressed", String(py));
      vpy.lastChild.textContent = py ? "Volver a Asunción" : "Ver todo Paraguay";
      // cada estado com o seu ícone (Davy, 16/12/2026): o contorno do Paraguai (tirado dos departamentos do mapa) para ver o
      // país; a seta de voltar para Asunción (o globo lia como "idioma" e o alfinete repetia o do «Adónde ir»)
      const ic = vpy.querySelector("svg"); if (ic) ic.innerHTML = py ? '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>' : '<path d="M3.2 9.2L5.1 3.3L10.7 2.5L12.6 3.8L13.3 6.3L13.0 8.9L17.4 9.4L18.4 13.2L20.8 13.4L19.7 19.3L16.3 21.5L11.7 20.9L13.8 16.9L13.5 16.0L6.6 12.8z"/>';
      enquadrarQ(py ? QUADROS.py : QUADROS.asu, MARGEM(), { duration: reduz.matches ? 0 : 900, easing: mola });
    });
    window.MAPA_PRONTO = true;
  });

  window.addEventListener("resize", () => mapa.resize());

  // medição: dois ícones/rótulos nossos com âncoras a menos de 12 px contam como sobreposição (teste e régua)
  // alerta que encolhe (Davy, 16/12/2026): o primeiro gesto da pessoa no mapa (arrastar, aproximar, girar) deixa o
  // cartão numa linha e devolve espaço ao mapa; tocar na linha devolve o cartão. Movimento do próprio código não conta.
  const pil = document.querySelector(".em-topo .em-pilula"), alAbrir = pil && pil.querySelector(".al-abrir");
  if (pil && alAbrir) {
    const encolher = sim => { pil.classList.toggle("encolhido", sim); alAbrir.setAttribute("aria-expanded", String(!sim)); };
    ["dragstart", "zoomstart", "rotatestart", "pitchstart"].forEach(ev => mapa.on(ev, e => { if (e.originalEvent) encolher(true); }));
    // a seta abre e fecha; com o cartão encolhido, tocar em qualquer parte dele também abre
    alAbrir.addEventListener("click", e => { e.stopPropagation(); encolher(!pil.classList.contains("encolhido")); });
    pil.addEventListener("click", e => { if (pil.classList.contains("encolhido")) { e.preventDefault(); encolher(false); } });
    // R1 (Davy, 16/12/2026): no celular o cartão já nasce encolhido (nível e ação; onde e até quando), porque o
    // número, a tendência e a hora do dado estão na faixa de estado da folha; no computador abre inteiro
    if (innerWidth < 1000 || innerHeight < 640) encolher(true);
  }
  window.medirSobreposicao = () => {
    const camadas = ["chu-t", "porto", "porto-asu", "ref-c", "ref-p", "hosp", "zon-t"].filter(l => mapa.getLayer(l));
    // fam-t/fam-ta ficam fora: rótulo de área com âncora variável, o texto sai do ponto e a colisão nativa separa as caixas (17/12/2026)
    const fs = mapa.queryRenderedFeatures({ layers: camadas }).filter(x => x.geometry.type === "Point");
    const pts = fs.map(x => mapa.project(x.geometry.coordinates)), nome = x => x.layer.id + ":" + String(x.properties.nome || x.properties.rot || x.properties.id || "").slice(0, 24);
    const pares = []; // quais se encostam: o teste mostra os nomes, não só o número (16/12/2026)
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 12) pares.push(nome(fs[i]) + " / " + nome(fs[j]));
    return { visiveis: pts.length, sobrepostos: pares.length, zoom: +mapa.getZoom().toFixed(2), pares: pares.slice(0, 6) };
  };
  window.EMMapa = {
    mapa, mil,
    refugios() { return (M.refugios && M.refugios.features) || []; },
    camadas() { return [...ATIVAS]; },
    ligar(lista) { ATIVAS = new Set(lista.filter(k => GRUPOS[k])); camadas(true); },
    prev(p) { if (!p || !p.chuva) return; PREV = p.chuva; periodos();
      ["prev", "prev_pt"].forEach(k => mapa.getSource(k) && mapa.getSource(k).setData(prevFC(k === "prev" ? "deptos" : "deptos_pt")));
      if (JAN === "prev" && !prevVale()) JAN = "24";
      periodos();
      camadas(null); },
    chuva(c) { if (!c) return; CHUVA = c; if (mapa.getSource("chuva")) mapa.getSource("chuva").setData(chuvaFC()); legenda(); },
    irPara(id) { // a lista de refúgios em «Más» leva ao ponto no mapa e abre o detalhe
      const f = M.refugios.features.find(x => x.properties.id === id); if (!f) return;
      mapa.easeTo({ center: f.geometry.coordinates, zoom: 15.5, duration: reduz.matches ? 0 : 700 });
      const p = f.properties, c = f.geometry.coordinates;
      if (window.EMDetalhe) window.EMDetalhe({ tipo: "ref", r: { nome: p.nome, familias: p.familias, zona: p.zona, georref: p.ver ? "VERIFICAR" : "", lat: c[1], lon: c[0], ocup: p.ocup, od: p.od, cont: p.cont } });
    },
  };
}
iniciar().catch(falhou);
