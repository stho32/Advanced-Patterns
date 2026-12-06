// Proben der Fokusführung in echtem Chromium (Playwright über Node). Keine Wartezeiten: Antworten werden gehalten und freigegeben.
// Playwright wird nicht mitgeliefert: PLAYWRIGHT_PFAD zeigt auf ein vorhandenes `playwright-core` (Standard: siehe unten).
// MUSTER_VARIANTE: referenz (Standard) | naiv | mutant:<name>
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const hier = dirname(fileURLToPath(import.meta.url));
const variante = process.env.MUSTER_VARIANTE || "referenz";
const pfad = process.env.PLAYWRIGHT_PFAD || "/home/shoff/Projekte/JoinPuyaApp/node_modules/playwright-core";
const { chromium } = createRequire(import.meta.url)(pfad);
const dateien = { "/": "seite.html", "/fokusfuehrung.js": "fokusfuehrung.js", "/app.js": "app.js" };
const typen = { "/": "text/html", "/fokusfuehrung.js": "text/javascript", "/app.js": "text/javascript" };

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser.close(); });

async function oeffne(ansicht, { breite = 360, hoehe = 640, touch = false } = {}) {
  const kontext = await browser.newContext({ viewport: { width: breite, height: hoehe }, hasTouch: touch });
  const seite = await kontext.newPage();
  await seite.addInitScript(v => { window.__VARIANTE = v; }, variante);
  const anfragen = [];
  const wartende = [];
  const halter = {
    status: 200,
    anzahl: async () => { await seite.evaluate(() => fetch("/ping").then(antwort => antwort.status)); return anfragen.length; },  // Schranke: erst zählen, wenn alle früheren Anfragen angekommen sind
    gib(status) { halter.status = status; wartende.shift()(); }
  };
  await seite.route("http://probe.local/**", async route => {
    const pfad = new URL(route.request().url()).pathname;
    if (pfad === "/api/senden") {                                // Halter: die Antwort bleibt stehen, bis der Test sie freigibt
      anfragen.push(pfad);
      await new Promise(weiter => wartende.push(weiter));
      return route.fulfill({ status: halter.status, body: "{}" });
    }
    if (pfad === "/ping") return route.fulfill({ status: 200, body: "" });
    return route.fulfill({ status: 200, contentType: typen[pfad], body: readFileSync(join(hier, dateien[pfad])) });
  });
  await seite.goto(`http://probe.local/?ansicht=${ansicht}`);
  return { kontext, seite, halter };
}

const aktiv = seite => seite.evaluate(() => {
  const e = document.activeElement;
  return e === document.body ? "BODY" : (e.id || e.dataset.fokus || e.tagName);
});
const ruhe = seite => seite.evaluate(() => new Promise(fertig => requestAnimationFrame(() => requestAnimationFrame(fertig))));

// ---- S: Senden ---------------------------------------------------------------------------------------------------------
test("S1 Senden: Fokus bleibt am Auslöser bei Tab und Umschalt+Tab, genau eine Anfrage, im Baum nicht verfügbar", async () => {
  const { kontext, seite, halter } = await oeffne("maske");
  await seite.focus("#senden");
  await seite.keyboard.press("Enter");
  await seite.keyboard.press("Enter");                                  // zweite Bedienung während der Anfrage
  await seite.keyboard.press("Tab");
  assert.equal(await aktiv(seite), "senden", "Tab");
  await seite.keyboard.press("Shift+Tab");
  assert.equal(await aktiv(seite), "senden", "Umschalt+Tab");
  assert.equal(await halter.anzahl(), 1, "genau eine Anfrage");
  assert.equal(await seite.getByRole("button", { name: "Senden", disabled: true }).count(), 1, "im Zugänglichkeitsbaum nicht verfügbar");
  halter.gib(200);
  await kontext.close();
});

test("S2 Mehrfachbedienung per Klick sendet nur einmal", async () => {
  const { kontext, seite, halter } = await oeffne("maske");
  await seite.click("#senden");
  await seite.click("#senden", { force: true });
  await seite.click("#senden", { force: true });
  assert.equal(await halter.anzahl(), 1);
  halter.gib(200);
  await kontext.close();
});

test("S3 nach HTTP 500 liegt der Fokus auf „Erneut versuchen“; Wiederholen (Klick und Enter) behält ihn und sendet genau einmal", async () => {
  for (const weg of ["Klick", "Enter"]) {
    const { kontext, seite, halter } = await oeffne("maske");
    await seite.click("#senden");
    halter.gib(500);
    await seite.waitForFunction(() => document.activeElement && document.activeElement.id === "erneut");
    if (weg === "Klick") await seite.click("#erneut"); else await seite.keyboard.press("Enter");
    assert.equal(await halter.anzahl(), 2, weg + ": zweite Anfrage");
    assert.equal(await aktiv(seite), "erneut", weg + ": Fokus nach dem Wiederholen");
    await seite.keyboard.press("Tab");
    assert.equal(await aktiv(seite), "erneut", weg + ": Tab während des Wiederholens");
    halter.gib(200);
    await kontext.close();
  }
});

