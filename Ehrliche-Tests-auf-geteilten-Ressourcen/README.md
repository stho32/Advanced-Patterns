# Ehrliche Tests auf geteilten Ressourcen (Honest tests on shared resources)

Englischer Alias: **Honest tests on shared resources** — verwandt: „Erratic Test“ und „Fragile Test“ (Meszaros), „hermetic tests“, „test isolation“, „measure the effect, not the proxy“, „positive control“ (Messtechnik), „mutation testing“.

Ein Test läuft nicht allein. Er teilt sich mit anderen Läufen **Ports, einen Datenbankserver, Ordner, die Uhr, einen wachsenden Bestand** und mit dem Produkt **eine Welt aus Zwischenständen, Caches und Vorgabewerten**. Dieses Muster legt fest, **woran ein Test sich halten darf**: nur an den **Endzustand**, nur an Ressourcen, die ihm **gehören**, nur an **Messungen mit Positivkontrolle** am Ort des Geschehens, nur an **Werte** (nicht an Schreibweise), nur an **relative** Zahlen und nur an **ausdrücklich genannte** Erwartungen. Und es legt fest, **wie man das beweist**: jeder dieser Schutzmechanismen hat einen **Mutanten**, den die Tests fangen müssen.

Kurz: **Endzustand statt Zwischenstand · Besitz vor Benutzung (Reservierung mit Sperre bis Testende, nie `bind(0)`) · Messen, was der Server tut (Ereignis statt Cache), mit Positivkontrolle · die wirksame Laufzeitliste prüfen statt den Quelltext zu lesen · Werte statt Rohtext · relative statt absolute Zahlen · keine Erwartung auf stillen Vorgabewerten · Bedingung statt Pause, gesteuerte Überlappung statt Glück · Mutanten als Beweis.**

