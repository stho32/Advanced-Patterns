import test from "node:test";
import assert from "node:assert/strict";
import { baueSchreibreihe, baueNaiv, bestimmeVorgaenger, legeAuf } from "./schreibreihe.mjs";

const variante = process.env.MUSTER_VARIANTE ?? "referenz";
const schutz = variante.startsWith("mutant:") ? Object.fromEntries(variante.slice(7).split("+").map(n => [n, true])) : {};
const tick = () => new Promise(r => setImmediate(r));
const zeilen = ids => ids.map(id => ({ id }));
const ids = liste => liste.map(e => e.id).join("");

// Fingierter Server: volle Liste, PATCH setzt die Zeile hinter `nach` (null = Anfang). Haken halten Antworten, damit die Überlappung erzwungen wird.
function baueServer(start) {
  const s = {
    liste: start.split(""),
    patches: [],
    gets: 0,
    haltePatch: false,
    halteGet: false,
    patchStatus: [],
    offenePatches: [],
    offeneGets: [],
  };
  function verschiebe(id, nach) {
    const ohne = s.liste.filter(x => x !== id);
    const stelle = nach === null ? 0 : ohne.indexOf(nach) + 1;
    ohne.splice(stelle, 0, id);
    s.liste = ohne;
  }

  s.fremd = (id, nach) => verschiebe(id, nach);       // zweite Sitzung schreibt direkt
  s.frageStand = () => {
    s.gets += 1;
    const antwort = { status: 200, zeilen: zeilen(s.liste) };
    return s.halteGet ? new Promise(ok => s.offeneGets.push(() => ok(antwort))) : Promise.resolve(antwort);
  };
  s.sende = ({ id, nach }) => {
    s.patches.push({ id, nach });
    const status = s.patchStatus.length > 0 ? s.patchStatus.shift() : 200;
    if (status === 200) {
      verschiebe(id, nach);                           // der Server hat gespeichert, auch wenn die Antwort noch gehalten wird
    }

    return s.haltePatch ? new Promise(ok => s.offenePatches.push(() => ok({ status }))) : Promise.resolve({ status });
  };
  s.gibPatch = async () => { s.offenePatches.shift()(); await tick(); await tick(); };
  s.gibGet = async () => { s.offeneGets.shift()(); await tick(); await tick(); };
  return s;
}

function baue(start) {
  const server = baueServer(start);
  const bild = { gezeichnet: [] };
  const abh = { frageStand: server.frageStand, sende: server.sende, zeichne: l => bild.gezeichnet.push(ids(l)) };
  const reihe = variante === "naiv" ? baueNaiv(abh) : baueSchreibreihe(abh, schutz);
  reihe.laden(zeilen(start.split("")));
  bild.gezeichnet.length = 0;
  return { server, bild, reihe, anzeige: () => reihe.zustand().anzeige.join("") };
}

// Operationen sind rein und gelten für jede Variante.
test("O1 legeAuf ist idempotent und ignoriert fehlende Anker", () => {
  const eins = legeAuf(zeilen([..."ABCDE"]), [{ id: "C", anker: { id: "B", davor: true } }]);
  assert.equal(ids(eins), "ACBDE");
  assert.equal(ids(legeAuf(eins, [{ id: "C", anker: { id: "B", davor: true } }])), "ACBDE");
  assert.equal(ids(legeAuf(eins, [{ id: "C", anker: { id: "Q", davor: true } }])), "ACBDE");
});

test("O2 bestimmeVorgaenger: Anfang, Mitte, Ende, fehlender Anker", () => {
  const z = zeilen([..."ABCD"]);
  assert.equal(bestimmeVorgaenger(z, { id: "C", anker: { id: "A", davor: true } }), null);
  assert.equal(bestimmeVorgaenger(z, { id: "D", anker: { id: "A", davor: false } }), "A");
  assert.equal(bestimmeVorgaenger(z, { id: "A", anker: { id: "D", davor: false } }), "D");
  assert.equal(bestimmeVorgaenger(z, { id: "A", anker: { id: "Q", davor: false } }), undefined);
});