test("S4 nach HTTP 200 und Ansichtswechsel liegt der Fokus auf der Zielansicht (Touch)", async () => {
  const { kontext, seite, halter } = await oeffne("maske", { touch: true });
  await seite.tap("#senden");
  halter.gib(200);
  await seite.waitForFunction(() => !document.querySelector('[data-ansicht="ziel"]').hidden);
  assert.equal(await aktiv(seite), "ziel-titel");
  await kontext.close();
});

// ---- N: Neuzeichnen ----------------------------------------------------------------------------------------------------
test("N1 Neuzeichnen durch Fremdstand: neues Element, gleicher Fokus", async () => {
  const { kontext, seite } = await oeffne("liste");
  await seite.focus('[data-fokus="k:B"]');
  await seite.evaluate(() => { window.__alt = document.activeElement; });
  await seite.evaluate(() => window.setzeZeilen([{ id: "A", text: "kurz" }, { id: "L", text: "x" }, { id: "B", text: "kurz" }, { id: "C", text: "kurz" }, { id: "D", text: "neu" }]));
  const ergebnis = await seite.evaluate(() => ({ anderes: document.activeElement !== window.__alt, kennung: document.activeElement.dataset && document.activeElement.dataset.fokus }));
  assert.deepEqual(ergebnis, { anderes: true, kennung: "k:B" });
  await kontext.close();
});

test("N2 fokussierte Zeile verschwindet: Fokus geht auf die nächste, am Ende auf die vorige, bei leerer Liste auf den Behälter — nie BODY", async () => {
  const { kontext, seite } = await oeffne("liste");
  await seite.focus('[data-fokus="k:B"]');
  await seite.keyboard.press("Space");
  assert.equal(await aktiv(seite), "k:C", "nächste");
  await seite.focus('[data-fokus="k:C"]');
  await seite.keyboard.press("Space");
  assert.equal(await aktiv(seite), "k:L", "vorige, wenn keine nächste da ist");
  await seite.focus('[data-fokus="k:L"]');
  await seite.keyboard.press("Space");
  await seite.focus('[data-fokus="k:A"]');
  await seite.keyboard.press("Space");
  assert.equal(await aktiv(seite), "zeilen", "Behälter bei leerer Liste");
  await kontext.close();
});

// ---- V: Sichtbarkeit ---------------------------------------------------------------------------------------------------
const sichtbar = seite => seite.evaluate(() => {
  const e = document.activeElement, r = e.getBoundingClientRect(), leiste = document.querySelector(".leiste").getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  return { y: Math.round(y), unterLeiste: y >= leiste.bottom, imBild: y <= innerHeight && y >= 0, trifft: document.elementFromPoint(x, y) === e };
});

const lang = "W".repeat(480);

test("V1 Ziel oberhalb des Bildes: nach dem Abhaken unter der Leiste sichtbar", async () => {
  const { kontext, seite } = await oeffne("liste");
  await seite.evaluate(l => {
    window.setzeZeilen([{ id: "A", text: "kurz" }, { id: "L", text: l }, { id: "B", text: "kurz" }]);
    document.getElementById("fuss").style.height = "800px";               // der Inhalt schrumpft beim Abhaken nicht, der Bildlauf wird nicht von selbst zurechtgerückt
    const r = document.getElementById("rolle"), b = document.querySelector('[data-fokus="k:B"]');
    r.scrollTop = b.offsetTop - 100;
  }, lang);
  await seite.focus('[data-fokus="k:B"]');
  await seite.keyboard.press("Space");                                    // B weg, keine nächste Zeile: die vorige (L) liegt mit ihrem Kästchen oberhalb des Bildes
  assert.equal(await aktiv(seite), "k:L");
  const s = await sichtbar(seite);
  assert.ok(s.unterLeiste && s.imBild && s.trifft, JSON.stringify(s));
  await kontext.close();
});

test("V2 Ziel unterhalb des Bildes: nach dem Neuzeichnen im Bild", async () => {
  const { kontext, seite } = await oeffne("liste");
  await seite.evaluate(l => {
    window.setzeZeilen([{ id: "Z", text: l }, { id: "A", text: "kurz" }, { id: "L", text: l }, { id: "B", text: "kurz" }]);
    const r = document.getElementById("rolle"), k = document.querySelector('[data-fokus="k:A"]');
    r.scrollTop = k.offsetTop + k.offsetHeight - r.clientHeight;          // A sitzt am unteren Bildrand
    k.focus({ preventScroll: true });
    window.setzeZeilen([{ id: "Z", text: l }, { id: "Y", text: l }, { id: "L", text: l }, { id: "B", text: "kurz" }]);   // Fremdstand: A weg, davor eine lange neue Zeile
  }, lang);
  assert.equal(await aktiv(seite), "k:L");
  const s = await sichtbar(seite);
  assert.ok(s.unterLeiste && s.imBild && s.trifft, JSON.stringify(s));
  await kontext.close();
});

