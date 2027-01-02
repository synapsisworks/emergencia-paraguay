/* Painel de emergência simples (D1, Davy, 27/12/2026). A lista funciona sem o mapa; o dado se renova sozinho a cada
   10 min sem tirar a pessoa do lugar (mantém busca, rolagem e cidade aberta). Notícia vencida some da tela na hora. */
let R, RIO;
const $ = s => document.querySelector(s), corpo = $("#conteudo"), raiz = corpo.dataset.raiz, L = $("#lado");
const br = v => v.toFixed(2).replace(".", ",").replace("-", "−"), mil = n => String(n).replace(/\B(?=(\d{3})+$)/g, ".");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const MES = "ene. feb. mar. abr. may. jun. jul. ago. sep. oct. nov. dic.".split(" ");
const PY = iso => new Date(new Date(iso).getTime() - 3 * 36e5).toISOString(), dia = iso => { const p = PY(iso); return +p.slice(8, 10) + " " + MES[+p.slice(5, 7) - 1]; };
const hora = iso => PY(iso).slice(11, 16), viva = iso => new Date(iso).getTime() > Date.now();
const SALI = "Si hay agua cerca o te piden salir, salí y llamá al 911.";
const BARRIOS = ["banado sur", "banado norte", "banado tacumbu", "banados", "chacarita", "ricardo brugada", "tacumbu", "santa ana", "zeballos cue", "sajonia", "san jeronimo", "trinidad", "barrio obrero"];
const ANC = { "Humaitá": "right", "Villalbín": "top", "Paso de Patria": "right", "San Cosme y Damián": "bottom" };
const PAIS = [[-61.9, -27.65], [-54.3, -20.6]], Q = new URLSearchParams(location.search);
let D, TODOS = [], sel = null, vista = "agua", map, ml;

const ler = async n => { const r = await fetch(`${raiz}assets/${n}?t=${Math.floor(Date.now() / 6e4)}`); if (!r.ok) throw new Error(n); return r.json(); };
const chave = c => c.nome + "|" + c.depto;
const AVISO = () => `Satélite, ${D.satelite} No ve toda el agua: una zona sin azul también puede estar inundada.`;
const rio = c => c.rio ? `Río a ${br(c.rio.n)} m${c.rio.des ? ", sobre el nivel de desastre" : ""}. ${c.rio.v ? (c.rio.v < 0 ? "Bajó " : "Subió ") + Math.abs(c.rio.v) + " cm desde ayer" : "Igual que ayer"}. Meteorología, ${c.rio.d}` : "";