// S1: Fremdzug während ein Zug wartet. Der erste Zug (Haken-Ersatz: Zug A hinter F) hält die Sendereihe.
for (const ziel of ["hinter D", "nach vorn"]) {
  test(`S1 Fremdzug (${ziel}) während ein Zug wartet: der Zug sendet den Vorgänger des Serverstands`, async () => {
    const { server, reihe } = baue("AXBYCD");
    server.haltePatch = true;
    reihe.ordne("D", "C", false);              // D hinter C (steht schon dort): ein Zug, der die Sendereihe hält (Antwort gehalten)
    await tick(); await tick();
    reihe.ordne("C", "B", true);               // C vor B wartet hinter dem ersten Zug
    if (ziel === "hinter D") {
      server.fremd("X", "D");                  // zweite Sitzung: X hinter D (Server hat X weg von B)
    } else {
      server.fremd("X", null);
    }

    await server.gibPatch();                   // erster Zug bestätigt, jetzt startet C
    await tick(); await tick();
    const zweiter = server.patches[1];
    assert.equal(zweiter.id, "C");
    assert.equal(zweiter.nach, "A", `C vor B heißt hinter dem Vorgänger von B im Serverstand, nicht hinter X; war ${zweiter.nach}`);
  });
}

// S2: ein bereits gespeicherter Zug (Antwort gehalten) verfälscht den nächsten nicht, auch wenn die Vorschau durch einen Fremdstand umspringt.
test("S2 gespeicherter Zug, Antwort gehalten, Fremdzug des Ankers: der nächste Zug sendet nach=A, Server A,E,C,D,B", async () => {
  const { server, reihe } = baue("ABCDE");
  server.haltePatch = true;
  reihe.ordne("C", "B", true);                 // C vor B: gespeichert (Server A,C,B,D,E), Antwort gehalten
  await tick(); await tick();
  server.fremd("B", "D");                      // zweite Sitzung: B hinter D → Server A,C,D,B,E
  reihe.beiFremdstand(zeilen(server.liste));   // die Meldung kommt an; der noch nicht bestätigte Zug wird auf den Fremdstand gelegt: Vorschau A,D,C,B,E
  reihe.ordne("E", "C", true);                 // E vor C
  await server.gibPatch();
  await tick(); await tick();
  await server.gibPatch();
  assert.equal(server.patches[1].nach, "A", `E vor C: Vorgänger von C im Serverstand A,C,D,B,E ist A (die Vorschau hätte D geliefert); war ${server.patches[1].nach}`);
  assert.equal(server.liste.join(""), "AECDB");
});

// S3: Fremdzug, den noch keine Meldung angekündigt hat (Fenster zwischen Lesen und Senden bleibt klein, aber der Kopf liest frisch).
test("S3 Fremdzug ohne Meldung: der Kopf der Sendereihe liest einen frischen Stand", async () => {
  const { server, reihe } = baue("ABCDE");
  server.haltePatch = true;
  reihe.ordne("E", "A", false);                // hält
  await tick(); await tick();
  reihe.ordne("D", "B", true);                 // wartet; keine beiFremdstand-Meldung folgt
  server.fremd("B", "C");                      // Server: A,E,C,B,D
  await server.gibPatch();
  await tick(); await tick();
  assert.equal(server.patches[1].nach, "C", `D vor B: Vorgänger von B im Serverstand A,E,C,B,D ist C; war ${server.patches[1].nach}`);
});

// S4: Vorschau erscheint sofort und bleibt nach einem Fremdstand mit den wartenden Zügen erhalten.
test("S4 Vorschau sofort; Fremdstand legt die wartenden Züge neu auf (kein Zurückspringen)", async () => {
  const { server, reihe, anzeige } = baue("ABCDE");
  server.haltePatch = true;
  reihe.ordne("D", "A", false);                // ADBCE bleibt wartend im Flug
  await tick(); await tick();
  reihe.ordne("C", "B", true);                 // Vorschau: A D C B E
  assert.equal(anzeige(), "ADCBE");
  reihe.beiFremdstand(zeilen([..."ABCDEF"]));   // Fremdanlage F, Server weiß noch nichts von unseren Zügen
  assert.equal(anzeige(), "ADCBEF", "wartende Züge werden auf den Fremdstand gelegt");
});

// S5: Geste.
for (const ende of ["Ablegen", "Abbrechen"]) {
  test(`S5 Gestenschutz (${ende}): während der Geste keine Zeichnung, danach der Serverstand`, async () => {
    const { server, reihe, bild } = baue("ABCDE");
    reihe.geste.beginne();
    bild.gezeichnet.length = 0;
    reihe.beiFremdstand(zeilen([..."ADCBE"]));
    await tick();
    assert.deepEqual(bild.gezeichnet, [], "während der Geste darf nichts gezeichnet werden");
    reihe.geste.ende();
    assert.deepEqual(bild.gezeichnet, ["ADCBE"], "nach dem Ende gilt der Serverstand");
  });
}

