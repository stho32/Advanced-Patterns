// Proben für ehrlich.mjs — deterministisch (gestellte Uhr, Haken zwischen Prüfen und Handeln, Tore statt Wartezeiten).
// Echte Ports nur 20000–29999, 127.0.0.1; nie 46767/46780 (sie kommen nur als Kandidaten vor und müssen übersprungen werden).
import test from "node:test";
import assert from "node:assert/strict";
import {
  Server, loescheSitzung, endzustandErreicht,
  Portpool, Testport, kurzlebigerBereich,
  Datenbank, erzeugeZaehler, zaehleFachlicheAbfragen,
  driftZwischen, kommtKennungVor, kommtTextVor,
  spieleEin, erwarteteAnzahl, ladeFaelle, waehle, Uhr, warteBis, Nachleser, tempOrdner
} from "./ehrlich.mjs";
import fs from "node:fs";

const tick = () => new Promise((ok) => setImmediate(ok));

// ------------------------------------------------------------------------------------------------ E1 Endzustand
const serverMitSitzung = () => { const s = new Server(); s.sitzungen.add("sitzung-a"); return s; };

test("E1a A räumt allein auf: Endzustand erreicht", () => {
  const s = serverMitSitzung();
  loescheSitzung(s, "sitzung-a");
  assert.equal(endzustandErreicht(s, "sitzung-a"), true);
});

test("E1b B kommt A zwischen Prüfen und Löschen zuvor: kein Fehler, Endzustand erreicht", () => {
  const s = serverMitSitzung();
  loescheSitzung(s, "sitzung-a", () => s.sitzungen.delete("sitzung-a")); // Haken: der andere Lauf löscht genau jetzt
  assert.equal(endzustandErreicht(s, "sitzung-a"), true);
});

test("E1c jeder andere Fehler bleibt ein Fehler", () => {
  const s = serverMitSitzung();
  s.naechsterFehler = Object.assign(new Error("Zugriff verweigert"), { number: 229 });
  assert.throws(() => loescheSitzung(s, "sitzung-a"), /Zugriff verweigert/);
});

test("E1d Positivkontrolle: ohne jeden Aufräumer ist die Endkontrolle rot", () => {
  const s = serverMitSitzung();
  assert.equal(endzustandErreicht(s, "sitzung-a"), false);
});

test("E1e Rot gezeigt: ein Test auf den Zwischenstand „Sitzung existiert noch“ wird vom erlaubten Aufräumen des anderen Laufs falsch rot", () => {
  const s = serverMitSitzung();
  s.sitzungen.delete("sitzung-a"); // der andere Lauf räumt legitim auf
  const naivErwartetNochDa = s.existiert("sitzung-a");
  assert.equal(naivErwartetNochDa, false); // die naive Erwartung wäre „true“ und der Test rot, obwohl alles richtig ist
});

// ------------------------------------------------------------------------------------------------ E2 Ports
test("E2a verbotene Kandidaten werden übersprungen, auch an erster Stelle; es wird nie ein Dienstport gebunden", async () => {
  const pool = new Portpool({ ordner: tempOrdner("a") });
  const p = pool.zufallsreihenfolge()[0];
  const r = await pool.reserviere([46767, 46780, p]);
  assert.equal(r.nummer, p);
  r.freigeben();
});

test("E2b die Vergabe liegt im reservierten Bereich und außerhalb des kurzlebigen Bereichs", async () => {
  const pool = new Portpool({ ordner: tempOrdner("b") });
  const r = await pool.reserviere();
  const k = kurzlebigerBereich();
  assert.ok(r.nummer >= 20000 && r.nummer <= 29999, `Port ${r.nummer}`);
  assert.ok(r.nummer < k.von || r.nummer > k.bis);
  r.freigeben();
});

test("E2c ein Testbereich, der den kurzlebigen Bereich schneidet, verhindert den Start", () => {
  assert.throws(() => new Portpool({ ordner: tempOrdner("c"), kurzlebig: { von: 20000, bis: 60999 } }), /überlappt/);
});

test("E2d die Reservierung hält bis Testende: Lauscher schließen und neu starten, ein zweiter Lauf bekommt den Port nicht", async () => {
  const ordner = tempOrdner("d");
  const meinPool = new Portpool({ ordner });
  const fremderPool = new Portpool({ ordner }); // zweiter Prozess/Assembly: gleicher Sperrordner
  const t = await Testport.binde(meinPool);
  await t.schliesseLauscher(); // der Port ist jetzt bindbar, aber nicht frei
  await assert.rejects(() => fremderPool.reserviere([t.nummer]), /Kein freier Testport/);
  await t.lausche(); // Neustart auf demselben Port gelingt
  await t.ende();
  const danach = await fremderPool.reserviere([t.nummer]); // erst nach dem Testende wieder vergebbar
  assert.equal(danach.nummer, t.nummer);
  danach.freigeben();
});