Verwandt: [Abweisen vor dem Lesen](../Abweisen-vor-dem-Lesen/README.md) (dort der Zähler für Abfragen und Körper-Bytes samt Positivkontrolle — hier als Testtechnik verallgemeinert), [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) und [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) (die gesteuerte Überlappung, Abschnitt 4.2, E8), [Fokusführung im DOM](../Fokusfuehrung-im-DOM/README.md) (Browser-Tests, die den Zustand statt der Schreibweise prüfen) — dort nicht doppelt beschrieben. Der Skill `test-ehrlichkeit` (Abgrenzung in Abschnitt 10) sagt, dass **jeder** Test eine Zustandsänderung verifizieren muss; dieses Muster sagt, **was ein Test auf geteiltem Grund zusätzlich beachten muss, damit sein Urteil nicht vom Nachbarn, vom Zufall oder vom Messgerät abhängt**.

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (JavaScript geprobt, C#, SQL)
7. Anti-Beispiele aus der Praxis
8. Tests und Abnahme-Proben mit Mutanten
9. Fallstricke
10. Abgrenzung zu verwandten Mustern und Skills
11. Quellen
12. Herkunft

## 1. Problemstellung

Ein Test hat zwei Aufgaben: **grün sein, wenn das Produkt richtig ist, rot, wenn nicht.** Auf geteiltem Grund verfehlt er beide, meist **unbemerkt**, weil er im Einzellauf auf dem Entwicklerrechner funktioniert. Acht Formen kehren wieder; jede sieht einzeln wie ein kleines Versehen aus.

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **E1 Zwischenstand** | Der Test erwartet nach einem Schritt einen Zustand, den ein **anderer, legitimer** Lauf gleichzeitig ändern darf (aufräumen, überschreiben, verdrängen). Oder zwei Aufräumer stolpern übereinander (`IF EXISTS` … `DROP`). | Falsches Rot nur bei Überlappung („auf meinem Rechner grün“); beim parallelen Gate rot, beim Wiederholen grün. |
| **E2 Unbesessene Ressource** | Der Test holt sich einen Port mit `bind(0)` (das Betriebssystem wählt aus dem **kurzlebigen** Bereich), oder er gibt die Reservierung frei, **bevor** er seinen Neustart gemacht hat. | Der Test trifft das Board oder die Demo (deren Ports im kurzlebigen Bereich liegen) oder verliert den Port an einen Nachbarn zwischen Schließen und Neustart. |
| **E3 Messen über einen Stellvertreter** | Der Zähler liest den **Plan-Cache** statt des Ereignisses; oder er wurde nie gegen eine Abfrage gehalten, die nachweislich läuft. | Der Zähler meldet 0, obwohl gelesen wurde; ein Test, der „null Abfragen“ beweisen soll, ist **wertlos grün**. |
| **E4 Quelltext statt Laufzeit** | Ein Wächter vergleicht zwei Listen, indem er das **Literal** im Quelltext liest. Wirksam ist aber, was zur Laufzeit in der Menge steht (`.add(…)`, bedingte Einträge, Auskommentiertes). | Falsch grün bei Drift, falsch rot bei harmlosen Schreibweisen (Schlusskomma, Escape-Folgen). |
| **E5 Rohtext statt Wert** | Der Test sucht eine Teilzeichenkette im rohen JSON: die Zahl `2` in einer GUID, die auf `2` endet; ein Zeichen, das das JSON maskiert (`A`); eine Kennung nur an dem einen Pfad, an dem man sie erwartet. | Falsch rot mit Wahrscheinlichkeit 1/16 je Lauf (GUID-Zufall), falsch grün bei maskiertem oder eingebettetem Wert. |
| **E6 Absolute Zahl auf wachsendem Bestand** | „Es werden genau 3 Migrationen eingespielt“, „genau 30 Klassen“, „genau 12 Zeilen“. | Rot auf `main`, sobald eine andere Aufgabe etwas hinzufügt — Rot, das mit der geprüften Änderung nichts zu tun hat. |
| **E7 Erwartung auf stillem Vorgabewert** | Ein Fall, eine Tabelle, ein Konfigurationseintrag nennt eine Erwartung nicht; der Lader füllt `0`/`leer`/`false` auf. | Der Test sagt „erwartet 0“, ohne dass jemand 0 erwartet hat; die Kappung eines Budgets wird zum „Fehler“ (Ausgang 10 statt 0). |
| **E8 Zeit und Überlappung dem Zufall überlassen** | Feste Pause oder knappe Frist statt Bedingung; ein Regressionstest, der die Überlappung, gegen die der Schutz da ist, **gar nicht herstellt**. | Wackler unter Last; der Schutz kann ausgebaut werden, ohne dass ein eingecheckter Test rot wird. |

Gemeinsame Wurzel: **Der Test urteilt über etwas, das er nicht besitzt, nicht misst oder nicht ausdrücklich verlangt hat.** Das Urteil hängt dann am Nachbarn (E1, E2, E6), am Messgerät (E3, E4, E5) oder am Zufall (E7, E8). Der Befund eines Reviewers sagt nichts über den nächsten Test derselben Art — deshalb kehrt die Klasse wieder.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf eines Tests (oder einer Testhilfe) eines der folgenden Merkmale zutrifft:

- Der Test **startet einen Dienst, bindet einen Port oder öffnet einen Ordner**, der auch anderen Läufen gehören kann (Board, Demo, zwei Testassemblies, parallele Reviewer-Kopien).
- Es gibt einen **gemeinsamen Datenbankserver** oder ein anderes Fremdsystem, in dem auch **fremde** Sitzungen, Datenbanken oder Ereignissitzungen liegen (Aufräumer, Zähler, Namenspräfixe).
- Der Test **zählt** („keine fachliche Abfrage“, „genau eine Lesung“, „null Bytes gelesen“) oder **beweist ein Nichts** („nichts geschrieben“, „nichts protokolliert“).
- Ein **Wächter-Test** („Drift-Wächter“, „Architekturtest“, „Vertragstest“) liest **Quelltext**, **Konfiguration** oder **Markup** per Muster, um eine **Laufzeiteigenschaft** zu sichern.
- Eine Assertion benutzt `Contains`, `includes`, `LIKE '%…%'` oder einen regulären Ausdruck **auf Rohtext** (JSON, HTML, Protokollzeile) für eine **Kennung, Zahl oder ein Zeichen**.
- Eine Assertion nennt eine **feste Zahl** („3 Migrationen“, „40 Klassen“, „5 Einträge“) für etwas, das mit dem Bestand wächst.
- Eine Tabelle oder ein Fallbuch von Testfällen hat **Spalten mit Vorgabewert** („wenn nicht angegeben: 0“).
- Es gibt **Wartezeiten** (`sleep`, `Task.Delay`, feste Fristen), **Wettläufe** („Antwort kommt später“, „zwei Läufe gleichzeitig“), **Strom und Abruf** oder „unter Last“.
- Die Anforderung sagt „Regressionstest“, „Gegenprobe“, „Wächter“, „der Test muss rot werden, wenn …“.
- Im Review fällt auf: ein Test **besteht auch ohne** die getestete Funktion; ein Zähler wurde nie gegen eine **bekannte Abfrage** gehalten; `bind(0)`/`Port 0` im Test; `Dispose()` des Port-Haltens **vor** dem Neustart; ein `Assert.That(… , Is.EqualTo(<Zahl>))` auf eine Menge, die nicht dem Test gehört.

## 3. Kontext

Typisch: eine Anwendung mit **mehreren Testebenen** (Unit, Integration, Akzeptanz im Browser/HTTP), **mehreren gleichzeitigen Läufen** (Entwickler, Reviewer in eigenen Kopien, Gate, Betrieb von Board und Demo auf demselben Rechner) und **geteilten Außenressourcen** (ein Datenbankserver, ein Port-Bereich, ein Temp-Verzeichnis). Die Tests sind zahlreich, ein Teil läuft automatisch nach Diff ausgewählt, ein Teil nachts. Ein falsches Rot kostet einen Lauf und einen Review-Durchgang; ein falsches Grün kostet **den Schutz selbst**.

Voraussetzungen:

- Es gibt einen **reservierten Bereich** für Testports, der den kurzlebigen Bereich des Betriebssystems **nicht** schneidet (Linux: `/proc/sys/net/ipv4/ip_local_port_range`, Standard `32768–60999`), und eine **Verbotsliste** der Dienstports (Board, Demo).
- Es gibt eine **Messstelle** für das, was zählt (Ereignissitzung, Zähler am Stream, Aufrufzähler in der Testdouble) — und eine **bekannte Abfrage** zur Positivkontrolle.
- Es gibt ein **Inventar** (Liste der Migrationen, Klassenverzeichnis, Fallbuch), aus dem Erwartungen **abgeleitet** werden können.
- Eine **Mutationsprobe** ist möglich: wenigstens ein Schalter je Schutz, den man per Hand oder Skript ausschalten kann.

Nicht gemeint: Leistungsmessung (Antwortzeiten), Lasttests, Chaos-Tests im Betrieb, Fuzzing. Das Muster betrifft Tests, die **richtig/falsch** sagen sollen — sonst nichts.

## 4. Lösung

### 4.1 Drei Fragen vor jedem Test auf geteiltem Grund

1. **Wem gehört es?** Alles, was der Test verändert oder voraussetzt (Port, Datenbank, Sitzung, Datei, Name), gehört ihm — **reserviert und gehalten bis Testende** — oder er fasst es nicht an.
2. **Was misst es, und wo?** Gemessen wird dort, wo das Geschehen **ankommt** (Ereignis, Stream, Wire), nicht dort, wo es **erinnert** wird (Cache, Zwischenspeicher, Quelltext). Und: **Zeigt das Messgerät das, was es soll?** (Positivkontrolle.)
3. **Was wächst, was ist vorgegeben?** Zahlen, Mengen und Erwartungen werden aus dem **Inventar** abgeleitet oder **ausdrücklich** genannt; ein Wert, den niemand hingeschrieben hat, ist keine Erwartung.

### 4.2 Die acht Regeln

| Regel | Aufbau | Eigenschaft |
|---|---|---|
| **E1 Endzustand, idempotent aufräumen** | Die Assertion nennt den **Zustand am Ende** („die Sitzung existiert nicht mehr“), nie einen **Zwischenstand** („nach meinem Schritt existiert sie noch“). Aufräumen ist **idempotent**: „bereits weg“ (Fehlernummer 15151, `ENOENT`, 404 beim Löschen) ist **Erfolg**; **jeder andere** Fehler bleibt Fehler. | Zwei Aufräumer (eigener Dispose, fremder Start) dürfen sich überlappen. |
| **E2 Besitz: Reservierung bis Testende** | Ein Port-Pool vergibt **nur aus dem Testbereich**, **nie aus der Verbotsliste**, **nie** per `bind(0)`; die Vergabe ist eine **Sperre** (Datei mit exklusivem Anlegen, Prozesskennung), die der **Test** hält, nicht der Lauscher; sie endet **nach** dem Neustart. Der Start verweigert, wenn der Testbereich den kurzlebigen Bereich schneidet. Eine Sperre eines toten Prozesses blockiert nicht. | Zwei Läufe (zwei Assemblies, zwei Kopien) bekommen nie denselben Port; kein Test trifft Board oder Demo. |
| **E3 Messen, was der Server tut; Positivkontrolle** | Der Zähler liest **Ereignisse** (Ereignissitzung, Stream-Adapter), nicht den Plan-Cache. Vor jeder Messung läuft eine **Kontrollabfrage**, die nachweislich läuft und an keinem Cache hängt (`OPTION (RECOMPILE)`, Marke): der Zähler muss **genau +1** melden, sonst **bricht die Messung ab** („Der Zähler misst nicht“). | „Null“ ist erst glaubwürdig, wenn „Eins“ gezeigt wurde. |
| **E4 Wirksame Laufzeitliste** | Ein Drift-Wächter **lädt** das Modul (Browser oder `import`) und vergleicht die **wirksame** Menge mit der anderen Seite; kann er nicht laden, ist er rot. Quelltext-Suche ist **zweite Linie**, nie Beweis. Beide Richtungen (nur links, nur rechts) werden gemeldet. | `.add(…)`, bedingte Einträge, Auskommentiertes, Escape-Folgen kippen das Urteil nicht. |
| **E5 Werte statt Rohtext** | Antworten (JSON, HTML) werden **geparst**; verglichen werden **Werte** (Zahl = Zahl, GUID-Token normalisiert), und gesucht wird in der **gesamten** Antwort, nicht an einem erwarteten Pfad. Texte werden nach dem Dekodieren verglichen. | `2` ≠ `…0002`; `A` ist „A“; die fremde Kennung unter `hinweis.spalteId` wird gefunden. |
| **E6 Relative Zahlen** | Erwartet wird **alles nach dem Bestand** („Inventar minus Ausgangsstand“); wo der Inhalt zählt, wird **der Inhalt** geprüft (das Ergebnis der Rückfüllung), nicht nur die Anzahl. | Eine fremde No-op-Migration macht keinen Test rot; eine fehlende Rückfüllung schon. |
| **E7 Keine stille Vorgabe** | Der Lader wirft, wenn eine Erwartung **fehlt**. Erwartungen, die sich aus der Regel ergeben (Kappung → Ausgang 10), werden **berechnet** und gegen das Fallbuch gehalten, nicht umgekehrt. | Ein neuer Fall ohne Erwartung kommt nicht ins Fallbuch. |
| **E8 Bedingung statt Pause; gesteuerte Überlappung** | Warten ist `warteBis(Bedingung, Frist)`: kehrt **sofort** zurück, wenn die Bedingung gilt, scheitert **mit benanntem Fehler** an der Frist; die Frist ist **großzügig und zentral** (eine Konstante je Einheit), die Uhr im Test **gestellt**. Ein Regressionstest zum Wettlauf **stellt die Überlappung her** (Tor: Antwort halten, Folgemeldungen zustellen, freigeben) und **zählt** (genau zwei Lesungen). | Der Schutz vor dem Wettlauf kann nicht ohne roten Test ausgebaut werden. |

Dazu die **Regel 0** über allem: **E9 Mutanten als Beweis.** Zu jeder Regel gehört ein Schalter, der den Schutz **ausschaltet**; die Tests müssen ihn fangen (Abschnitt 8). Ein Schutz, dessen Mutant überlebt, ist ein Wunsch, kein Schutz.

### 4.3 Reihenfolge beim Schreiben (Datenfluss)

```text
Test entwerfen
  |
  v  1. Besitz klären (E2)        Was reserviere ich? Port, Datenbank, Sitzung, Ordner -> Reservierung, gehalten bis Testende
  |
  v  2. Messpunkt wählen (E3, E4) Wo kommt das Geschehen an? Ereignis, Stream, geladene Laufzeitliste -- nicht Cache, nicht Quelltext
  |
  v  3. Positivkontrolle (E3)     Zeigt das Messgerät eine bekannte Sache? (+1) Wenn nein: Abbruch "misst nicht"
  |
  v  4. Erwartung ableiten (E5-E7) Wert statt Rohtext; relativ zum Inventar; jede Zahl und jeder Rest-Fall ausdrücklich
  |
  v  5. Zeit stellen (E8)         Bedingung statt Pause; Überlappung per Tor herstellen; Frist zentral
  |
  v  6. Endzustand prüfen (E1)    nur den Zustand am Ende; Aufräumen idempotent
  |
  v  7. Mutantenprobe (E9)        je Schutz ein Schalter; Tests müssen rot werden; Ergebnis ins Protokoll
```

### 4.4 Aufbau nach IOSP

- **Integration**: der Test selbst (Reihenfolge der Schritte 1–6), `Testport.Binde` (reservieren → lauschen), `zaehleFachlicheAbfragen` (Positivkontrolle → vorher → laufen → nachher).
- **Operationen** (rein, einzeln testbar): `driftZwischen(clientQuelltext, serverMenge)`, `kommtKennungVor(json, gesucht)`, `kommtTextVor`, `erwarteteAnzahl(inventar, bestand)`, `ladeFaelle`, `waehle`.
- **Daten**: `Reservierung {nummer, sperrdatei}`, Fall `{name, ausgang, …}`, Ereignisliste, Inventar.
- **Ressourcen/Adapter**: Port-Pool (Sperrordner), Datenbankserver (Ereignissitzung), Uhr (gestellt im Test), Modul-Lader.

### 4.5 Warum diese Form

- **Isolation ist Voraussetzung deterministischer Tests** — „Keep your tests isolated from each other, so that execution of one test will not affect any others“ (Fowler, Quelle 1). Das Muster fügt hinzu, **wie** man das bei Ressourcen tut, die man nicht vervielfältigen kann (ein Port, ein Server): **Besitz mit Sperre** statt Hoffnung.
- **Hermetisch, wo es geht; sonst Verträge** — Googles Testgrößen (Quelle 2): Tests auf geteilten Ressourcen sind mittlere/große Tests, und dort sei „die Sicherung aus“. E1–E3 sind die Sicherung, die man selbst baut.
- **Nie nackt schlafen** — „Never use bare sleeps to wait for asynchronous responses: use a callback or polling“ (Quelle 1); und: „Polling should include a timeout so a test that never stabilizes still fails“ (Quelle 2, sinngemäß). Das ist `warteBis`.
- **Der Plan-Cache ist kein Zähler** — `OPTION (RECOMPILE)` erzeugt „a new, temporary plan“, der „immediately discard[ed]“ wird (Quelle 4); `usecounts` zählt Nachschlagen im Cache (Quelle 5). Ein Zähler, der dort liest, **sieht diese Abfragen nie**. Ereignisse (Extended Events, Quelle 6) sehen, was ausgeführt wurde.
- **Positivkontrolle** ist Messtechnik: ein Messgerät, das auch bei Anwesenheit des Messgegenstands „nichts“ anzeigen könnte, beweist mit „nichts“ nichts. Das Muster ist dieselbe Idee wie die Mutation Probe im Skill `test-ehrlichkeit`, nur auf das **Messgerät** angewendet.
- **Mutationsprüfung** (Quelle 7) ist der einzige Weg, zu zeigen, dass ein Test **etwas fängt**: ein Mutant, der von einem Test „getötet“ wird, belegt den Schutz; die „mutation score“ ist die Zahl getöteter durch alle Mutanten.
- **Port-Bereiche** (Quellen 8, 9): `ip_local_port_range` ist der Bereich, aus dem das System **automatisch** vergibt; `bind(0)` landet dort. Dienstports darin (RFC 6335: „User Ports“ 1024–49151, „Dynamic Ports“ 49152–65535, aber Linux vergibt ab 32768) sind **nicht** geschützt; `ip_local_reserved_ports` schützt nur vor automatischer Vergabe, nicht vor explizitem Bind. Wer Ports sicher haben will, nimmt einen **eigenen Bereich außerhalb**.

### 4.6 Grenze des Musters (wichtig)

Nicht jeder Test braucht alles. Ein reiner Unit-Test ohne Außenwelt hat keinen Besitz (E2), keinen Messpunkt (E3) und kein Inventar (E6). Das Muster greift **an den Stellen, an denen der Test über sich hinausreicht**; die Erkennungszeichen in Abschnitt 2 sind die Schwelle. Auch gilt: **Quelltext-Suche bleibt erlaubt** — als **zweite** Linie, die **Verbotenes** findet („kein `bind(0)` im Testprojekt“, Architekturtest), nicht als Beweis einer **wirksamen** Eigenschaft.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A. Pool mit Sperrdateien + Verbotsliste** (Referenz) | mehrere Prozesse auf einem Rechner (Testassemblies, Reviewer-Kopien) | Sperrdateien können verwaisen → Prozesskennung prüfen; Sperrordner ist gemeinsam |
| **B. Docker/Netzwerk-Namensraum je Lauf** | CI mit Containern | Port-Frage entfällt, der Aufbau kostet Zeit und Rechte; auf dem Entwicklerrechner oft nicht vorhanden |
| **C. Betriebssystem reserviert** (`ip_local_reserved_ports`) | Dienstports sollen nie automatisch vergeben werden | schützt **nicht** vor explizitem Bind und erfordert Rechte; ersetzt den eigenen Bereich nicht |
| **D. Ereignissitzung je Testdatenbank** (Referenz für E3) | Zähler auf geteiltem Datenbankserver | Aufräumen verwaister Sitzungen nötig (E1); Filter auf die eigene Datenbank |
| **E. Zähler im Treiber/Adapter** (Testdouble, Stream-Adapter) | kein Serverzugriff möglich | misst, was der Client sendet, nicht was der Server ausführt; Positivkontrolle bleibt Pflicht |
| **F. Wächter durch Schablonentest statt Laufzeitprobe** | Laufzeit nicht ladbar (z. B. reines Markup) | nur zweite Linie; ergänzt durch eine Probe im Browser |
| **G. Laufzeitliste aus einer Quelle erzeugen** | Client und Server teilen eine Liste | beseitigt den Drift (kein Wächter nötig); Testbedarf entfällt für E4, die **Quelle** braucht Tests |

## 6. Beispiele

JavaScript ist **geprobt** (Referenz und Tests in [`Referenz/`](Referenz/), Node 20, ohne Abhängigkeiten, deterministisch ohne echte Wartezeiten, echte Ports nur zwischen 20000 und 29999). **C# und SQL sind nicht geprobt in diesem Repo**; sie zeigen die Form der Fixes, aus denen das Muster entstand (Ablauf der Läufe: Abschnitt 7).

### 6.1 JavaScript (geprobt)

**E1 — Aufräumen idempotent, Haken zwischen Prüfen und Handeln** ([`Referenz/ehrlich.mjs`](Referenz/ehrlich.mjs)):

```js
export function loescheSitzung(server, name, zwischenPruefenUndHandeln = () => {}) {
  if (!server.existiert(name)) return;           // IF EXISTS
  zwischenPruefenUndHandeln();                   // Haken: im Test löscht hier der andere Lauf
  try {
    server.drop(name);
  } catch (fehler) {
    if (fehler.number === SITZUNG_EXISTIERT_NICHT) return;   // Ziel erreicht
    throw fehler;                                           // jeder andere Fehler bleibt ein Fehler
  }
}
```

```js
test("E1b B kommt A zwischen Prüfen und Löschen zuvor: kein Fehler, Endzustand erreicht", () => {
  const s = serverMitSitzung();
  loescheSitzung(s, "sitzung-a", () => s.sitzungen.delete("sitzung-a"));
  assert.equal(endzustandErreicht(s, "sitzung-a"), true);
});
test("E1d Positivkontrolle: ohne jeden Aufräumer ist die Endkontrolle rot", () => {
  assert.equal(endzustandErreicht(serverMitSitzung(), "sitzung-a"), false);
});
```

**E2 — Reservierung gehört dem Test, nicht dem Lauscher**:

```js
const t = await Testport.binde(meinPool);
await t.schliesseLauscher();                                       // der Port ist bindbar, aber nicht frei
await assert.rejects(() => fremderPool.reserviere([t.nummer]), /Kein freier Testport/);
await t.lausche();                                                 // Neustart auf demselben Port
await t.ende();                                                    // erst jetzt wieder vergebbar
```

Der Pool überspringt Dienstports (`46767`, `46780`) auch als erste Kandidaten, wirft bei Überlappung mit dem kurzlebigen Bereich, legt die Sperre mit `writeFileSync(…, { flag: "wx" })` an und räumt die Sperre eines toten Prozesses weg (`process.kill(pid, 0)`).

**E3 — Messen am Ereignis, Positivkontrolle**:

```js
export function pruefeDassDerZaehlerMisst(zaehler, db) {
  const vorher = zaehler.stand();
  db.ausfuehren("SELECT 1 FROM dbo.Aufgabe OPTION (RECOMPILE) -- Kontrolle");
  const differenz = zaehler.stand() - vorher;
  if (differenz !== 1) throw new Error(`Der Zähler misst nicht: Kontrollabfrage zählte ${differenz} statt 1`);
}
```

**E4 — wirksame Liste laden statt Quelltext lesen**:

```js
async function wirksam(quelltext) {
  const modul = await import("data:text/javascript;base64," + Buffer.from(quelltext).toString("base64"));
  return new Set(modul.fuellzeichen);
}
```

**E5 — Werte statt Rohtext** (gesamte Antwort, GUID-Token normalisiert):

```js
export function kommtKennungVor(jsonText, gesucht) {
  const dokument = JSON.parse(jsonText);
  return [...werte(dokument)].some((wert) => {
    if (typeof gesucht === "number") return wert === gesucht;
    return typeof wert === "string" && (wert.match(GUID) ?? []).some((t) => t.toLowerCase() === gesucht.toLowerCase());
  });
}
```

**E8 — gesteuerte Überlappung** (Tor statt Wartezeit):

```js
const lauf = nachleser.meldung();            // erste Lesung läuft, Antwort gehalten
await tick();
await nachleser.meldung(); await nachleser.meldung(); await nachleser.meldung();   // drei Folgemeldungen
tore[0].los(6); await tick(); await tick();  // erste Antwort freigeben
assert.equal(zaehler.n, 2);                  // genau zwei Lesungen, nicht eine, nicht vier
tore[1].los(9); await lauf;
assert.equal(nachleser.stand, 9);
```

### 6.2 C# (nicht geprobt; angelehnt an die Fixes)

**E2 — Port-Pool mit Dienstport-Ausschluss, Sperre über `FileShare.None`**:

```csharp
internal static class FreierPort
{
    private const int ErsterPort = 20000;
    private const int LetzterPort = 29999;
    private static readonly int[] DienstPorts = [46767, 46780]; // Board und Demo: nie binden, auch nicht kurz.

    internal static Portreservierung Reserviere((int Anfang, int Ende) kurzlebig, IEnumerable<int> kandidaten, string sperrordner)
    {
        var bereicheUeberlappen = kurzlebig.Anfang <= LetzterPort && kurzlebig.Ende >= ErsterPort;
        if (bereicheUeberlappen)
        {
            throw new InvalidOperationException($"Testports {ErsterPort}–{LetzterPort} überlappen kurzlebige Ports {kurzlebig.Anfang}–{kurzlebig.Ende}.");
        }

        foreach (var port in kandidaten.Where(port => !DienstPorts.Contains(port)))
        {
            var sperre = VersuchePortZuSperren(port, sperrordner);   // FileMode.OpenOrCreate, FileShare.None
            if (sperre is not null)
            {
                return new Portreservierung(port, sperre);           // gehalten bis Dispose() am Testende
            }
        }

        throw new InvalidOperationException($"Kein freier Testport in {ErsterPort}–{LetzterPort}.");
    }
}
```

Die Reservierung wird **nach** dem Neustart des Programms freigegeben, nicht beim Schließen des Lauschers; ein Bind-Spion im Test sieht ausschließlich den Testport.

**E1 — idempotentes Löschen, Fehler 15151 ist Erfolg**:

```csharp
private const int SitzungExistiertNicht = 15151;

internal static async Task LoescheSitzungAsync(SqlConnection verbindung, string sitzung)
{
    await using var befehl = verbindung.CreateCommand();
    befehl.CommandText = $"DROP EVENT SESSION [{sitzung.Replace("]", "]]", StringComparison.Ordinal)}] ON SERVER;";
    try
    {
        await befehl.ExecuteNonQueryAsync();
    }
    catch (SqlException fehler) when (fehler.Number == SitzungExistiertNicht)
    {
        // eigener Dispose und fremder Start löschten gleichzeitig: die Sitzung ist weg, das Ziel erreicht
    }
}
```

Der Test löscht die Datenbank **nicht vor** `DisposeAsync` (damit der Zwischenstand „Sitzung existiert noch“ nicht die Erwartung ist) und prüft am Ende nur: **die Sitzung ist weg**.

**E5 — Wert statt Rohtext (System.Text.Json)**:

```csharp
private static IEnumerable<JsonElement> Werte(JsonElement element)
{
    switch (element.ValueKind)
    {
        case JsonValueKind.Array:
            foreach (var kind in element.EnumerateArray().SelectMany(Werte)) yield return kind;
            break;
        case JsonValueKind.Object:
            foreach (var kind in element.EnumerateObject().Select(eigenschaft => eigenschaft.Value).SelectMany(Werte)) yield return kind;
            break;
        default:
            yield return element;
            break;
    }
}

// Eine fremde Zahl steckt nicht in einer GUID, die auf dieselbe Ziffer endet; eine GUID mit Präfix wird als Token gefunden.
var fremdeSpalteImAntwortText = Werte(antwort.RootElement).Any(wert => wert.ValueKind == JsonValueKind.Number && wert.GetInt32() == fremdeSpaltenId);
```

**E6 — relative Zahl, Inhalt**:

```csharp
var alle = new MigrationenAusRessourcen().Lesen();
var erwartet = Enumerable.Range(bestand.Count, alle.Anzahl - bestand.Count).Select(index => alle[index]).ToList();
var bericht = await new MigrationenEinspielen().EinspielenAsync(verbindung, jetzt);
Assert.That(bericht.AnzahlEingespielt, Is.EqualTo(erwartet.Count));
Assert.That(erwartet.Select(m => m.Name), Does.Contain(registermigration.Name));
Assert.That(register, Is.EqualTo("5,gw,kd,kdabcdef"));   // der INHALT der Rückfüllung, nicht nur die Anzahl
```

**E8 — Bedingung mit Frist**:

```csharp
internal static async Task WarteBisAsync(Func<Task<bool>> bedingung, TimeSpan frist, TimeSpan takt)
{
    var ende = DateTime.UtcNow + frist;
    while (!await bedingung())
    {
        if (DateTime.UtcNow > ende)
        {
            throw new TimeoutException($"Die Bedingung wurde binnen {frist.TotalSeconds:0} s nicht erfüllt.");
        }

        await Task.Delay(takt);
    }
}
```

Die Fristen stehen **zentral** (`BrowserLesefrist`: 20 s für Aufgabe und Board, 15 s für Klassen), nicht an jeder Assertion.

### 6.3 SQL (nicht geprobt)

**E3 — Ereignissitzung je Testdatenbank, Zählen am Ereignis, Marke als Positivkontrolle der Ankunft**:

```sql
-- Sitzung der Testdatenbank anlegen (Name = Datenbankname; Filter auf die EIGENE Datenbank)
CREATE EVENT SESSION [<Testdatenbank>] ON SERVER
    ADD EVENT sqlserver.rpc_completed (SET collect_statement = (1) WHERE sqlserver.database_id = <id>),
    ADD EVENT sqlserver.sql_batch_completed (WHERE sqlserver.database_id = <id>)
    ADD TARGET package0.ring_buffer (SET max_events_limit = 0, max_memory = 51200)
    WITH (MAX_DISPATCH_LATENCY = 1 SECONDS, EVENT_RETENTION_MODE = NO_EVENT_LOSS, STARTUP_STATE = OFF);
```

```sql
-- Lesen: Marke (zuvor mit SELECT N'marke' ausgelöst) muss angekommen sein, dann zählt die Differenz der fachlichen Aufrufe
WITH ziel AS
(
    SELECT CAST(t.target_data AS XML) AS daten
      FROM sys.dm_xe_sessions s
      JOIN sys.dm_xe_session_targets t ON t.event_session_address = s.address
     WHERE s.name = @sitzung
       AND t.target_name = N'ring_buffer'
),
texte AS
(
    SELECT e.n.value('(data[@name="statement" or @name="batch_text"]/value)[1]', 'NVARCHAR(MAX)') AS text
      FROM ziel
     CROSS APPLY ziel.daten.nodes('/RingBufferTarget/event') e(n)
)
SELECT ISNULL(SUM(CASE WHEN text LIKE N'%' + @marke + N'%' THEN 1 ELSE 0 END), 0) AS MarkeGesehen,
       ISNULL(SUM(CASE WHEN text LIKE @fachlich THEN 1 ELSE 0 END), 0)           AS FachlicheAufrufe
  FROM texte;
```

Nicht `sys.dm_exec_cached_plans` zum Zählen nehmen: ein `OPTION (RECOMPILE)`-Aufruf erscheint dort nie.

**E1 — Aufräumen mit Vorprüfung, die das Rennen nicht ausschließt**:

```sql
IF EXISTS (SELECT 1
             FROM sys.server_event_sessions
            WHERE name = @sitzung)
BEGIN
    DROP EVENT SESSION [<sitzung>] ON SERVER;   -- kann trotzdem 15151 werfen: der Aufrufer fängt es und wertet es als Erfolg
END;
```

**E6 — Kontrollzahl aus dem Bestand**:

```sql
SELECT COUNT(*) AS Eingespielt
  FROM dbo.MigrationJournal
 WHERE Name NOT IN (SELECT Name FROM @Bestand);   -- Erwartung = Inventar minus Bestand, keine feste Zahl
```

## 7. Anti-Beispiele aus der Praxis

Jedes Anti-Beispiel ist ein Fall, in dem ein Test der Klasse in Review oder Nacharbeit auffiel; die Läufe liegen im Projekt unter `.factory/laeufe/` (Karte, Rolle, Lauf). „Art“ trennt: **Befund** (der Reviewer machte den Mangel mit einer Probe rot) von **Vorsorge** (im Muster als Muss mit Mutant, im Lauf nicht aufgetreten).

| Regel | Karte, Lauf | Anti-Beispiel | Art | Nacharbeit |
|---|---|---|---|---|
| E3, E9 | #211 B4, `211-code-reviewer-1/2/3` | Grenztests prüften den **Status**, zählten keine Lesezugriffe; der SQL-Zähler meldete **null**, obwohl mit `OPTION (RECOMPILE)` gelesen wurde (`Teilaufgabenbestand.cs`); ein Ein-Byte-Leser ließ die eingecheckten Tests **grün**. | Befund (Probe: 1 Byte gelesen, Tests grün) | Zähler am Ereignis (Ereignissitzung), Positivkontrolle +1, Handler-Bytes am Stream-Adapter, Mutant „Ein Byte“ rot |
| E1 | #211 B5, `211-code-reviewer-3` | Der Aufräumtest erwartete nach `DROP DATABASE` **zwingend** noch die Ereignissitzung; der Start eines anderen Laufs räumt sie legitim vorher weg → `Expected: True / But was: False`. | Befund (festgelegte Reihenfolge reproduziert) | Erwartung nur Endzustand „Sitzung weg“; beide Varianten (A allein, B zuvor) grün, ohne Aufräumer rot |
| E1 | #211 B6, `211-code-reviewer-4` | Eigener Dispose und fremder Start lösen dieselbe Sitzung gleichzeitig zwischen `IF EXISTS` und `DROP` → SQL 15151, einmal im eigenen Dispose, in der Wiederholung im fremden Start. | Befund (echter SQL Server, 50/50 grün mit lebender Datenbank, rot ohne) | 15151 als „bereits weg“ werten, jeder andere Fehler bleibt Fehler |
| E2 | #235 B1, `235-code-reviewer-1` | Die Testhilfe `TcpVerbindungsrest` bindete mit `bind(0)`; der Kernel vergibt aus `32768–60999` — darin liegen **46767 und 46780** (Board, Demo). Beim Dienstwechsel kann der Test den Neustart blockieren. | Befund (Pool-Probe lieferte `39997`, `44883`, 2/2 rot) | Port-Pool im Bereich 20000–29999 mit Verbotsliste; Bind-Spion sieht nur den Testport |
| E2 | #235 B1, `235-code-reviewer-2` | Der Listener-Test rief `belegung.Dispose()` **vor** dem Neustart auf demselben Port; die Dateisperre war damit frei, die andere Assembly bekam den Port; das echte Programm endete mit Code 4. | Befund (Probe vergab P vor Testende an den Nachbarn) | Reservierung hält bis nach dem Neustart; Bind-Wiederholer: zweiter Lauf mit einzigem Kandidaten P wird abgewiesen |
| E4 | #230 B1, B3, `230-code-reviewer-1/2/3` | Der Drift-Wächter (Client-Füllzeichen gegen Server-Liste) las das **Literal**: `.add("​")` blieb unerkannt, ein auskommentiertes Literal bei leerer wirksamer Menge blieb grün; ein verkettetes `.add` nach der ersten Nachbesserung ebenfalls; das statische Escape-Lesen nahm nach vier Hexzeichen **weitere** mit (`"ㅤA"` → falsch). | Befund (je Variante geprobt) | Laufzeittest im Browser prüft das wirksame Prädikat; Quelltext-Wächter nur als zweite Linie |
| E5 | #240, `240-code-reviewer-1`, `240-entwickler-1` | Rohtextvergleich auf JSON: eine gültige GUID mit Endziffer `2` bei `miId = 2` machte den Test rot (Wackler, 1/16); die Umstellung prüfte die fremde Spalten-ID **nur unter `boards[].spalte.id`** (Anforderung: gesamte Antwort) und eine entfernte GUID nur als **ganzen** Wert (nicht eingebettet) — beide Lücken blieben grün. | Befund (Gegenproben: fälschlich grün bei `hinweis.spalteId` und bei Präfix) | Werte-Suche über die gesamte Antwort, GUID-Token normalisiert |
| E6 | #241, `241-entwickler-1`, `241-code-reviewer-1` | Der Migrationstest erwartete eine **feste Anzahl** eingespielter Migrationen; eine spätere Migration einer anderen Aufgabe machte ihn rot (`Expected 1, was 3`) — rot auf `main`, ohne Bezug zur Änderung. | Befund (rot auf dem Stand vor der Nacharbeit) | Erwartung = alle Migrationen nach dem Bestand; Registermigration muss darunter und im Journal stehen; die vier rückgefüllten Kürzel werden geprüft; Mutant „Rückfüllung fehlt“ rot |
| E7 | #247, `247-entwickler-1`, `247-code-reviewer-1` | Ein Fallbuch-Fall ohne `ausgang` (Vorgabe 0): die Regel zog rund 30 Klassen (Entwicklerbericht: ~2144 s bei Budget 1800 s; der Reviewer zählte 34 Klassen des Rangs 4), die Kappung stellte eine Klasse zurück → Ausgang **10**, der Fall erwartete 0 und war seit mehreren Commits rot. | Befund (rot auf `main`) | `ausgang = 10` ausdrücklich, direkt zugeordnete Klasse gesichert; Gegenprobe: ohne die Zuordnung rot |
| E8 | #229 B1, `229-code-reviewer-1/2` | Die Browsertests für „Folgemeldung beim Nachlesen“ erzwangen die **Überlappung nicht** und zählten **keine Abrufe**; bei deaktiviertem Vormerken blieben drei einschlägige Tests grün. Davor: Lesefristen an sechs Assertions verstreut, unter Last gerissen. | Befund (eigene gesteuerte Probe: **eine** statt zwei Lesungen) | Erste Antwort halten, Folgemeldungen zustellen, freigeben, genau zwei Lesungen; Fristen zentral (`BrowserLesefrist`); ohne Vormerken 4/5 rot |
| E9 | #230 B2, `230-code-reviewer-1/2` | Die Tests sicherten Ziffern und Satzzeichen nicht: entfernt man `N` bzw. `P` aus der Sichtbarkeitsregel, blieben **alle 42** Ausgabeerwartungen grün (die Mutanten lieferten `M` statt `7`/`!`). | Befund (Mutanten überlebten) | Eigene Fälle `​7Mira` → `7`, `́!Mira` → `!`; je Mutant rot |
| E1–E8 | alle | Der Befund „der Test ist an dieser Stelle schwach“ wurde **je Stelle** nachgearbeitet; die nächste Stelle fiel erneut auf (#240: zwei Nachbesserungen, #230: drei Runden, #211: sechs Befunde in der Klasse). | Wiederkehr der Klasse | Dieses Muster |

## 8. Tests und Abnahme-Proben mit Mutanten

### 8.1 Prinzip: den Test prüfen, nicht nur das Produkt

Auf geteiltem Grund ist die Testhilfe selbst das, was zu prüfen ist. Die Referenz macht das sichtbar: Die Hilfen (`Portpool`, `zaehleFachlicheAbfragen`, `driftZwischen`, `kommtKennungVor`, `erwarteteAnzahl`, `ladeFaelle`, `warteBis`, `Nachleser`) haben je einen **Schalter**; die 32 Proben entscheiden mit festen Szenarien, ob der Schutz wirkt.

- **Deterministisch**: kein `sleep`, keine Uhr des Rechners (gestellte Uhr), Wettlauf per **Haken zwischen Prüfen und Handeln** (E1) oder **Tor** (E8), Portvergabe mit einem **Spion**/einer **Probe**, nie „zehnmal wiederholen und hoffen“.
- **Positivkontrolle in jeder Messprobe** (E3): ein Zähler, der „0“ meldet, wird erst geglaubt, wenn ein Kontrollaufruf „1“ ergab.
- **Rot zuerst zeigen** (Probe „Rot gezeigt“ je Regel): die **naive** Form wird neben die ehrliche gestellt, damit sichtbar ist, was sie falsch entscheidet (E1e, E3d, E8d).

### 8.2 Testfälle (Referenz: [`Referenz/ehrlich.test.mjs`](Referenz/ehrlich.test.mjs))

| Nr | Probe |
|---|---|
| E1a–e | A allein; B zuvor (Haken); anderer Fehler bleibt Fehler; ohne Aufräumer Endkontrolle rot; naiver Zwischenstand falsch rot |
| E2a–e | Dienstports als Kandidaten übersprungen; Vergabe im Testbereich außerhalb des kurzlebigen Bereichs; Überlappung verhindert den Start; Sperre hält über Lauscher-Neustart bis zum Ende; Sperre eines toten Laufs blockiert nicht |
| E3a–d | Abfrage ohne Cache-Eintrag zählt; abgewiesener Weg zählt null; kaputter Zähler fliegt an der Positivkontrolle auf; Cache und Ereignis widersprechen sich (rot gezeigt) |
| E4a–f | gleiche Listen; Schlusskomma; Literal-Drift; verkettetes `.add`; auskommentiertes Literal; Escape `ㅤA` |
| E5a–d | `2` nicht in `…a2`; fremde Kennung in der gesamten Antwort; GUID mit Präfix; maskierter Text |
| E6a–b | Erwartung folgt dem Inventar; fremde No-op-Migration bricht nichts; Inhalt der Rückfüllung |
| E7a–b | Erwartung ohne Wert wird abgelehnt; Kappung meldet 10, direkt zugeordnete Klassen bleiben |
| E8a–d | `warteBis` kehrt an der Bedingung zurück (14 s, nicht 6 s, nicht 20 s); an der Frist benannter Fehler; gesteuerte Überlappung (genau zwei Lesungen, Stand 9); naiver Test bleibt ohne Schutz grün, die gesteuerte Probe rot |

### 8.3 Mutanten (Ergebnis der Probe, 2026-12-06, Node 20, `Referenz/mutanten.sh`, Ausgabe in [`Referenz/mutanten-lauf.txt`](Referenz/mutanten-lauf.txt))

Referenz: 32 Tests grün (dreimal nacheinander). Naiv (`MUT=alle`, alle Schalter aus): 18 von 32 rot — die 14 grünen sind Proben, die **strukturell** nie falsch sind (E1a, E1d, E1e, E2c, E3b, E3d, E4a–c, E5b, E6a, E8d) oder deren Mutant nicht zu `alle` gehört (E1c `alleFehlerSchlucken`, E7b `direktKuerzbar`; beide werden einzeln gefangen). Die naive Variante ist **derselbe Code mit allen Schaltern aus**, keine Neuschreibung.

| Schutz | Mutant | gefangen von |
|---|---|---|
| E1 Aufräumen idempotent | `nichtIdempotent` (15151 ist Fehler) | E1b |
| E1 andere Fehler bleiben Fehler | `alleFehlerSchlucken` | E1c |
| E1 Endkontrolle nicht leer | `endkontrolleLeer` | E1d |
| E2 Dienstports ausgeschlossen | `verbotenErlaubt` | E2a |
| E2 nie `bind(0)` | `bind0` | E2a, E2b, E2d, E2e |
| E2 Überlappung verhindert Start | `bereichUeberlappungIgnorieren` | E2c |
| E2 Sperre überhaupt | `keineSperre` | E2d |
| E2 Reservierung bis Testende | `freigabeVorNeustart` | E2d |
| E2 tote Sperre blockiert nicht | `totSperreBlockiert` | E2e |
| E3 Ereignis statt Cache | `zaehlerAmCache` | E3a, E3b |
| E3 Positivkontrolle | `ohnePositivkontrolle` | E3c |
| E4 wirksame Laufzeitliste | `liestQuelltext` | E4d, E4e, E4f |
| E5 Werte statt Rohtext | `rohtext` | E5a, E5c, E5d |
| E5 gesamte Antwort | `nurEinPfad` | E5b, E5c |
| E5 eingebettete Kennung | `nurGanzerWert` | E5c |
| E6 relative Zahl | `absoluteZahl` | E6b |
| E6 Inhalt, nicht nur Anzahl | `rueckfuellungFehlt` | E6a |
| E7 keine stille Vorgabe | `ausgangVorgabe` | E7a |
| E7 direkt zugeordnete Klasse bleibt | `direktKuerzbar` | E7b |
| E8 Bedingung statt Pause | `festePause` | E8a, E8b |
| E8 Vormerken (Überlappung hergestellt) | `ohneVormerken` | E8c |

21 Mutanten, 21 gefangen; keiner überlebt.

### 8.4 Abnahme-Proben wörtlich (aus den Befunden)

- **Gegeben** vier K8-Formfehler; **wenn** sie aufgerufen werden; **dann** HTTP 400, unveränderter Bestand und **0** tatsächlich ausgeführte fachliche Abfragen; eine ungecachte Kontrollabfrage zählt **genau +1**; ein vollständig gesendeter DELETE mit 1 000 000 Byte liefert 200/404 und **0** vom Handler gelesene Bytes; der **Ein-Byte-Mutant** macht den eingecheckten Test rot. (E3)
- **Gegeben** A löscht seine Testdatenbank; **wenn** A allein aufräumt (Variante 1) und **wenn** B mit eigener Laufkennung vor As Positivkontrolle startet (Variante 2); **dann** beide ohne falsches Rot, die Sitzung ist weg; **ohne jeden Aufräumer** wird die Endkontrolle rot. **Und** A/B zeitgleich auf dieselbe verwaiste Sitzung: kein Fehler. (E1)
- **Gegeben** die Kandidaten 46767, 46780 und ein freier Testport; **wenn** ein Port reserviert wird; **dann** sieht ein Bind-Spion ausschließlich den Testport; die Pool-Probe liefert Ports **nur** aus `20000–29999`. **Gegeben** Test A mit reserviertem P; **wenn** A den Lauscher schließt; **dann** wird Test B mit einzigem Kandidaten P bis zum **Ende von A** abgewiesen, A startet auf P erfolgreich neu, danach ist P wieder vergebbar. (E2)
- **Gegeben** gleiche Listen; **dann** grün. **Gegeben** U+200B nur im Client — per Literal, per `.add("​")`, per verkettetem `.add` — **dann** rot; auskommentiertes Literal bei leerem wirksamen Set **rot**; `["ㅤA"[0]]` **grün** (enthält nur U+3164), `["ㅤ"]` bleibt rot. (E4)
- **Gegeben** eine gültige Antwort; **wenn** die fremde Test-ID `47291` in der sichtbaren Spalte **oder** zusätzlich unter `hinweis.spalteId` steht; **dann** je rot; die gültige Antwort mit GUID-Endziffer `2` bei `miId = 2` grün; die entfernte GUID im Feld `board`, einmal exakt, einmal mit Präfix: **je rot**. (E5)
- **Gegeben** die Migrationsliste um eine No-op-Migration erweitert; **dann** der Test grün; **gegeben** die Registermigration ohne Rückfüllung; **dann** rot. (E6)
- **Gegeben** ein Fall ohne Erwartung; **dann** wird er beim Laden abgelehnt; **gegeben** das Budget gekappt; **dann** Ausgang 10, die direkt zugeordnete Klasse bleibt gewählt; ohne die Zuordnung rot. (E7)
- **Gegeben** die erste Antwort zu Stand 6 gehalten; **wenn** eine bzw. drei Folgemeldungen zugestellt und danach freigegeben werden; **dann** **genau zwei** Lesungen, letzter Text in Stand 7 bzw. 9; erste Antwort 500: trotzdem nachlesen; Wechsel zu #2: kein weiterer Abruf für #1; ohne Vormerken **4/5 rot**. (E8)
- **Gegeben** die Bedingung gilt nach 14 s bei Frist 20 s; **dann** `warteBis` kehrt bei 14 s zurück (nicht bei 6, nicht bei 20); gilt sie nie: Fehler „nach 20000 ms nicht erfüllt“. (E8)

## 9. Fallstricke

| Fallstrick | Gegenmittel |
|---|---|
| **Positivkontrolle verfälscht die Messung** (die Kontrollabfrage zählt mit). | Kontrolle **vor** dem Messfenster, Differenz **innerhalb** des Fensters; das Fenster enthält nie die Kontrolle. |
| **Ereignissitzung ist zeitversetzt** (Dispatch-Latenz). | Marke setzen, **warten bis die Marke angekommen ist** (bedingtes Warten mit Frist), erst dann den Stand lesen. |
| **Zähler filtert nicht auf die eigene Datenbank**: parallele Läufe verfälschen. | Filter auf `database_id` der **eigenen** Testdatenbank; Sitzungsname = Datenbankname. |
| **Aufräumer räumt fremde, noch lebende Sitzungen ab.** | Nur **verwaiste** (`DB_ID(name) IS NULL`) und nur mit **eigenem Präfix**. |
| **Verwaiste Sperrdatei nach Absturz** blockiert den Port für immer. | Prozesskennung in die Sperre schreiben, tote Kennung = Sperre löschen (E2e). |
| **Sperrordner pro Lauf statt gemeinsam**: zwei Prozesse sehen die Sperre des anderen nicht. | **Ein** gemeinsamer Sperrordner (z. B. im Temp-Verzeichnis); die Probe öffnet zwei Pools auf demselben Ordner. |
| **`FileShare.None`/`wx` löst nur lokal**: ein Netzlaufwerk-Ordner oder ein anderer Rechner umgeht die Sperre. | Sperrordner lokal; die Reservierung gilt je Rechner (Ports sind es auch). |
| **Wächter lädt Fremdcode**: das Laden eines Moduls führt dessen Code aus. | Nur die **eigenen** Dateien des Projekts laden; im Test keine Seiteneffekte beim Import. |
| **`Contains` auf maskiertem Text** übersieht `A`, `&amp;`, `%41`. | Erst **dekodieren** (JSON parsen, HTML-Baum lesen), dann vergleichen. |
| **GUID-Zufall**: 1/16 je Lauf trifft eine Ziffer; ein „einmal grün“ beweist nichts. | Werte-Vergleich; zusätzlich die **Gegenprobe** mit einer GUID, die auf die gesuchte Ziffer endet. |
| **„Relative Zahl“ als Ausrede**: der Test prüft nur noch `> 0`. | Relativ **und** Inhalt: der Test nennt, **was** die neue Migration bewirkt (Zeilen, Spalten, Werte). |
| **Erwartung wird aus dem Ergebnis kopiert** („`Is.EqualTo(10)`, weil es 10 ist“). | Erwartung aus der **Regel** ableiten und im Fall begründen („Kappung ⇒ 10“). |
| **Frist zu großzügig verdeckt langsame Fehler**, zu knapp reißt unter Last. | Frist **zentral je Einheit** und **großzügig**; das Ende der Wartezeit ist ein **benannter** Fehler; Leistung misst man anderswo. |
| **Wettlauf-Test mit echten Timern** wird selbst zum Wackler. | Tor statt Timer; Zustand abfragen (Zahl der Lesungen, Zahl der Wartenden). |
| **Mutant per Hand** wird vergessen. | `mutanten.sh` im Repo, Ergebnis in `mutanten-lauf.txt`; Lauf bei jeder Änderung der Hilfe. |
| **Statischer Wächter für Verbote** (z. B. Suche nach `bind(0)`) wird mit der Laufzeitprobe verwechselt. | Statisch nur für **Verbote** (nichts darf vorkommen), nie für **Gleichheit** wirksamer Werte. |
| **Altstellen**: die neue Hilfe ist gut, die alten `bind(0)`-Stellen bleiben. | Ein Architekturtest listet Verbotenes und ist rot, bis die Altstellen umgestellt sind (eigene Karte). |

## 10. Abgrenzung zu verwandten Mustern und Skills

- **Skill `test-ehrlichkeit`** (`~/.claude/skills/test-ehrlichkeit/SKILL.md`): „Jeder Test MUSS eine Zustandsänderung verifizieren“; Vorher/Nachher-Vergleich, Negativtests beweisen das Ausbleiben, nach Persistenz neu laden; Review-Heuristik „Mutation-Probe im Kopf“. Das gilt **für jeden** Test und bleibt unberührt. Dieses Muster **ergänzt es** für Tests, die über sich hinausreichen: Der Skill fragt „verifiziert der Test eine echte Änderung?“; das Muster fragt „**Auf wessen Zustand, mit welchem Messgerät, gegen welche Erwartung** — und hält das, wenn der Nachbar gleichzeitig läuft?“ Wo der Skill sagt „Negative Tests müssen beweisen, dass nichts passierte“, liefert das Muster die **Mess- und Positivkontroll-Technik** (E3), mit der ein Nichts glaubwürdig wird. Wo der Skill „Mutation-Probe im Kopf“ verlangt, verlangt das Muster die **ausgeführte** (E9).
- **Skill `test-pyramide`**: Ebenen und Coverage; hier die Ehrlichkeit der Ebenen, die geteilte Ressourcen berühren.
- **[Abweisen vor dem Lesen](../Abweisen-vor-dem-Lesen/README.md)**: dort steht der Zähler für Abfragen und Körper-Bytes **als Teil eines API-Musters** (Abschnitt 9.1); die Fallstricke „Der Zähler misst nicht: Plan-Cache, `OPTION (RECOMPILE)`“ und „Status geprüft, nicht gezählt“ sind die **Anlass** für E3 hier. Hier wird die Technik herausgelöst und auf andere Messgegenstände ausgedehnt.
- **[Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) / [Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md)**: beschreiben **das Produkt**, das Wettläufe verträgt; E8 beschreibt, wie man **den Test dazu** so baut, dass er die Überlappung herstellt.
- **Hermetische Tests / Testisolation** (Quelle 2): wo man Ressourcen **vervielfältigen** kann (eigene Datenbank je Test, In-Memory-Dateisystem), ist das **vorzuziehen**; dieses Muster beginnt dort, wo man das **nicht** kann (ein Port, ein Server, die Uhr).
- **Mutation Testing** (Quelle 7): ein Werkzeug, das Mutanten **automatisch** erzeugt; dieses Muster verlangt **gezielte, benannte** Mutanten je Schutz — klein, lesbar, ein Schalter. Ein Mutationswerkzeug ergänzt es, ersetzt es nicht.
- **Test Doubles / Fakes**: ein `Datenbank`-Fake mit Ereignisliste (Referenz E3) ist erlaubt; er ersetzt aber nicht die **Probe gegen den echten Server**, wenn der Messpunkt (Ereignissitzung) selbst Gegenstand ist.
- **Flaky-Test-Quarantäne / Wiederholung**: Wiederholen **verbirgt** die Ursache („rerunning a test is only delaying the need to address the root cause of flakiness“, Quelle 2); das Muster beseitigt sie.

## 11. Quellen

Abgerufen am 2026-12-06.

1. Martin Fowler: Eradicating Non-Determinism in Tests (Ursachen: fehlende Isolation, Asynchronität, Fremddienste, Zeit, Ressourcenlecks; „Keep your tests isolated from each other, so that execution of one test will not affect any others.“; „Never use bare sleeps to wait for asynchronous responses: use a callback or polling.“) — https://martinfowler.com/articles/nonDeterminism.html
2. Software Engineering at Google, Kapitel 11 „Testing Overview“ („All tests should strive to be hermetic“; Testgrößen: kleine Tests ohne Schlafen, E/A, Netzwerk; mittlere Tests „the ‚safety‘ is off“; Flakiness: Ursachen Zeit, Thread-Planung, Netzlatenz; „rerunning a test is only delaying the need to address the root cause of flakiness“; Polling mit Timeout statt fester Schlafzeit) — https://abseil.io/resources/swe-book/html/ch11.html
3. Jeff Listfield, Google Testing Blog: Where do our flaky tests come from? (2017-04-17) — https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html (abgerufen: nur Kommentarantworten des Autors lesbar; „much of the flakiness in these tests comes from absolute timing“)
4. Microsoft Learn: Query Hints (Transact-SQL), Abschnitt RECOMPILE („generate a new, temporary plan for the query and immediately discard that plan after the query completes execution“) — https://learn.microsoft.com/en-us/sql/t-sql/queries/hints-transact-sql-query
5. Microsoft Learn: sys.dm_exec_cached_plans (`usecounts`: „Number of times the cache object has been looked up. Not incremented when parameterized queries find a plan in the cache.“) — https://learn.microsoft.com/en-us/sql/relational-databases/system-dynamic-management-views/sys-dm-exec-cached-plans-transact-sql
6. Microsoft Learn: Extended Events Overview (Ereignisse getrennt von Zielen; Prädikate filtern; „highly configurable, lightweight, and scales well“) — https://learn.microsoft.com/en-us/sql/relational-databases/extended-events/extended-events
7. Wikipedia: Mutation testing („Rejection is called killing the mutant“; „the mutation score is the number of mutants killed / total number of mutants“) — https://en.wikipedia.org/wiki/Mutation_testing
8. Linux-Kernel-Dokumentation: IP Sysctl (`ip_local_port_range`: „Defines the local port range that is used by TCP and UDP to choose the local port. The default values are 32768 and 60999“; `ip_local_reserved_ports`: „These ports will not be used by automatic port assignments“, explizites Binden bleibt möglich) — https://www.kernel.org/doc/html/latest/networking/ip-sysctl.html
9. IETF RFC 6335, Abschnitt 6 (System Ports 0–1023, User Ports 1024–49151, Dynamic Ports 49152–65535) — https://www.rfc-editor.org/rfc/rfc6335.html
10. Skill `test-ehrlichkeit` (lokal): `~/.claude/skills/test-ehrlichkeit/SKILL.md`

Nicht abgerufen: Gerard Meszaros, xUnit Test Patterns (2007), Kapitel „Erratic Test“ (Ursachen: Interacting Tests, Test Run War, Resource Leakage, Resource Optimism, Unrepeatable Test, Nondeterministic Test) und „Fragile Test“ (Sensitive Equality, Data Sensitivity, Context Sensitivity) — der Server xunitpatterns.com war in diesem Lauf nicht erreichbar (Verbindung abgelehnt); die Bezeichnungen sind ein **Literaturhinweis** aus dem Gedächtnis (die Buchangabe ist per Suche bestätigt: https://www.martinfowler.com/books/meszaros.html), kein geprüftes Zitat. Entsprechend ist die Zuordnung der Regeln E1–E8 zu den Meszaros-Ursachen in diesem Dokument nicht belegt.

## 12. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Review- und Nacharbeitsrunden einer Browser-Anwendung (kanbanE), Sammelkarte #254: Zähler und Aufräumer auf einem geteilten Datenbankserver (#211 B4–B6), Port-Vergabe und Reservierung (#235 B1), Drift-Wächter auf Quelltext (#230 B1–B3, dort auch Mutanten, die überlebten), Rohtextvergleiche und absolute Zahlen (#240, #241), Erwartung auf Vorgabewert im Fallbuch der Testauswahl (#247), Überlappung und Lesefrist unter Last (#229). Die Abnahme-Proben wörtlich stammen aus den Code-Reviews dieser Karten; die Beispiele sind bereinigt, die C#-Fassungen sind verkürzte Formen der Fixes.

Geprobt: JavaScript/Node 20 (`node --test`, 32 Tests, 21 Mutanten, 1 naive Variante, echte Ports 20000–29999, gestellte Uhr, Haken und Tore statt Wartezeiten). **Nicht geprobt:** C# und SQL (zeigen die Form; die Praxisproben laufen in der .NET-Testbibliothek der Anwendung gegen SQL Server), echte Ereignissitzung (die Referenz ersetzt sie durch eine Datenbank-Attrappe mit Ereignisliste und Plan-Cache), Windows (Sperre, `process.kill(pid, 0)`, `/proc`), mehrere Rechner (Sperre gilt je Rechner), Browsertests (E4/E8 mit echtem Browser).
