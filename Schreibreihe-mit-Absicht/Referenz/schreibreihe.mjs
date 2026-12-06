// Referenzlösung: Optimistische Schreibreihe mit Absicht statt Vorschau (JavaScript, Node 20, keine Abhängigkeiten).
// Ein Zug (Umordnen) trägt nur seine Absicht: "setze Zeile <id> vor/hinter den Nachbarn <ankerId>".
// Der Parameter, den der Server braucht (`nach` = Vorgänger), entsteht erst am Kopf der Sendereihe aus einem frisch gelesenen vollen Stand.

// ---------- Operationen (rein) ----------

// Legt die Züge der Reihe nach auf eine Zeilenliste. Ein Zug mit fehlender Zeile oder fehlendem Anker ändert nichts.
// Idempotent: ein bereits eingearbeiteter Zug ergibt dieselbe Liste noch einmal.
export function legeAuf(zeilen, zuege) {
  let liste = zeilen.slice();
  for (const zug of zuege) {
    const zeile = liste.find(eintrag => eintrag.id === zug.id);
    const ohne = liste.filter(eintrag => eintrag.id !== zug.id);
    const nachbar = ohne.findIndex(eintrag => eintrag.id === zug.anker.id);
    if (zeile === undefined || nachbar === -1) {
      continue;
    }

    ohne.splice(zug.anker.davor ? nachbar : nachbar + 1, 0, zeile);
    liste = ohne;
  }

  return liste;
}

// Der Vorgänger (`nach`; null = Anfang), hinter den der Server die Zeile setzen muss. `undefined`, wenn Zeile oder Nachbar fehlen.
export function bestimmeVorgaenger(zeilen, zug) {
  const hatZeile = zeilen.some(eintrag => eintrag.id === zug.id);
  const hatAnker = zeilen.some(eintrag => eintrag.id === zug.anker.id && eintrag.id !== zug.id);
  if (!hatZeile || !hatAnker) {
    return undefined;
  }

  const ergebnis = legeAuf(zeilen, [zug]);
  const stelle = ergebnis.findIndex(eintrag => eintrag.id === zug.id);
  return stelle > 0 ? ergebnis[stelle - 1].id : null;
}

// ---------- Integration ----------

