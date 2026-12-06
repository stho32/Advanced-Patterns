// Referenz: kleiner HTTP-Dienst (Node 20, keine Abhängigkeiten) für das Muster "Abweisen vor dem Lesen, Recht je Zugang".
// Ein Zustand je Welt: Speicher mit Zählern (fachliche Abfragen, gelesene Körper-Bytes), Protokoll, Meldungen. Der Test sieht die Zähler direkt.
// `schutz` schaltet je Schutzmechanismus einen Mutanten ein (true = Schutz aus); `naiv` schaltet alle aus.
import http from "node:http";

export const SCHUTZ_NAMEN = [
  "keinAbweisenVorLesen", "koerperVorForm", "deleteLiestKoerper", "rechtNurRolle", "zugangVorgabeSitzung", "sucheMitAnmeldename",
  "nullFelder", "existenzOrakel", "konfliktVorKennung", "kennungVorRecht", "anlageSperreFremderVerlauf", "pruefungVorDerSperre",
  "protokollMitText", "routeOhneVorgabeOffen", "filterUnbekanntLiefertAlle", "ausweisRueckfallCookie", "abweisungSchreibt", "versionLax"
];
export const naiv = Object.fromEntries(SCHUTZ_NAMEN.map(n => [n, true]));

const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HOECHSTGROESSE = 16 * 1024;
const ZUGAENGE = ["sitzung", "key"];

// ---------- Daten ----------
// Benutzer ohne Vorgabewert für den Zugang: unbekannt oder fehlend ist ein Fehler, nie "Sitzung" (fail-closed).
export function baueBenutzer(daten, schutz = {}) {
  const zugang = schutz.zugangVorgabeSitzung ? (daten.zugang ?? "sitzung") : daten.zugang;
  if (!ZUGAENGE.includes(zugang)) throw new Error(`Zugang fehlt oder unbekannt: ${String(zugang)}`);
  return Object.freeze({ ...daten, zugang });
}

// Zugriffsschicht: jede fachliche Lesung läuft hier durch und wird gezählt (Abfragezähler).
class Speicher {
  constructor() {
    this.personen = new Map(); this.sitzungen = new Map(); this.keys = new Map(); this.mappen = new Map(); this.live = new Map();
    this.zaehler = { fachlich: 0, ausweis: 0, koerperBytes: 0 };
  }
  async tick() { await new Promise(r => setImmediate(r)); }
  async ausweisLesen(art, wert) { this.zaehler.ausweis += 1; await this.tick(); return this.personen.get((art === "sitzung" ? this.sitzungen : this.keys).get(wert)) ?? null; }
  async mappeLesen(id) { this.zaehler.fachlich += 1; await this.tick(); return this.mappen.get(id) ?? null; }
  async personenLesen() { this.zaehler.fachlich += 1; await this.tick(); return [...this.personen.values()]; }
  async liveLesen(eid) { this.zaehler.fachlich += 1; await this.tick(); return this.live.get(eid) ?? null; }
  async verlaufLesen(mappeId, eid) { this.zaehler.fachlich += 1; await this.tick(); return this.mappen.get(mappeId)?.verlauf.some(v => v.eid === eid) ?? false; }
  async verlaufAllerLesen(eid) { this.zaehler.fachlich += 1; await this.tick(); return [...this.mappen.values()].some(m => m.verlauf.some(v => v.eid === eid)); }
}

// ---------- Recht je Zugang ----------
export const Recht = {
  // Rolle UND Zugangsweg: nur der Admin mit Sitzung sieht Anmeldenamen.
  darfVerwaltungSehen: (b, schutz = {}) => b.rolle === "admin" && (schutz.rechtNurRolle || b.zugang === "sitzung"),
  sichtbar: (b, mappe) => b.rolle === "admin" || mappe.mitglieder.has(b.id),
  darfSchreiben: (b, mappe) => b.rolle === "admin" || mappe.mitglieder.get(b.id) === "schreiben"
};

// ---------- Antworten (ein Ort; die 404 sind byte-gleich) ----------
const ABWEISUNG = {
  "anmeldung.erforderlich": 401, "anmeldung.sitzung-erforderlich": 403, "recht.fehlt": 403, "mappe.nicht-gefunden": 404, "eintrag.nicht-gefunden": 404,
  "weg.unbekannt": 404, "mappe.ungueltig": 400, "eintrag.kennung-ungueltig": 400, "anfrage.ungueltig": 400, "eintrag.ungueltig": 400,
  "version.ungueltig": 400, "lesen.filter-ungueltig": 400, "lesen.suche-ungueltig": 400, "anfrage.zu-gross": 413, "anfrage.kein-json": 415,
  "eintrag.veraltet": 409, "eintrag.kennung-vergeben": 409, "mappe.nicht-sichtbar": 403
};

