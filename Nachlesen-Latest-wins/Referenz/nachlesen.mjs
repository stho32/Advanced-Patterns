// Referenzlösung „Nachlesen, letzter Stand gewinnt“ — probiert in JavaScript (Node 20), ohne Browser.
// `schutz` schaltet je Schutzmechanismus einen Mutanten ein; im Betrieb bleibt es leer.

export function baueNachleser({ lies, uebernimm, aktuellerStand, sicht, lageVon }, schutz = {}) {
  let laeuft = false;
  let nochmal = false;
  let uebernommeneStaende = 0;
  let lage = lageVon(aktuellerStand());

  // Meldung aus dem Strom: übernehmen; nur eine Meldung, die den Gegenstand ändert, überholt eine laufende Lesung.
  function beiMeldung(neuerStand) {
    const neueLage = lageVon(neuerStand);
    const aendertDenGegenstand = schutz.alleMeldungenZaehlen === true || neueLage !== lage;
    uebernimm(neuerStand);
    if (!aendertDenGegenstand) {
      return;
    }

    lage = neueLage;
    uebernommeneStaende += 1;
    if (laeuft && schutz.keinVormerkenBeiMeldung !== true) {
      nochmal = true;
    }
  }

  async function nachlesen() {
    if (laeuft && schutz.keinEinzelflug !== true) {
      if (schutz.keinMerker !== true) {
        nochmal = true;
      }

      return;
    }

    laeuft = true;
    const sichtVorher = sicht();
    const standVorher = uebernommeneStaende;
    let antwort;
    try {
      antwort = await lies();
    } catch {
      antwort = { status: 0 };
      if (schutz.laeuftBleibtNachAusnahme === true) {
        return;
      }
    }

    laeuft = false;
    let folgelesung = nochmal;
    nochmal = false;
    if (sicht() !== sichtVorher && schutz.keineSichtwache !== true) {
      return;
    }

    if (schutz.merkerNurBeiErfolg === true && antwort.status !== 200) {
      folgelesung = false;
    }

    if (antwort.status === 200) {
      const istUeberholt = uebernommeneStaende !== standVorher && schutz.keineUeberholtwache !== true;
      if (istUeberholt) {
        folgelesung = true;
      } else {
        lage = lageVon(antwort.inhalt);
        uebernimm(antwort.inhalt);
      }
    }

    if (folgelesung) {
      await nachlesen();
    }
  }

  return { nachlesen, beiMeldung };
}

// Suche beim Tippen: nur die Antwort zur zuletzt gestellten Frage zeichnet.
export function baueSuche({ frage, zeichne }, schutz = {}) {
  let aktuelleFrage = null;
  async function suche(eingabe) {
    aktuelleFrage = eingabe;
    const antwort = await frage(eingabe);
    if (aktuelleFrage !== eingabe && schutz.keinSchluesselvergleich !== true) {
      return;
    }

    zeichne(antwort);
  }

  return { suche };
}

// Naive Lösung (rot zu zeigen): je Meldung eine Lesung, jede Antwort wird gezeichnet.
export function baueNaiv({ lies, uebernimm }) {
  async function nachlesen() {
    const antwort = await lies();
    if (antwort.status === 200) {
      uebernimm(antwort.inhalt);
    }
  }

  return { nachlesen, beiMeldung: uebernimm };
}
