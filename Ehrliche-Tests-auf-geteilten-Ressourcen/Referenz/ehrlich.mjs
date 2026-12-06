// Referenz: Testhilfen, die auf geteilten Ressourcen nicht lügen (Node 20, keine Abhängigkeiten).
// Gegenstand der Probe sind die HILFEN selbst: Je Schutz gibt es einen Schalter; MUT=<name>[,<name>] schaltet ihn aus (Mutant),
// MUT=alle schaltet alle aus (naive Lösung). Die Tests in ehrlich.test.mjs müssen jeden Mutanten fangen.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const MUT = new Set((process.env.MUT ?? "").split(",").filter(Boolean));
const aus = (name) => MUT.has("alle") || MUT.has(name);

// ---------------------------------------------------------------------------------------------------------------------
// E1  Endzustand prüfen, Aufräumen idempotent (Zwischenstand ist nicht Eigentum des Tests)
// ---------------------------------------------------------------------------------------------------------------------
export const SITZUNG_EXISTIERT_NICHT = 15151;

export class Server {
  sitzungen = new Set();
  naechsterFehler = null; // erzwingt einen anderen Fehler beim nächsten drop
  existiert(name) { return this.sitzungen.has(name); }
  drop(name) {
    if (this.naechsterFehler) { const f = this.naechsterFehler; this.naechsterFehler = null; throw f; }
    if (!this.sitzungen.has(name)) { const f = new Error("Sitzung existiert nicht"); f.number = SITZUNG_EXISTIERT_NICHT; throw f; }
    this.sitzungen.delete(name);
  }
}

// IF EXISTS ... DROP: Zwischen Prüfen und Handeln kann ein anderer Lauf dieselbe Sitzung löschen (der Haken stellt das deterministisch nach).
export function loescheSitzung(server, name, zwischenPruefenUndHandeln = () => {}) {
  if (!server.existiert(name)) return;
  zwischenPruefenUndHandeln();
  try {
    server.drop(name);
  } catch (fehler) {
    const schonWeg = fehler.number === SITZUNG_EXISTIERT_NICHT && !aus("nichtIdempotent");
    const alleSchlucken = MUT.has("alleFehlerSchlucken");
    if (schonWeg || alleSchlucken) return; // Ziel erreicht; jeder andere Fehler bleibt ein Fehler
    throw fehler;
  }
}

// Endkontrolle: nur der Endzustand. Die Probe muss ohne jeden Aufräumer rot werden (sonst ist sie leer).
export function endzustandErreicht(server, name) {
  if (MUT.has("endkontrolleLeer")) return true;
  return !server.existiert(name);
}

// ---------------------------------------------------------------------------------------------------------------------
// E2  Reservierter Bereich, Sperre bis Testende, nie bind(0)
// ---------------------------------------------------------------------------------------------------------------------
const lebt = (pid) => { if (MUT.has("totSperreBlockiert")) return true; try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function kurzlebigerBereich() {
  const text = fs.readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8").trim().split(/\s+/).map(Number);
  return { von: text[0], bis: text[1] };
}

function bindbar(port) {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(port, "127.0.0.1", () => s.close(() => ok(true)));
  });
}

export class Reservierung {
  constructor(pool, nummer, sperrdatei) { this.pool = pool; this.nummer = nummer; this.sperrdatei = sperrdatei; this.frei = false; }
  freigeben() {
    if (this.frei) return;
    this.frei = true;
    if (this.sperrdatei) fs.rmSync(this.sperrdatei, { force: true });
  }
}

export class Portpool {
  constructor({ ordner, von = 20000, bis = 29999, verboten = [46767, 46780], kurzlebig = kurzlebigerBereich() }) {
    if (kurzlebig.von <= bis && kurzlebig.bis >= von && !MUT.has("bereichUeberlappungIgnorieren")) {
      throw new Error(`Testbereich ${von}-${bis} überlappt den kurzlebigen Bereich ${kurzlebig.von}-${kurzlebig.bis}`);
    }
    Object.assign(this, { ordner, von, bis, verboten });
    fs.mkdirSync(ordner, { recursive: true });
  }

