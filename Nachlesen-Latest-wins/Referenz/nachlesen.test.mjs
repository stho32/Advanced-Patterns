import test from "node:test";
import assert from "node:assert/strict";
import { baueNachleser, baueSuche, baueNaiv } from "./nachlesen.mjs";

const variante = process.env.MUSTER_VARIANTE ?? "referenz";
const schutz = variante.startsWith("mutant:") ? Object.fromEntries(variante.slice(7).split("+").map(n => [n, true])) : {};

// Lesehalter: hält jede Antwort, bis der Test sie freigibt — Überlappung wird erzwungen, nicht erwartet.
function baueHalter() {
  const offene = [];
  let gleichzeitig = 0;
  const halter = {
    aufrufe: 0,
    hoechstGleichzeitig: 0,
    lies() {
      halter.aufrufe += 1;
      gleichzeitig += 1;
      halter.hoechstGleichzeitig = Math.max(halter.hoechstGleichzeitig, gleichzeitig);
      return new Promise((ok, fehler) => offene.push({ ok, fehler }));
    },
    async gib(antwort) {
      gleichzeitig -= 1;
      offene.shift().ok(antwort);
      await new Promise(r => setImmediate(r));
    },
    async brichAb() {
      gleichzeitig -= 1;
      offene.shift().fehler(new Error("Netz"));
      await new Promise(r => setImmediate(r));
    },
    offen: () => offene.length,
  };
  return halter;
}

function baue() {
  const halter = baueHalter();
  const welt = { gezeigt: { version: 6, lage: "L6" }, sicht: 1, gezeichnet: 0 };
  const abh = {
    lies: halter.lies,
    uebernimm: s => { welt.gezeigt = s; welt.gezeichnet += 1; },
    aktuellerStand: () => welt.gezeigt,
    sicht: () => welt.sicht,
    lageVon: s => s.lage,
  };
  const leser = variante === "naiv" ? baueNaiv(abh) : baueNachleser(abh, schutz);
  return { halter, welt, leser };
}

const ok = s => ({ status: 200, inhalt: s });
const stand = (v, lage = "L" + v) => ({ version: v, lage });
const tick = () => new Promise(r => setImmediate(r));

for (const folgemeldungen of [1, 3]) {
  test(`K1 ${folgemeldungen} Folgemeldung(en) während der Lesung ergeben genau zwei Lesungen, letzter Stand gewinnt`, async () => {
    const { halter, welt, leser } = baue();
    leser.nachlesen();
    await tick();
    for (let i = 1; i <= folgemeldungen; i++) {
      leser.beiMeldung(stand(6 + i));
      leser.nachlesen();
    }
    await halter.gib(ok(stand(6)));
    await halter.gib(ok(stand(6 + folgemeldungen)));
    assert.equal(halter.aufrufe, 2);
    assert.equal(welt.gezeigt.version, 6 + folgemeldungen);
  });
}

test("K2 nie zwei Lesungen gleichzeitig", async () => {
  const { halter, leser } = baue();
  leser.nachlesen(); leser.nachlesen(); leser.nachlesen();
  await tick();
  assert.equal(halter.hoechstGleichzeitig, 1);
  await halter.gib(ok(stand(6)));
  await halter.gib(ok(stand(6)));
  assert.ok(halter.aufrufe <= 2);
});

test("K3 eine alte Antwort überschreibt keinen inzwischen übernommenen Stand", async () => {
  const { halter, welt, leser } = baue();
  leser.nachlesen();
  await tick();
  leser.beiMeldung(stand(8));
  await halter.gib(ok(stand(6)));
  assert.equal(welt.gezeigt.version, 8, "Stand 6 darf Stand 8 nicht überschreiben");
  if (halter.offen() > 0) {
    await halter.gib(ok(stand(8)));
  }
  assert.equal(welt.gezeigt.version, 8);
});

test("K4 Antwort nach Sichtwechsel zeichnet nicht und löst keine Lesung aus", async () => {
  const { halter, welt, leser } = baue();
  leser.nachlesen();
  await tick();
  welt.sicht = 2;
  const vorher = welt.gezeichnet;
  await halter.gib(ok(stand(9)));
  assert.equal(welt.gezeichnet, vorher);
  assert.equal(halter.aufrufe, 1);
});

test("K5 scheitert die Lesung (500), geht der Merker nicht verloren", async () => {
  const { halter, welt, leser } = baue();
  leser.nachlesen();
  await tick();
  leser.beiMeldung(stand(7));
  leser.nachlesen();
  await halter.gib({ status: 500 });
  assert.equal(halter.aufrufe, 2, "genau eine Folgelesung");
  await halter.gib(ok(stand(7)));
  assert.equal(welt.gezeigt.version, 7);
});

test("K6 Netzabbruch gibt die Lesesperre frei", async () => {
  const { halter, leser } = baue();
  leser.nachlesen().catch(() => {});
  await tick();
  await halter.brichAb();
  leser.nachlesen();
  await tick();
  assert.equal(halter.aufrufe, 2, "die nächste Anforderung liest wieder");
});

for (const [anzahl, mitLesung] of [[10, 1], [30, 1]]) {
  test(`K7 ${anzahl} reine Titeländerungen während der Lesung lösen keine Lesekette aus`, async () => {
    const { halter, leser } = baue();
    leser.nachlesen();
    await tick();
    for (let i = 0; i < anzahl; i++) {
      leser.beiMeldung({ version: 7 + i, lage: "L6" });
    }
    await halter.gib(ok(stand(6)));
    assert.equal(halter.aufrufe, mitLesung);
  });
}

test("K8 ohne Meldung folgt keine zweite Lesung", async () => {
  const { halter, leser } = baue();
  leser.nachlesen();
  await tick();
  await halter.gib(ok(stand(6)));
  assert.equal(halter.aufrufe, 1);
});

test("K9 Suche: die späte Antwort zu „ma“ zeichnet nicht über „mar“", async () => {
  const wartende = new Map();
  const gezeichnet = [];
  const suche = baueSuche({
    frage: q => new Promise(ok2 => wartende.set(q, ok2)),
    zeichne: a => gezeichnet.push(a),
  }, schutz);
  const a = suche.suche("ma");
  const b = suche.suche("mar");
  wartende.get("mar")("Treffer mar");
  await b;
  wartende.get("ma")("Treffer ma");
  await a;
  assert.deepEqual(gezeichnet, ["Treffer mar"]);
});