test("E2e die Sperre eines toten Laufs blockiert nicht", async () => {
  const ordner = tempOrdner("e");
  const pool = new Portpool({ ordner });
  const p = pool.zufallsreihenfolge()[0];
  fs.writeFileSync(`${ordner}/${p}.lock`, "99999999");
  const r = await pool.reserviere([p]);
  assert.equal(r.nummer, p);
  r.freigeben();
});

// ------------------------------------------------------------------------------------------------ E3 Messung
const FACHLICH_SQL = "SELECT Id FROM dbo.Aufgabe WHERE Id = 1 OPTION (RECOMPILE)";

test("E3a eine Abfrage ohne Plan-Cache-Eintrag wird gezählt", () => {
  const db = new Datenbank();
  const z = erzeugeZaehler(db);
  assert.equal(zaehleFachlicheAbfragen(z, db, () => db.ausfuehren(FACHLICH_SQL)), 1);
});

test("E3b ein abgewiesener Weg zählt null", () => {
  const db = new Datenbank();
  assert.equal(zaehleFachlicheAbfragen(erzeugeZaehler(db), db, () => {}), 0);
});

test("E3c ein Zähler, der immer 0 meldet, fliegt an der Positivkontrolle auf", () => {
  const db = new Datenbank();
  assert.throws(() => zaehleFachlicheAbfragen({ stand: () => 0 }, db, () => {}), /Der Zähler misst nicht/);
});

test("E3d Rot gezeigt: der Plan-Cache kennt die Abfrage nicht, das Ereignis schon", () => {
  const db = new Datenbank();
  db.ausfuehren(FACHLICH_SQL);
  assert.equal(db.planCache.size, 0);
  assert.equal(db.ereignisse.length, 1);
});

// ------------------------------------------------------------------------------------------------ E4 Laufzeitliste
const SERVER = new Set(["\u3164", "\u200B"]);
const Q = (code) => `export const fuellzeichen = ${code};`;

test("E4a gleiche Listen: kein Drift", async () => {
  assert.equal((await driftZwischen(Q('new Set(["\\u3164","\\u200B"])'), SERVER)).gleich, true);
});
test("E4b Schlusskomma ist kein Drift", async () => {
  assert.equal((await driftZwischen(Q('new Set(["\\u3164","\\u200B",])'), SERVER)).gleich, true);
});
test("E4c ein Zeichen im Literal fehlt: Drift", async () => {
  const d = await driftZwischen(Q('new Set(["\\u3164"])'), SERVER);
  assert.deepEqual(d.nurServer, ["\u200B"]);
});
test("E4d verkettetes .add im Client: Drift (der Quelltext des Literals zeigt es nicht)", async () => {
  const d = await driftZwischen(Q('new Set(["\\u3164"]).add("\\u200B")'), new Set(["\u3164"]));
  assert.deepEqual(d.nurClient, ["\u200B"]);
});
test("E4e auskommentiertes Literal bei leerer wirksamer Menge: Drift", async () => {
  const d = await driftZwischen('// export const fuellzeichen = new Set(["\\u3164","\\u200B"]);\nexport const fuellzeichen = new Set();', SERVER);
  assert.equal(d.gleich, false);
});
test("E4f ein vierstelliges Escape liest keine weiteren Hexzeichen mit", async () => {
  const d = await driftZwischen(Q('new Set(["\\u3164A"[0]])'), new Set(["\u3164"]));
  assert.equal(d.gleich, true);
});

// ------------------------------------------------------------------------------------------------ E5 Werte
const G2 = "6f1c0a52-3b7e-4c1d-9a2e-0000000000a2"; // endet auf „2“, ist aber nicht die Zahl 2
const ANTWORT = JSON.stringify({ aufgabe: G2, boards: [{ spalte: { id: 10 } }], mi: { kennung: G2 } });

test("E5a die Zahl 2 steckt nicht in einer GUID, die auf 2 endet", () => {
  assert.equal(kommtKennungVor(ANTWORT, 2), false);
});
test("E5b eine fremde Spalten-Kennung wird in der gesamten Antwort gefunden, nicht nur am erwarteten Pfad", () => {
  const leck = JSON.stringify({ boards: [{ spalte: { id: 10 } }], hinweis: { spalteId: 47291 } });
  assert.equal(kommtKennungVor(leck, 47291), true);
  assert.equal(kommtKennungVor(JSON.stringify({ boards: [{ spalte: { id: 10 } }] }), 47291), false);
});
test("E5c eine GUID mit Präfix im Feld wird gefunden", () => {
  assert.equal(kommtKennungVor(JSON.stringify({ board: `entfernt-${G2.toUpperCase()}` }), G2), true);
  assert.equal(kommtKennungVor(JSON.stringify({ board: G2 }), G2), true);
});
test("E5d JSON-maskierter Text wird als Wert erkannt", () => {
  assert.equal(kommtTextVor('{"name":"\\u0041bc"}', "Abc"), true);
  assert.equal(kommtTextVor('{"name":"xyz"}', "Abc"), false);
});