let nIt = 0;
function item(c) {
  let { tit: t, txt: x, fonte: f } = c;
  if (!c.g) { // cidade sem notícia aprovada: só o que o rio e o satélite dizem; nunca «sin riesgo»
    const ag = c.km2 >= .5; f = "";
    t = c.rio?.des ? "El río está en nivel de desastre" : ag ? "Hay agua fuera del río en la zona" : "No tenemos datos de zonas inundadas acá";
    x = ag ? `El satélite vio ${String(c.km2).replace(".", ",")} km² a menos de 10 km.` : SALI;
  }
  const id = "c" + nIt++; // o leitor de tela ouve o nome da cidade e depois o resto
  return `<li><button type="button" class="it${c.g == "evac" ? " urg" : ""}" data-k="${esc(chave(c))}" aria-current="${sel == chave(c)}" aria-labelledby="${id}n" aria-describedby="${id}d"><span class="n"><b id="${id}n">${esc(c.nome)}</b><span>${esc(c.depto)}</span></span><span id="${id}d"><span class="t">${esc(t)}</span>${x ? `<span class="x">${esc(x)}</span>` : ""}${f ? `<span class="f">${esc(f)}</span>` : ""}${c.rio ? `<span class="f">${esc(rio(c))}</span>` : ""}</span></button></li>`;
}
function lista() { // as aprovadas primeiro; depois os portos em nível de desastre que ninguém citou
  const extra = D.outros.filter(c => c.rio?.des && c.nome != "Itá Enramada");
  return `<ul>${D.cidades.map(item).join("")}${extra.map(item).join("")}</ul><p class="vazio sub">Solo ciudades con información confirmada, revisadas el ${dia(D.revisado_em)}. Puede haber más: buscá la tuya arriba.</p><p class="sub vazio">Río y alertas actualizados el ${dia(D.coletado_em)}, ${hora(D.coletado_em)}.</p><p class="sub vazio cred">Ofrecido por Synapsis</p>`;
}
function buscar(txt) {
  const v = norm(txt); if (v.length < 2) return lista();
  let r = TODOS.filter(c => norm(c.nome).includes(v) || norm(c.depto) == v);
  const asu = TODOS.find(c => c.nome == "Asunción");
  if (asu && BARRIOS.some(b => b.includes(v))) r = [asu, ...r.filter(c => c != asu)];
  r.sort((a, b) => !!b.g - !!a.g || norm(b.nome).startsWith(v) - norm(a.nome).startsWith(v) || b.km2 - a.km2);
  return r.length ? `<ul>${r.slice(0, 20).map(item).join("")}</ul>` : `<p class="vazio">No encontramos ese lugar. ${SALI}</p>`;
}
// o río (G1 + L1, Davy, 28/12/2026) carrega só quando a pessoa abre a aba: se falhar, a lista, o alerta e o mapa seguem
let per = new URLSearchParams(location.search).get("rio") == "crecidas" ? "b" : "a", ponto = null;
const guarda = i => { ponto = i; };
async function lerRio() { RIO ||= await import(new URL("v6-emergencia-rio.js" + new URL(import.meta.url).search, import.meta.url)); const n = await ler("emergencia-simple-rio.json"); if (!n.crecida?.serie?.length) throw new Error("rio"); R = n; }
function miolo(cx) {
  const z = RIO.resumo(R);
  cx.innerHTML = `<p class="rn"><b>${br(z.u)} m</b><span>${z.titulo}</span></p><p class="sub">${z.linea}. Meteorología, ${RIO.dia(z.ud)}</p><div class="rs" role="group" aria-label="Qué ver"><button type="button" data-p="a">Esta crecida</button><button type="button" data-p="b">Peores crecidas</button></div><div class="rx"></div>`;
  const x = cx.querySelector(".rx"), B = cx.querySelectorAll("[data-p]"), d = () => { B.forEach(o => o.setAttribute("aria-pressed", o.dataset.p == per)); (per == "b" ? RIO.cheias : RIO.subida)(x, R, ponto, guarda); };
  B.forEach(b => b.onclick = () => { per = b.dataset.p; ponto = null; url("rio", per == "b" ? "crecidas" : null); d(); }); d();
}
function telaRio() {
  L.innerHTML = `<div class="rola"><h1 tabindex="-1">El río Paraguay en Asunción</h1><div class="rr"><p class="sub">Cargando…</p></div></div>`; const cx = L.querySelector(".rr");
  if (R) return miolo(cx);
  lerRio().then(() => { if (cx.isConnected) miolo(cx); }, () => { cx.innerHTML = `<p class="rf0">No pudimos cargar la altura del río. Probá de nuevo en unos minutos.</p>`; $("#sta").textContent = "No pudimos cargar la altura del río"; });
}
const volta = () => { if (document.body.classList.contains("buscando")) { document.body.classList.remove("buscando"); map?.resize(); } };
function telaAgua() {
  const p = D.pais ? `<p class="sub pa">${mil(+D.pais.familias)} familias afectadas en el país. ${esc(D.pais.fonte)}</p>` : "";
  const m = D.empresas && viva(D.empresas.vence) ? `<p class="sub pa">Según una estimación, ${mil(+D.empresas.n)} empresas con ${mil(+D.empresas.trab)} trabajadores están en zonas que el río puede inundar. <a target="_blank" rel="noopener" href="${esc(D.empresas.url)}">${esc(D.empresas.fonte)}</a></p>` : "";
  L.innerHTML = `<div class="rola agua"><h1 tabindex="-1">Dónde hay agua</h1>${p}${m}<label class="bus"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input type="search" placeholder="Buscá tu ciudad o barrio" aria-label="Buscá tu ciudad o barrio" autocomplete="off"></label><p class="avi" id="avi"></p><div id="lis">${lista()}</div></div>`;
  const inp = L.querySelector("input");
  inp.oninput = () => { $("#lis").innerHTML = buscar(inp.value); const n = $("#lis").querySelectorAll("li").length; $("#avi").hidden = norm(inp.value).length > 1; $("#sta").textContent = norm(inp.value).length < 2 ? "" : n ? `${n} ${n > 1 ? "lugares encontrados" : "lugar encontrado"}` : "No encontramos ese lugar"; };
  inp.onfocus = () => document.body.classList.add("buscando"); // no celular o mapa dá lugar ao teclado enquanto a pessoa escreve
  inp.onblur = () => setTimeout(() => { if (!inp.value && document.activeElement != inp) volta(); }, 200);
}
function telaRefugios() {
  const n = D.refugios.length, t = D.refugios_total;
  L.innerHTML = `<div class="rola"><h1 tabindex="-1">Refugios en Asunción</h1><p class="sub">${t ? `${n} de los ${t} refugios están en el mapa.` : `${n} refugios en el mapa.`} Antes de ir, llamá al 911 y preguntá si hay lugar.</p><ul>${D.refugios.map(r => `<li class="ref"><div><b>${esc(r.n)}</b><span>${esc(r.z)}</span></div><a target="_blank" rel="noopener" aria-label="Cómo llegar a ${esc(r.n)}" href="https://www.google.com/maps/dir/?api=1&destination=${+r.c[1]},${+r.c[0]}">Cómo llegar</a></li>`).join("")}</ul></div>`;
}
function topo() {
  const a = D.alerta, t = D.tormenta;
  $("#ale").hidden = !(a && viva(a.ate));
  if (a) $("#ale").innerHTML = `<b>Alerta roja: salí ahora</b>Bañados y Chacarita. La SEN pide evacuar`;
  $("#tor").hidden = !(t && viva(t.ate));
  if (t) $("#tor").textContent = `${t.severa ? "Tormentas severas" : "Tormentas"}${t.que ? ` con ${t.que},` : ""} hasta ${PY(t.ate).slice(0, 10) == PY(new Date().toISOString()).slice(0, 10) ? "hoy" : "el " + dia(t.ate)}, ${hora(t.ate)}. Meteorología`;
}
function aviso(c) {
  if (!$("#avi")) return;
  $("#avi").textContent = !c ? AVISO() : c.nome == "Asunción" ? "En los barrios el satélite casi no ve el agua. Si te piden salir, salí." :
    c.km2 > 0 ? AVISO() : "El satélite no captó agua cerca de esta ciudad. Igual puede estar inundada.";
}
const url = (k, v) => { const u = new URL(location.href); v == null ? u.searchParams.delete(k) : u.searchParams.set(k, v); history.replaceState(null, "", u); };
const marcar = () => L.querySelectorAll(".it").forEach(b => b.setAttribute("aria-current", b.dataset.k == sel));
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function ir(k, deMapa) {
  const c = TODOS.find(x => chave(x) == k); if (!c) return;
  volta(); sel = k; url("ciudad", k); marcar(); aviso(c); $("#avi").hidden = false; $("#sta").textContent = $("#avi").textContent;
  map?.easeTo({ center: [c.lon, c.lat], zoom: c.nome == "Asunción" ? 11 : 9.6, duration: calmo() ? 0 : 800 });
  if (deMapa) { let el = L.querySelector(`[data-k="${CSS.escape(k)}"]`); el?.scrollIntoView({ behavior: calmo() ? "auto" : "smooth", block: "nearest" }); }
}
function pais() { sel = null; url("ciudad", null); marcar(); aviso(); map?.fitBounds(PAIS, { padding: 4, duration: calmo() ? 0 : 600 }); }
function camadas() {
  const r = vista == "ref"; if (!map?.getLayer("rf")) return;
  map.setLayoutProperty("rf", "visibility", r ? "visible" : "none");
  for (const l of ["cp", "cp0", "ct", "ct0", "bz"]) map.setLayoutProperty(l, "visibility", r ? "none" : "visible");
}
function ver(v, foco) {
  volta(); vista = v; url("ver", v == "ref" ? "refugios" : v == "rio" ? "rio" : null);
  document.querySelectorAll(".pe [data-v]").forEach(b => b.dataset.v == v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  v == "ref" ? telaRefugios() : v == "rio" ? telaRio() : telaAgua(); $("#leg").hidden = v != "agua"; document.body.classList.toggle("norio", v == "rio"); if (foco) L.querySelector("h1").focus({ preventScroll: true }); map?.resize(); camadas();
  v == "ref" ? map?.fitBounds([[-57.69, -25.38], [-57.52, -25.2]], { padding: 16, duration: calmo() ? 0 : 600 }) : pais();
}
const pontos = (l, f) => ({ type: "FeatureCollection", features: l.map((c, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: c.c || [c.lon, c.lat] }, properties: f(c, i) })) });
const fontes = () => ({
  c: pontos(D.cidades, (c, i) => ({ k: chave(c), n: c.nome, g: c.g, a: ANC[c.nome] || "left", o: c.nome == "San Cosme y Damián" ? 19 : c.g == "evac" ? i : 20 + i })),
  dp: pontos(D.deps, x => ({ n: `${x.n}\n${mil(x.k)} km² de agua`, e: x.n == "Ñeembucú" ? 1 : 0 })),
  bz: pontos(D.alerta && viva(D.alerta.ate) ? [{ n: "Bañado Norte: evacuación", c: [-57.603, -25.262] }, { n: "Chacarita: evacuación", c: [-57.628, -25.277] }, { n: "Bañado Sur: evacuación", c: [-57.645, -25.315] }] : [], x => ({ n: x.n })),
  rf: pontos(D.refugios, r => ({ n: r.n })) });

