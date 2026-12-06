# Optimistische Schreibreihe mit Absicht (Intent, not preview)

Englischer Alias: **Optimistic outbox with intent** — „Intent, not preview“, „rebased pending commands“.

Eine Oberfläche zeigt eine Änderung (Umordnen, Abhaken, Verschieben) **sofort** an, obwohl der Server sie noch nicht bestätigt hat. Die Schreibungen warten in einer **Sendereihe** (Outbox) und gehen strikt nacheinander hinaus. Während sie warten, kommen **fremde Stände** an: eine zweite Sitzung ordnet um, legt an, entfernt. Dieses Muster legt fest, **was ein wartender Zug enthält, woher die Parameter der Schreibung kommen, und was die Oberfläche während einer Geste zeichnen darf**.

Kurz: Ein Zug trägt nur seine **Absicht** („Zeile C vor Zeile B“), nie ein vorausberechnetes Ergebnis („nach=X“). Die Parameter, die der Server braucht, entstehen erst **am Kopf der Sendereihe** aus einem frisch gelesenen vollen Stand. Die Vorschau ist reine Anzeige; sie wird bei jedem Fremdstand aus Serverstand plus wartenden Absichten neu gebildet. Während einer Geste wird nicht gezeichnet. Nach dem Ende der Reihe gleicht ein Abgleich die Anzeige mit dem Server ab.