// abh: { frageStand(): Promise<{status, zeilen}>, sende({id, nach}): Promise<{status}>, zeichne(zeilen) }
// schutz: Schalter für die Mutanten; leer = Referenz.
export function baueSchreibreihe(abh, schutz = {}) {
  const z = {
    server: [],             // zuletzt bestätigter/übernommener voller Stand
    anzeige: [],            // Vorschau = server + wartende Züge
    reihe: [],              // wartende Züge (nur Absicht)
    laeuft: false,
    angehalten: false,
    geste: false,
    zurueckgehalten: null,  // Fremdstand, der während der Geste ankam
    bestaetigt: 0,          // Zähler bestätigter Schreibungen
    uebernommen: 0,         // Zähler übernommener Fremdstände
    abgleichLaeuft: false,
  };

  function zeichne() {
    if (z.geste && !schutz.keinGestenschutz) {
      return;
    }

    abh.zeichne(z.anzeige);
  }

  function startAnzeige(stand) {
    z.server = stand;
    z.anzeige = schutz.keinAnkerReplay ? stand : legeAuf(stand, z.reihe);
  }

  function laden(stand) {
    startAnzeige(stand);
    zeichne();
  }

  function beiFremdstand(stand) {
    z.uebernommen += 1;
    if (z.geste && !schutz.keinGestenschutz) {
      z.zurueckgehalten = stand;
      return;
    }

    startAnzeige(stand);
    zeichne();
  }

  function ordne(id, ankerId, davor) {
    const zug = { id, anker: { id: ankerId, davor } };
    if (schutz.vorgaengerAusVorschau) {
      zug.nach = bestimmeVorgaenger(z.anzeige, zug);   // Mutant: Vorschau wird Eingabe
    }

    z.reihe.push(zug);
    z.anzeige = legeAuf(z.anzeige, [zug]);
    zeichne();
    arbeiteAb();
  }

  async function holeKopfstand() {
    if (schutz.keinFrischerStand) {
      return { status: 200, zeilen: z.server };        // Mutant: zuletzt bekannter Stand statt frischer Lesung
    }

    return abh.frageStand();
  }

  async function arbeiteAb() {
    if (z.laeuft || z.angehalten) {
      return;
    }

    z.laeuft = true;
    while (z.reihe.length > 0) {
      const zug = z.reihe[0];
      let nach;
      if (schutz.vorgaengerAusVorschau) {
        nach = zug.nach;
      } else {
        const stand = await holeKopfstand();
        if (stand.status !== 200) {
          z.angehalten = true;
          z.laeuft = false;
          return;
        }

        nach = bestimmeVorgaenger(stand.zeilen, zug);
        if (nach === undefined && !schutz.sendetOhneAnker) {
          z.reihe.shift();                              // Ziel weg: Absicht entfällt, nichts wird gesendet
          continue;
        }
      }

      const antwort = await abh.sende({ id: zug.id, nach: nach ?? null });
      if (antwort.status === 0 || antwort.status >= 500) {
        if (!schutz.keinAnhalten) {
          z.angehalten = true;
          z.laeuft = false;
          return;                                       // Zug bleibt vorn; „Erneut versuchen“ sendet ihn noch einmal
        }
      }

      if (antwort.status >= 400 && antwort.status < 500 && schutz.abgewieseneZuegeBleiben) {
        continue;                                       // Mutant: abgewiesener Zug bleibt in der Reihe
      }

      z.reihe.shift();
      if (antwort.status === 200) {
        z.bestaetigt += 1;
      }
    }

    z.laeuft = false;
    if (!schutz.keinAbgleich) {
      await gleicheAb();
    }
  }

  // Abgleich nach der Bestätigung: der Serverstand ersetzt die Vorschau. Überholt (Schreibung oder Fremdstand während der Lesung) → verwerfen, neu lesen.
  async function gleicheAb() {
    if (z.abgleichLaeuft) {
      return;
    }

    z.abgleichLaeuft = true;
    try {
      for (;;) {
        const bestaetigt = z.bestaetigt;
        const uebernommen = z.uebernommen;
        const stand = await abh.frageStand();
        if (stand.status !== 200 || z.reihe.length > 0) {
          return;                                       // neue Züge laufen: deren Ende gleicht selbst ab
        }

        const ueberholt = z.bestaetigt !== bestaetigt || z.uebernommen !== uebernommen;
        if (ueberholt && !schutz.keineUeberholtWache) {
          if (z.uebernommen !== uebernommen) {
            return;                                     // ein jüngerer Stand wurde übernommen: er gilt
          }

          continue;
        }

        startAnzeige(stand.zeilen);
        zeichne();
        return;
      }
    } finally {
      z.abgleichLaeuft = false;
    }
  }

  function versucheErneut() {
    z.angehalten = false;
    return arbeiteAb();
  }

  const geste = {
    beginne() {
      z.geste = true;
    },
    ende() {                                           // Ablegen oder Abbrechen: danach gilt der Serverstand
      z.geste = false;
      const stand = z.zurueckgehalten;
      z.zurueckgehalten = null;
      if (stand !== null) {
        startAnzeige(stand);
      }

      zeichne();
    },
  };

  return {
    laden, ordne, beiFremdstand, versucheErneut, geste,
    zustand: () => ({ anzeige: z.anzeige.map(e => e.id), reihe: z.reihe.length, angehalten: z.angehalten, laeuft: z.laeuft }),
  };
}

// ---------- Naive Lösung (rot) ----------
// Der Zug rechnet beim Ziehen aus der Vorschau den Vorgänger (`nach`) aus und sendet genau diese Zahl;
// ein Fremdstand ersetzt die Anzeige sofort (auch während der Geste) und lässt die wartenden Züge fallen.
export function baueNaiv(abh) {
  const z = { anzeige: [], reihe: [], laeuft: false, geste: false };
  async function arbeiteAb() {
    if (z.laeuft) {
      return;
    }

    z.laeuft = true;
    while (z.reihe.length > 0) {
      const zug = z.reihe.shift();
      await abh.sende({ id: zug.id, nach: zug.nach });
    }

    z.laeuft = false;
  }

  return {
    laden(stand) { z.anzeige = stand; abh.zeichne(z.anzeige); },
    ordne(id, ankerId, davor) {
      const zug = { id, anker: { id: ankerId, davor } };
      zug.nach = bestimmeVorgaenger(z.anzeige, zug);
      z.reihe.push(zug);
      z.anzeige = legeAuf(z.anzeige, [zug]);
      abh.zeichne(z.anzeige);
      arbeiteAb();
    },
    beiFremdstand(stand) { z.anzeige = stand; abh.zeichne(z.anzeige); },
    versucheErneut() {},
    geste: { beginne() { z.geste = true; }, ende() { z.geste = false; } },
    zustand: () => ({ anzeige: z.anzeige.map(e => e.id), reihe: z.reihe.length }),
  };
}
