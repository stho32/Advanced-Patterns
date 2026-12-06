// Kleine Probeanwendung: je Ansicht (?ansicht=maske|liste|dialog) ein Fall aus der Praxis. Nutzt nur die Bausteine.
(function () {
  const F = window.Fokusfuehrung;
  const wurzel = document.documentElement;
  if (F.aus("ohneScrollPadding")) wurzel.classList.add("ohne-scrollpadding");
  if (F.aus("regionVersteckt")) wurzel.classList.add("region-versteckt");
  if (F.aus("kopfAusgeblendet")) wurzel.classList.add("kopf-weg");
  if (F.aus("regionSpaeter")) document.getElementById("status").remove();

  const ansicht = new URLSearchParams(location.search).get("ansicht") || "maske";
  F.zeigeAnsicht(ansicht === "maske" ? "maske" : ansicht);

  // ---- Maske: Senden, Fehlerpfad, Wiederholen, Ansichtswechsel ----
  const maske = document.getElementById("maske");
  maske.addEventListener("submit", async ereignis => {
    ereignis.preventDefault();
    const fehler = document.getElementById("fehler");
    if (F.aus("erneutBlendetAus")) fehler.hidden = true;     // Anti-Beispiel: der fokussierte „Erneut versuchen“ verschwindet
    F.sperreBeimSenden(maske, true);
    F.ansage("Wird gesendet …");
    let status = 0;
    try { status = (await fetch("/api/senden", { method: "POST", body: new FormData(maske) })).status; } catch { status = 0; }
    F.sperreBeimSenden(maske, false);
    if (status === 200) {
      fehler.hidden = true;
      F.ansage("Gesendet.");
      F.zeigeAnsicht("ziel");
      return;
    }
    fehler.hidden = false;
    F.ansage("Senden fehlgeschlagen.");
    document.getElementById("erneut").focus();               // vorgesehenes Fehlerziel
  });

  // ---- Liste: Abhaken, Fremdstand, Fokus bleibt in der Liste ----
  const zeilenListe = document.getElementById("zeilen");
  let zeilen = [];
  const lang = "W".repeat(480);
  function zeichneZeilen() {
    zeilenListe.innerHTML = zeilen.filter(z => !z.erledigt).map(z =>
      `<li data-zeile="${z.id}"><input type="checkbox" class="kaestchen" data-fokus="k:${z.id}" aria-label="${z.id}"><span class="text">${z.text}</span></li>`).join("");
  }
  window.setzeZeilen = neu => { zeilen = neu; F.zeichneMitFokus(zeilenListe, zeichneZeilen); };   // Fremdstand
  zeilenListe.addEventListener("change", ereignis => {
    const id = ereignis.target.closest("[data-zeile]").dataset.zeile;
    zeilen.find(z => z.id === id).erledigt = true;
    F.zeichneMitFokus(zeilenListe, zeichneZeilen);
  });
  if (ansicht === "liste") {
    zeilen = [{ id: "A", text: "kurz" }, { id: "L", text: lang }, { id: "B", text: "kurz" }, { id: "C", text: "kurz" }];
    zeichneZeilen();
  }

  // ---- Dialog: Auswahlliste, verbrauchte Taste ----
  if (ansicht === "dialog") {
    const dlg = document.getElementById("dlg");
    const feld = document.getElementById("zustaendig");
    const liste = document.getElementById("treffer");
    const verbrauch = F.baueTastenverbrauch();
    const personen = ["Anna", "Alex", "Ali"];
    window.__angelegt = 0;
    let aktiv = -1;
    const offen = () => !liste.hidden;
    function schliesseListe() { liste.hidden = true; feld.setAttribute("aria-expanded", "false"); aktiv = -1; }
    document.getElementById("oeffne").addEventListener("click", () => dlg.showModal());
    feld.addEventListener("input", () => {
      liste.innerHTML = personen.filter(p => p.toLowerCase().startsWith(feld.value.toLowerCase())).map(p => `<li role="option">${p}</li>`).join("");
      liste.hidden = false; feld.setAttribute("aria-expanded", "true"); aktiv = -1;
    });
    dlg.addEventListener("keydown", ereignis => { if (verbrauch.pruefe(ereignis)) ereignis.preventDefault(); }, true);
    feld.addEventListener("keydown", ereignis => {
      if (!offen()) return;
      if (ereignis.key === "ArrowDown") { ereignis.preventDefault(); aktiv = Math.min(aktiv + 1, liste.children.length - 1); }
      if (ereignis.key === "Enter" && aktiv >= 0) {
        ereignis.preventDefault();
        feld.value = liste.children[aktiv].textContent;
        schliesseListe();
        verbrauch.verbrauche("Enter");
      }
      if (ereignis.key === "Escape") {
        ereignis.preventDefault();                                // schließt nur die Liste, nicht den Dialog
        schliesseListe();
        verbrauch.verbrauche("Escape");
      }
    });
    document.getElementById("dform").addEventListener("submit", ereignis => { ereignis.preventDefault(); window.__angelegt += 1; });
  }
})();