  zufallsreihenfolge() {
    const alle = Array.from({ length: this.bis - this.von + 1 }, (_, i) => this.von + i);
    for (let i = alle.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [alle[i], alle[j]] = [alle[j], alle[i]]; }
    return alle;
  }

  sperre(port) {
    if (aus("keineSperre")) return { sperrdatei: null };
    const datei = path.join(this.ordner, `${port}.lock`);
    for (let versuch = 0; versuch < 2; versuch++) {
      try { fs.writeFileSync(datei, String(process.pid), { flag: "wx" }); return { sperrdatei: datei }; }
      catch (e) {
        if (e.code !== "EEXIST") throw e;
        const halter = Number(fs.readFileSync(datei, "utf8"));
        if (lebt(halter)) return null;
        fs.rmSync(datei, { force: true }); // Sperre eines toten Laufs
      }
    }
    return null;
  }

  async reserviere(kandidaten = this.zufallsreihenfolge()) {
    if (MUT.has("bind0") || MUT.has("alle")) { // naiv: das Betriebssystem wählen lassen
      const nummer = await new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
      return new Reservierung(this, nummer, null);
    }
    for (const port of kandidaten) {
      if (this.verboten.includes(port) && !MUT.has("verbotenErlaubt")) continue;
      if (port < this.von || port > this.bis) throw new RangeError(`Port ${port} liegt außerhalb ${this.von}-${this.bis}`);
      const s = this.sperre(port);
      if (!s) continue;
      if (!(await bindbar(port))) { new Reservierung(this, port, s.sperrdatei).freigeben(); continue; }
      return new Reservierung(this, port, s.sperrdatei);
    }
    throw new Error(`Kein freier Testport in ${this.von}-${this.bis}`);
  }
}

