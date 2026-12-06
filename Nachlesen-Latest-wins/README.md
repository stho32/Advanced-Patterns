# Nachlesen: der letzte Stand gewinnt (Latest wins)

Englischer Alias: **Latest-wins Re-read** — „Single-flight Re-read mit Merker und Überholt-Wache“.

Eine Oberfläche (oder ein Dienst) zeigt einen Stand, den sie über zwei Wege bekommt: **Meldungen** aus einem Strom („hat sich geändert“) und **Lesungen** per Abruf („gib mir den Stand“). Lesungen sind asynchron. Sie kommen in anderer Reihenfolge zurück, als sie gestartet wurden, und sie sehen einen Stand, der beim Eintreffen schon alt sein kann. Dieses Muster legt fest, **wann gelesen wird, wie viele Lesungen gleichzeitig laufen und welche Antwort noch zeichnen darf**.

Kurz: Höchstens eine Lesung läuft. Was während ihres Wegs passiert, merkt sich ein Merker („nochmal lesen“). Vor dem Zeichnen vergleicht die Antwort, ob sich Sicht oder Stand inzwischen geändert haben. Wenn ja, wird sie verworfen und neu gelesen. Es gewinnt immer der jüngste Stand, nie die zuletzt eingetroffene Antwort.

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (JavaScript, C#, SQL)
7. Abschnitt: Rückgängig aus der Historie statt weichem Löschen
8. Anti-Beispiele aus der Praxis
9. Tests und Abnahme-Proben mit Mutanten
10. Fallstricke
11. Abgrenzung zu verwandten Mustern
12. Quellen
13. Herkunft

## 1. Problemstellung

Vier Formen desselben Fehlers, alle aus echten Nacharbeits-Runden:

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Überholte Antwort überschreibt** | Lesung L1 startet bei Stand 6. Während sie unterwegs ist, kommt per Strom Stand 7 an und wird gezeigt. Danach trifft die Antwort von L1 ein (Stand 6) und wird gezeichnet. | Ein schon sichtbarer neuer Eintrag verschwindet wieder; der Server hat ihn, die Oberfläche nicht. |
| **Lesesturm** | Jede Meldung löst eine Lesung aus, jede überholte Antwort startet eine weitere. | 30 Titeländerungen erzeugen 30 zusätzliche Abrufe, obwohl sich für den Leser nichts geändert hat. |
| **Verlorener Merker** | Eine Meldung kommt während einer Lesung. Die Lesung scheitert (500, Netz). Der Merker „nochmal lesen“ wird mit abgeräumt. | Oberfläche bleibt dauerhaft auf einem Zwischenstand, bis jemand neu lädt. |
| **Zeichnen in die falsche Sicht** | Die Antwort gehört zu einer Sicht, die inzwischen verlassen wurde (anderes Objekt, anderes Board, neuere Suchanfrage). | Falsche Liste, falscher Kopf, gestohlener Fokus. |

Alle vier haben eine Wurzel: Die Antwort wird gezeichnet, weil sie **da ist**, nicht weil sie **noch gilt**.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf einer Teilaufgabe eines der folgenden Merkmale zutrifft:

- Die Oberfläche bekommt Meldungen („geändert“, „angelegt“) und liest daraufhin **nach**, statt den Inhalt der Meldung zu übernehmen.
- Es gibt eine **Schlusslesung** nach dem eigenen Schreiben („speichern, dann den Stand neu holen“).
- Eine Eingabe löst **Abrufe beim Tippen** aus (Suche, Autovervollständigung, Vorschlagsliste).
- Mehrere Wege (Strom, eigene Schreibantwort, Abruf, Zeitgeber) liefern **denselben Gegenstand**.
- In der Anforderung stehen Sätze wie „zeigt immer den aktuellen Stand“, „aktualisiert sich live“, „auch wenn zwei Personen gleichzeitig ändern“.
- Eine Antwort wird **nach `await`** gezeichnet, und dazwischen kann der Nutzer die Sicht wechseln, schließen oder weitertippen.
- Beim Review fällt auf: Flag, das nach einer Fehlerantwort nicht zurückgesetzt wird; Abruf in einer Schleife ohne Obergrenze; `then(zeichne)` ohne Vergleich.

## 3. Kontext

Typisch: Browser-Oberfläche mit Server-Sent Events oder WebSocket neben REST-Abrufen; aber auch Dienste, die einen Cache aus Meldungen und Abrufen füllen. Voraussetzung: Es gibt eine **Quelle der Wahrheit** (Server, Datenbank), die man jederzeit vollständig lesen kann. Bringt die Meldung selbst den vollständigen neuen Stand mit, genügt oft Übernehmen mit Versionsvergleich (Variante C). Das Muster ist für den Fall, dass gelesen werden muss.

Nicht gemeint: Reihenfolgetreue von Nachrichten in Pipelines (siehe Abgrenzung „Resequencer“) und Schreibkonflikte (siehe „Optimistic Offline Lock“).

## 4. Lösung

### 4.1 Bausteine

| Baustein | Aufgabe | Zustand |
|---|---|---|
| **Einzelflug** (single flight) | Höchstens eine Lesung gleichzeitig je Gegenstand. | `liestNach: bool` |
| **Merker** (dirty flag) | Eine Anforderung oder Meldung während der Lesung verfällt nicht, sie wird gemerkt. Danach folgt **höchstens eine** weitere Lesung, nicht eine je Anforderung. | `liestNochmal: bool` |
| **Überholt-Wache** | Zählt die Stände, die während des Wegs übernommen wurden (Strom, eigene Schreibantwort). Nach der Antwort: Zähler verändert → Antwort verwerfen, neu lesen. | `uebernommeneStaende: int` (vorher/nachher) |
| **Sicht-Wache** | Eine Antwort zeichnet nur in die Sicht, aus der sie gefragt wurde. Marke vorher merken, nachher vergleichen. Wechsel → verwerfen, **keine** Folgelesung. | `lauf`/`sicht`-Marke |
| **Änderungsfilter** | Nur Meldungen, die den **Gegenstand der Lesung** ändern, überholen eine laufende Lesung. Eine Titeländerung überholt eine Lesung der Teilaufgaben nicht. | `lageVon(stand)`: Vergleichswert des betroffenen Ausschnitts |
| **Fehler-Treue** | Der Merker überlebt eine fehlgeschlagene Lesung (Nicht-200, Ausnahme). Die Sperre `liestNach` wird in jedem Pfad freigegeben. | `try/finally`, Merker erst nach der Antwort lesen |
| **Schlüsselvergleich** (Variante Suche) | Eine Antwort zeichnet nur, wenn ihr Schlüssel (Suchtext) noch der aktuelle ist. | `aktuelleFrage` |

### 4.2 Datenfluss

```text
Anforderung (Meldung, Schlusslesung, Eingabe)
   |
   v
läuft schon eine Lesung? --ja--> Merker setzen, Ende
   | nein
   v
Marken merken: sicht0, stand0 (= Zähler übernommener Stände)
   |
   v   ... Lesung unterwegs; Meldungen werden übernommen (Zähler steigt) und setzen den Merker ...
Antwort (200 | Fehler | Abbruch)
   |
   v
Sperre freigeben; Merker lesen und zurücksetzen
   |
   v
sicht != sicht0? --ja--> verwerfen, Ende (keine Folgelesung)
   | nein
   v
200 und Zähler == stand0?  --ja--> zeichnen (Stand übernehmen)
200 und Zähler != stand0?  --------> verwerfen, Folgelesung
   |
   v
Merker war gesetzt (auch bei Fehlerantwort)? --ja--> genau eine Folgelesung (zurück an den Anfang)
```

Die Reihenfolge ist wichtig: **erst** Sperre und Merker, **dann** Sicht, **dann** Überholt-Wache, **dann** zeichnen. Jede dieser Fragen ist eine eigene kleine Operation; die Integration ruft sie nur der Reihe nach (IOSP).

### 4.3 Aufbau nach IOSP

- **Integration**: `nachlesen()` — Einzelflug, Marken, Aufruf der Operationen, Folgelesung.
- **Operationen**: `lies()` (Abruf), `istUeberholt(stand0)`, `istSichtAktuell(sicht0)`, `lageVon(stand)`, `uebernimm(stand)`.
- **Daten**: `{ liestNach, liestNochmal, uebernommeneStaende, sicht }` — ein kleiner Zustand je Gegenstand, nicht global.

### 4.4 Wer zählt als „übernommener Stand“?

Alles, was den angezeigten Stand ersetzt, **während** die Lesung läuft: Meldung aus dem Strom, eigene Schreibantwort, Ergebnis einer anderen Lesung desselben Gegenstands. Der Zähler wird an einer Stelle erhöht (`uebernimm`), nicht an jeder Aufrufstelle. Sonst vergisst eine Aufrufstelle ihn.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A. Einzelflug + Merker + Überholt-Wache** (Referenz) | Lesen ist teuer oder ordnungsempfindlich; Strom und Abruf liefern denselben Gegenstand. | Zustand je Gegenstand; Zähler sauber führen. |
| **B. Abbrechen statt Verwerfen** (`AbortController`, `CancellationToken`, RxJS `switchMap`) | Die ältere Lesung ist wertlos und der Abbruch spart Last (Suche beim Tippen). | Abbruch ersetzt **nicht** den Vergleich: Die Antwort kann schon unterwegs sein; die Wache bleibt als Netz unter dem Seil. |
| **C. Versionsvergleich statt Zähler** | Jede Antwort und jede Meldung trägt eine monoton steigende Version desselben Gegenstands. | Nur wenn die Version den Gegenstand **vollständig** ordnet; zwei Gegenstände mit eigener Zählung brauchen je einen Vergleich. |
| **D. Schlüsselvergleich** | Abruf hängt von einer Eingabe ab (Suchtext, Filter, Seitenzahl). | Schlüssel muss alle Parameter der Frage enthalten, nicht nur den Text. |
| **E. Entprellen (debounce)** | Zusätzlich bei Tippen: Frage erst nach Pause. | Reduziert Last, löst die Reihenfolge **nicht**. |
| **F. Nur Meldung übernehmen** | Meldung trägt den vollen Stand. | Kein Nachlesen nötig; dann gilt dieses Muster nicht. |

Nicht empfohlen: feste Wartezeit („nach 500 ms lesen“), Zeitstempel der Client-Uhr als Ordnung, ein Zähler, der nur Starts zählt (er erkennt „zuletzt gestartet“, nicht „zuletzt übernommen“).

## 6. Beispiele

Alle Beispiele sind aus den Korrekturen der Praxis abgeleitet. **JavaScript ist geprobt** (Referenz und Tests in [`Referenz/`](Referenz/), Node 20, deterministisch). **C# und SQL sind nicht geprobt**, sie zeigen die Form.

### 6.1 JavaScript (geprobt)

Gekürzt aus der Referenz [`Referenz/nachlesen.mjs`](Referenz/nachlesen.mjs):

```js
function baueNachleser({ lies, uebernimm, aktuellerStand, sicht, lageVon }) {
  let laeuft = false;
  let nochmal = false;
  let uebernommeneStaende = 0;
  let lage = lageVon(aktuellerStand());

  // Meldung aus dem Strom: übernehmen; nur wer den Gegenstand ändert, überholt eine laufende Lesung.
  function beiMeldung(neuerStand) {
    const neueLage = lageVon(neuerStand);
    uebernimm(neuerStand);
    if (neueLage === lage) {
      return;
    }

    lage = neueLage;
    uebernommeneStaende += 1;
    if (laeuft) {
      nochmal = true;
    }
  }

  async function nachlesen() {
    if (laeuft) {
      nochmal = true;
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
    }

    laeuft = false;                       // in jedem Pfad frei
    let folgelesung = nochmal;            // Merker überlebt auch eine Fehlerantwort
    nochmal = false;
    if (sicht() !== sichtVorher) {
      return;                             // andere Sicht: weder zeichnen noch nachlesen
    }

    if (antwort.status === 200) {
      if (uebernommeneStaende !== standVorher) {
        folgelesung = true;               // überholt: verwerfen, neu lesen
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
```

Suche beim Tippen (Variante D):

```js
function baueSuche({ frage, zeichne }) {
  let aktuelleFrage = null;
  return {
    async suche(eingabe) {
      aktuelleFrage = eingabe;
      const antwort = await frage(eingabe);
      if (aktuelleFrage !== eingabe) {
        return;                            // eine neuere Frage ist unterwegs oder schon beantwortet
      }

      zeichne(antwort);
    },
  };
}
```

Mit `AbortController` (Variante B) zusätzlich: `controller.abort()` vor der neuen Frage, `signal` an `fetch`. Der Vergleich bleibt stehen.

### 6.2 C# (nicht geprobt)

Gleiche Form in einer Blazor- oder WPF-Oberfläche oder einem Dienst mit Cache. Eine Sperre ohne Warten (`Interlocked`), weil weitere Anforderungen **nicht warten**, sondern den Merker setzen:

```csharp
public sealed class Nachleser<TStand>
{
    private readonly Func<CancellationToken, Task<AbrufErgebnis<TStand>>> _lies;
    private readonly Action<TStand> _uebernimm;
    private readonly Func<string> _sicht;
    private int _laeuft;             // 0/1, über Interlocked
    private int _nochmal;            // 0/1
    private long _uebernommeneStaende;

    public async Task NachlesenAsync(CancellationToken ct)
    {
        if (Interlocked.CompareExchange(ref _laeuft, 1, 0) == 1)
        {
            Volatile.Write(ref _nochmal, 1);
            return;
        }

        var sichtVorher = _sicht();
        var standVorher = Interlocked.Read(ref _uebernommeneStaende);
        AbrufErgebnis<TStand> antwort;
        try { antwort = await _lies(ct); }
        catch (Exception ex) when (ex is not OperationCanceledException) { antwort = AbrufErgebnis<TStand>.Fehler; }
        finally { Volatile.Write(ref _laeuft, 0); }

        var folgelesung = Interlocked.Exchange(ref _nochmal, 0) == 1;
        if (_sicht() != sichtVorher) return;

        if (antwort.IstErfolg)
        {
            if (Interlocked.Read(ref _uebernommeneStaende) != standVorher) folgelesung = true;
            else Uebernehme(antwort.Stand);
        }

        if (folgelesung) await NachlesenAsync(ct);
    }
}
```

Stolperstelle: Die Sperre wird im `finally` freigegeben, **vor** dem Lesen des Merkers; sonst könnte eine Anforderung zwischen Merker-Lesen und Sperrfreigabe verschwinden. Die Reihenfolge im Beispiel (`_laeuft` zuerst, dann `_nochmal`) ist die probierte aus dem JavaScript-Fall; im Mehrfädigen muss ein Test sie mit einem Haken zwischen beiden Schritten erzwingen.

### 6.3 SQL (nicht geprobt)

Datenbankseitig hilft das Muster dem Client, wenn jede Lesung ihre **Version** mitliefert und der Client nicht anhand der Ankunft, sondern anhand der Version entscheidet (Variante C):

```sql
SELECT t.Id
     , t.Text
     , t.Version                                  -- steigt bei jeder Änderung des Gegenstands
     , (SELECT MAX(a.Version) FROM dbo.Aufgabe a WHERE a.Id = t.AufgabeId) AS GegenstandVersion
FROM   dbo.Teilaufgabe t
WHERE  t.AufgabeId = @AufgabeId
ORDER  BY t.Nr;
```

Eine Antwort mit `GegenstandVersion` kleiner als die bereits gezeigte wird verworfen. Das ersetzt den Zähler, wenn der Server die Ordnung garantiert; die Schreibseite sichert sie mit `UPDATE … SET Version = Version + 1 … WHERE Id = @Id AND Version = @Erwartet`.

## 7. Abschnitt: Rückgängig aus der Historie statt weichem Löschen

Dieser Abschnitt gehört zum selben Lernfeld: Wer „Rückgängig“ anbietet, stößt auf dasselbe Ordnungsproblem (Stände, die sich überholen), nur auf der Schreibseite.

**Problem.** „Entfernen“ soll sich zurücknehmen lassen. Die naheliegende Lösung ist weiches Löschen (Flag `Geloescht`, siehe [IstAktiv](../IstAktiv/README.md)). Sie verschmutzt jede Abfrage, hält Texte, die gelöscht sein sollten, und lässt gelöschte Zeilen mit lebenden um Reihenfolge und Kennungen konkurrieren.

**Lösung: Kompensierende Handlung aus der Historie** (Compensating action). Beim Entfernen schreibt die Anwendung in derselben Transaktion ein **Ereignis**, das alles trägt, was zum Wiederherstellen nötig ist (Kennung, Text, Zustand, Version, Stelle als „nach welcher Zeile“). „Rückgängig“ ist dann kein Zurückdrehen des Zustands, sondern eine **neue Handlung**, die aus dem Ereignis die Zeile unter derselben Kennung wieder anlegt.

Regeln, die aus der Praxis kamen:

1. **Zeile und Ereignis in einer Transaktion.** Scheitert eines, bleibt der Ausgangsstand. Test: Haken, der zwischen Löschen und Ereignis wirft, danach Ausgangsstand und keine Historienzeile.
2. **Menge in einem Aufruf.** „Alle erledigten entfernen“ ist eine Operation mit Obergrenze (alles oder nichts), nicht n Einzelaufrufe. Dieselbe Obergrenze gilt für das Wiederherstellen.
3. **Stelle als Nachbar, nicht als Zahl.** Das Ereignis speichert den nächsten **nicht** mit entfernten Vorgänger (`nach`) statt einer absoluten Position, die sich zwischenzeitlich verschoben haben kann. Beim Wiederherstellen einer Menge in **absteigender** Reihenfolge einfügen; Kennungen ohne Vorgänger gehören „ans Ende“, das heißt **vor** die schon am Ende eingefügten, sonst kehrt sich die alte Reihenfolge um.
4. **Dieselbe Kennung bleibt vergeben.** Anlegen mit einer Kennung, die im Verlauf **desselben** Gegenstands entfernt wurde, wird abgewiesen. Der Verlauf anderer Gegenstände darf nicht abgefragt werden können (kein Orakel).
5. **Teilweise Wiederherstellung ist erlaubt** und muss die Originalreihenfolge ergeben (Test: erst die mittlere, dann die vordere).
6. **Konflikt statt stillem Überschreiben.** Ist die Kennung beim Wiederherstellen inzwischen wieder vergeben, endet die Anfrage mit einem Konflikt; bereits wiederhergestellte Zeilen derselben Menge gelten als erfüllt (idempotent), nichts wird doppelt angelegt.
7. **Verlaufsabfrage billig halten.** Gesuchte Kennungen zuerst in eine Tabellenvariable mit Primärschlüssel, dann je Verlaufszeile **nur die Kennung** lesen und `OPENJSON` erst auf die höchstens n gewählten Zeilen laufen lassen. Dieselbe Abfrage mit `IN (SELECT … FROM OPENJSON(@Ids))` je Verlaufszeile brauchte bei 25 000 Entfernungen über 10 s. Eine eigene „Grabstein“-Tabelle ist unnötig, solange die Historie die Auskunft in Millisekunden gibt.

```sql
-- gesuchte Kennungen vorher in einer Tabellenvariablen mit Primärschlüssel
DECLARE @Gesucht TABLE (Kennung uniqueidentifier PRIMARY KEY);
INSERT @Gesucht (Kennung) SELECT value FROM OPENJSON(@KennungenAlsJson);

SELECT e.Id
     , e.Wert                                   -- JSON mit Text, Zustand, Version, nach
FROM   dbo.Ereignis e
JOIN   @Gesucht g ON g.Kennung = e.GegenstandsKennung   -- Kennung als eigene Spalte, nicht im JSON suchen
WHERE  e.AufgabeId = @AufgabeId
  AND  e.Art       = N'teilaufgabe.entfernt'
  AND  e.Id = (SELECT MAX(j.Id) FROM dbo.Ereignis j
               WHERE j.AufgabeId = e.AufgabeId AND j.Art = e.Art AND j.GegenstandsKennung = e.GegenstandsKennung);
```

Der Beitrag zum Latest-wins-Muster: Nach „Rückgängig“ meldet der Server einen **neuen Stand**, der Strom bringt ihn an alle offenen Sichten, und diese lesen nach dem Muster dieses Eintrags nach. Wer „Rückgängig“ clientseitig als Zurückdrehen des gezeigten Stands baut, überschreibt genau das, was eine zweite Sitzung inzwischen geändert hat.

## 8. Anti-Beispiele aus der Praxis

Jedes Beispiel ist ein echter Befund, der Nacharbeit ausgelöst hat. Die Zeile „Heute rot“ ist die Abnahme-Probe, mit der er gefunden wurde.

| # | Anti-Beispiel | Warum falsch | Gegenmittel im Muster |
|---|---|---|---|
| 1 | **Folgemeldung während des Nachlesens wird verworfen.** `if (liestNach) return;` ohne Merker. | Die laufende Lesung kann den Stand **vor** der zweiten Änderung gesehen haben; die zweite Änderung geht verloren. Eingecheckte Tests blieben grün, weil sie die Überlappung nicht erzwangen: Erst die gesteuerte Probe (Antwort halten, drei Folgemeldungen zustellen, freigeben) zeigte „eine statt zwei Lesungen“. | Merker + Test mit Lesehalter (K1). Mutant „Merker aus“ muss rot werden. |
| 2 | **Schlusslesung nach dem eigenen Schreiben überschreibt Fremdanlage.** Die Lesung prüfte nur eigene Schreibbestätigungen, nicht Stände aus dem Strom. | Eine zweite Sitzung legt D an, der Strom zeigt `A,C,B,D`; dann trifft die alte Schlusslesung `A,C,B` ein und zeichnet. In der Datenbank steht `A,C,B,D`, die Oberfläche zeigt weniger. | Überholt-Wache: Zähler aller übernommenen Stände (Strom **und** eigene Antworten) vor/nach (K3). |
| 3 | **Je überholter Antwort eine neue Lesung, und jede Meldung überholt.** | Bei fortgesetzten Fremdmeldungen laufen Schlusslesungen ohne Begrenzung: 30 Titeländerungen erzeugten 30 zusätzliche Abrufe, drei offene Lesungen bei zehn Übernahmen ebenfalls 30. | Einzelflug + höchstens eine Folgelesung; Änderungsfilter: eine Titeländerung überholt keine Lesung der Teilaufgaben (K2, K7). |
| 4 | **Gescheiterte Lesung verliert den Merker.** Der Zweig „Antwort ≠ 200“ brach ab, nachdem der Merker gelöscht war. | Fremdstand kam während des zweiten Zugs an; endet die erste Lesung mit 500, bleibt die Vorschau `C,A,B` stehen statt `B,C,A`. Mit 200 und auf dem Stand vorher war es richtig, der Fehler steckte genau im Fehlerpfad. | Merker überlebt jede Antwort (K5, Mutant `merkerNurBeiErfolg`). |
| 5 | **Anlage und Strom lesen parallel.** Eigene Anlage und die Strommeldung dazu starten je eine Lesung. | Zwei parallele Abrufe; je nach Zustellreihenfolge zeichnet die ältere zuletzt, die Karte erscheint doppelt oder der Kopf stimmt nicht. | Einzelflug (K2), beide Zustellreihenfolgen testen. |
| 6 | **Lesung zeichnet in eine verlassene Sicht.** Nach Boardwechsel oder während eines gehaltenen Zugs zeichnet das Nachlesen eine Bahn. | Die Antwort gehörte zur alten Sicht. | Sicht-Wache (K4); während einer laufenden Geste gar nicht zeichnen, sondern zurückhalten. |
| 7 | **Verspätete Suchantwort.** Die Antwort zu „ma“ trifft nach der zu „mar“ ein und ersetzt die Trefferliste. | Falsche Treffer für den sichtbaren Suchtext; ein Versand in dieser Lage verwendet den falschen Treffer. | Schlüsselvergleich (K9); beim Absenden zusätzlich die Sicht sperren (Defense in Depth). |
| 8 | **Test erzwingt die Überlappung nicht, sondern erwartet sie.** | Der Test war grün, der Schutz war abgeschaltet. Ein Test, der Wartezeiten statt Haken nutzt, prüft die Reihenfolge nicht. | Lesehalter: jede Antwort wird gehalten, bis der Test sie freigibt (siehe 9). |
| 9 | **Erster Testentwurf traf den Fehler nicht.** Die Strommeldung der eigenen Schreibung wurde nicht zuerst zugestellt; das Fenster merkte die Fremdmeldung vor und las ohnehin nochmal. | Grün, ohne den Fehler getroffen zu haben. | Test so bauen, dass die Schlusslesung **die einzige wartende** ist; ohne Fix muss er rot sein (Abnahme-Probe). |

## 9. Tests und Abnahme-Proben mit Mutanten

### 9.1 Prinzip: Überlappung erzwingen, nicht abwarten

Der **Lesehalter** ersetzt den Abruf: Jeder Aufruf liefert ein Versprechen, das erst der Test einlöst (`gib(antwort)`), und zählt Aufrufe und gleichzeitige Aufrufe. Damit sind Reihenfolge und Anzahl bestimmt, ohne Uhr und ohne `sleep`. Gezählt werden **Lesungen**, nicht Zeit. Im Browsertest sitzt der Halter am Transport (Abfangen der Antwort), ein Haken am Eingang der Übernahme zählt die zugestellten Meldungen.

### 9.2 Testfälle (Referenz: [`Referenz/nachlesen.test.mjs`](Referenz/nachlesen.test.mjs))

| Nr | Probe | Erwartung |
|---|---|---|
| K1 | Lesung halten, 1 bzw. 3 Folgemeldungen zustellen, freigeben | genau 2 Lesungen, letzter Stand sichtbar |
| K2 | drei Anforderungen gleichzeitig | nie mehr als 1 Lesung gleichzeitig, höchstens 2 insgesamt |
| K3 | Lesung halten, Stand 8 aus dem Strom übernehmen, alte Antwort (Stand 6) freigeben | Stand 8 bleibt sichtbar |
| K4 | Lesung halten, Sicht wechseln, freigeben | nichts gezeichnet, keine Folgelesung |
| K5 | Lesung halten, Meldung, Antwort 500 | genau eine Folgelesung, danach Stand sichtbar |
| K6 | Lesung bricht ab (Netz) | nächste Anforderung liest wieder |
| K7 | 10 bzw. 30 reine Titeländerungen während der Lesung | keine zusätzliche Lesung |
| K8 | Lesung ohne Meldung | keine zweite Lesung |
| K9 | Suche: Antwort „ma“ nach Antwort „mar“ | nur „mar“ gezeichnet |

Zusätzlich auf den oberen Ebenen: Browser-Abnahme gegen die echte Datenbank (Fremdanlage über zweite Sitzung, danach SQL-Gegenprobe, dass der Server den Stand hat, den die Oberfläche zeigen muss); je Stromreihenfolge (Bestätigung vor Meldung und umgekehrt) ein Lauf.

### 9.3 Mutanten (Ergebnis der Probe, 2026-12-06, Node 20)

`Referenz/mutanten.sh` spielt Referenz, naive Lösung und je einen Mutanten gegen die Tests.

| Lösung / Schutzmechanismus | Mutant | gefangen von |
|---|---|---|
| Referenz | — | 11/11 grün |
| naive Lösung (jede Meldung eine Lesung, jede Antwort zeichnet) | `baueNaiv` | rot: K1 (3 Meldungen), K2, K3, K4 |
| Einzelflug | `keinEinzelflug` | K1 (beide), K2, K5 |
| Merker (Anforderung während der Lesung) | `keinMerker` | K2 |
| Merker (Meldung während der Lesung) | `keinVormerkenBeiMeldung` | **keiner** — äquivalent: die Überholt-Wache liest ohnehin nach (Defense in Depth); nur beide zusammen entfernt wird er rot (K3) |
| Überholt-Wache | `keineUeberholtwache` | K3 |
| Sicht-Wache | `keineSichtwache` | K4 |
| Fehler-Treue (Merker) | `merkerNurBeiErfolg` | K5 |
| Änderungsfilter | `alleMeldungenZaehlen` | K7 (beide Größen) |
| Sperre in jedem Pfad frei | `laeuftBleibtNachAusnahme` | K6 |
| Schlüsselvergleich | `keinSchluesselvergleich` | K9 |

Der äquivalente Mutant ist ein Befund über das Muster, kein Mangel des Tests: Zwei Schutzlinien tragen dieselbe Last. Das ist gewollt; die Abnahme verlangt, dass **mindestens eine** steht und dass beide gemeinsam entfernt rot werden.

### 9.4 Abnahme-Proben wörtlich

1. Lesung halten, 1 bzw. 3 Folgemeldungen zustellen, freigeben: **genau zwei Lesungen**, letzter Text im letzten Stand.
2. Erste Antwort 500: trotzdem eine Folgelesung. Wechsel zu einem anderen Gegenstand: keine weitere Lesung für den alten.
3. Fremdanlage sichtbar, dann alte Antwort freigeben: Fremdanlage **bleibt ohne Neuladen**.
4. 10 bzw. 30 reine Titeländerungen zwischen den Antworten: **keine** zusätzlichen Abschnittslesungen.
5. Mutant „Merker/Wache entfernt“ muss mindestens einen Test rot machen; dokumentieren, welchen.

## 10. Fallstricke

- **Flag nicht in jedem Pfad zurückgesetzt.** Die Sperre `liestNach` muss bei Nicht-200, Ausnahme und Sichtwechsel frei werden. Sonst liest die Sicht nie wieder. Gegenmittel: `try/finally`, Test K6.
- **Merker vor der Antwort löschen.** Erst nach der Antwort lesen und zurücksetzen. Wer ihn beim Start löscht, verliert Meldungen, die während der Lesung kommen.
- **Zähler an mehreren Stellen erhöhen.** Eine vergessene Stelle (zum Beispiel die eigene Schreibantwort) macht die Wache blind. Eine Funktion `uebernimm`, ein Zähler.
- **„Jede Meldung zählt.“** Ohne Änderungsfilter wird jede Titeländerung zur Lesekette. Der Filter muss den **Ausschnitt** vergleichen, den die Lesung betrifft (`lageVon`), nicht die ganze Version.
- **Folgelesung ohne Obergrenze bei dauerhaftem Fehler.** Der Merker wird nur durch neue Meldungen gesetzt, daher endet die Kette mit dem Strom; trotzdem bei dauerhaften Fehlern Rückzug (Backoff) und Fehlerhinweis einplanen.
- **Test, der die Überlappung nicht erzwingt.** Erst der Mutant zeigt es: Lässt sich ein Schutz abschalten, ohne dass ein Test rot wird, ist die Probe wertlos (Anti-Beispiel 8, 9).
- **Sicht-Wache als Ersatz für Einzelflug.** Verschiedene Probleme; die Sicht-Wache hilft nicht gegen zwei Lesungen derselben Sicht.
- **Während einer Geste zeichnen.** Wer zieht oder tippt, bekommt den Stand zurückgehalten und erst am Ende übernommen. Dafür den Fremdstand in einem Zwischenspeicher halten, der einen Sichtwechsel nicht übersteht.
- **Abbrechen ersetzt Vergleichen.** `AbortController` bricht nur ab, was noch nicht angekommen ist.
- **Schluss-GET als Reflex.** Prüfen, ob die Schlusslesung überhaupt gebraucht wird. In einem Fall blieben alle Tests grün, als sie fehlte. Wer sie behält, braucht einen Test, der ihre Notwendigkeit zeigt.
- **Uhr als Ordnung.** Antworten nach Client-Zeit zu ordnen scheitert an Taktunterschieden; Zähler oder Version nehmen.

## 11. Abgrenzung zu verwandten Mustern

| Muster | Unterschied |
|---|---|
| **Optimistic Offline Lock** (Fowler) | Schützt **Schreiben** gegen Überschreiben; dieses Muster schützt das **Anzeigen** gegen Überschreiben durch ältere Lesungen. Beide teilen die Idee einer Version. |
| **Resequencer** (Hohpe/Woolf) | Stellt eine Reihenfolge in einer Nachrichtenfolge her und puffert. Hier wird nichts gepuffert: Die ältere Antwort wird verworfen, weil nur der jüngste Stand zählt. |
| **Idempotent Receiver** | Mehrfaches Zustellen derselben Meldung schadet nicht. Hilft beim Wiederholen von Lesungen, ersetzt aber die Überholt-Wache nicht. |
| **switchMap / takeLatest / ignore-Flag** | Technische Ausprägungen von „nur die jüngste Anfrage zählt“; die Variante B. Sie kennen weder Strom-Stände noch den Merker. |
| **Last-Write-Wins** (Replikation) | Gewinner ist der **jüngste Schreiber** nach einer Ordnung; hier gewinnt der **jüngste übernommene Stand** nach der Reihenfolge der Übernahme. |
| **Single-flight / Request coalescing** | Verwandt: gleiche Anfragen zusammenfassen. Hier dazu der Merker, damit ein Stand, der während der Lesung entsteht, nicht verloren geht. |
| **Compensating Transaction** | Abschnitt 7: Rückgängig als neue Handlung aus der Historie. |

## 12. Quellen

Abruf jeweils 2026-12-06.

- React-Dokumentation, „You Might Not Need an Effect — Fetching data“: Beschreibung des Wettlaufs („hell“ nach „hello“) und der `ignore`-Wache im Cleanup: <https://react.dev/learn/you-might-not-need-an-effect>
- Microsoft Azure Architecture Center, **Compensating Transaction pattern**: Rückgängigmachen durch eine eigene Handlung, nicht durch Zurückdrehen des Zustands; idempotente Schritte; Fortschritt aufzeichnen: <https://learn.microsoft.com/en-us/azure/architecture/patterns/compensating-transaction>
- Martin Fowler, **Event Sourcing** (Reversal, Retroactive Events): <https://martinfowler.com/eaaDev/EventSourcing.html>
- Martin Fowler, **Optimistic Offline Lock** (Patterns of Enterprise Application Architecture): <https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html>
- Hohpe/Woolf, **Resequencer** (Enterprise Integration Patterns): <https://www.enterpriseintegrationpatterns.com/patterns/messaging/Resequencer.html>
- Hohpe/Woolf, **Idempotent Receiver**: <https://www.enterpriseintegrationpatterns.com/patterns/messaging/IdempotentReceiver.html>
- MDN, **AbortController** (Abbruch laufender Abrufe): <https://developer.mozilla.org/en-US/docs/Web/API/AbortController>
- MDN, **Server-sent events** (Strom neben Abrufen): <https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events>
- Microsoft Learn, **Cancellation in managed threads** (`CancellationToken`): <https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads>
- RxJS, **switchMap** (nur die jüngste innere Beobachtung bleibt abonniert): <https://rxjs.dev/api/index/function/switchMap> — Seite beim Abruf nicht auswertbar (Inhalt wird per Skript erzeugt); Aussage aus der bekannten Operatorsemantik, nicht am Wortlaut belegt.
- Redux-Saga, **takeLatest**: <https://redux-saga.js.org/docs/api/#takelatestpattern-saga-args> — nur Erreichbarkeit geprüft, Inhalt nicht gelesen.

Der Name „Latest wins / Merker“ ist in der Literatur kein festes Muster; er fasst die Techniken „letzte Anfrage gewinnt“ (switchMap, takeLatest, ignore-Flag), „Single-flight“ und das „dirty flag“ zusammen. Der Beitrag dieses Eintrags ist die Kombination mit dem Überholt-Zähler und dem Änderungsfilter für Systeme, die Strom und Abruf mischen.

## 13. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Nacharbeits-Runden einer Browser-Anwendung mit Ereignisstrom (kanbanE): Folgemeldung beim Nachlesen (Karte #229), Schlusslesung überschreibt Fremdanlage, unbegrenzte Folgelesungen und verlorener Merker (Karte #236, Reviews 3 bis 5), parallele Lesungen bei Anlage und Strom sowie Lesung nach Boardwechsel (Karte #232), verspätete Suchantwort (Karte #194), Rückgängig aus der Historie (Karte #211). Die Referenz in `Referenz/` ist ein Nachbau des Problems, kein Code aus dem Projekt.
