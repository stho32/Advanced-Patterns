import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { baueDienst, baueBenutzer, Recht, naiv } from "./dienst.mjs";

const variante = process.env.MUSTER_VARIANTE ?? "referenz";
const schutz = variante === "naiv" ? naiv : variante.startsWith("mutant:") ? Object.fromEntries(variante.slice(7).split("+").map(n => [n, true])) : {};

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";
const M3 = "33333333-3333-4333-8333-333333333333";   // gibt es nicht
const E = n => `aaaaaaaa-0000-4000-8000-00000000000${n}`;   // E1..E4 in M1
const F1 = "bbbbbbbb-0000-4000-8000-000000000001";          // in M2
const [P1, P2, P3, P4] = [1, 2, 3, 4].map(n => `dddddddd-0000-4000-8000-00000000000${n}`);
const NIE = "cccccccc-0000-4000-8000-000000000009";

// Welt: vier Personen (Anmeldenamen stecken nicht in den Anzeigenamen), zwei Mappen. ina = Admin; mia schreibt in M1; jan liest in M1; ole schreibt in M2.
function baueWelt(haken = {}) {
  const d = baueDienst({ schutz, haken });
  const s = d.speicher;
  for (const [id, name, kuerzel, anmeldename, rolle] of [[P1, "Ina Meier", "im", "xq-ina", "admin"], [P2, "Mia Vogel", "mv", "xq-mia", "normal"],
    [P3, "Jan Berger", "jb", "xq-jan", "normal"], [P4, "Ole Sander", "os", "xq-ole", "normal"]]) {
    s.personen.set(id, { id, name, kuerzel, anmeldename, rolle, zustand: "aktiv" });
  }
  for (const [t, p] of [["ina", P1], ["mia", P2], ["jan", P3], ["ole", P4]]) { s.sitzungen.set(`sess-${t}`, p); s.keys.set(`key-${t}-geheim`, p); }
  const mappe = (id, mitglieder) => s.mappen.set(id, { id, mitglieder: new Map(mitglieder), eintraege: new Map(), verlauf: [] });
  mappe(M1, [[P2, "schreiben"], [P3, "lesen"]]); mappe(M2, [[P4, "schreiben"]]);
  for (const [m, id, text] of [[M1, E(1), "eins"], [M1, E(2), "zwei"], [M1, E(3), "drei"], [M1, E(4), "vier"], [M2, F1, "fremd"]]) { s.mappen.get(m).eintraege.set(id, { id, text, version: 1 }); s.live.set(id, m); }
  return d;
}
async function freierPort(d) {
  for (let i = 0; i < 50; i += 1) {
    const port = 20000 + Math.floor(Math.random() * 10000);
    try { await new Promise((ok, fehler) => { d.server.once("error", fehler); d.starte(port).then(ok); }); d.server.removeAllListeners("error"); return port; } catch { /* belegt */ }
  }
  throw new Error("kein freier Port");
}
async function mitWelt(haken, lauf) {
  const d = baueWelt(haken); const port = await freierPort(d);
  try { await lauf(d, anfrage(port)); } finally { await d.halte(); }
}
// Ein Aufruf: gibt Status, Rohkörper und die Zähler-Differenz zurück; der Test zählt, was die Anwendung gelesen hat.
function anfrage(port) {
  const rufe = (methode, pfad, { kopf = {}, koerper, json, chunked = false } = {}) => new Promise(ok => {
    const nutzlast = json !== undefined ? Buffer.from(JSON.stringify(json)) : koerper;
    const kopfzeilen = { ...kopf }; if (json !== undefined) kopfzeilen["content-type"] = "application/json";
    if (nutzlast && !chunked) kopfzeilen["content-length"] = nutzlast.length;
    const req = http.request({ host: "127.0.0.1", port, method: methode, path: pfad, headers: kopfzeilen, agent: false }, res => {
      const teile = []; res.on("data", t => teile.push(t)); res.on("end", () => ok({ status: res.statusCode, text: Buffer.concat(teile).toString() }));
    });
    req.on("error", () => ok({ status: 0, text: "" }));
    if (nutzlast) req.write(nutzlast); req.end();
  });
  return rufe;
}
const sitzungVon = t => ({ cookie: `sitzung=sess-${t}` });
const keyVon = t => ({ authorization: `Bearer key-${t}-geheim` });
const nullung = d => { d.speicher.zaehler.fachlich = 0; d.speicher.zaehler.koerperBytes = 0; };
const mappeDelete = (m, e, q = "") => `/mappen/${m}/eintraege/${e}${q}`;
const entfernen = m => `/mappen/${m}/eintraege/entfernen`;
const eintraege = (d, m = M1) => [...d.speicher.mappen.get(m).eintraege.keys()];

