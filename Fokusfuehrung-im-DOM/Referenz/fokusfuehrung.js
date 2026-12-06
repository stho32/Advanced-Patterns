// Bausteine der Fokusführung (Browser, keine Abhängigkeiten). Variante über window.__VARIANTE:
// "referenz" | "naiv" | "mutant:<name>" — ein Mutant schaltet genau einen Schutz ab, "naiv" alle.
(function () {
  const variante = window.__VARIANTE || "referenz";
  const aus = name => variante === "naiv" || variante === "mutant:" + name;

  // --- 1. Sendesperre: Auslöser bleibt fokussierbar (aria-disabled), Bedienung wird abgefangen -------------------------
  const sperren = new WeakMap();
  const textfelder = "textarea,input:not([type]),input:is([type=text],[type=search],[type=password],[type=email])";

  function sperreBeimSenden(form, gesperrt, tabVerlaesstErlaubt = false) {
    form.setAttribute("aria-busy", String(gesperrt));
    if (!gesperrt) {
      const sperre = sperren.get(form);
      if (sperre) {
        sperre.wachen.abort();
        sperre.freigaben.forEach(gibFrei => gibFrei());
        sperren.delete(form);
      }
      return;
    }
    if (sperren.has(form)) return;

    const wachen = new AbortController();
    const freigaben = [];
    for (const knopf of form.querySelectorAll("button")) {
      if (aus("nativDisabled")) {
        knopf.disabled = true;                       // Anti-Beispiel: fokussiertes Element wird unfokussierbar
        freigaben.push(() => { knopf.disabled = false; });
      } else {
        knopf.setAttribute("aria-disabled", "true"); // bleibt fokussierbar, im Baum als „nicht verfügbar“
        freigaben.push(() => knopf.removeAttribute("aria-disabled"));
      }
    }
    for (const feld of form.querySelectorAll(textfelder)) {
      if (!feld.readOnly) {
        feld.readOnly = true;
        freigaben.push(() => { feld.readOnly = false; });
      }
    }
    if (!aus("keineSendewache")) {
      for (const typ of ["pointerdown", "click", "keydown", "change", "submit"]) {
        form.addEventListener(typ, ereignis => {
          const istEscape = ereignis.type === "keydown" && ereignis.key === "Escape";
          const istTab = ereignis.type === "keydown" && ereignis.key === "Tab";
          if (istEscape || (istTab && (tabVerlaesstErlaubt || aus("tabFrei")))) return;
          ereignis.preventDefault();
          ereignis.stopImmediatePropagation();
        }, { capture: true, signal: wachen.signal });
      }
    }
    sperren.set(form, { wachen, freigaben });
  }

  // --- 2. Fokus merken und nach dem Neuzeichnen wiederherstellen (nie BODY) -------------------------------------------
  // Jedes fokussierbare Element trägt eine stabile Kennung (data-fokus); Zeilen tragen data-zeile.
  function merkeFokus(wurzel) {
    const aktiv = document.activeElement;
    if (aktiv === null || !wurzel.contains(aktiv)) return null;
    const ziel = aktiv.closest("[data-fokus]");
    if (ziel === null) return null;
    const zeile = ziel.closest("[data-zeile]");
    const zeilen = Array.from(wurzel.querySelectorAll("[data-zeile]"), eintrag => eintrag.dataset.zeile);
    return { kennung: ziel.dataset.fokus, zeile: zeile && zeile.dataset.zeile, reihenfolge: zeilen };
  }

  function findeZiel(wurzel, ziel) {
    const direkt = wurzel.querySelector(`[data-fokus="${CSS.escape(ziel.kennung)}"]`);
    if (direkt !== null || aus("keinFokusfallback")) return direkt;
    // Zeile ist weg: die nächste überlebende Zeile dahinter, sonst davor; zuletzt der Behälter selbst.
    const stelle = ziel.reihenfolge.indexOf(ziel.zeile);
    const kandidaten = [...ziel.reihenfolge.slice(stelle + 1), ...ziel.reihenfolge.slice(0, stelle).reverse()];
    for (const kennung of kandidaten) {
      const zeile = wurzel.querySelector(`[data-zeile="${CSS.escape(kennung)}"]`);
      const element = zeile && zeile.querySelector("[data-fokus]");
      if (element) return element;
    }
    wurzel.tabIndex = -1;
    return wurzel;
  }

  function zeichneMitFokus(wurzel, zeichne) {
    const ziel = aus("keineFokusrettung") ? null : merkeFokus(wurzel);
    zeichne();
    if (ziel === null) return;
    const element = findeZiel(wurzel, ziel);
    if (element !== null) {
      element.focus({ preventScroll: true });
      sichtbarMachen(element);
    }
  }

  // --- 3. Fokusziel sichtbar machen: nur so weit wie nötig; scroll-margin/-padding sind im CSS ------------------------
  function sichtbarMachen(element) {
    if (aus("keinScrollSichtbar")) return;
    if (aus("scrollImmer")) {
      element.scrollIntoView();                                      // springt auch dann, wenn das Ziel schon sichtbar ist
      return;
    }
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // --- 4. Verbrauchte Taste: gilt bis zu ihrem eigenen Neudruck -----------------------------------------------------
  function baueTastenverbrauch() {
    let verbraucht = null;
    return {
      verbrauche(taste) {
        if (!aus("tasteNichtVerbraucht")) verbraucht = taste;
      },
      pruefe(ereignis) {                                              // true = Ereignis ist eine Wiederholung der verbrauchten Taste
        if (aus("zwischentasteSetztZurueck") && !ereignis.repeat) verbraucht = null;                 // Anti-Beispiel: Shift/Strg dazwischen beendet die Merkung
        if (!ereignis.repeat && ereignis.key === verbraucht && !aus("verbrauchtNieZurueck")) verbraucht = null;
        return ereignis.repeat && ereignis.key === verbraucht;
      }
    };
  }

  // --- 5. Ansagen: Region steht von Anfang an im Dokument, nur ihr Text ändert sich ------------------------------------
  function ansage(text) {
    let region = document.getElementById("status");
    if (region === null) {                                            // Mutant regionSpaeter: Region entsteht erst mit der Meldung
      region = document.createElement("p");
      region.id = "status";
      region.setAttribute("role", "status");
      document.body.append(region);
    }
    region.textContent = text;
  }

  // --- 6. Ansichtswechsel: der Fokus zieht mit, nie ins Leere ------------------------------------------------------------
  function zeigeAnsicht(id) {
    document.querySelectorAll("[data-ansicht]").forEach(ansicht => { ansicht.hidden = ansicht.dataset.ansicht !== id; });
    if (aus("keinAnsichtsfokus")) return;
    const ziel = document.querySelector(`[data-ansicht="${id}"] [data-ansichtsfokus]`);
    if (ziel !== null) ziel.focus();
  }

  window.Fokusfuehrung = { variante, aus, sperreBeimSenden, zeichneMitFokus, sichtbarMachen, baueTastenverbrauch, ansage, zeigeAnsicht };
})();