function sende(res, status, objekt, extra = {}) {
  const koerper = JSON.stringify(objekt);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(koerper), "cache-control": "no-store", ...extra });
  res.end(koerper);
}

// ---------- Dienst ----------
export function baueDienst({ schutz = {}, haken = {}, routenVorgaben } = {}) {
  const speicher = new Speicher();
  const protokoll = [];
  const meldungen = [];
  const sperren = new Map();
  const wartende = new Map();

  // Protokoll ohne Inhalt: nur Kennungen und Zahlen aus einer Positivliste (Name, Wert); alles andere ist ein Programmfehler.
  const ERLAUBT = { mappeId: "guid", eintragId: "guid", benutzerId: "guid", anzahl: "zahl", grund: "wort", zugang: "wort", status: "zahl", laenge: "zahl", treffer: "zahl" };
  function schreibeProtokoll(ereignis, felder) {
    for (const [name, wert] of schutz.protokollMitText ? [] : Object.entries(felder)) {   // Mutant: keine Positivliste
      const art = ERLAUBT[name];
      const gut = (art === "guid" && GUID.test(String(wert))) || (art === "zahl" && Number.isInteger(wert)) || (art === "wort" && /^[a-z.-]{1,40}$/.test(String(wert)));
      if (art === undefined || !gut) throw new Error(`Protokollfeld nicht erlaubt: ${name}`);
    }
    protokoll.push({ ereignis, ...felder });
  }

  // ---- Routen mit Vorgabe: Zugang und Körper stehen an jeder Route, keine Vorgabe ist ein Fehler beim Start (deny by default) ----
  const routen = [
    { methode: "DELETE", muster: /^\/mappen\/([^/]+)\/eintraege\/([^/]+)$/, zugang: ["sitzung"], koerper: "keiner", lauf: entferneEinen },
    { methode: "POST", muster: /^\/mappen\/([^/]+)\/eintraege\/entfernen$/, zugang: ["sitzung"], koerper: "json", lauf: entferneMenge },
    { methode: "POST", muster: /^\/mappen\/([^/]+)\/eintraege$/, zugang: ["sitzung"], koerper: "json", lauf: legeAn },
    { methode: "GET", muster: /^\/personen$/, zugang: ["sitzung", "key"], koerper: "keiner", lauf: listePersonen }
  ];
  for (const r of routenVorgaben ?? []) routen.push(r);
  for (const r of routen) {
    const klar = Array.isArray(r.zugang) && r.zugang.length > 0 && r.zugang.every(z => ZUGAENGE.includes(z));
    if (!klar) {
      if (schutz.routeOhneVorgabeOffen) r.zugang = ZUGAENGE;
      else throw new Error(`Route ohne Zugangsvorgabe: ${r.methode} ${r.muster}`);
    }
  }

  async function mitSperre(mappeId, benutzer, arbeit) {
    wartende.set(mappeId, (wartende.get(mappeId) ?? 0) + 1);
    const vorher = sperren.get(mappeId) ?? Promise.resolve();
    let frei; sperren.set(mappeId, new Promise(r => { frei = r; }));
    await vorher;
    wartende.set(mappeId, wartende.get(mappeId) - 1);
    try { await haken.nachDemSperren?.({ benutzer, mappeId }); return await arbeit(); } finally { frei(); }
  }

  // ---- Ausweis ----
  async function loeseAusweisAuf(req) {
    const kopf = req.headers.authorization;
    const cookie = /(?:^|;\s*)sitzung=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
    if (kopf !== undefined) {
      const key = /^Bearer (\S+)$/.exec(kopf)?.[1];
      const person = key ? await speicher.ausweisLesen("key", key) : null;
      if (person) return baueBenutzer({ ...person, zugang: "key" }, schutz);
      if (!(schutz.ausweisRueckfallCookie && cookie)) return null;   // der Kopf ist der einzige Ausweis, kein Rückfall
    }
    if (cookie) {
      const person = await speicher.ausweisLesen("sitzung", cookie);
      if (person) return baueBenutzer({ ...person, zugang: "sitzung" }, schutz);
    }
    return null;
  }

  // ---- Körper ----
  function liesKoerper(req, grenze) {
    return new Promise(ok => {
      const teile = []; let summe = 0; let zuGross = false;
      req.on("data", teil => {
        speicher.zaehler.koerperBytes += teil.length; summe += teil.length;
        if (summe <= grenze) { teile.push(teil); return; }
        if (!zuGross) { zuGross = true; req.removeAllListeners("data"); req.pause(); ok(null); }   // über der Grenze: nicht weiterlesen
      });
      req.on("end", () => ok(zuGross ? null : Buffer.concat(teile)));
      req.on("error", () => ok(null));
    });
  }
  function pruefeKopfDesKoerpers(req) {
    const typ = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (typ !== "application/json") return "anfrage.kein-json";
    const laenge = req.headers["content-length"];
    if (laenge !== undefined && !/^\d+$/.test(laenge)) return "anfrage.ungueltig";
    if (laenge !== undefined && Number(laenge) > HOECHSTGROESSE) return "anfrage.zu-gross";
    return null;
  }

  // ---- Abweisen ----
  // Die Meldung ist das, was ein Erfolg schreibt; eine Abweisung schreibt nichts (nur das Protokoll ohne Inhalt).
  function weiseAb(res, grund, extra = {}) {
    if (schutz.abweisungSchreibt) meldungen.push({ art: "abgewiesen", grund });
    schreibeProtokoll("anfrage.abgewiesen", { grund, status: ABWEISUNG[grund] });
    const schliesst = ABWEISUNG[grund] === 413;
    sende(res, ABWEISUNG[grund], { fehler: grund }, schliesst ? { connection: "close", ...extra } : extra);
  }
  function nichtGefundenOderVersteckt(res, istVorhanden) {
    if (schutz.existenzOrakel && istVorhanden) return weiseAb(res, "mappe.nicht-sichtbar");
    return weiseAb(res, "mappe.nicht-gefunden");
  }

  // ---- Form der Eingaben (ohne Datenzugriff) ----
  function parseVersion(roh) {
    if (roh === null) return { ohne: true };
    if (schutz.versionLax) { const n = parseInt(roh, 10); return Number.isNaN(n) ? { ohne: true } : { wert: n }; }
    return /^[1-9][0-9]{0,8}$/.test(roh) ? { wert: Number(roh) } : null;
  }
  const kennungen = liste => liste.map(k => k.toLowerCase());

  // ---- Wege ----
  async function entferneEinen(ctx) {
    const { req, res, benutzer, ids } = ctx;
    if (schutz.deleteLiestKoerper) await liesKoerper(req, HOECHSTGROESSE);
    const version = parseVersion(new URL(req.url, "http://x").searchParams.get("version"));
    if (version === null) return weiseAb(res, "version.ungueltig");
    return fuehreAus(ctx, [ids[1]], version.wert === undefined ? null : [version.wert]);
  }
  async function entferneMenge(ctx) {
    const { koerper } = ctx;
    return fuehreAus(ctx, koerper.ids, koerper.versionen);
  }
  async function fuehreAus(ctx, eintragIds, versionen) {
    const { res, benutzer, ids } = ctx;
    const mappeId = ids[0];
    const vorab = schutz.pruefungVorDerSperre ? await pruefeSichtUndRecht(res, benutzer, mappeId) : null;
    if (vorab === false) return;
    return mitSperre(mappeId, benutzer, async () => {
      const mappe = schutz.pruefungVorDerSperre ? vorab : await pruefeSichtUndRecht(res, benutzer, mappeId, eintragIds);
      if (mappe === false) return;
      const gehoeren = eintragIds.every(e => mappe.eintraege.has(e));
      const staende = versionen === null ? [] : eintragIds.map((e, i) => (mappe.eintraege.get(e)?.version === versionen[i] ? null : "veraltet"));
      if (schutz.konfliktVorKennung) { if (staende.some(Boolean)) return weiseAb(res, "eintrag.veraltet"); if (!gehoeren) return weiseAb(res, "eintrag.nicht-gefunden"); }
      else { if (!gehoeren) return weiseAb(res, "eintrag.nicht-gefunden"); if (staende.some(Boolean)) return weiseAb(res, "eintrag.veraltet"); }
      for (const e of eintragIds) { mappe.eintraege.delete(e); speicher.live.delete(e); mappe.verlauf.push({ art: "entfernt", eid: e }); }
      meldungen.push({ art: "mappe.geaendert", mappeId });
      schreibeProtokoll("eintrag.entfernt", { mappeId, anzahl: eintragIds.length, benutzerId: benutzer.id });
      sende(res, 200, { entfernt: eintragIds });
    });
  }
  // Sicht -> Recht (Kennung kommt danach). Mutant kennungVorRecht: unbekannte Kennung wird vor dem Recht gemeldet.
  async function pruefeSichtUndRecht(res, benutzer, mappeId, eintragIds = []) {
    const mappe = await speicher.mappeLesen(mappeId);
    if (!mappe || !Recht.sichtbar(benutzer, mappe)) { nichtGefundenOderVersteckt(res, mappe !== null); return false; }
    if (schutz.kennungVorRecht && eintragIds.some(e => !mappe.eintraege.has(e))) { weiseAb(res, "eintrag.nicht-gefunden"); return false; }
    if (!Recht.darfSchreiben(benutzer, mappe)) { weiseAb(res, "recht.fehlt"); return false; }
    return mappe;
  }
  async function legeAn(ctx) {
    const { res, benutzer, ids, koerper } = ctx;
    return mitSperre(ids[0], benutzer, async () => {
      const mappe = await pruefeSichtUndRecht(res, benutzer, ids[0]);
      if (mappe === false) return;
      const id = koerper.id ?? crypto.randomUUID();
      if (koerper.id !== undefined) {
        const lebtIn = await speicher.liveLesen(id);
        if (lebtIn !== null) {
          const wiederholung = lebtIn === mappe.id && mappe.eintraege.get(id).text === koerper.text;
          return wiederholung ? sende(res, 200, mappe.eintraege.get(id)) : weiseAb(res, "eintrag.kennung-vergeben");
        }
        // Anlage-Sperre: nur der Verlauf DIESER Mappe zählt; ein fremder Verlauf wird nie gefragt.
        const entfernt = schutz.anlageSperreFremderVerlauf ? await speicher.verlaufAllerLesen(id) : await speicher.verlaufLesen(mappe.id, id);
        if (entfernt) return weiseAb(res, "eintrag.kennung-vergeben");
      }
      const eintrag = { id, text: koerper.text, version: 1 };
      mappe.eintraege.set(id, eintrag); speicher.live.set(id, mappe.id);
      meldungen.push({ art: "mappe.geaendert", mappeId: mappe.id });
      schreibeProtokoll("eintrag.angelegt", schutz.protokollMitText ? { mappeId: mappe.id, eintragId: id, laenge: koerper.text.length, benutzerId: benutzer.id, text: koerper.text } : { mappeId: mappe.id, eintragId: id, laenge: koerper.text.length, benutzerId: benutzer.id });
      sende(res, 201, eintrag);
    });
  }
  // Zwei Antworttypen: Öffentlich (name, kuerzel, zustand) und Verwaltung (+ anmeldename). Kein Nullfeld, das Feld fehlt.
  async function listePersonen(ctx) {
    const { req, res, benutzer } = ctx;
    const q = new URL(req.url, "http://x").searchParams;
    const filter = q.get("filter") ?? "alle"; const suche = q.get("q") ?? "";
    const doppelt = q.getAll("filter").length > 1;   // doppelte Schlüssel gelten nie als "erster gewinnt"
    const filterGut = !doppelt && ["alle", "aktiv", "stillgelegt"].includes(filter);
    if (!filterGut && !schutz.filterUnbekanntLiefertAlle) return weiseAb(res, "lesen.filter-ungueltig");
    if (q.getAll("q").length > 1 || suche.length > 64 || /[\u0000-\u001f\u007f]/.test(suche)) return weiseAb(res, "lesen.suche-ungueltig");
    const alle = await speicher.personenLesen();
    const verwaltung = Recht.darfVerwaltungSehen(benutzer, schutz);
    const treffer = alle.filter(p => (!filterGut || filter === "alle" || p.zustand === (filter === "aktiv" ? "aktiv" : "stillgelegt"))
      && (suche === "" || [p.name, p.kuerzel, ...(schutz.sucheMitAnmeldename ? [p.anmeldename] : [])].some(t => t.toLowerCase().includes(suche.toLowerCase()))));
    const items = treffer.map(p => {
      const oeffentlich = { name: p.name, kuerzel: p.kuerzel, zustand: p.zustand };
      if (verwaltung) return { ...oeffentlich, anmeldename: p.anmeldename };
      return schutz.nullFelder ? { ...oeffentlich, anmeldename: null } : oeffentlich;
    });
    schreibeProtokoll("personen.gelesen", schutz.protokollMitText ? { treffer: items.length, zugang: benutzer.zugang, text: suche } : { treffer: items.length, zugang: benutzer.zugang });
    sende(res, 200, { items });
  }

  // ---- Prüfstelle: Reihenfolge Ausweis -> Zugang -> Form (Pfad, Kopf, Körper) -> erst dann Daten ----
  async function bearbeite(req, res) {
    const url = new URL(req.url, "http://x");
    const route = routen.find(r => r.methode === req.method && r.muster.test(url.pathname));
    if (!route) { weiseAb(res, "weg.unbekannt"); req.resume(); return; }
    const ctx = { req, res, ids: [], koerper: null, benutzer: null };

    const benutzer = await loeseAusweisAuf(req);
    if (!benutzer) return weiseAb(res, "anmeldung.erforderlich");
    ctx.benutzer = benutzer;
    if (!route.zugang.includes(benutzer.zugang)) return weiseAb(res, "anmeldung.sitzung-erforderlich");

    const teile = route.muster.exec(url.pathname).slice(1);
    const formFehler = () => {
      if (teile[0] !== undefined && !GUID.test(teile[0])) return "mappe.ungueltig";
      if (teile[1] !== undefined && !GUID.test(teile[1])) return "eintrag.kennung-ungueltig";
      return null;
    };
    const mussKoerperVorherLesen = schutz.koerperVorForm && route.koerper === "json";
    const vorgelesen = mussKoerperVorherLesen ? await liesKoerper(req, HOECHSTGROESSE) : undefined;   // Mutant: Körper vor der Form
    if (schutz.keinAbweisenVorLesen) await speicher.mappeLesen(teile[0]);   // Mutant: erst lesen, dann prüfen
    const fehler = formFehler();
    if (fehler) return weiseAb(res, fehler);
    ctx.ids = kennungen(teile);

    if (route.koerper === "json") {
      const kopfFehler = pruefeKopfDesKoerpers(req);
      if (kopfFehler) return weiseAb(res, kopfFehler);
      const bytes = mussKoerperVorherLesen ? vorgelesen : await liesKoerper(req, HOECHSTGROESSE);
      if (bytes === null) return weiseAb(res, "anfrage.zu-gross");
      const gelesen = formDesKoerpers(route, bytes);
      if (typeof gelesen === "string") return weiseAb(res, gelesen);
      ctx.koerper = gelesen;
    }
    return route.lauf(ctx);
  }
  function formDesKoerpers(route, bytes) {
    let wert;
    try { wert = JSON.parse(bytes.toString("utf8")); } catch { return "anfrage.ungueltig"; }
    if (wert === null || typeof wert !== "object" || Array.isArray(wert)) return "anfrage.ungueltig";
    const schluessel = Object.keys(wert);
    if (route.lauf === legeAn) {
      if (schluessel.some(k => !["id", "text"].includes(k))) return "anfrage.ungueltig";
      if (wert.id !== undefined && !(typeof wert.id === "string" && GUID.test(wert.id))) return "eintrag.kennung-ungueltig";
      if (typeof wert.text !== "string" || wert.text.trim() === "" || [...wert.text].length > 500) return "eintrag.ungueltig";
      return { id: wert.id?.toLowerCase(), text: wert.text };
    }
    if (schluessel.some(k => !["ids", "versionen"].includes(k))) return "anfrage.ungueltig";
    if (!Array.isArray(wert.ids) || wert.ids.length < 1 || wert.ids.length > 100) return "anfrage.ungueltig";
    if (!wert.ids.every(k => typeof k === "string" && GUID.test(k))) return "eintrag.kennung-ungueltig";
    const ids = kennungen(wert.ids);
    if (new Set(ids).size !== ids.length) return "anfrage.ungueltig";
    const versionen = wert.versionen ?? null;
    const gut = versionen === null || (Array.isArray(versionen) && versionen.length === ids.length && versionen.every(v => Number.isInteger(v) && v >= 1));
    return gut ? { ids, versionen } : "version.ungueltig";
  }

  const server = http.createServer((req, res) => {
    bearbeite(req, res).catch(fehler => {
      schreibeProtokoll("anfrage.fehlgeschlagen", { grund: "intern" });
      if (!res.headersSent) sende(res, 500, { fehler: "server.fehler" });
      void fehler;
    });
  });
  return {
    server, speicher, protokoll, meldungen, routen, wartende: id => wartende.get(id) ?? 0,
    starte: port => new Promise(ok => server.listen(port, "127.0.0.1", ok)),
    halte: () => new Promise(ok => { server.closeAllConnections?.(); server.close(ok); })
  };
}