test("V3 Ziel schon sichtbar: kein Scrollsprung", async () => {
  const { kontext, seite } = await oeffne("liste");
  await seite.evaluate(() => {
    window.setzeZeilen(["A", "B", "C", "D", "E", "F"].map(id => ({ id, text: "kurz" })));
    document.getElementById("fuss").style.height = "1000px";
    document.getElementById("rolle").scrollTop = 0;
  });
  await seite.focus('[data-fokus="k:C"]');
  await seite.keyboard.press("Space");                                    // C weg → D rückt an die Stelle von C, ist schon im Bild
  assert.equal(await aktiv(seite), "k:D");
  assert.equal(await seite.evaluate(() => document.getElementById("rolle").scrollTop), 0);
  await kontext.close();
});

// ---- T: gehaltene Taste ------------------------------------------------------------------------------------------------
async function waehleAnna(seite) {
  await seite.click("#oeffne");
  await seite.fill("#zustaendig", "a");
  await seite.keyboard.press("ArrowDown");
}

test("T1 Enter gehalten: wählt, legt nicht an; erst ein neuer Druck legt an", async () => {
  const { kontext, seite } = await oeffne("dialog");
  await waehleAnna(seite);
  await seite.keyboard.down("Enter");
  await seite.keyboard.down("Enter");
  await seite.keyboard.down("Enter");                                    // Wiederholungen (repeat = true)
  await seite.keyboard.press("Shift");                                   // Zwischentaste beendet die Merkung nicht
  await seite.keyboard.down("Enter");
  assert.equal(await seite.inputValue("#zustaendig"), "Anna");
  assert.equal(await seite.evaluate(() => window.__angelegt), 0, "gehaltenes Enter legt nicht an");
  await seite.keyboard.up("Enter");
  await seite.keyboard.press("Enter");
  assert.equal(await seite.evaluate(() => window.__angelegt), 1, "neuer Druck legt an");
  await kontext.close();
});

test("T2 Esc gehalten: schließt nur die Liste; erst ein neuer Druck schließt den Dialog", async () => {
  const { kontext, seite } = await oeffne("dialog");
  await waehleAnna(seite);
  await seite.keyboard.down("Escape");
  await seite.keyboard.down("Escape");
  await seite.keyboard.down("Escape");
  assert.equal(await seite.evaluate(() => document.getElementById("dlg").open), true, "Dialog bleibt offen");
  assert.equal(await seite.evaluate(() => document.getElementById("treffer").hidden), true, "Liste ist zu");
  await seite.keyboard.up("Escape");
  await seite.keyboard.press("Escape");
  assert.equal(await seite.evaluate(() => document.getElementById("dlg").open), false, "neuer Druck schließt den Dialog");
  await kontext.close();
});

test("T3 die Merkung endet mit dem Neudruck: danach wirkt eine gehaltene Taste wieder", async () => {
  const { kontext, seite } = await oeffne("dialog");
  await waehleAnna(seite);
  await seite.keyboard.down("Enter");
  await seite.keyboard.down("Enter");
  await seite.keyboard.up("Enter");
  await seite.focus("#notiz");
  await seite.keyboard.down("Enter");                                    // Neudruck
  await seite.keyboard.down("Enter");                                    // gehalten: Zeilenumbruch wiederholt sich
  await seite.keyboard.up("Enter");
  assert.equal(await seite.inputValue("#notiz"), "\n\n");
  await kontext.close();
});

// ---- B: Zugänglichkeitsbaum --------------------------------------------------------------------------------------------
test("B1 Statusregion steht vor dem ersten Text im Baum, Texte werden dort aktualisiert, der Fokus bleibt", async () => {
  const { kontext, seite, halter } = await oeffne("maske");
  assert.equal(await seite.getByRole("status").count(), 1, "Region vor dem Text vorhanden");
  await seite.focus("#senden");
  await seite.keyboard.press("Enter");
  assert.equal(await seite.getByRole("status").textContent(), "Wird gesendet …");
  assert.equal(await aktiv(seite), "senden");
  halter.gib(500);
  await seite.waitForFunction(() => document.getElementById("status") && document.getElementById("status").textContent === "Senden fehlgeschlagen.");
  assert.equal(await seite.getByRole("status").count(), 1);
  await kontext.close();
});

test("B2 Spaltenköpfe bleiben auf schmalem Schirm im Baum (nur optisch ausgeblendet)", async () => {
  const { kontext, seite } = await oeffne("maske", { breite: 360 });
  assert.equal(await seite.getByRole("columnheader").count(), 3);
  await kontext.close();
});