Verwandt: [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) (die Lesung nach dem Schreiben, Merker, Überholt-Wache — hier nicht doppelt beschrieben, sondern vorausgesetzt) und, auf der Server-Seite derselben Familie, das **bedingte UPDATE mit Rowcount / Optimistic Offline Lock** (siehe Abgrenzung, Abschnitt 11).

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (JavaScript geprobt, C#, SQL)
7. Gestenschutz im Detail
8. Anti-Beispiele aus der Praxis
9. Tests und Abnahme-Proben mit Mutanten
10. Fallstricke
11. Abgrenzung zu verwandten Mustern
12. Quellen
13. Herkunft

## 1. Problemstellung

Ordnen per Ziehen, Tastatur oder Menü soll sich anfühlen wie lokales Arbeiten: Die Zeile springt sofort, der Server wird im Hintergrund nachgeführt. Weil Schreibungen in Bedienreihenfolge ankommen müssen, warten sie in einer Reihe. Das öffnet ein Fenster, in dem drei Dinge schiefgehen können:

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Vorschau als Eingabe** | Beim Ziehen rechnet die Oberfläche aus der Vorschau den Parameter aus („setze C hinter X“) und legt ihn in die Reihe. Bevor er gesendet wird, ordnet eine zweite Sitzung X um. | Beide Schreibungen antworten 200; die Zeile landet an der falschen Stelle, und niemand merkt es. Der Fehler ist **still**: kein Fehlerstatus, nur ein falsches Ergebnis. |
| **Gespeicherter Zug verfälscht den nächsten** | Zug 1 ist gespeichert, seine Antwort noch unterwegs. Ein Fremdstand verschiebt den Nachbarn von Zug 1. Die Vorschau legt Zug 1 erneut auf und springt; Zug 2 rechnet seinen Parameter aus dieser gesprungenen Vorschau. | Server `A,C,D,B,E` (richtig), Vorschau `A,D,C,B,E` (falsch), Zug 2 sendet `nach=D` statt `nach=A`; Server danach `A,C,D,E,B` statt `A,E,C,D,B`. |
| **Neuzeichnen während der Geste** | Ein Fremdstand oder eine Antwort zeichnet die Liste neu, während der Nutzer eine Zeile hält. | Die Zeile unter dem Zeiger springt weg, der Griff (und sein Zeigerfang) wird durch ein neues DOM-Element ersetzt, das Loslassen geht ins Leere oder trifft das falsche Ziel. |

Dazu zwei Folgeformen, die im selben Zug auftreten:

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Fehlerpfad der Reihe** | Ein Zug scheitert (500, Netz). Die Reihe läuft weiter oder verliert den Zug. | Folgezüge werden gegen einen Stand gesendet, der den gescheiterten Zug nicht enthält; oder die Oberfläche zeigt eine Reihenfolge, die der Server nie bekam. |
| **Abgleich überschreibt Fremdstand** | Der Abgleich nach dem Ende der Reihe liest den Stand, während ein Fremdstand sichtbar wird; die ältere Antwort zeichnet zuletzt. | Eine schon sichtbare Fremdanlage verschwindet wieder (Wurzel wie in [Nachlesen](../Nachlesen-Latest-wins/README.md)). |

Gemeinsame Wurzel der ersten drei: Ein **abgeleiteter Wert** (die Vorschau) wird wie ein **Eingabewert** behandelt. Die Vorschau ist eine Rechnung über einen Stand, der zum Sendezeitpunkt nicht mehr gilt. Die Absicht des Nutzers („vor B“) dagegen bleibt wahr, solange B existiert.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf einer Teilaufgabe eines der folgenden Merkmale zutrifft:

- Eine Änderung wird **sofort angezeigt**, bevor der Server geantwortet hat („fühlt sich sofort an“, „ohne Wartezeit“, „optimistisch“).
- Schreibungen laufen **in Bedienreihenfolge nacheinander** (Sendereihe, Outbox, Warteschlange, „Erneut versuchen“).
- Der Schreibparameter ist ein **Nachbar, eine Position oder ein Index** („nach=…“, „position=3“), der aus der angezeigten Liste berechnet wird.
- **Mehrere Sitzungen** ändern denselben Gegenstand („auch wenn zwei Personen gleichzeitig ordnen“); Fremdstände kommen per Strom oder Abruf an.
- Die Anforderung nennt **Ziehen, Umordnen, Verschieben, Sortieren, Drag-and-drop**, oder **Abhaken mit sofortiger Wirkung**.
- Beim Neuzeichnen wird die Liste **neu aufgebaut** (innerHTML, Rendern aus dem Zustand), während der Nutzer **hält, zieht oder tippt**.
- Im Review fällt auf: Ein Parameter wird beim **Aufziehen der Aktion** berechnet und in einem Objekt der Reihe gespeichert; eine Funktion heißt `verschiebeNach…`, `berechneVorgaenger…` und wird vor dem Einreihen aufgerufen; ein Test setzt einen Fremdzug **nie zwischen Einreihen und Senden**.

## 3. Kontext

Typisch: Browser-Oberfläche (oder mobile App) mit REST-Schreibaufrufen, optional einem Ereignisstrom (Server-Sent Events), und einer Datenbank als Quelle der Wahrheit. Die Reihenfolge ist ein **Teil des Servers**, nicht der Oberfläche (Spalte `Position`, Vorgängerverweis, Rang-Schlüssel). Es gibt keine garantierte Sperre zwischen Lesen und Schreiben.

Voraussetzungen:

- Der Server kann den **vollen Stand** des Gegenstands jederzeit liefern (ein Aufruf, ein Stand mit allen Zeilen, in Reihenfolge).
- Jede Zeile hat eine **stabile Kennung** (Primärschlüssel, nie Position oder Name). Der Anker ist eine Kennung.
- Eine Schreibung ist **eine Absicht in einem Aufruf** (`PATCH` mit Ziel), keine Folge mehrerer Aufrufe.

Nicht gemeint: das Zusammenführen paralleler Textänderungen (CRDT, OT) und lokales Arbeiten ohne Server (Offline-first mit eigenem Verlauf). Dort ist die Absicht ebenfalls der Träger, das Verfahren ist aber ein anderes (siehe Abgrenzung).

## 4. Lösung

### 4.1 Bausteine

| Baustein | Aufgabe | Zustand |
|---|---|---|
| **Absicht** (intent) | Der wartende Zug besteht aus Art, Kennung der bewegten Zeile und **Anker** (Kennung des Nachbarn + Richtung `davor/dahinter`). Nie ein Index, nie `nach=…`. | `{ art, id, anker: { id, davor } }` |
| **Kopfauflösung** (resolve at head) | Erst wenn der Zug **an der Spitze der Sendereihe** steht, wird gelesen: voller Stand → Vorgänger bestimmen → senden. Der Parameter ist so jung wie möglich. | `bestimmeVorgaenger(stand, zug)` |
| **Vorschau aus Absichten** | Die Anzeige ist immer `Serverstand + wartende Absichten`, bei jedem Fremdstand **neu aufgelegt** (rebase), nie fortgeschrieben. | `legeAuf(stand, reihe)` |
| **Sendereihe** | Strikt nacheinander in Bedienreihenfolge; ein Zug verlässt die Reihe erst mit der Antwort. | `reihe[]`, `laeuft` |
| **Fehlerpfad** | 5xx/Netz: Reihe **hält an**, der Zug bleibt vorn, „Erneut versuchen“ sendet **denselben** Zug. 4xx (abgewiesen): der Zug verlässt die Reihe. Anker weg: Absicht entfällt, **nichts wird gesendet**. | `angehalten` |
| **Gestenschutz** | Während einer aktiven Geste wird nicht gezeichnet. Ein Fremdstand wird **zurückgehalten** und beim Ende der Geste (Ablegen **und** Abbrechen) übernommen. | `geste`, `zurueckgehalten` |
| **Abgleich** | Am Ende der Reihe: ein Lesen; der Serverstand ersetzt die Vorschau. Überholt (Fremdstand oder Schreibung während der Lesung): verwerfen — Regeln wie in [Nachlesen](../Nachlesen-Latest-wins/README.md). | `bestaetigt`, `uebernommen` (Zähler) |

### 4.2 Datenfluss

```text
Nutzer: ordne(C, vor B)
   |
   v
Absicht { id: C, anker: { id: B, davor: true } } -> reihe        Vorschau = legeAuf(Anzeige, [Absicht]) -> zeichnen (außer während Geste)
   |
   v   ... Sendereihe arbeitet Zug für Zug ab ...
Kopf der Reihe:  GET voller Stand
   |
   v
bestimmeVorgaenger(Stand, Absicht)
   |-- undefined (Anker oder Zeile fehlt) --> Absicht entfällt, nichts senden, nächster Zug
   |-- nach (Kennung oder null = Anfang)  --> PATCH { nach }
   v
Antwort
   |-- 200        --> Zug aus der Reihe, bestaetigt++
   |-- 4xx        --> Zug aus der Reihe (abgewiesen), Meldung
   |-- 5xx / Netz --> Reihe hält an, Zug bleibt vorn, "Erneut versuchen"
   v
Reihe leer --> Abgleich (GET, nicht überholt -> Serverstand ersetzt Vorschau)

Fremdstand (Strom/Abruf) zu jeder Zeit:
   Geste aktiv?  ja -> zurückhalten; Ende der Geste: übernehmen (Ablegen und Abbrechen)
                 nein -> Anzeige = legeAuf(Fremdstand, wartende Absichten), zeichnen
```

### 4.3 Aufbau nach IOSP

- **Integration**: `baueSchreibreihe` — Einreihen, Abarbeiten (Kopf lesen → bestimmen → senden → Reihe fortschreiben), Abgleich.
- **Operationen** (rein, einzeln testbar): `legeAuf(zeilen, zuege)`, `bestimmeVorgaenger(zeilen, zug)`, `istUeberholt(zaehler)`.
- **Daten**: `{ server, anzeige, reihe, geste, zurueckgehalten, bestaetigt, uebernommen }` — ein Zustand je Gegenstand.
- **Ressourcen/Adapter**: `frageStand()`, `sende()`, `zeichne()` werden hineingereicht. Der Test ersetzt sie durch einen Halter-Server (Abschnitt 9).

### 4.4 Warum die Absicht der richtige Träger ist

Eine Absicht ist **idempotent gegenüber dem Stand, auf den sie gelegt wird**, solange ihr Anker existiert: „C vor B“ ergibt auf jedem Stand mit B dieselbe Beziehung. Ein Ergebnis („hinter X“) ist es nicht: X kann inzwischen weit weg sein. Das ist die Grundidee von Replicache: Mutationen tragen „exactly the information the server needs to execute the mutator“ (Name und Argumente), keine Ergebnisse; beim Eintreffen eines neuen Serverstands wird zurückgespult, der Stand übernommen und die wartenden Mutationen werden **neu ausgeführt**; „it’s possible and common for mutations to calculate a different effect when they run during rebase“ (Quelle 1). React `useOptimistic` zeigt dieselbe Form im Kleinen: Der Reducer wird mit dem neuen Basiswert **erneut** ausgeführt, „this keeps your optimistic additions on top of the latest data“ (Quelle 3). Ein Updater `prev => …` würde nur den Stand vom Start der Transition sehen.

### 4.5 Grenze der Idempotenz (wichtig)

Das erneute Auflegen eines Zugs, der schon **im Flug oder gespeichert** ist, ist nur dann folgenlos, wenn der Fremdstand den Anker nicht bewegt hat. Hat die zweite Sitzung den Anker seitdem verschoben, **springt die Vorschau** (Beispiel 8.2). Das ist hinnehmbar, **solange die Vorschau nichts außer Anzeige ist**: Die Schreibung bildet ihren Parameter am Kopf aus dem frischen Stand, und der Abgleich am Ende richtet die Anzeige. Wer die Vorschau trotzdem als Eingabe nutzt, erbt jeden Sprung.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A. Absicht mit Anker, Parameter am Kopf aus frischem GET** (Referenz) | Server nimmt `nach` (Vorgänger) oder Position; ein Stand pro Gegenstand. | Ein zusätzlicher Lesevorgang je Zug; ein **Restfenster** zwischen GET und PATCH bleibt (siehe C). |
| **B. Kopfauflösung aus dem zuletzt bestätigten vollen Stand** (ohne eigenen GET) | Strom liefert bei jeder Änderung den vollen Stand; Last zählt. | Nur so frisch wie der Strom; der Fehler tritt ohne Meldung wieder auf (Mutant `keinFrischerStand`). |
| **C. Server löst den Anker auf** (`PATCH { anker: B, davor: true }`) | Server darf die Schreibsprache bestimmen. | Schließt das Restfenster, weil Lesen und Schreiben in **einer** Transaktion liegen; Server-Aufwand und Vertrag. Siehe SQL-Beispiel 6.3, nicht geprobt. |
| **D. Bedingte Schreibung** (Versionsvergleich, `If-Match`, `UPDATE … WHERE Version = @erwartet`) | Konflikte sollen **sichtbar** werden statt still zu verlieren. | Gehört zur Server-Seite derselben Familie; ersetzt **nicht** die Absicht (sie verhindert nur, dass der falsche Parameter ohne Hinweis gilt). |
| **E. Lokal gespeicherte Absichten mit Mutator-Wiederholung** (Replicache-Art) | Offline-Arbeit, viele wartende Absichten verschiedener Art. | Eigene Laufzeit mit Mutatoren; für eine einzelne Liste Überbau. |
| **F. Pessimistisch** (nichts anzeigen, bis bestätigt) | Selten bedient, Fehler teuer. | Oberfläche wirkt träge; kein Muster nötig. |
| **G. Absicht als Ereignis** (Command Message / Event) | Verlauf, Rückgängig, Auditierung. | Das Ereignis trägt zusätzlich, was zum Wiederherstellen nötig ist (siehe Nachlesen, Abschnitt 7). |

## 6. Beispiele

Die Beispiele sind aus den Korrekturen der Praxis abgeleitet. **JavaScript ist geprobt** (Referenz und Tests in [`Referenz/`](Referenz/), Node 20, deterministisch, ohne Wartezeiten). **C# und SQL sind nicht geprobt**, sie zeigen die Form.

### 6.1 JavaScript (geprobt)

Operationen, gekürzt aus [`Referenz/schreibreihe.mjs`](Referenz/schreibreihe.mjs):

```js
// Legt Absichten der Reihe nach auf eine Liste. Fehlt Zeile oder Anker, bleibt die Liste unverändert.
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

// Der Vorgänger, hinter den der Server die Zeile setzen muss; null = Anfang; undefined = Ziel fehlt.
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
```

Integration (Kern der Reihe):

```js
function ordne(id, ankerId, davor) {
  const zug = { id, anker: { id: ankerId, davor } };   // Absicht, kein "nach"
  z.reihe.push(zug);
  z.anzeige = legeAuf(z.anzeige, [zug]);               // Vorschau sofort
  zeichne();
  arbeiteAb();
}

async function arbeiteAb() {
  if (z.laeuft || z.angehalten) return;
  z.laeuft = true;
  while (z.reihe.length > 0) {
    const zug = z.reihe[0];
    const stand = await abh.frageStand();               // Kopf: frischer voller Stand
    if (stand.status !== 200) { z.angehalten = true; z.laeuft = false; return; }
    const nach = bestimmeVorgaenger(stand.zeilen, zug);
    if (nach === undefined) { z.reihe.shift(); continue; }       // Ziel weg: nichts senden
    const antwort = await abh.sende({ id: zug.id, nach });
    if (antwort.status === 0 || antwort.status >= 500) { z.angehalten = true; z.laeuft = false; return; }
    z.reihe.shift();                                    // 200 und 4xx verlassen die Reihe
    if (antwort.status === 200) z.bestaetigt += 1;
  }
  z.laeuft = false;
  await gleicheAb();
}

function beiFremdstand(stand) {
  z.uebernommen += 1;
  if (z.geste) { z.zurueckgehalten = stand; return; }   // Gestenschutz
  z.server = stand;
  z.anzeige = legeAuf(stand, z.reihe);                  // neu auflegen, nie fortschreiben
  zeichne();
}
```

Gestenschutz an der Oberfläche (Browser, nicht geprobt; die Referenz prüft die Zustandsmaschine):

```js
griff.addEventListener("pointerdown", e => {
  griff.setPointerCapture(e.pointerId);
  reihe.geste.beginne();                // ab hier zeichnet niemand mehr
});
const ende = () => reihe.geste.ende();  // zeichnet einmal: Serverstand + wartende Absichten
griff.addEventListener("pointerup", e => { ordneNachDemZiel(e); ende(); });
griff.addEventListener("pointercancel", ende);
window.addEventListener("keydown", e => { if (e.key === "Escape") ende(); });
```

### 6.2 C# (nicht geprobt)

Gleiche Form in einer Blazor- oder WPF-Oberfläche oder einem Dienst mit lokaler Warteschlange. Die Absicht ist ein unveränderlicher Datensatz, die Auflösung eine reine Funktion:

```csharp
public sealed record Anker(Guid Id, bool Davor);
public sealed record Zug(Guid Id, Anker Anker);

public static class Vorgaengerbestimmung
{
    // Der Vorgänger, hinter den der Server die Zeile setzen muss; null = Anfang; Fehlt = Zeile oder Anker nicht mehr da.
    public static Vorgaenger Bestimme(IReadOnlyList<Guid> reihenfolge, Zug zug)
    {
        var ohne = reihenfolge.Where(id => id != zug.Id).ToList();
        var nachbar = ohne.IndexOf(zug.Anker.Id);
        if (!reihenfolge.Contains(zug.Id) || nachbar < 0)
        {
            return Vorgaenger.Fehlt;
        }

        var stelle = zug.Anker.Davor ? nachbar : nachbar + 1;
        return stelle > 0 ? Vorgaenger.Hinter(ohne[stelle - 1]) : Vorgaenger.Anfang;
    }
}

public async Task ArbeiteAbAsync(CancellationToken abbruch)
{
    while (_reihe.TryPeek(out var zug))
    {
        var stand = await _quelle.LeseVollenStandAsync(abbruch);          // Kopf: frischer Stand
        var vorgaenger = Vorgaengerbestimmung.Bestimme(stand.Reihenfolge, zug);
        if (vorgaenger == Vorgaenger.Fehlt) { _reihe.TryDequeue(out _); continue; }

        var ergebnis = await _senke.VerschiebeAsync(zug.Id, vorgaenger, abbruch);
        if (ergebnis.IstUnbestaetigt) { _angehalten = true; return; }     // Zug bleibt vorn
        _reihe.TryDequeue(out _);                                          // bestätigt oder abgewiesen
    }
}
```

Server-Seite (aus dem Fall, Sprache der Schreibung): Der Server nimmt `nach` als Kennung des Vorgängers und rechnet daraus eine Zielstelle; ein unbekannter Vorgänger ist ein **eigener Ergebnisfall** (`NachUnbekannt`), nicht ein stilles Ende. Das ist der Fehlerpfad, den die Oberfläche braucht, um zu erkennen, dass sich der Stand geändert hat:

```csharp
internal sealed record Zielstelle(int Position, Guid? Nach)
{
    public static readonly Zielstelle Keine = new(-1, null);   // kein Ziel genannt
    public static readonly Zielstelle AmAnfang = new(0, null);
    public bool IstGenannt => Position >= 0;
}
```

### 6.3 SQL (nicht geprobt)

Reihenfolge als lückenlose, eindeutige Spalte `Position` je Gegenstand (Tabelle mit `UNIQUE (AufgabeId, Position)`). Variante C: Der Server löst den Anker **in der Transaktion** auf, damit zwischen Lesen und Schreiben kein Fremdzug liegt:

```sql
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- Aufgabe sperren: ein Ordnen je Aufgabe zur Zeit, Lesen und Schreiben in derselben Sperre
DECLARE @Anzahl int = (SELECT COUNT(*) FROM dbo.AufgabeTeilaufgabe WITH (UPDLOCK, HOLDLOCK) WHERE AufgabeId = @AufgabeId);

DECLARE @AlteStelle int = (SELECT Position FROM dbo.AufgabeTeilaufgabe WHERE AufgabeId = @AufgabeId AND Id = @Id);
DECLARE @AnkerStelle int = (SELECT Position FROM dbo.AufgabeTeilaufgabe WHERE AufgabeId = @AufgabeId AND Id = @AnkerId);

IF @AlteStelle IS NULL OR @AnkerStelle IS NULL
BEGIN
    ROLLBACK TRANSACTION;
    SELECT N'AnkerUnbekannt' AS Ausgang;                -- die Oberfläche liest nach, die Absicht entfällt
    RETURN;
END;

-- Zielstelle nach dem Herausnehmen: davor = Stelle des Ankers, dahinter = Stelle + 1 (je nach Richtung der alten Stelle verschoben)
DECLARE @Ziel int = CASE WHEN @Davor = 1 THEN @AnkerStelle ELSE @AnkerStelle + 1 END;
IF @AlteStelle < @Ziel SET @Ziel -= 1;

IF @Ziel <> @AlteStelle
BEGIN
    -- über eine freie Hilfsstelle hinter dem Ende (CHECK Position >= 1 bleibt gültig), damit UNIQUE (AufgabeId, Position) nie verletzt wird
    UPDATE dbo.AufgabeTeilaufgabe SET Position = @Anzahl + 1 WHERE AufgabeId = @AufgabeId AND Id = @Id;

    UPDATE dbo.AufgabeTeilaufgabe
    SET    Position = Position + CASE WHEN @AlteStelle < @Ziel THEN -1 ELSE 1 END
    WHERE  AufgabeId = @AufgabeId
      AND  Id <> @Id
      AND  Position BETWEEN CASE WHEN @AlteStelle < @Ziel THEN @AlteStelle + 1 ELSE @Ziel END
                        AND CASE WHEN @AlteStelle < @Ziel THEN @Ziel ELSE @AlteStelle - 1 END;

    UPDATE dbo.AufgabeTeilaufgabe SET Position = @Ziel WHERE AufgabeId = @AufgabeId AND Id = @Id;
END;

COMMIT TRANSACTION;
SELECT N'Verschoben' AS Ausgang;
```

(Das Verschieben unter einer Eindeutigkeitsbeschränkung braucht je nach Engine eine Hilfsstelle oder ein aufgeschobenes Prüfen; das Beispiel zeigt die Form. Die bedingte Schreibung über `Version` und die Rowcount-Prüfung gehören zur Server-Seite der Familie.)

Die Vorgänger-Sprache der bestehenden Schnittstelle (`nach` = Kennung, `null` = Anfang) bleibt gültig; der Server rechnet sie wie oben in eine Stelle um. Wichtig für das Muster ist nur, **wer** rechnet: der Client am Kopf der Reihe aus einem frischen Stand (A), oder der Server in der Transaktion aus dem Anker (C).

## 7. Gestenschutz im Detail

Eine Geste (Ziehen, Halten, Tippen) hat einen Zeiger, der sich an ein DOM-Element **heftet** (`setPointerCapture`, MDN: Folgeereignisse gehen an das Zielelement, bis der Zeiger freigegeben oder `pointerup` ausgelöst wird; Quelle 4). Wird die Liste neu aufgebaut, ist das Element ein **anderes**: Der Zeigerfang geht verloren, `pointerup` kommt nicht mehr an, das Ziel unter dem Zeiger hat sich verschoben.

Regeln aus der Praxis:

1. **In der Geste nicht zeichnen**, auch nicht „nur die Zeilen darunter“. Die Zeichenfunktion prüft den Zustand `geste.aktiv` und kehrt zurück.
2. **Fremdstände zurückhalten, nicht verwerfen.** Der Zwischenspeicher hält den **jüngsten** Stand; er überlebt einen Sichtwechsel nicht (siehe Nachlesen: Sicht-Wache).
3. **Jedes Ende der Geste zeichnet selbst**: Ablegen, `pointercancel`, `Escape`, Fokusverlust. Wer nur `pointerup` behandelt, lässt nach einem Abbruch die Liste mit zurückgehaltenem Stand stehen.
4. **Ablegen** reiht die Absicht ein und übernimmt den zurückgehaltenen Stand danach; die Vorschau legt die wartenden Absichten auf diesen Stand.
5. **Abbrechen** reiht nichts ein; der zurückgehaltene Stand wird ohne Schreibung übernommen. (Ein Fall im Befund: Abbrechen mit zurückgehaltenem Stand schrieb nicht, übernahm den Stand aber nur bei `pointercancel`, nicht bei `Escape`.)
6. **Tastatur und Menü** haben keine Geste im Sinne des Zeigers, brauchen aber denselben Fokusschutz: nach dem Zeichnen bleibt der Fokus am bewegten Element (Fokusziel beschreiben, nicht „das Element“; nie auf `body`).

## 8. Anti-Beispiele aus der Praxis

Jedes Beispiel ist ein echter Befund aus einer Nacharbeits-Runde. „Heute rot“ nennt die Abnahme-Probe, mit der er gefunden wurde. Belege sind Laufberichte der Reviews und der Nacharbeiten derselben Anwendung (siehe Herkunft).

| # | Anti-Beispiel | Warum falsch | Gegenmittel im Muster |
|---|---|---|---|
| 8.1 | **Fremdzug verfälscht wartenden Zug** (Review 1). Der Zug berechnete beim Aufziehen den Vorgänger `X` aus der Vorschau `A,X,B,Y,C,D` (X und Y ausgeblendet) und legte `{ nach: X }` in die Reihe. Eine zweite Sitzung verschob X hinter D, bevor der Zug dran war. | Beide PATCH antworten 200, `C` landet an der falschen Stelle. Kein Fehler, nur ein falsches Ergebnis. Test grün, weil kein Test zwischen Einreihen und Senden einen Fremdzug setzte. | Absicht mit Anker; `nach` am Kopf aus frischem Stand (S1, Mutant `vorgaengerAusVorschau`). |
| 8.2 | **Gespeicherter Zug verfälscht den nächsten** (Review 2). Bei `A,B,C,D,E`: C vor B gespeichert, Antwort gehalten; E vor C gezogen; die zweite Sitzung verschiebt B hinter D. Die Vorschau legte den noch nicht bestätigten Zug erneut auf (`A,D,C,B,E`), der nächste Zug sendete `nach=D`. | Server `A,C,D,E,B` statt `A,E,C,D,B`; auch mit echter SQL-Datenbank bestätigt. Erneutes Auflegen eines gespeicherten Zugs ist nicht idempotent, wenn der Anker sich bewegt hat (Abschnitt 4.5). | Parameter nie aus der Vorschau; am Kopf frisch lesen (S2). |
| 8.3 | **Liste springt beim Ziehen** (Review 2). Ein Fremdstand (D hinter A) zeichnete die Liste neu, während E über C gehalten wurde. | Heute rot: Liste `A,D,C,B,E` unter dem Zeiger statt `A,C,B,D,E`. Der Griff wurde ausgetauscht, `pointerup` ging verloren; das Ziel verschob sich unter dem Zeiger. | Gestenschutz: nicht zeichnen; Fremdstand zurückhalten; Ende der Geste zeichnet (S5). |
| 8.4 | **Signal-Nachlesen zeichnet während eines gehaltenen Zugs oder nach Boardwechsel** (Karte mit Spalten, M2). Lesung für unbekannte Signale zeichnete Bahnen sofort nach dem GET, vor dem Ende des Zugs, in der Sicht, die beim Eintreffen (nicht beim Start) galt. | Heute rot: in beiden Varianten wurde eine Bahn gezeichnet. | Zeichnen erst nach dem Ende der Geste; Sicht-Wache (Nachlesen); Test mit gehaltener Antwort. |
| 8.5 | **Wiederholungsweg verdeckt** (Review 1). Eine Zeile mit Fehlermeldung wurde durch Ausblenden (Filter) mit versteckt; „Erneut versuchen“ nicht erreichbar, die Sendereihe stand. | Nach 500 oder Netzabbruch beim Abhaken blieb die Reihe angehalten, ohne dass der Nutzer es sehen oder beheben konnte. | Zeile mit Meldung bleibt immer sichtbar (S7); Fehlerpfad der Reihe ist Teil des Musters. |
| 8.6 | **Schluss-GET überschreibt Fremdanlage** (Review 3). Der Abgleich nach der Reihe prüfte nur eigene Bestätigungen, nicht übernommene Fremdstände. | Fremdanlage D war sichtbar und verschwand wieder; Server hatte D weiter. | Überholt-Wache mit Zähler (S11; Details in Nachlesen). |
| 8.7 | **Unbegrenzte Folgelesungen** (Review 4) und **Merker verloren bei Fehlerantwort** (Review 5). Jede überholte Antwort startete eine neue Lesung; die Korrektur löschte den Merker und kehrte bei jeder Antwort ≠ 200 zurück. | 30 Titeländerungen erzeugten 30 zusätzliche Lesungen. Nach 500 am Schluss-GET blieb die Vorschau `C,A,B` stehen, statt `B,C,A` zu zeigen. | Einzelflug, Merker überlebt Fehler, Änderungsfilter: [Nachlesen](../Nachlesen-Latest-wins/README.md). Beachte: Dieses Anti-Beispiel gehört dorthin; hier zählt, dass der **Abgleich** Teil der Reihe ist und dieselben Regeln braucht. |
| 8.8 | **Sendereihe mit Fehlerpfad ohne Beweis** (Sendereihe der Teilaufgaben, Karte davor). Nach `409 → 503` blieb ein Entwurf ohne Meldung hängen; „Verwerfen“ machte eine gescheiterte Aktion erneut sendbar; eine Bewegung hinter einer abgewiesenen Anlage blieb in der Reihe. | Aus der Reihe genommene Aktion, dann scheitert der zweite Schritt **still**. Die Reihe hat mehr Zustände (angehalten, im Flug, abgewiesen), als ein Happy-Path-Test sieht. | Fehlerpfade je Zugart prüfen (S7–S9); Mutanten `keinAnhalten`, `abgewieseneZuegeBleiben`. |
| 8.9 | **Test erzwingt die Überlappung nicht, sondern erwartet sie.** Browsertests mit echter Zeit blieben grün, obwohl der Fremdzug nie zwischen Einreihen und Senden lag. | Der Schutz hätte fehlen können, ohne dass ein Test rot wurde. | Halter am Transport: Antwort halten, Fremdzug schreiben, freigeben (S1–S3); Mutant muss rot werden. |

## 9. Tests und Abnahme-Proben mit Mutanten

### 9.1 Prinzip: den Fremdzug in das Fenster legen, nicht abwarten

Der **Server-Halter** ersetzt die Schreibseite: `PATCH` wird protokolliert, **speichert sofort**, hält die **Antwort** aber, bis der Test sie freigibt (`gibPatch`). Damit lässt sich genau das Fenster erzeugen, das in der Praxis gefehlt hat: *gespeichert, aber noch nicht bestätigt* und *eingereiht, aber noch nicht gesendet*. Die zweite Sitzung ist `server.fremd(id, nach)` direkt am Server. Gezählt werden Aufrufe und Parameter, nicht Zeit. Im Browsertest sitzt der Halter am Transport (Antwort abfangen), die zweite Sitzung schreibt über die API, und eine SQL-Gegenprobe prüft die Reihenfolge in der Datenbank.

### 9.2 Testfälle (Referenz: [`Referenz/schreibreihe.test.mjs`](Referenz/schreibreihe.test.mjs))

| Nr | Probe | Erwartung |
|---|---|---|
| O1 | `legeAuf` zweimal; fehlender Anker | gleiches Ergebnis; Liste unverändert |
| O2 | `bestimmeVorgaenger` Anfang, Mitte, Ende, fehlender Anker | `null`, Kennung, Kennung, `undefined` |
| S1 | Zug hält die Reihe; C vor B wartet; zweite Sitzung: X hinter D bzw. X nach vorn | PATCH für C sendet `nach=A`, nicht `X`/`D` |
| S2 | C vor B gespeichert, Antwort gehalten; Fremdzug von B; Meldung kommt an (Vorschau springt); E vor C | PATCH für E sendet `nach=A`; Server `A,E,C,D,B` |
| S3 | Fremdzug **ohne** Meldung (kein `beiFremdstand`) | der Kopf liest frisch und sendet den richtigen Vorgänger |
| S4 | Vorschau sofort; Fremdanlage bei wartendem Zug | Vorschau enthält die wartenden Züge auf dem neuen Stand |
| S5 | Fremdstand während der Geste; Ablegen bzw. Abbrechen | während der Geste keine Zeichnung; danach genau eine mit dem Serverstand |
| S6 | drei Züge hintereinander, Antworten gehalten | nie zwei PATCH gleichzeitig; Bedienreihenfolge |
| S7 | erste Antwort 500; „Erneut versuchen“ | Reihe hält an, Zug bleibt vorn; derselbe Zug wird genau einmal wiederholt; danach der nächste |
| S8 | Anker wird entfernt, bevor der Zug dran ist | kein PATCH; Zug verlässt die Reihe |
| S9 | Antwort 409 | Zug verlässt die Reihe, Rest läuft |
| S10 | Reihenende | genau ein Abgleich; danach keine Lesung mehr |
| S11 | Fremdanlage kommt während des Abgleichs; ältere Antwort wird freigegeben | Fremdanlage bleibt sichtbar |

Zusätzlich auf den oberen Ebenen: ein Browserlauf mit **echter Datenbank** je Befund (Fremdzug über die API zwischen Einreihen und Senden; Ergebnis per SQL gegenprüfen, nicht nur die Anzeige), Ziehgeste mit `pointerup` **und** `pointercancel` **und** `Escape`, Filter an/aus (ausgeblendete Zeilen als Anker).

### 9.3 Mutanten (Ergebnis der Probe, 2026-12-06, Node 20)

`Referenz/mutanten.sh` spielt Referenz, naive Lösung und je einen Mutanten gegen die Tests.

| Lösung / Schutzmechanismus | Mutant | gefangen von |
|---|---|---|
| Referenz | — | 15/15 grün |
| naive Lösung (`nach` aus der Vorschau beim Einreihen, Fremdstand ersetzt Anzeige sofort, auch in der Geste, keine Wiederholung, kein Abgleich) | `baueNaiv` | rot: S1 (beide), S3, S4, S5 (beide), S7, S8, S10, S11 — 10 von 15 rot |
| Absicht statt Vorschau (Parameter aus der Vorschau beim Einreihen) | `vorgaengerAusVorschau` | S1 (beide), S2, S3, S8, S10 |
| Kopfauflösung aus frischem Stand | `keinFrischerStand` | S1 (beide), S3, S8, S10 |
| Vorschau neu auflegen bei Fremdstand | `keinAnkerReplay` | S4 |
| Gestenschutz | `keinGestenschutz` | S5 (beide) |
| Fehlerpfad: Halten bei 5xx/Netz | `keinAnhalten` | S7 |
| Anker weg: nichts senden | `sendetOhneAnker` | S8 |
| Abgewiesener Zug verlässt die Reihe | `abgewieseneZuegeBleiben` | S9 |
| Abgleich am Ende | `keinAbgleich` | S10, S11 |
| Überholt-Wache im Abgleich | `keineUeberholtWache` | S11 |

Zwei Befunde der Probe:

- **Der erste Entwurf von S2 fing den Mutanten `vorgaengerAusVorschau` nicht.** Lag der Fremdzug direkt nach dem Einreihen, ohne dass die Vorschau durch die Meldung sprang, berechnete die Vorschau zufällig denselben `nach=A`. Erst die Folge *gespeicherter Zug, Fremdzug des Ankers, Meldung kommt an (Vorschau springt auf `A,D,C,B,E`), dann der nächste Zug* trennt Original und Mutant (`nach=D`). Die naive Lösung besteht S2 weiterhin (sie legt wartende Züge nicht neu auf, die Vorschau springt nicht); sie fällt an S1.
- **Zwei Schutzlinien, eine Lücke**: `keinFrischerStand` (kein eigener GET) wird von S1 und S3 gefangen, aber nicht von S2, weil dort die Meldung den bekannten Stand schon aktualisiert hat. Wer die Kopfauflösung aus dem Strom speist (Variante B), muss S3 (Fremdzug **ohne** Meldung) behalten; ohne S3 sähe Variante B richtig aus.

### 9.4 Abnahme-Proben wörtlich

1. Zug hält die Reihe; C vor B wartet; zweite Sitzung ordnet den Nachbarn um (nach vorn / hinter D); freigeben: C sendet den Vorgänger von B im **Serverstand**; SQL-Gegenprobe zeigt die richtige Reihenfolge.
2. C vor B gespeichert, Antwort gehalten; Fremdzug des Ankers; E vor C: PATCH für E trägt `nach=A`, Server `A,E,C,D,B`.
3. E über C ziehen und halten, Fremdzug von außen: bis zum Loslassen bleibt `A,C,B,D,E` unter dem Zeiger; `pointerup`, `pointercancel` und `Escape` übernehmen danach den Serverstand (mit Wartezug: 3 PATCH, ohne: kein Schreiben).
4. Abhaken scheitert mit 500 oder Netzabbruch: Meldung und „Erneut versuchen“ erreichbar, auch bei aktivem Filter; Wiederholen sendet genau einmal.
5. Anker verschwindet: **kein** PATCH.
6. Abgleich-Antwort aus der Zeit vor einer sichtbaren Fremdanlage freigeben: Fremdanlage bleibt.
7. Mutant `vorgaengerAusVorschau` und `keinGestenschutz` entfernt: mindestens ein Test rot; dokumentieren, welcher.

## 10. Fallstricke

- **Die Vorschau als Eingabe.** Jede Funktion, die aus der Anzeige einen Schreibparameter ableitet, ist verdächtig. Prüffrage im Review: *Aus welchem Stand ist dieser Wert berechnet, und wie alt ist er zum Zeitpunkt der Schreibung?*
- **`nach` in das Zugobjekt legen.** Schon das Feld im Zug (`zug.nach`) ist das Zeichen, dass der Parameter zu früh gebildet wird. Der Zug trägt `anker`.
- **Absicht ohne Existenzprüfung.** Der Anker kann verschwinden. Ohne Fallunterscheidung (`undefined`) sendet die Reihe `null` und setzt die Zeile an den Anfang.
- **Idempotenz überschätzen** (Abschnitt 4.5): Das Auflegen eines gespeicherten Zugs auf einen Fremdstand ist nur sicher, solange der Anker steht. Gegenmittel: Parameter am Kopf aus dem frischen Stand, nicht aus der Vorschau.
- **Gestenschutz nur für `pointerup`.** `pointercancel`, `Escape` und `lostpointercapture` sind Enden, die ebenfalls zeichnen müssen. Sonst bleibt der zurückgehaltene Stand liegen.
- **Während der Geste „nur ein bisschen“ zeichnen.** Schon ein Neuaufbau der Zeilenliste tauscht das Element unter dem Zeiger. Entweder gar nicht zeichnen oder an Ort und Stelle patchen (Variante, gewartet nicht empfohlen).
- **Filter und Anker.** Ist der Anker ausgeblendet (gefiltert), muss er trotzdem aufgelöst werden: Die Reihenfolge kennt alle Zeilen, nur die Anzeige filtert. Der Anker ist der **sichtbare Nachbar**, den der Nutzer wählte, aufgelöst im **vollen** Stand.
- **Fehlerpfad nur im Kopf.** 500, Netz, 409, 403, verschwundener Anker, abgewiesene Anlage vor einem Zug: je ein Test (S7–S9). Aus der Reihe genommene Aktion mit gescheitertem zweiten Schritt ist die häufigste stille Falle.
- **Kein Restfenster behaupten, das es nicht gibt.** Zwischen dem Lesen am Kopf und dem Schreiben kann sich noch etwas ändern (Variante A/B). Entweder benennen und akzeptieren, oder Variante C/D. Eine bedingte Schreibung (Version) macht den Rest **sichtbar**.
- **Abgleich ohne Überholt-Wache.** Die Schlusslesung gehört zur Reihe (8.6, 8.7); sie zeichnet nur, wenn nichts dazwischen übernommen wurde.
- **Test ohne Fremdzug im Fenster.** Siehe 8.9. Der Mutant ist der Prüfstein.
- **Uhr als Ordnung.** Wartezeiten und Zeitstempel ordnen nichts. Zähler, Kennungen, Halter.

## 11. Abgrenzung zu verwandten Mustern

| Muster | Unterschied |
|---|---|
| [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) | Regelt die **Lesung** (wann, wie viele, welche Antwort zeichnen darf). Dieses Muster regelt die **Schreibung**; sein Abgleich am Ende der Reihe ist ein Nachlesen und nutzt dessen Regeln. |
| **Optimistic Offline Lock** (Fowler) / bedingtes UPDATE | Server-Seite derselben Familie: macht einen Konflikt **sichtbar** (Version, Rowcount). Dieses Muster sorgt dafür, dass der Client keinen **veralteten Parameter** sendet; beides ergänzt sich (Variante D). |
| **Command** / **Command Message** (GoF, EIP) | Die Absicht ist ein Befehl: ein Objekt, das beschreibt, **was** geschehen soll, nicht das Ergebnis. Dieses Muster legt fest, wie er **gegen wechselnde Stände** ausgeführt wird (am Kopf der Reihe). |
| **Transactional Outbox** | Zuverlässiges Veröffentlichen aus der Datenbank. Gleiche Form (geordnete Warteschlange, Wiederholung), anderer Ort: hier die Oberfläche vor dem Server, dort der Server vor dem Broker. |
| **Rebase / Mutator-Replay** (Replicache) | Dieselbe Idee in einer größeren Laufzeit. Das Muster hier ist die Kleinform für eine Liste ohne eigene Bibliothek. |
| **Operational Transformation / CRDT** | Fügt gleichzeitige Änderungen **ohne** Server als Schiedsrichter zusammen. Hier bleibt der Server autoritativ; der Client legt Absichten auf seinen Stand. |
| **Optimistic UI** (React `useOptimistic`, TanStack Query `onMutate`) | Technische Ausprägung der Sofortanzeige. `useOptimistic` mit Reducer **ist** die Vorschau aus Absichten (Abschnitt 4.4); die Varianten mit Momentaufnahme/Rollback (`getQueryData`/`setQueryData`) fallen unter „Vorschau als Eingabe“, wenn aus dem Schnappschuss Parameter gebildet werden. |
| **Compensating Transaction** | Rückgängig als neue Handlung (siehe Nachlesen, Abschnitt 7). Gegenstück zur Absicht: dort wird zurückgenommen, hier vorwärts ausgeführt. |

## 12. Quellen

Abruf jeweils 2026-12-06.

1. Replicache-Dokumentation, **How Replicache Works** — Mutationen als Name und Argumente, Rebase: Zurückspulen auf den letzten Serverstand, Patch anwenden, wartende Mutationen **erneut ausführen**; „the server is authoritative“; Bestätigung über `lastMutationID`: <https://doc.replicache.dev/concepts/how-it-works>
2. TanStack Query, **Optimistic Updates** — zwei Wege (über die Oberfläche mit `variables`, über den Cache in `onMutate`), `cancelQueries`, Rollback, `invalidateQueries` in `onSettled`: <https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates>
3. React, **useOptimistic** — Reducer wird mit dem neuen Basiswert erneut ausgeführt; Updater-Funktion sähe nur den Stand vom Start; Zustand fällt nach der Aktion auf den echten Wert zurück: <https://react.dev/reference/react/useOptimistic>
4. MDN, **Element.setPointerCapture()** — Folgeereignisse des Zeigers gehen an das Capture-Element, bis es freigegeben oder `pointerup` ausgelöst wird: <https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture> — die Seite sagt nichts darüber, was bei Entfernen des Elements geschieht (das ist in der Pointer-Events-Spezifikation geregelt; nicht am Wortlaut belegt).
5. Martin Fowler, **Optimistic Offline Lock** (PoEAA) — prüft vor dem Festschreiben, ob eine andere Sitzung dieselben Daten geändert hat; Prüfung und Schreibung in **einer** Systemtransaktion: <https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html>
6. Hohpe/Woolf, **Command Message** (Enterprise Integration Patterns) — eine Nachricht, die eine Anweisung trägt; der Empfänger führt aus: <https://www.enterpriseintegrationpatterns.com/patterns/messaging/CommandMessage.html>
7. Kleppmann u. a., **Local-first software** (Ink & Switch) — Änderungen lokal sofort, Zusammenführen später: <https://www.inkandswitch.com/local-first/> — Seite beim Abruf ohne Inhalt, nicht am Wortlaut belegt; nur als Einordnung genannt.
8. Verwandt in diesem Repo: [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) mit eigener Quellenliste (React, Fowler, EIP, MDN).

Der Name „Schreibreihe mit Absicht“ ist in der Literatur kein festes Muster. Er fasst **Command (Absicht statt Ergebnis)**, **Outbox (geordnete Wiederholung)** und **Rebase der wartenden Mutationen** (Replicache, `useOptimistic`) für eine einzelne Liste zusammen. Der Beitrag dieses Eintrags ist die Kombination mit der **Kopfauflösung** (Parameter erst am Kopf der Reihe aus frischem Stand), dem **Gestenschutz** und den **Mutanten**, die jeden dieser Schutzmechanismen einzeln prüfen.

## 13. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Nacharbeits-Runden einer Browser-Anwendung (kanbanE): Teilaufgaben-Sendereihe (Karte #104, Nacharbeiten zu Fehlerpfaden und Zählerwache), Zeichnen während einer Ziehgeste und Signal-Nachlesen (Karte #232, M2/W2), Fremdzug verfälscht wartenden Zug, gespeicherter Zug verfälscht nächsten, Liste springt beim Ziehen (Karte #236, Reviews 1 und 2, Nacharbeit 3 mit Anker und Gestenschutz). Die Schluss-Lesung und ihre Folgen (Reviews 3 bis 5) sind im Eintrag Nachlesen beschrieben (Karte #250), die Server-Seite der Familie (bedingtes UPDATE, Rowcount) führt die Karte #255. Betreiber-Auftrag 2026-12-06: wiederkehrende Entwicklungsmuster mit Nacharbeitskosten als Entwurfsvorlage festhalten.

Geprobt: JavaScript (Node 20, `node --test`, 15 Tests, 9 Mutanten, 1 naive Lösung). **Nicht geprobt:** C# und SQL (zeigen die Form), Browser-Zeigerereignisse (die Referenz prüft die Zustandsmaschine des Gestenschutzes, nicht die DOM-Ereignisse).