function preparar(novo) { // tira o que venceu e junta tudo
  D = novo; const caiu = D.cidades.filter(c => !viva(c.vence));
  D.cidades = D.cidades.filter(c => viva(c.vence));
  D.outros = D.outros.concat(caiu.map(({ g, tit, txt, fonte, url: _u, ...r }) => r));
  TODOS = D.cidades.concat(D.outros);
}
async function renovar() {
  const antes = R?.dado_de + "|" + R?.crecida.serie.at(-1)[1]; if (R) try { await lerRio(); } catch {} const rioNovo = !!R && antes != R.dado_de + "|" + R.crecida.serie.at(-1)[1];
  if (rioNovo) { const v = vista == "rio" && L.querySelector(".rr"); if (v) { const y = L.querySelector(".rola").scrollTop, f = document.activeElement, q = f?.dataset?.p ? `[data-p=${f.dataset.p}]` : f?.classList?.contains("rg") ? ".rg" : null; miolo(v); L.querySelector(".rola").scrollTop = y; if (q) v.querySelector(q)?.focus({ preventScroll: true }); } }
  let n; try { n = await ler("emergencia-simple.json"); } catch { topo(); return; }
  const vencida = D.cidades.some(c => !viva(c.vence)), mudou = n.coletado_em != D.coletado_em || n.revisado_em != D.revisado_em;
  if (!mudou && !vencida) { topo(); return; }
  const nova = n.satelite != D.satelite; preparar(n); topo();
  const cx = L.querySelector(".rola"), y = cx?.scrollTop || 0, foco = document.activeElement?.dataset?.k, inp = L.querySelector("input");
  if (vista == "rio") { } else if (vista == "ref") { telaRefugios(); L.querySelector(".rola").scrollTop = y; } else { $("#lis").innerHTML = buscar(inp.value); cx.scrollTop = y; }
  aviso(TODOS.find(c => chave(c) == sel));
  if (foco) L.querySelector(`[data-k="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
  if (map?.getSource("c")) { for (const [k, v] of Object.entries(fontes())) map.getSource(k).setData(v); if (nova) agua(n.satelite).then(g => map.getSource("ag").setData(g), () => {}); }
}

const script = n => new Promise((ok, erro) => { const s = document.createElement("script"); s.src = `${raiz}assets/mapa-lib/${n}`; s.onload = ok; s.onerror = erro; document.head.append(s); });
// o contorno do satélite vem em linhas retas: aqui os cantos se arredondam só no desenho (os km² saem do dado original)
const suave = a => { for (let n = 0; n < 2; n++) { const o = []; for (let i = 0; i < a.length - 1; i++) { const [x, y] = a[i], [u, v] = a[i + 1]; o.push([x * .75 + u * .25, y * .75 + v * .25], [x * .25 + u * .75, y * .25 + v * .75]); } o.push(o[0]); a = o; } return a; };
const agua = async s => { const g = await (await fetch(`${raiz}assets/emergencia-simple-agua.json?s=${encodeURIComponent(s)}`)).json(); for (const f of g.features) { const c = f.geometry; c.coordinates = c.type == "Polygon" ? c.coordinates.map(suave) : c.coordinates.map(p => p.map(suave)); } return g; };
async function mapa() { // as bibliotecas do mapa só entram na fila depois que a lista já apareceu
  await Promise.all([script("pmtiles-3.2.1.js"), script("protomaps-basemaps-5.1.0.js")]);
  const mod = await import(new URL(`${raiz}assets/mapa-lib/maplibre-6.22.0/maplibre-gl.mjs`, location.href)); ml = mod.default?.Map ? mod.default : mod;
  const P = new pmtiles.Protocol(); ml.addProtocol("pmtiles", P.tile);
  const cores = { ...basemaps.namedFlavor("grayscale"), water: "#c3d0e6", earth: "#f2f2f0", background: "#f2f2f0" };
  const fundo = basemaps.layers("protomaps", cores, { lang: "es" }).filter(l => !["pois", "address_label", "landcover"].includes(l.id) && !/^places_(country|region)/.test(l.id));
  const tiles = corpo.dataset.pmtiles; 
  map = new ml.Map({ container: "m", attributionControl: false, locale: { "Map.Title": "Mapa", "AttributionControl.ToggleAttribution": "Mostrar créditos" }, dragRotate: false, bounds: PAIS, fitBoundsOptions: { padding: 4 },
    style: { version: 8, glyphs: new URL(raiz + "assets/mapa-lib/glifos/", location.href).href + "{fontstack}/{range}.pbf",
      sources: { protomaps: { type: "vector", url: "pmtiles://" + (/^https:/.test(tiles) ? tiles : new URL(raiz + tiles, location.href).href), attribution: "© OpenStreetMap" } }, layers: fundo } });
  window.EMSimple = { mapa: map, renovar };
  map.addControl(new ml.AttributionControl({ compact: true, customAttribution: "Copernicus EMS, modificado" }), "bottom-right");
  map.on("load", () => {
    const ant = map.getLayer("roads_labels_minor") ? "roads_labels_minor" : undefined, at = $(".maplibregl-ctrl-attrib");
    at?.classList.remove("maplibregl-compact-show"); at?.removeAttribute("open");
    map.getStyle().layers.filter(l => /^places_locality/.test(l.id)).forEach(l => map.setLayerZoomRange(l.id, 8.5, 24));
    const S = fontes(), azul = ["interpolate", ["linear"], ["zoom"], 6, "#2f6fc0", 10, "#5d93d3"], ruas = map.getStyle().layers.find(l => /^roads_/.test(l.id))?.id || ant, F = ["Noto Sans Medium"], halo = { "text-halo-color": "#fff", "text-halo-width": 2 };
    map.addSource("ag", { type: "geojson", data: { type: "FeatureCollection", features: [] }, tolerance: .05 });
    agua(D.satelite).then(g => map.getSource("ag").setData(g), () => {});
    map.addLayer({ id: "ag", type: "fill", source: "ag", paint: { "fill-color": azul, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, .95, 10, .8] } }, ruas);
    map.addLayer({ id: "agl", type: "line", source: "ag", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": azul, "line-width": .5, "line-opacity": ["interpolate", ["linear"], ["zoom"], 8, 1, 10, .5] } }, ruas);
    for (const k in S) map.addSource(k, { type: "geojson", data: S[k] });
    const EV = ["==", ["get", "g"], "evac"], NEV = ["!=", ["get", "g"], "evac"];
    const bola = (cor, r) => ({ "circle-radius": r, "circle-color": cor, "circle-stroke-color": "#fff", "circle-stroke-width": 2 });
    map.addLayer({ id: "cp0", type: "circle", source: "c", filter: NEV, minzoom: 6.6, paint: bola("#1a1c20", 5) });
    map.addLayer({ id: "cp", type: "circle", source: "c", filter: EV, paint: bola("#c8102e", 5.5) });
    const tx = { "text-field": ["get", "n"], "text-font": F, "text-size": 13, "text-anchor": ["get", "a"], "text-offset": ["match", ["get", "a"], "right", ["literal", [-.8, 0]], "top", ["literal", [0, .7]], "bottom", ["literal", [0, -.7]], ["literal", [.8, 0]]], "symbol-sort-key": ["get", "o"] };
    map.addLayer({ id: "ct0", type: "symbol", source: "c", filter: NEV, minzoom: 6.6, layout: tx, paint: { "text-color": "#1a1c20", ...halo } });
    map.addLayer({ id: "ct", type: "symbol", source: "c", filter: ["all", EV, ["any", ["!=", ["get", "n"], "Asunción"], ["<", ["zoom"], 10]]], layout: tx, paint: { "text-color": "#1a1c20", ...halo } });
    map.addLayer({ id: "dp", type: "symbol", source: "dp", maxzoom: 7.5, layout: { "text-field": ["get", "n"], "text-font": F, "text-size": 13, "text-anchor": "right", "text-offset": ["match", ["get", "e"], 1, ["literal", [-3.2, .4]], ["literal", [0, 0]]], "text-justify": "left" }, paint: { "text-color": "#174ea6", ...halo } });
    map.addLayer({ id: "bz", type: "symbol", source: "bz", minzoom: 10, layout: { "text-field": ["get", "n"], "text-font": F, "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": "#a60d26", ...halo } });
    map.addLayer({ id: "rf", type: "circle", source: "rf", layout: { visibility: "none" }, paint: bola("#1f2c66", 5) });
    map.on("zoom", () => { $("#lz").hidden = map.getZoom() < 6.6; });
    for (const k of ["cp", "cp0"]) map.on("click", k, e => ir(e.features[0].properties.k, true));
    camadas(); if (sel) ir(sel, true); else if (vista == "ref") ver("ref");
    map.once("idle", () => { window.EMSimple.pronto = true; });
  });
}

try {
  preparar(await ler("emergencia-simple.json")); topo(); telaAgua(); aviso();
  if (Q.get("ciudad") && TODOS.some(c => chave(c) == Q.get("ciudad"))) sel = Q.get("ciudad");
  if (Q.get("ver") == "refugios") ver("ref"); if (Q.get("ver") == "rio") ver("rio");
  $("#pais").onclick = pais;
  $("#ale").onclick = () => { if (vista != "agua") ver("agua"); const a = TODOS.find(c => c.nome == "Asunción"); if (a) ir(chave(a), true); };
  document.querySelectorAll(".pe [data-v]").forEach(b => { b.onclick = () => ver(b.dataset.v, true); });
  L.addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (b) ir(b.dataset.k); });
  setInterval(renovar, 6e5); document.addEventListener("visibilitychange", () => { if (!document.hidden) renovar(); });
  mapa().catch(() => { $("#m").innerHTML = '<p class="falha">El mapa no cargó. La lista de ciudades sigue funcionando.</p>'; });
} catch { L.innerHTML = '<div class="rola"><h1>No pudimos cargar los datos</h1><p class="vazio">Probá de nuevo en unos minutos. Si hay agua cerca o te piden salir, salí y llamá al 911.</p></div>'; }