// ------------------------------------------------------------------------------------------------ E6 Zahlen
const m = (name, anwenden = () => {}) => ({ name, anwenden });
const inventar3 = () => [m("0001"), m("0002"), m("0003-register", (db) => { db.register = ["5", "gw"]; })];
const bestand = ["0001", "0002"];

test("E6a Erwartung folgt dem Inventar: drei Migrationen", () => {
  const db = {};
  const eingespielt = spieleEin([...bestand], inventar3(), db);
  assert.equal(eingespielt, erwarteteAnzahl(inventar3(), bestand));
  assert.deepEqual(db.register, ["5", "gw"]); // Inhalt, nicht nur Anzahl
});
test("E6b eine spätere No-op-Migration einer anderen Aufgabe macht den Test nicht rot", () => {
  const inv = [...inventar3(), m("0004-fremd")];
  const db = {};
  assert.equal(spieleEin([...bestand], inv, db), erwarteteAnzahl(inv, bestand));
  assert.equal(erwarteteAnzahl(inv, bestand), 2);
});

// ------------------------------------------------------------------------------------------------ E7 Vorgaben
test("E7a eine Erwartung ohne ausdrücklichen Wert wird beim Laden abgelehnt", () => {
  assert.throws(() => ladeFaelle([{ name: "Strom" }]), /ausgang/);
  assert.equal(ladeFaelle([{ name: "Strom", ausgang: 10 }])[0].ausgang, 10);
});
test("E7b Kappung meldet 10, direkt zugeordnete Klassen bleiben gewählt", () => {
  const r = waehle([{ name: "Direkt", kosten: 2000 }, { name: "Andere", kosten: 100 }], ["Direkt"], 1800);
  assert.equal(r.ausgang, 10);
  assert.ok(r.gewaehlt.includes("Direkt"));
  assert.deepEqual(r.zurueck, ["Andere"]);
});

// ------------------------------------------------------------------------------------------------ E8 Zeit
test("E8a warteBis kehrt zurück, sobald die Bedingung gilt — nicht früher, nicht erst an der Frist", async () => {
  const uhr = new Uhr(); let da = false;
  uhr.planeBei(14000, () => { da = true; });
  await warteBis(() => da, { uhr, frist: 20000 });
  assert.ok(uhr.t >= 14000 && uhr.t <= 14100, `t=${uhr.t}`);
});
test("E8b gilt die Bedingung nie, endet die Wartezeit an der Frist mit benanntem Fehler", async () => {
  const uhr = new Uhr();
  await assert.rejects(() => warteBis(() => false, { uhr, frist: 20000 }), /nach 20000 ms nicht erfüllt/);
  assert.ok(uhr.t >= 20000);
});

const tor = () => { let los; const p = new Promise((ok) => { los = ok; }); return { p, los }; };

async function gesteuerteUeberlappung(nachleser, tore, zaehler) {
  const lauf = nachleser.meldung();
  await tick();
  assert.equal(zaehler.n, 1);
  await nachleser.meldung(); await nachleser.meldung(); await nachleser.meldung(); // drei Folgemeldungen während der Lesung
  tore[0].los(6);
  await tick(); await tick();
  const lesungenNachFreigabe = zaehler.n;
  if (tore[1]) tore[1].los(9);
  await lauf;
  return lesungenNachFreigabe;
}
const mitToren = () => { const tore = [tor(), tor()]; const zaehler = { n: 0 }; return { tore, zaehler, lese: () => tore[zaehler.n++].p }; };

test("E8c gesteuerte Überlappung: erste Antwort halten, drei Folgemeldungen, freigeben: genau zwei Lesungen, letzter Stand 9", async () => {
  const { tore, zaehler, lese } = mitToren();
  const n = new Nachleser(lese);
  const nach = await gesteuerteUeberlappung(n, tore, zaehler);
  assert.equal(nach, 2);
  assert.equal(zaehler.n, 2);
  assert.equal(n.stand, 9);
});

test("E8d Rot gezeigt: ohne Vormerken bleibt der naive Test ohne Überlappung grün, die gesteuerte Probe wird rot", async () => {
  // naiv: nacheinander, nie überlappend — fängt den fehlenden Schutz nicht
  let lesungen = 0;
  const ohne = new Nachleser(async () => ++lesungen, { vormerken: false });
  await ohne.meldung(); await ohne.meldung();
  assert.equal(lesungen, 2); // grün, obwohl der Schutz fehlt
  // gesteuert: dieselbe Klasse ohne Schutz liest nur einmal
  const { tore, zaehler, lese } = mitToren();
  const ohneSchutz = new Nachleser(lese, { vormerken: false });
  const nach = await gesteuerteUeberlappung(ohneSchutz, tore, zaehler);
  assert.equal(nach, 1);
});