// Ein Test, der auf seinem Port lauscht, schließt und neu startet: Die Reservierung gehört dem TEST, nicht dem Lauscher.
export class Testport {
  static async binde(pool, kandidaten) {
    const t = new Testport(await pool.reserviere(kandidaten));
    await t.lausche();
    return t;
  }
  constructor(reservierung) { this.reservierung = reservierung; this.nummer = reservierung.nummer; this.server = null; }
  lausche() {
    return new Promise((ok, fehl) => {
      this.server = net.createServer();
      this.server.once("error", fehl);
      this.server.listen(this.nummer, "127.0.0.1", ok);
    });
  }
  async schliesseLauscher() {
    await new Promise((ok) => this.server.close(ok));
    this.server = null;
    if (MUT.has("freigabeVorNeustart")) this.reservierung.freigeben(); // Fehler: Reservierung endet mit dem Lauscher
  }
  async ende() {
    if (this.server) await new Promise((ok) => this.server.close(ok));
    this.reservierung.freigeben();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// E3  Messen, was der Server tut (Ereignis), nicht, was ein Cache erinnert; Positivkontrolle
// ---------------------------------------------------------------------------------------------------------------------
export class Datenbank {
  ereignisse = []; // was der Server tatsächlich ausgeführt hat (Ereignissitzung)
  planCache = new Map(); // was der Plan-Cache erinnert: Abfragen mit RECOMPILE landen nie darin
  ausfuehren(sql) {
    this.ereignisse.push(sql);
    if (!/OPTION \(RECOMPILE\)/.test(sql)) this.planCache.set(sql, (this.planCache.get(sql) ?? 0) + 1);
    return [];
  }
}

const FACHLICH = /dbo\.Aufgabe/;

export function erzeugeZaehler(db) {
  if (MUT.has("zaehlerAmCache") || MUT.has("alle")) {
    return { stand: () => [...db.planCache].filter(([sql]) => FACHLICH.test(sql)).reduce((summe, [, n]) => summe + n, 0) };
  }
  return { stand: () => db.ereignisse.filter((sql) => FACHLICH.test(sql)).length };
}

// Positivkontrolle: eine Abfrage, die nachweislich läuft und dabei an keinem Cache hängt, muss genau +1 zählen.
export function pruefeDassDerZaehlerMisst(zaehler, db) {
  if (MUT.has("ohnePositivkontrolle") || MUT.has("alle")) return;
  const vorher = zaehler.stand();
  db.ausfuehren("SELECT 1 FROM dbo.Aufgabe OPTION (RECOMPILE) -- Kontrolle");
  const differenz = zaehler.stand() - vorher;
  if (differenz !== 1) throw new Error(`Der Zähler misst nicht: Kontrollabfrage zählte ${differenz} statt 1`);
}

export function zaehleFachlicheAbfragen(zaehler, db, lauf) {
  pruefeDassDerZaehlerMisst(zaehler, db);
  const vorher = zaehler.stand();
  lauf();
  return zaehler.stand() - vorher;
}

// ---------------------------------------------------------------------------------------------------------------------
// E4  Wirksame Laufzeitliste prüfen, nicht den Quelltext
// ---------------------------------------------------------------------------------------------------------------------
async function wirksam(quelltext) {
  const modul = await import("data:text/javascript;base64," + Buffer.from(quelltext).toString("base64"));
  return new Set(modul.fuellzeichen);
}

function ausDemQuelltext(quelltext) { // naiv: erstes Mengen-Literal, \u gierig gelesen
  const treffer = /new Set\(\[(.*?)\]\)/s.exec(quelltext);
  const menge = new Set();
  for (const m of (treffer?.[1] ?? "").matchAll(/\\u([0-9a-fA-F]+)/g)) menge.add(String.fromCodePoint(parseInt(m[1], 16)));
  return menge;
}

export async function driftZwischen(clientQuelltext, serverMenge) {
  const client = MUT.has("liestQuelltext") || MUT.has("alle") ? ausDemQuelltext(clientQuelltext) : await wirksam(clientQuelltext);
  const nurClient = [...client].filter((z) => !serverMenge.has(z));
  const nurServer = [...serverMenge].filter((z) => !client.has(z));
  return { gleich: nurClient.length === 0 && nurServer.length === 0, nurClient, nurServer };
}

// ---------------------------------------------------------------------------------------------------------------------
// E5  Werte statt Rohtext
// ---------------------------------------------------------------------------------------------------------------------
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function* werte(x) {
  if (Array.isArray(x)) for (const v of x) yield* werte(v);
  else if (x && typeof x === "object") for (const v of Object.values(x)) yield* werte(v);
  else yield x;
}

// Kommt die Kennung (Zahl oder GUID) irgendwo in der GESAMTEN Antwort als Wert vor?
export function kommtKennungVor(jsonText, gesucht) {
  if (MUT.has("rohtext") || MUT.has("alle")) return jsonText.includes(String(gesucht));
  const dokument = JSON.parse(jsonText);
  const bereich = MUT.has("nurEinPfad") ? [dokument.boards?.[0]?.spalte?.id] : [...werte(dokument)];
  return bereich.some((wert) => {
    if (typeof gesucht === "number") return wert === gesucht;
    if (typeof wert !== "string") return false;
    if (MUT.has("nurGanzerWert")) return wert.toLowerCase() === gesucht.toLowerCase();
    return (wert.match(GUID) ?? []).some((token) => token.toLowerCase() === gesucht.toLowerCase());
  });
}

export function kommtTextVor(jsonText, text) {
  if (MUT.has("rohtext") || MUT.has("alle")) return jsonText.includes(text);
  return [...werte(JSON.parse(jsonText))].some((wert) => typeof wert === "string" && wert.includes(text));
}

// ---------------------------------------------------------------------------------------------------------------------
// E6  Relative statt absolute Zahlen (und Inhalt, nicht nur Anzahl)
// ---------------------------------------------------------------------------------------------------------------------
export function spieleEin(journal, inventar, db) {
  let angewendet = 0;
  for (const migration of inventar) {
    if (journal.includes(migration.name)) continue;
    if (!(MUT.has("rueckfuellungFehlt") && migration.name === "0003-register")) migration.anwenden(db);
    journal.push(migration.name);
    angewendet++;
  }
  return angewendet;
}

// Erwartet wird alles, was nach dem Bestand im Inventar steht — wächst das Inventar, wächst die Erwartung.
export function erwarteteAnzahl(inventar, bestand) {
  if (MUT.has("absoluteZahl") || MUT.has("alle")) return 1;
  return inventar.length - bestand.length;
}

// ---------------------------------------------------------------------------------------------------------------------
// E7  Erwartungen nie still auf Vorgabewerten
// ---------------------------------------------------------------------------------------------------------------------
export function ladeFaelle(roh) {
  return roh.map((fall) => {
    if (!("ausgang" in fall) && !MUT.has("ausgangVorgabe") && !MUT.has("alle")) throw new Error(`Fall „${fall.name}“: Erwartung „ausgang“ fehlt (kein Vorgabewert)`);
    return { ausgang: 0, ...fall };
  });
}

// Wählt Klassen bis zum Budget; direkt zugeordnete Klassen bleiben immer gewählt. Ausgang 10 = gekappt.
export function waehle(klassen, direkt, budget) {
  const gewaehlt = [];
  const zurueck = [];
  let summe = 0;
  for (const k of [...klassen].sort((a, b) => Number(direkt.includes(b.name)) - Number(direkt.includes(a.name)))) {
    const istDirekt = direkt.includes(k.name) && !MUT.has("direktKuerzbar");
    if (istDirekt || summe + k.kosten <= budget) { gewaehlt.push(k.name); summe += k.kosten; } else zurueck.push(k.name);
  }
  return { gewaehlt, zurueck, ausgang: zurueck.length > 0 ? 10 : 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// E8  Zeit und Überlappung: Bedingung statt Pause, gesteuerte Überlappung statt Glück
// ---------------------------------------------------------------------------------------------------------------------
export class Uhr { // gestellte Uhr: schlafen schiebt die Zeit, geplante Ereignisse laufen beim Überschreiten
  t = 0;
  geplant = [];
  jetzt() { return this.t; }
  planeBei(ms, fn) { this.geplant.push({ ms, fn }); }
  async schlafe(ms) {
    this.t += ms;
    for (const g of this.geplant.filter((x) => x.ms <= this.t && !x.lief)) { g.lief = true; g.fn(); }
  }
}

export async function warteBis(bedingung, { uhr, frist, takt = 100 }) {
  if (MUT.has("festePause") || MUT.has("alle")) { // naiv: einmal feste Zeit schlafen, dann nachsehen
    await uhr.schlafe(6000);
    if (!(await bedingung())) throw new Error("Bedingung nach der festen Pause nicht erfüllt");
    return;
  }
  const ende = uhr.jetzt() + frist;
  for (;;) {
    if (await bedingung()) return;
    if (uhr.jetzt() >= ende) throw new Error(`Bedingung nach ${frist} ms nicht erfüllt`);
    await uhr.schlafe(takt);
  }
}

// Holt bei Folgemeldungen nach; Meldungen während einer laufenden Lesung werden vorgemerkt (genau eine Nachlesung).
export class Nachleser {
  stand = null;
  laeuft = false;
  vorgemerkt = false;
  constructor(lese, { vormerken = !(MUT.has("ohneVormerken") || MUT.has("alle")) } = {}) { this.lese = lese; this.vormerken = vormerken; }
  async meldung() {
    if (this.laeuft) { if (this.vormerken) this.vorgemerkt = true; return; }
    this.laeuft = true;
    try {
      do { this.vorgemerkt = false; this.stand = await this.lese(); } while (this.vorgemerkt);
    } finally { this.laeuft = false; }
  }
}

const angelegt = [];
process.on("exit", () => { for (const o of angelegt) fs.rmSync(o, { recursive: true, force: true }); });
export const tempOrdner = (name) => { const o = fs.mkdtempSync(path.join(os.tmpdir(), `ehrlich-${name}-`)); angelegt.push(o); return o; };