// ---------- K: Kontrollpaar (ohne sie beweist kein Rot etwas) ----------
test("K0 gültige Aufrufe gelingen und lesen: DELETE, Menge, Anlage, Personenliste mit Key", () => mitWelt({}, async (d, a) => {
  { const r = await a("DELETE", mappeDelete(M1, E(1), "?version=1"), { kopf: sitzungVon("mia") }); assert.equal(r.status, 200, r.text); }
  assert.equal((await a("POST", entfernen(M1), { kopf: sitzungVon("mia"), json: { ids: [E(2), E(3)], versionen: [1, 1] } })).status, 200);
  assert.equal((await a("POST", `/mappen/${M1}/eintraege`, { kopf: sitzungVon("mia"), json: { text: "neu" } })).status, 201);
  assert.equal((await a("GET", "/personen", { kopf: keyVon("mia") })).status, 200);
  assert.ok(d.speicher.zaehler.fachlich > 0, "Positivkontrolle: gültige Aufrufe lesen die Daten");
  assert.deepEqual(eintraege(d).length, 2);   // E4 und die Neuanlage
}));

// ---------- A: Abweisen vor jedem Lesen ----------
const WEGE = [["DELETE", mappeDelete(M1, E(1))], ["POST", entfernen(M1)], ["POST", `/mappen/${M1}/eintraege`]];
async function ohneLesen(d, antwort, status, grund, koerperErlaubt = false) {
  assert.equal(antwort.status, status, antwort.text);
  if (grund) assert.equal(JSON.parse(antwort.text).fehler, grund);
  assert.equal(d.speicher.zaehler.fachlich, 0, "keine fachliche Abfrage");
  if (!koerperErlaubt) assert.equal(d.speicher.zaehler.koerperBytes, 0, "kein Körper-Byte gelesen");
}
test("A1 ohne, leerer, kaputter Ausweis: 401, nichts gelesen", () => mitWelt({}, async (d, a) => {
  for (const kopf of [{}, { cookie: "sitzung=" }, { cookie: "sitzung=erfunden" }, { authorization: "Bearer " }, { authorization: "Bearer erfunden" }, { authorization: "Basic abc" }]) {
    for (const [m, p] of WEGE) { nullung(d); await ohneLesen(d, await a(m, p, { kopf, json: { ids: [E(1)], text: "x" } }), 401, "anmeldung.erforderlich"); }
  }
}));
test("A2 Key an den Schreibwegen: 403 vor jedem Lesen, auch der Key des Admin", () => mitWelt({}, async (d, a) => {
  for (const t of ["mia", "ina"]) for (const [m, p] of WEGE) { nullung(d); await ohneLesen(d, await a(m, p, { kopf: keyVon(t), json: { ids: [E(1)], text: "x" } }), 403, "anmeldung.sitzung-erforderlich"); }
}));
test("A3 Formfehler in Pfad, Adresse und Körper: 400 vor jedem Lesen", () => mitWelt({}, async (d, a) => {
  const kopf = sitzungVon("mia");
  const faelle = [["DELETE", "/mappen/xyz/eintraege/" + E(1), {}, "mappe.ungueltig"], ["DELETE", mappeDelete(M1, "xyz"), {}, "eintrag.kennung-ungueltig"],
    ...["", "0", "01", "1e0", "abc", "-1", "+1", "1 ", "2147483648", "1&version=2"].map(v => ["DELETE", mappeDelete(M1, E(1), `?version=${encodeURIComponent(v)}`), {}, "version.ungueltig"]),
    ["POST", entfernen(M1), { koerper: Buffer.from("{kaputt"), kopf: { "content-type": "application/json" } }, "anfrage.ungueltig"],
    ["POST", entfernen(M1), { json: { ids: [E(1), E(1).toUpperCase()] } }, "anfrage.ungueltig"],
    ["POST", entfernen(M1), { json: { ids: Array.from({ length: 101 }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`) } }, "anfrage.ungueltig"],
    ["POST", entfernen(M1), { json: { ids: [E(1)], mappe: M2 } }, "anfrage.ungueltig"],
    ["POST", entfernen(M1), { json: { ids: [E(1)], versionen: [0] } }, "version.ungueltig"],
    ["POST", `/mappen/${M1}/eintraege`, { json: { text: "   " } }, "eintrag.ungueltig"]];
  for (const [m, p, opt, grund] of faelle) { nullung(d); await ohneLesen(d, await a(m, p, { ...opt, kopf: { ...kopf, ...(opt.kopf ?? {}) } }), 400, grund, m === "POST"); }
}));
test("A4 falscher Inhaltstyp 415 und zu große Länge 413: kein Körper-Byte, keine Abfrage", () => mitWelt({}, async (d, a) => {
  const kopf = sitzungVon("mia");
  nullung(d); await ohneLesen(d, await a("POST", entfernen(M1), { kopf: { ...kopf, "content-type": "text/plain" }, koerper: Buffer.from("{}") }), 415, "anfrage.kein-json");
  nullung(d); await ohneLesen(d, await a("POST", entfernen(M1), { kopf: { ...kopf, "content-type": "application/json" }, koerper: Buffer.alloc(16 * 1024 + 1, 0x20) }), 413, "anfrage.zu-gross");
}));
test("A5 gestückelter Körper ohne Länge: 413, Körper nicht bis zum Ende gelesen, keine Abfrage", () => mitWelt({}, async (d, a) => {
  const antwort = await a("POST", entfernen(M1), { kopf: { ...sitzungVon("mia"), "content-type": "application/json", "transfer-encoding": "chunked" }, koerper: Buffer.alloc(1024 * 1024, 0x20), chunked: true });
  assert.equal(antwort.status, 413);
  assert.equal(d.speicher.zaehler.fachlich, 0);
  assert.ok(d.speicher.zaehler.koerperBytes < 200_000, `gelesen: ${d.speicher.zaehler.koerperBytes}`);
}));
test("A6 DELETE mit angekündigtem 1-MB-Körper: Antwort ohne ein gelesenes Byte (Positivkontrolle: der Weg liest Daten)", () => mitWelt({}, async (d, a) => {
  const antwort = await a("DELETE", mappeDelete(M1, NIE), { kopf: { ...sitzungVon("mia"), "content-type": "application/json" }, koerper: Buffer.alloc(1024 * 1024, 0x20) });
  assert.equal(antwort.status, 404);
  assert.equal(d.speicher.zaehler.koerperBytes, 0, "DELETE liest nie einen Körper");
  assert.ok(d.speicher.zaehler.fachlich > 0, "Positivkontrolle");
}));
test("A7 ungültiger Filter und ungültige Suche: 400 vor jedem Lesen; fehlender Filter heißt alle", () => mitWelt({}, async (d, a) => {
  for (const kopf of [sitzungVon("ina"), keyVon("ina"), keyVon("mia")]) {
    for (const f of ["", "ALLE", "alle%20", "0", "null", "x%00y", "alle&filter=aktiv", "%E2%80%AEalle"]) {
      nullung(d); await ohneLesen(d, await a("GET", `/personen?filter=${f}`, { kopf }), 400, "lesen.filter-ungueltig");
    }
    nullung(d); await ohneLesen(d, await a("GET", `/personen?q=${"a".repeat(65)}`, { kopf }), 400, "lesen.suche-ungueltig");
  }
  assert.equal((await a("GET", "/personen", { kopf: keyVon("mia") })).status, 200);
}));
test("A8 ungültiger Bearer mit gültigem Cookie: 401, kein Rückfall aufs Cookie", () => mitWelt({}, async (d, a) => {
  nullung(d); await ohneLesen(d, await a("DELETE", mappeDelete(M1, E(1)), { kopf: { ...sitzungVon("mia"), authorization: "Bearer erfunden" } }), 401);
  assert.deepEqual(eintraege(d).length, 4);
}));
test("A9 unbekannter Weg und falsche Methode: 404, nichts gelesen", () => mitWelt({}, async (d, a) => {
  for (const [m, p] of [["PUT", mappeDelete(M1, E(1))], ["GET", entfernen(M1)], ["PATCH", "/personen"], ["GET", "/mappen"]]) { nullung(d); await ohneLesen(d, await a(m, p, { kopf: sitzungVon("ina") }), 404, "weg.unbekannt"); }
}));
test("A10 Abweisungen ändern nichts und melden nichts", () => mitWelt({}, async (d, a) => {
  const vorher = JSON.stringify([...d.speicher.mappen.values()].map(m => [[...m.eintraege.values()], m.verlauf]));
  const fehlerhafte = [["DELETE", mappeDelete(M1, E(1)), keyVon("mia")], ["DELETE", mappeDelete(M1, E(1)), sitzungVon("jan")], ["DELETE", mappeDelete(M1, E(1)), sitzungVon("ole")],
    ["DELETE", mappeDelete(M1, E(1), "?version=9"), sitzungVon("mia")], ["DELETE", mappeDelete(M1, E(1), "?version=x"), sitzungVon("mia")], ["DELETE", mappeDelete(M1, F1), sitzungVon("mia")], ["DELETE", mappeDelete(M3, E(1)), sitzungVon("ina")]];
  for (const [m, p, kopf] of fehlerhafte) assert.ok((await a(m, p, { kopf })).status >= 400);
  assert.equal(JSON.stringify([...d.speicher.mappen.values()].map(m => [[...m.eintraege.values()], m.verlauf])), vorher);
  assert.deepEqual(d.meldungen, [], "keine Meldung für Abweisungen");
}));
test("A11 eine Route ohne Zugangsvorgabe verhindert den Start (kein offener Vorgabewert)", () => {
  const ohne = { methode: "GET", muster: /^\/neu$/, koerper: "keiner", lauf: async () => {} };
  assert.throws(() => baueDienst({ schutz, routenVorgaben: [ohne] }), /ohne Zugangsvorgabe/);
  assert.throws(() => baueDienst({ schutz, routenVorgaben: [{ ...ohne, zugang: [] }] }), /ohne Zugangsvorgabe/);
  assert.throws(() => baueDienst({ schutz, routenVorgaben: [{ ...ohne, zugang: ["alle"] }] }), /ohne Zugangsvorgabe/);
});

// ---------- B: Recht je Zugang, zwei Antworttypen ----------
test("B1 Recht = Rolle UND Zugang: Matrix", () => {
  const b = (rolle, zugang) => baueBenutzer({ id: "x", rolle, zugang }, schutz);
  assert.deepEqual([["admin", "sitzung"], ["admin", "key"], ["normal", "sitzung"], ["normal", "key"]].map(([r, z]) => Recht.darfVerwaltungSehen(b(r, z), schutz)), [true, false, false, false]);
});
test("B2 fehlender oder unbekannter Zugang ist ein Fehler, kein Sitzungsbenutzer (fail-closed)", () => {
  assert.throws(() => baueBenutzer({ id: "x", rolle: "admin" }, schutz), /Zugang/);
  assert.throws(() => baueBenutzer({ id: "x", rolle: "admin", zugang: "token" }, schutz), /Zugang/);
});
test("B3 Anmeldename: nur Admin mit Sitzung; für alle anderen fehlt das Feld (nicht null)", () => mitWelt({}, async (d, a) => {
  const schluessel = async kopf => JSON.parse((await a("GET", "/personen", { kopf })).text).items.map(i => Object.keys(i).sort().join(","));
  assert.ok((await schluessel(sitzungVon("ina"))).every(s => s === "anmeldename,kuerzel,name,zustand"));
  for (const kopf of [keyVon("ina"), sitzungVon("mia"), keyVon("mia")]) assert.ok((await schluessel(kopf)).every(s => s === "kuerzel,name,zustand"), JSON.stringify(kopf));
}));
test("B4 Suche nach Anmeldename ist kein Orakel: 0 Treffer, byte-gleich zu einer Suche ohne Treffer, für jeden Zugang", () => mitWelt({}, async (d, a) => {
  for (const kopf of [sitzungVon("ina"), keyVon("ina"), sitzungVon("mia"), keyVon("mia")]) {
    const ziel = await a("GET", "/personen?q=xq-jan", { kopf }); const leer = await a("GET", "/personen?q=zzzzz", { kopf });
    assert.deepEqual([ziel.status, ziel.text], [leer.status, leer.text], JSON.stringify(kopf));
    assert.equal(JSON.parse(ziel.text).items.length, 0);
  }
  assert.equal(JSON.parse((await a("GET", "/personen?q=Berger", { kopf: keyVon("mia") })).text).items.length, 1, "Positivkontrolle: Suche nach Name trifft");
}));
test("B5 Recht gilt bei jedem Aufruf neu: gesenkt → 403, entzogen → 404, Zustand unverändert", () => mitWelt({}, async (d, a) => {
  const mia = [...d.speicher.personen.values()].find(p => p.kuerzel === "mv").id;
  d.speicher.mappen.get(M1).mitglieder.set(mia, "lesen");
  const r1 = await a("DELETE", mappeDelete(M1, E(1)), { kopf: sitzungVon("mia") });
  assert.deepEqual([r1.status, JSON.parse(r1.text).fehler], [403, "recht.fehlt"]);
  d.speicher.mappen.get(M1).mitglieder.delete(mia);
  const r2 = await a("DELETE", mappeDelete(M1, E(1)), { kopf: sitzungVon("mia") });
  assert.deepEqual([r2.status, JSON.parse(r2.text).fehler], [404, "mappe.nicht-gefunden"]);
  assert.equal(eintraege(d).length, 4);
}));

// ---------- C: Reihenfolge Sicht → Recht → Kennung → Stand, byte-gleiche 404 ----------
test("C1 unbekannte Mappe und unsichtbare Mappe antworten byte-gleich (404), an jedem Weg", () => mitWelt({}, async (d, a) => {
  const weg = (m, p, opt) => a(m, p, { kopf: sitzungVon("ole"), ...opt });
  for (const [m, p, opt] of [["DELETE", id => mappeDelete(id, E(1))], ["POST", id => entfernen(id), { json: { ids: [E(1)] } }], ["POST", id => `/mappen/${id}/eintraege`, { json: { text: "x" } }]].map(([m, f, o]) => [m, f, o])) {
    const unsichtbar = await weg(m, p(M1), opt); const unbekannt = await weg(m, p(M3), opt);
    assert.deepEqual([unsichtbar.status, unsichtbar.text], [unbekannt.status, unbekannt.text], m);
    assert.equal(unsichtbar.status, 404);
  }
}));
test("C2 Recht vor Kennung: Leser mit fremder, eigener oder unbekannter Kennung bekommt immer 403 recht.fehlt", () => mitWelt({}, async (d, a) => {
  for (const e of [E(1), F1, NIE]) { const r = await a("DELETE", mappeDelete(M1, e), { kopf: sitzungVon("jan") }); assert.deepEqual([r.status, JSON.parse(r.text).fehler], [403, "recht.fehlt"], e); }
  assert.deepEqual(d.meldungen, []);
}));
test("C3 fremde und unbekannte Kennung antworten byte-gleich (404), an DELETE und Menge", () => mitWelt({}, async (d, a) => {
  const kopf = sitzungVon("mia");
  const fremd = await a("DELETE", mappeDelete(M1, F1), { kopf }); const unbekannt = await a("DELETE", mappeDelete(M1, NIE), { kopf });
  assert.deepEqual([fremd.status, fremd.text], [unbekannt.status, unbekannt.text]); assert.equal(fremd.status, 404);
  const mf = await a("POST", entfernen(M1), { kopf, json: { ids: [E(1), F1] } }); const mu = await a("POST", entfernen(M1), { kopf, json: { ids: [E(1), NIE] } });
  assert.deepEqual([mf.status, mf.text], [mu.status, mu.text]); assert.equal(mf.status, 404);
  assert.equal(eintraege(d).length, 4, "alles oder nichts");
}));
test("C4 404 vor 409: fremde Kennung und falscher Stand zugleich → 404; nur falscher Stand → 409 ohne Teilwirkung", () => mitWelt({}, async (d, a) => {
  const kopf = sitzungVon("mia");
  const beides = await a("POST", entfernen(M1), { kopf, json: { ids: [E(1), F1], versionen: [99, 1] } });
  assert.deepEqual([beides.status, JSON.parse(beides.text).fehler], [404, "eintrag.nicht-gefunden"]);
  const nurStand = await a("POST", entfernen(M1), { kopf, json: { ids: [E(1), E(2)], versionen: [1, 99] } });
  assert.deepEqual([nurStand.status, JSON.parse(nurStand.text).fehler], [409, "eintrag.veraltet"]);
  assert.equal(eintraege(d).length, 4, "E1 blieb, obwohl sein Stand stimmte");
}));
test("C5 Anlage-Sperre liest nur den eigenen Verlauf: fremd entfernte Kennung → 201, eigene entfernte → 409, lebende fremde → 409 (gleiche Antwort)", () => mitWelt({}, async (d, a) => {
  const mia = sitzungVon("mia"); const ole = sitzungVon("ole");
  assert.equal((await a("DELETE", mappeDelete(M1, E(1)), { kopf: mia })).status, 200);
  assert.equal((await a("DELETE", mappeDelete(M2, F1), { kopf: ole })).status, 200);
  const eigen = await a("POST", `/mappen/${M1}/eintraege`, { kopf: mia, json: { id: E(1), text: "zurück" } });
  const fremdEntfernt = await a("POST", `/mappen/${M1}/eintraege`, { kopf: mia, json: { id: F1, text: "x" } });
  const nieBenutzt = await a("POST", `/mappen/${M1}/eintraege`, { kopf: mia, json: { id: NIE, text: "x" } });
  const lebendFremd = await a("POST", `/mappen/${M1}/eintraege`, { kopf: mia, json: { id: E(2).replace("aaaaaaaa", "AAAAAAAA"), text: "anders" } });
  assert.deepEqual([eigen.status, lebendFremd.status], [409, 409]);
  assert.equal(eigen.text, lebendFremd.text, "byte-gleich");
  assert.deepEqual([fremdEntfernt.status, nieBenutzt.status], [201, 201], "der fremde Verlauf ist unsichtbar");
}));

// ---------- D: Prüfung unter der Sperre ----------
test("D1 Recht und Sicht werden nach der Sperre geprüft: wer wartet, während sein Recht entfällt, wird abgewiesen", () => mitWelt({
  nachDemSperren: async ({ benutzer }) => { if (benutzer.kuerzel === "im" && globalThis.__gate) { globalThis.__betreten(); await globalThis.__gate; } }
}, async (d, a) => {
  let frei; globalThis.__gate = new Promise(r => { frei = r; }); let betreten; const hatBetreten = new Promise(r => { betreten = r; }); globalThis.__betreten = betreten;
  const ina = a("DELETE", mappeDelete(M1, E(1)), { kopf: sitzungVon("ina") });
  await hatBetreten;
  const mia = a("DELETE", mappeDelete(M1, E(2)), { kopf: sitzungVon("mia") });
  for (let i = 0; i < 500 && d.wartende(M1) < 1; i += 1) await new Promise(r => setImmediate(r));
  assert.equal(d.wartende(M1), 1, "mia wartet auf die Sperre");
  d.speicher.mappen.get(M1).mitglieder.delete([...d.speicher.personen.values()].find(p => p.kuerzel === "mv").id);
  frei(); globalThis.__gate = null;
  const [rIna, rMia] = [await ina, await mia];
  assert.deepEqual([rIna.status, rMia.status], [200, 404]);
  assert.ok(eintraege(d).includes(E(2)), "die zweite Entfernung hat nichts geändert");
}));

// ---------- E: Protokoll ohne Inhalt ----------
test("E1 Protokoll nennt Kennungen und Zahlen, nie Text, Anmeldename, Schlüssel, Cookie, Suchtext", () => mitWelt({}, async (d, a) => {
  await a("POST", `/mappen/${M1}/eintraege`, { kopf: sitzungVon("mia"), json: { text: "GEHEIMTEXT-ÄÖÜ-42" } });
  await a("GET", "/personen?q=xq-ina", { kopf: keyVon("ina") }); await a("GET", "/personen?q=xq-ina", { kopf: sitzungVon("ina") });
  await a("DELETE", mappeDelete(M1, E(1)), { kopf: keyVon("mia") });   // abgewiesen
  await a("POST", entfernen(M1), { kopf: sitzungVon("mia"), json: { ids: [E(1)] } });
  const zeilen = JSON.stringify(d.protokoll);
  for (const geheim of ["GEHEIMTEXT", "xq-ina", "xq-mia", "key-ina-geheim", "key-mia-geheim", "sess-ina", "sess-mia", "Ina Meier", "eins"]) assert.ok(!zeilen.includes(geheim), `Protokoll enthält ${geheim}`);
  const namen = new Set(d.protokoll.flatMap(z => Object.keys(z)));
  for (const n of namen) assert.ok(["ereignis", "mappeId", "eintragId", "benutzerId", "anzahl", "grund", "zugang", "status", "laenge", "treffer"].includes(n), `Feld ${n}`);
  assert.ok(d.protokoll.some(z => z.ereignis === "eintrag.angelegt" && /^[0-9a-f-]{36}$/.test(z.eintragId)), "Positivkontrolle");
  assert.ok(d.protokoll.some(z => z.ereignis === "anfrage.abgewiesen"), "Abweisungen stehen im Protokoll (mit Grund, ohne Inhalt)");
}));