// S6: Reihenfolge und Fehlerpfad.
test("S6 strikt nacheinander: nie zwei Schreibungen gleichzeitig, Bedienreihenfolge bleibt", async () => {
  const { server, reihe } = baue("ABCDE");
  server.haltePatch = true;
  reihe.ordne("E", "A", true);
  reihe.ordne("D", "A", true);
  reihe.ordne("C", "A", true);
  await tick(); await tick();
  assert.equal(server.patches.length, 1, "nur der erste Zug ist unterwegs");
  await server.gibPatch(); await tick(); await tick();
  assert.deepEqual(server.patches.map(p => p.id), ["E", "D"]);
  await server.gibPatch(); await tick(); await tick();
  await server.gibPatch(); await tick(); await tick();
  assert.deepEqual(server.patches.map(p => p.id), ["E", "D", "C"]);
});

test("S7 Fehler 500: Reihe hält an, 'Erneut versuchen' sendet den Zug genau einmal wieder", async () => {
  const { server, reihe } = baue("ABCDE");
  server.patchStatus = [500];
  reihe.ordne("C", "B", true);
  reihe.ordne("E", "A", true);
  await tick(); await tick(); await tick();
  assert.equal(server.patches.length, 1);
  assert.equal(reihe.zustand().angehalten, true);
  assert.equal(reihe.zustand().reihe, 2, "der Zug und der nachfolgende bleiben in der Reihe");
  await reihe.versucheErneut();
  await tick(); await tick(); await tick();
  assert.deepEqual(server.patches.map(p => p.id), ["C", "C", "E"]);
  assert.equal(server.liste.join(""), "EACBD");
});

test("S8 Anker verschwunden: kein Schreiben, die Absicht entfällt", async () => {
  const { server, reihe } = baue("ABCDE");
  server.haltePatch = true;
  reihe.ordne("D", "A", false);
  await tick(); await tick();
  reihe.ordne("C", "B", true);
  server.liste = server.liste.filter(x => x !== "B");   // zweite Sitzung entfernt B
  await server.gibPatch(); await tick(); await tick(); await tick();
  assert.equal(server.patches.length, 1, "kein Schreiben ohne Anker");
  assert.equal(reihe.zustand().reihe, 0);
});

test("S9 abgewiesener Zug (409) verlässt die Reihe, der Rest läuft", async () => {
  const { server, reihe } = baue("ABCDE");
  server.patchStatus = [409];
  reihe.ordne("C", "B", true);
  reihe.ordne("E", "A", true);
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(server.patches.map(p => p.id), ["C", "E"]);
  assert.equal(reihe.zustand().reihe, 0);
});

// S10: Abgleich nach Bestätigung.
test("S10 Reihenende: genau ein Abgleich, der Serverstand ersetzt die Vorschau", async () => {
  const { server, reihe, anzeige } = baue("ABCDE");
  reihe.ordne("C", "B", true);
  await tick(); await tick(); await tick(); await tick();
  const getsNachZug = server.gets;
  assert.equal(anzeige(), "ACBDE");
  assert.ok(getsNachZug >= 2, "Kopf-Lesung und Abgleich");
  const bevor = server.gets;
  await tick();
  assert.equal(server.gets, bevor, "danach keine weiteren Lesungen");
});

test("S11 Überholt-Wache: ein Fremdstand, der während des Abgleichs ankommt, wird nicht von der älteren Antwort überschrieben", async () => {
  const { server, reihe, bild } = baue("ABCDE");
  reihe.ordne("C", "B", true);
  server.halteGet = true;                      // Kopf-Lesung lief schon; gehalten wird ab jetzt nur der Abgleich
  for (let i = 0; i < 6; i++) { await tick(); }
  assert.equal(server.offeneGets.length, 1, "der Abgleich wartet");
  reihe.beiFremdstand(zeilen([..."ACBDEF"]));  // Strom: Fremdanlage F, schon sichtbar
  assert.equal(bild.gezeichnet.at(-1), "ACBDEF");
  await server.gibGet();                       // Antwort aus der Zeit vor F: A,C,B,D,E
  for (let i = 0; i < 4; i++) { await tick(); }
  assert.equal(bild.gezeichnet.at(-1), "ACBDEF", "Fremdanlage bleibt sichtbar");
});
