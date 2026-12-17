// Teste do vigia sem rede: decide disparar e avisar conforme a idade, uma vez por faixa (node vigia/testar_vigia.mjs)
import assert from "node:assert/strict";
import { decidir } from "./vigia.js";

const h = (hora, min) => new Date(Date.UTC(2026, 11, 16, hora, min));
assert.deepEqual(decidir({ fora: false, min: 20 }, h(12, 10)), { disparar: false, aviso: null });
assert.equal(decidir({ fora: false, min: 27 }, h(12, 10)).disparar, false);
assert.equal(decidir({ fora: false, min: 33 }, h(12, 10)).disparar, true, "agendador principal: dispara com 28 min ou mais");
assert.equal(decidir({ fora: false, min: 33 }, h(12, 10)).aviso, null, "sem aviso antes de 75 min");
let d = decidir({ fora: false, min: 80 }, h(12, 10));
assert.equal(d.disparar, true); assert.match(d.aviso[0], /atrasado/);
d = decidir({ fora: false, min: 110 }, h(12, 40));
assert.equal(d.disparar, true); assert.equal(d.aviso, null, "segunda rodada atrasada não repete o aviso");
assert.match(decidir({ fora: false, min: 365 }, h(18, 10)).aviso[0], /6 h/);
assert.equal(decidir({ fora: false, min: 400 }, h(18, 40)).aviso, null);
assert.ok(decidir({ fora: true }, h(12, 10)).aviso, "fora do ar avisa na hora par");
assert.equal(decidir({ fora: true }, h(13, 10)).aviso, null, "e não na ímpar");
// as faixas de 30 min cobrem uma rodada só: com o cron a cada 30 min, cada faixa avisa exatamente uma vez
const avisos = [];
for (let m = 0; m <= 420; m += 30) { const x = decidir({ fora: false, min: m + 7 }, h(12, 10)); if (x.aviso) avisos.push(m + 7); }
assert.deepEqual(avisos, [97, 367]);
console.log("vigia: ok");
