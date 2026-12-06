# Atomar prüfen und schreiben in der Datenbank (Atomic check-and-write)

Englischer Alias: **Atomic check-and-write** — verwandt: „Optimistic Offline Lock“ (Fowler), „compare-and-swap“, „test-and-set“, „conditional write“, „lock before check“, „fail on constraint, not on check“.

Mehrere Verbindungen schreiben gleichzeitig in dieselben Zeilen. Dieses Muster legt fest, **wie eine Schreibung ihre Voraussetzung mitbringt**, statt sie vorher zu prüfen: Die Prüfung und die Schreibung sind **eine** Anweisung (bedingtes `UPDATE … WHERE Id = @Id AND Version = @Version`, geprüft an der Zeilenzahl), **eine** Einfügung gegen einen Schlüssel (der Schlüsselfehler 2627/2601 ist das fachliche Ergebnis „vergeben“) oder — wo die Prüfung eine Lesung über mehrere Zeilen braucht — **eine Sperre, die vor der Lesung genommen und bis zum Ende der Transaktion gehalten wird**. Mengen laufen in **einer** Transaktion mit Sicherungspunkt (alles oder nichts, ohne die Transaktion zu verwerfen), Sperren werden in **fester Reihenfolge** genommen, und was die Schreibung zurückmelden soll, kommt aus **`OUTPUT`**, nicht aus einer zweiten Lesung.

Kurz: **Nie „erst prüfen, dann schreiben“ mit einer Lücke dazwischen.** Entweder steht die Bedingung in der Anweisung, oder der Schlüssel erzwingt sie, oder die Sperre überbrückt die Lücke — und der Test beweist es mit einem Haken **in** der Lücke.

Verwandt: [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) (Client-Seite derselben Familie: der Client sendet nur Absichten und holt den Stand am Kopf der Reihe; die Version, die er mitsendet, ist die, die **dieses** Muster am Server prüft), [Abweisen vor dem Lesen, Recht je Zugang](../Abweisen-vor-dem-Lesen/README.md) (die Reihenfolge Sicht → Recht → Kennung → Stand unter der Sperre; die Sperre selbst beschreibt dieses Muster), [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) (Lesung im Client), [Ehrliche Tests auf geteilten Ressourcen](../Ehrliche-Tests-auf-geteilten-Ressourcen/README.md) (Haken statt Pausen, Positivkontrolle, Mutanten — hier vorausgesetzt, nicht wiederholt).

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (SQL, C#, JavaScript)
7. Entscheidungshilfe: welcher Baustein wann
8. Anti-Beispiele aus der Praxis
9. Tests und Abnahme-Proben mit Mutanten
10. Fallstricke
11. Abgrenzung zu verwandten Mustern
12. Quellen
13. Herkunft

## 1. Problemstellung

Jeder Schreibweg beginnt naiv mit einer Frage an die Datenbank („gibt es das schon?“, „ist die Person noch aktiv?“, „welche Version hat die Zeile?“) und schreibt dann, wenn die Antwort passt. Zwischen Frage und Schreibung liegt eine **Lücke**. In der Lücke schreibt eine zweite Verbindung, und die Antwort der ersten Frage gilt nicht mehr. Im Test mit **einem** Aufrufer ist das nie zu sehen; im Betrieb tritt es selten und schwer reproduzierbar auf. Sechs Formen kehren wieder:

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Verlorene Änderung** | `SELECT Version`, dann `UPDATE … WHERE Id = @Id` ohne Version. Oder: Version geprüft, aber `UPDATE` nicht an sie gebunden. | Zwei Sitzungen speichern; beide bekommen 200; die Änderung der ersten ist verschwunden, niemand wurde gewarnt. |
| **Existenzprüfung statt Schlüssel** | `IF NOT EXISTS (SELECT …) INSERT …`. | Ohne Schlüssel: doppelte Zeilen. Mit Schlüssel: Fehler 2627 oder 2601 wandert als Ausnahme bis zum Aufrufer (HTTP 500 statt „vergeben“). |
| **Lesen ohne Sperre unter Zeilenversionierung** | Die Anwendung liest „ist die Person aktiv?“ und schreibt danach eine Zuordnung. Unter `READ_COMMITTED_SNAPSHOT` blockiert die Lesung nie und sieht den Stand vom Anfang der Anweisung. | Eine Person wird stillgelegt, **nachdem** die Lesung „aktiv“ gemeldet hat und **bevor** die Zuordnung geschrieben ist; die Zuordnung zeigt auf eine stillgelegte Person. |
| **Menge ohne Rücksprung** | n Einfügungen in einer Schleife; die dritte kollidiert; der Aufrufer fängt den Fehler und macht weiter oder bestätigt. | Die ersten beiden Zeilen bleiben stehen: halb geschriebene Menge. Verwirft er stattdessen die ganze Transaktion, ist auch alles weg, was **vor** der Menge geschrieben wurde und bleiben sollte (Verlauf, Meldung). |
| **Sperren in wechselnder Reihenfolge** | Zwei Wege sperren dieselben zwei Zeilen, der eine in der Reihenfolge der Anfrage `[1, 2]`, der andere `[2, 1]`. | Deadlock, Fehler 1205; eine Seite wird als Opfer zurückgerollt und antwortet 500. Tritt nur bei Gleichzeitigkeit auf. |
| **Nachlesen statt Zurückmelden** | Nach dem `UPDATE` liest der Weg die Version mit einem zweiten `SELECT`, um sie dem Aufrufer zu melden. | Dazwischen schreibt jemand; der Aufrufer bekommt **fremden** Stand als seinen. Sein nächstes bedingtes `UPDATE` gelingt mit der Version des anderen und überschreibt dessen Änderung. |

Gemeinsame Wurzel: **Die Voraussetzung einer Schreibung wird getrennt von der Schreibung festgestellt und danach als wahr behandelt.** Eine Voraussetzung, die nicht in der Schreibung (Bedingung), im Schlüssel (Einschränkung) oder in der Sperre (gehalten bis zum Ende) steckt, ist nur eine Vermutung.

Nicht gemeint: Verteilte Transaktionen, mehrere Datenbanken, Replikation, ereignisbasierte Konsistenz (siehe Abgrenzung). Gemeint ist **eine** Datenbank mit mehreren Verbindungen.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf einer Teilaufgabe eines der folgenden Merkmale zutrifft:

- Die Anforderung nennt **„gleichzeitig“, „zwei Sitzungen“, „nicht überschreiben“, „veraltet“, „Konflikt“, „409“, „bereits vergeben“, „eindeutig“, „gleichzeitiges Anlegen“, „alles oder nichts“**.
- Eine Schreibung hängt von einem Stand ab, den der Aufrufer **früher gelesen** hat (Version, Etag, `If-Match`, „Stand“, „Zeitstempel der letzten Änderung“).
- Ein Weg **legt etwas an, das eindeutig sein muss** (Kürzel, Name, Kennung, Nummer, „einmal je …“) oder weist einer Sache etwas zu, das **noch aktiv/offen/nicht entfernt** sein muss.
- Ein Weg **liest, entscheidet und schreibt** in einer Transaktion (Zählen und Einfügen, Auflösen und Zuweisen, Obergrenze prüfen und einfügen).
- Eine **Menge** (1 bis n Einträge in einer Anfrage) wird geschrieben, und eine Teilmenge darf nie stehen bleiben.
- Ein Weg sperrt **mehrere Zeilen oder Tabellen**; zwei Wege berühren dieselben (Verschieben, Löschen, Wiederherstellen, Zusammenführen).
- Die Datenbank läuft mit **`READ_COMMITTED_SNAPSHOT` oder `SNAPSHOT`**: Lesen blockiert nie, deshalb schützt auch keine Lesung.
- Im Review fällt auf: `IF EXISTS … INSERT`, `IF NOT EXISTS … UPDATE`, ein `SELECT` vor einem `UPDATE` auf **dieselbe** Zeile in zwei Round-trips; ein `UPDATE`, dessen Zeilenzahl nicht ausgewertet wird; `catch (SqlException)` ohne Fehlernummer und Schlüsselname; `SELECT … WHERE Id = SCOPE_IDENTITY()` oder `SELECT MAX(Version)` nach dem Schreiben; eine Schleife von `INSERT`s ohne `SAVE TRANSACTION`; ein Test, der „zwei Aufrufe nacheinander“ prüft, aber nie einen **dazwischen**.
- Ein **Aufräumer** („wenn die Sitzung noch existiert, lösche sie“, `IF EXISTS … DROP`) läuft möglicherweise mehrfach oder von zwei Prozessen gleichzeitig.

## 3. Kontext

Typisch: Mehrschicht-Anwendung (HTTP-Schnittstelle, mehrere Sitzungen und Agenten), eine relationale Datenbank (hier SQL Server, die Form gilt für jede SQL-Datenbank mit Zeilenzahl und Einschränkungen), Datenzugriff über eine Transaktionsklasse, die Anweisungen mit Parametern ausführt. Eine Datenbank mit **Zeilenversionierung beim Lesen** (`READ_COMMITTED_SNAPSHOT`, Vorgabe in Azure SQL) macht Lesungen nicht blockierend — das ist gut für den Durchsatz und verlangt, **jede** Lesung, die eine Schreibung absichern soll, **ausdrücklich** zu sperren.

Voraussetzungen:

- Jede Tabelle, deren Eindeutigkeit fachlich gilt, trägt sie **als Einschränkung** (`UNIQUE`, `PRIMARY KEY`, eindeutiger Index) mit **sprechendem Namen**; die Anwendung erkennt den Fehler am Namen.
- Veränderliche Zeilen, die zwei Sitzungen gleichzeitig ändern können, tragen eine **Version** (`INT`/`BIGINT`, wird bei jeder Änderung um 1 erhöht, ausschließlich vom `UPDATE` der Anwendung) oder eine `rowversion`-Spalte.
- Eine **Transaktionsklasse** führt Anweisungen in **einer** Transaktion aus und gibt `SAVE TRANSACTION`/`ROLLBACK TRANSACTION <Name>` als eigene Schritte frei.
- Es gibt eine **dokumentierte Sperrfolge** (Tabelle vor Tabelle, Zeilen nach Primärschlüssel aufsteigend).
- Eine **Wiederholung** ist definiert, wo das Opfer eines Deadlocks (1205) oder eines Sperr-Timeouts (1222) nicht fachlich abgewiesen, sondern wiederholt wird.

Nicht gemeint: Fehlerbehandlung beim Ausfall der Datenbank, Mandantentrennung (siehe [Abweisen vor dem Lesen](../Abweisen-vor-dem-Lesen/README.md)), Ordnung mehrerer Schreibungen **einer** Sitzung (siehe [Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md)).

## 4. Lösung

### 4.1 Bausteine

| Baustein | Aufgabe | Eigenschaft |
|---|---|---|
| **B1 Bedingtes UPDATE** | `UPDATE … SET …, Version = Version + 1 OUTPUT inserted.Version WHERE Id = @Id AND Version = @Version`. Die Zeile kommt zurück (Erfolg, neue Version) oder nicht. | Prüfung und Schreibung sind eine Anweisung; keine Lücke. |
| **B2 Unterscheiden, was 0 bedeutet** | Kommt nichts zurück: zweite, **lesende** Frage `EXISTS (… WHERE Id = @Id)`: ja → 409 „veraltet“, nein → 404 „gibt es nicht“. | Die zweite Frage entscheidet nur die **Antwort**, nie die Schreibung. |
| **B3 Schlüssel statt Prüfung** | Die Eindeutigkeit steht im Schema. Die Anwendung **fügt ein** und fängt `SqlException` mit Nummer **2627 oder 2601** **und** dem Namen der erwarteten Einschränkung; das Ergebnis ist „vergeben“ (409), kein Fehler. Alles andere wird weitergeworfen. | Der Schlüssel ist die einzige Instanz, die die Lücke schließt. |
| **B4 Sperre vor der Lesung** | Muss eine Entscheidung über **mehrere Zeilen oder einen Bereich** gelesen werden („ist die Person aktiv?“, „wie viele gibt es?“), liest die Anwendung **innerhalb der Transaktion** `WITH (UPDLOCK, HOLDLOCK)` (oder, für das Zeilenpaar, `UPDLOCK, ROWLOCK`) — und schreibt danach unter derselben Sperre. | Die Gegenseite wartet; sie wird nicht abgewiesen, sie reiht sich ein. |
| **B5 Sicherungspunkt für Mengen** | `SAVE TRANSACTION <Name>` vor der Folge; bei gefangenem 2627/2601: `ROLLBACK TRANSACTION <Name>`; die Transaktion lebt weiter (Verlauf davor bleibt; weitere Schritte können folgen). | alles oder nichts **für die Menge**, nicht für die Transaktion. |
| **B6 Feste Sperrfolge** | Zeilen werden in **einer festen Reihenfolge** gesperrt, unabhängig von der Reihenfolge der Anfrage: Tabellen in der dokumentierten Folge, innerhalb der Tabelle nach Primärschlüssel aufsteigend. Die Folge steht an **einer** Stelle im Code. | kein Zyklus, also kein Deadlock zwischen diesen Wegen. |
| **B7 Zurückmelden statt Nachlesen** | Was die Schreibung dem Aufrufer meldet (neue Version, vergebene Kennung, entfernte Zeilen), kommt aus `OUTPUT` **derselben Anweisung**. Ist ein Auslöser auf der Tabelle aktiv, gilt `OUTPUT … INTO @Tabellenvariable`. | Die Antwort gehört zur Schreibung, nicht zum Zeitpunkt der Nachfrage. |
| **B8 Aufräumen idempotent** | Aufräumer („löschen, wenn vorhanden“) behandeln „ist schon weg“ als Erfolg (Fehlernummer oder Zeilenzahl 0), statt vorher zu prüfen. | zwei Aufräumer können nie gegeneinander falsch rot werden. |
| **B9 Wiederholung für Opfer** | 1205 (Deadlock-Opfer) und 1222 (Sperr-Timeout) sind **keine fachlichen Ergebnisse**: höchstens n Wiederholungen der **ganzen** Transaktion, dann 503, nie 500 ohne Spur. | die feste Sperrfolge verhindert den Regelfall, die Wiederholung deckt den Rest. |

### 4.2 Datenfluss

```text
Schreibweg (eine Transaktion, ein Ort)
  |
  v  Stufe A: Bedingung gehört in die Anweisung (B1, B3)
  |    Version bekannt?   ja  -> UPDATE ... WHERE Id AND Version  OUTPUT inserted.Version      (B1, B7)
  |                                 Zeile zurück  -> Erfolg, neue Version aus OUTPUT
  |                                 keine Zeile   -> EXISTS?  ja: 409 veraltet / nein: 404      (B2)
  |    Eindeutig anlegen? -> INSERT (Schlüssel im Schema)
  |                                 2627/2601 + Schlüsselname -> 409 vergeben; sonst werfen     (B3)
  |
  v  Stufe B: Entscheidung über mehrere Zeilen -> Sperre vor Lesung (B4, B6)
  |    BEGIN TRANSACTION
  |    Sperren in fester Folge:  Tabelle A (Id aufsteigend) -> Tabelle B (Id aufsteigend)       (B6)
  |    Lesen unter Sperre (UPDLOCK, HOLDLOCK)  ->  entscheiden  ->  schreiben
  |
  v  Stufe C: Menge (B5)
  |    SAVE TRANSACTION s;  INSERT 1..n;  2627/2601 an Stelle k -> ROLLBACK TRANSACTION s
  |    -> Antwort 409, Transaktion lebt (Verlauf bleibt), COMMIT
  |
  v  COMMIT;  Antwort aus OUTPUT (nicht aus einem Nachlesen)
  |
  1205 / 1222 (Opfer)  ->  die ganze Transaktion höchstens n-mal wiederholen, dann 503             (B9)
```

### 4.3 Aufbau nach IOSP

- **Integration**: `fuehreAus` des Schreibwegs: öffnet die Transaktion, ruft Sperren in der Folge, ruft Operationen, schließt. Die einzige Stelle, die `COMMIT`, `ROLLBACK` und Wiederholung kennt.
- **Operationen** (klein, je eine Anweisung): `Aendere(id, version, werte) -> Ergebnis{Ok(neueVersion) | Veraltet | NichtGefunden}`, `Lege an(…) -> Ergebnis{Angelegt | Vergeben}`, `Sperre(ids)` (sortiert), `LiesUnterSperre(…)`, `SchreibeMenge(…) -> Ergebnis{Alle | Kollision(stelle)}`.
- **Daten**: `Ergebnis` als **geschlossene Menge** (nie `bool` und nie Ausnahme für fachliche Fälle); Version als eigener Typ.
- **Adapter/Ressourcen**: die Transaktionsklasse (`FuehreAus(sql, parameter) -> Zeilenzahl`, `Lies(sql, parameter, abbildung)`, `Sicherungspunkt(name)`, `Rueckspruenge(name)`), die **Zeilenzahl nicht über `ExecuteNonQuery` meldet**, wenn ein Auslöser oder `SET NOCOUNT ON` im Spiel sein kann (Abschnitt 10).

### 4.4 Warum diese Form

- **Optimistic Offline Lock** (Fowler, Quelle 1): Konflikte werden **beim Festschreiben erkannt**, die Prüfung und die Schreibung laufen in **einer** Systemtransaktion. B1 ist die kleinste Form davon; die Version macht den Vergleich billig.
- **Pessimistisch nur, wo die Prüfung keine Zeile ist**: Eine Lesung über mehrere Zeilen („alle Personen dieser Liste“, „Anzahl vergeben“) kann man nicht in die `WHERE`-Klausel eines `UPDATE` legen. Dort schließt die Sperre (B4) die Lücke, und die Gegenseite **wartet**, statt zu scheitern. Die Dokumentation des Datenbanksystems beschreibt `UPDLOCK` genau dafür: Update-Sperren verhindern das Deadlock-Muster „zwei lesen mit S-Sperre, beide wollen X“ (Quelle 3). `HOLDLOCK` (= `SERIALIZABLE`) hält die Sperre bis zum Ende der Transaktion und sichert auch **Bereiche** (Quelle 4).
- **Der Schlüssel ist ehrlicher als jede Prüfung** (B3): Die Datenbank ist der einzige Ort, der alle gleichzeitigen Einfügungen sieht.
- **Zeilenversionierung beim Lesen** (Quelle 3): unter `READ_COMMITTED_SNAPSHOT` nimmt eine Lesung keine Zeilensperren und sieht den Stand vom Anfang der Anweisung. Sie schützt daher nichts; erst der Hinweis `UPDLOCK` macht sie zur Sperre (Quelle 4: `UPDLOCK` hält Update-Sperren bis zum Ende der Transaktion).
- **Sicherungspunkt** (Quelle 5): Ein `ROLLBACK TRANSACTION <Name>` gibt die Sperren nach dem Sicherungspunkt frei und lässt die Transaktion weiterlaufen; sie muss danach mit weiteren Anweisungen und `COMMIT` zu Ende geführt oder ganz zurückgerollt werden.
- **Feste Zugriffsreihenfolge** (Quelle 6): „Wenn alle gleichzeitigen Transaktionen Objekte in derselben Reihenfolge ansprechen, sind Deadlocks weniger wahrscheinlich.“ Dazu: Transaktionen kurz halten und Fehler 1205 behandeln.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A Version (`INT`) im `WHERE`** — empfohlen | veränderliche Zeilen mit Version; die Oberfläche kennt die Version | eine Spalte, jede Schreibung erhöht sie |
| **B `rowversion` statt Version** | Tabellen, in die auch andere Programme schreiben; keine Spalte, die der Code pflegen muss | 8 Byte; wird bei jeder Änderung der Zeile erhöht, auch durch Auslöser; Vergleich nur auf Gleichheit |
| **C Sperre vor der Lesung (B4)** | Entscheidung über mehrere Zeilen oder Bereiche; die Gegenseite soll **warten**, nicht scheitern (Stilllegen gegen Anlegen) | Gegenseite wartet; bei breiter Lesung (Bereich) auch **andere Wege**, die dieselbe Tabelle ändern |
| **D Sperrzeile (Mutex-Zeile)** | der Schutz soll **eine** Zeile sperren, obwohl die Entscheidung viele Zeilen betrifft (Elternzeile `UPDLOCK`, danach Kinder) | alle Wege müssen dieselbe Elternzeile zuerst sperren; vergisst es einer, bleibt die Lücke |
| **E `MERGE` / `UPSERT` mit `HOLDLOCK`** | „anlegen oder ändern“ | `MERGE` hat bekannte Fehler; ohne `HOLDLOCK` nicht atomar; als Standard **nicht** empfohlen. Besser: B1 und bei 0 Zeilen `INSERT` mit Schlüsselfang (B3), unter Sperre der Elternzeile (D) — **nicht geprobt** (Abschnitt 9.5) |
| **F `SNAPSHOT`-Isolation** | viele Lesungen, wenige Konflikte | Konflikte erst beim Schreiben (Fehler 3960); `UPDLOCK` nur mit Bedacht (Quelle 3); hier nicht empfohlen, weil die Fehlerform eine zweite Behandlung braucht |
| **G Anwendungssperre (`sp_getapplock`)** | kein Datenobjekt zum Sperren (Zähler, Erzeugung einer Nummer) | Namen müssen eindeutig, Sperren **freigegeben** werden; nicht geprobt |

**Empfehlung:** A für veränderliche Zeilen, B3 für alles Eindeutige, C/D wo eine Lesung die Entscheidung trägt, B5 für Mengen, B6 für alles, was mehr als eine Zeile sperrt.

## 6. Beispiele

### 6.1 SQL (angelehnt an die Fixes, geprobt in `Referenz/`)

Bedingtes `UPDATE` mit `OUTPUT` (B1, B7). Fehlt die Zeile oder ist die Version veraltet, liefert die Anweisung keine Zeile:

```sql
UPDATE dbo.Aufgabe
   SET Titel   = @Titel,
       Version = Version + 1
OUTPUT inserted.Version
 WHERE Id      = @Id
   AND Version = @Version;
```

Unterscheiden, was null Zeilen bedeutet (B2) — nur lesend, nur für die Antwort:

```sql
SELECT 1
  FROM dbo.Aufgabe
 WHERE Id = @Id;
```

Eindeutigkeit als Einschränkung mit Namen (B3); die Anwendung erkennt `UQ_Person_Kuerzel`:

```sql
ALTER TABLE dbo.Person
        ADD CONSTRAINT UQ_Person_Kuerzel UNIQUE (Kuerzel);
```

Lesung unter Sperre, danach schreiben (B4) — unter `READ_COMMITTED_SNAPSHOT` ist **nur** diese Form eine Sperre:

```sql
SELECT p.Id, p.StillgelegtAm
  FROM dbo.Person p WITH (UPDLOCK, HOLDLOCK)
 WHERE p.Id = @PersonId;

INSERT INTO dbo.Zuordnung (PersonId, AufgabeId)
     VALUES (@PersonId, @AufgabeId);
```

Sicherungspunkt für eine Menge (B5):

```sql
SAVE TRANSACTION Schreibbeginn;

INSERT INTO dbo.Teil (Id, Text)
     VALUES (@Id1, @Text1);

INSERT INTO dbo.Teil (Id, Text)
     VALUES (@Id2, @Text2);

-- bei 2627 an einer Stelle:
ROLLBACK TRANSACTION Schreibbeginn;
```

Mit aktivem Auslöser (die Tabelle schreibt ein Protokoll) ist `OUTPUT` ohne `INTO` **verboten** (Fehler 334); dann:

```sql
DECLARE @Neu TABLE (Version INT NOT NULL);

UPDATE dbo.Aufgabe
   SET Version = Version + 1
OUTPUT inserted.Version INTO @Neu
 WHERE Id      = @Id
   AND Version = @Version;

SELECT Version
  FROM @Neu;
```

### 6.2 C#

Das Ergebnis ist eine geschlossene Menge, kein `bool` und keine Ausnahme:

```csharp
public abstract record Aenderung
{
    public sealed record Ok(int NeueVersion) : Aenderung;
    public sealed record Veraltet : Aenderung;
    public sealed record NichtGefunden : Aenderung;
}

public async Task<Aenderung> AendereAsync(SqlTransaktion tx, int id, int version, string titel, CancellationToken ct)
{
    var neueVersionen = await tx.LiesAsync(AendereBedingt,
        [new Abfrageparameter("@Id", id), new Abfrageparameter("@Version", version), new Abfrageparameter("@Titel", titel)],
        leser => leser.GetInt32(0), ct);
    if (neueVersionen.Count == 1)
    {
        return new Aenderung.Ok(neueVersionen[0]);
    }

    var gibtEs = (await tx.LiesAsync(GibtEs, [new Abfrageparameter("@Id", id)], leser => leser.GetInt32(0), ct)).Count == 1;
    return gibtEs ? new Aenderung.Veraltet() : new Aenderung.NichtGefunden();
}
```

Schlüsselfang (B3) — **Nummer und Name**, alles andere wird weitergeworfen:

```csharp
internal static class SqlEindeutigkeit
{
    // Der Servertext setzt je nach Sprache einfache oder doppelte Anführungszeichen um den Schlüsselnamen,
    // darum zählen die Fehlernummer und der nackte Name.
    public static bool WurdeVerletzt(SqlException fehler, string schluessel) =>
        fehler.Number is 2601 or 2627 && fehler.Message.Contains(schluessel, StringComparison.Ordinal);
}

try
{
    await tx.FuehreAusAsync(LegeAn, parameter, ct);
    return Anlage.Angelegt;
}
catch (SqlException fehler) when (SqlEindeutigkeit.WurdeVerletzt(fehler, "UQ_Person_Kuerzel"))
{
    return Anlage.Vergeben;
}
```

Menge mit Sicherungspunkt (B5):

```csharp
await tx.FuehreAusAsync("SAVE TRANSACTION Schreibbeginn;", [], ct);
var istKollidiert = !await FuegeAlleEinAsync(tx, plan, ct);   // fängt 2627 an der Stelle, gibt false zurück
if (istKollidiert)
{
    await tx.FuehreAusAsync("ROLLBACK TRANSACTION Schreibbeginn;", [], ct);
    return Mengenschreibung.Ohne(Ausgang.KennungVergeben);   // Transaktion lebt: Verlauf davor bleibt
}
```

Feste Sperrfolge (B6) an **einer** Stelle:

```csharp
// Sperrfolge: Aufgabe vor Teilaufgaben, Kennungen aufsteigend (ein Ort, nicht in jedem Weg neu).
public Task SperreAsync(SqlTransaktion tx, IEnumerable<Guid> aufgaben, CancellationToken ct) =>
    FuehrePerKennungAus(tx, aufgaben.Distinct().Order(), SperreAufgabe, ct);
```

### 6.3 JavaScript (Client-Seite der Fehlerformen, Verweis)

Der Client behandelt die Antworten des Servers **als Ergebnis**, nicht als Ausnahme: `409 veraltet` heißt „Stand neu lesen und die Absicht neu auflegen“, `404` heißt „Zeile ist weg“, `409 vergeben` heißt „Kennung ändern“. Die Reihe, die das ordnet, ist in [Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) beschrieben; dort wird die **Version am Kopf der Reihe frisch gelesen** und mitgesendet, hier am Server geprüft:

```javascript
// Client: Version stammt aus dem frisch gelesenen Stand am Kopf der Reihe (siehe Schreibreihe mit Absicht).
const antwort = await fetch(`/aufgaben/${id}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ titel, version: stand.version }),
});
if (antwort.status === 409) return { art: 'veraltet' };      // Stand nachlesen, Absicht neu auflegen
if (antwort.status === 404) return { art: 'weg' };           // Zeile verschwunden
const { version } = await antwort.json();                    // neue Version kommt aus OUTPUT der Antwort, kein zweites GET
```

## 7. Entscheidungshilfe: welcher Baustein wann

| Frage am Entwurf | Antwort | Baustein |
|---|---|---|
| Ändere ich **eine** Zeile, die zwei Sitzungen gleichzeitig ändern können? | ja | B1 (Version) + B2 |
| Lege ich etwas an, das eindeutig sein muss? | ja | B3 (Schlüssel im Schema, Fang mit Nummer und Name) |
| Hängt meine Schreibung von dem ab, was ich **gerade gelesen** habe, über mehrere Zeilen? | ja | B4 (Sperre vor der Lesung) |
| Schreibe ich n Zeilen, von denen eine kollidieren kann? | ja | B5 (Sicherungspunkt) |
| Sperre ich mehr als eine Zeile? | ja | B6 (feste Folge, an einer Stelle) |
| Melde ich dem Aufrufer, was ich geschrieben habe? | ja | B7 (`OUTPUT`, bei Auslöser `INTO`) |
| Räume ich auf („wenn vorhanden“)? | ja | B8 (idempotent) |
| Kann meine Transaktion Opfer sein? | immer | B9 |

## 8. Anti-Beispiele aus der Praxis

Die Befunde stammen aus Nacharbeits-Runden zu Karten einer Webanwendung mit SQL Server (Herkunft, Abschnitt 13).

| Befund | Was geschah | Was fehlte (Baustein) |
|---|---|---|
| **Wettlauf Stilllegen ↔ Anlegen** (Person stilllegen gegen Aufgabenanlage mit dieser Person als Zuständige) | Die Auflösung „Kürzel → Person mit Zustand“ las **ohne Sperre**. Unter `READ_COMMITTED_SNAPSHOT` sah sie ein Stilllegen nicht, das **nach** der Lesung und **vor** der Schreibung der Zuständigkeit festgeschrieben wurde. Der Test dazu `Task.WhenAll` und zählte „irgendwie“: in geraden Runden wurde der erste `Task` **überschrieben statt ausgewertet** — 30 statt 20 Anlagen liefen, der Test sah es nicht. | B4: Auflösung unter `HOLDLOCK`, die Gegenseite wartet; Beleg: **ohne `HOLDLOCK` rot (1 Fehler), ohne `UPDLOCK` rot (2 Fehler)**, Original grün. Test: je Lauf **eine** Anlage und **ein** Stilllegen, beide **ausgewertet**, in beiden Reihenfolgen, `angelegt + abgewiesen = 20`. |
| **Mengenschreibung mit Kollision: der Test fing nichts** (Wiederherstellen n Teilaufgaben, die dritte Kennung ist inzwischen vergeben) | Der Weg setzt `SAVE TRANSACTION` und `ROLLBACK TRANSACTION`. Der Test ließ die **erste** Einfügung kollidieren; ohne Rücksprung blieb er **trotzdem grün**, weil nichts davor stand. Erst die Gegenprobe („die dritte kollidiert; zwei Zeilen müssen verschwinden“) fand zwei verbliebene Zeilen. | B5 und seine **Probe**: zwei erfolgreiche Einfügungen **vor** der Kollision nachweisen, danach 409, keine Teilmenge, keine Historie, keine Meldung. Mutant „Rücksprung weg“ muss den Test rot machen. |
| **Messung ohne Positivkontrolle** (Zähler für fachliche Datenbankabfragen) | Der Zähler meldete „0 Abfragen“, obwohl eine Lesung nachweislich lief (`OPTION (RECOMPILE)` ließ sie am Zähler vorbeigehen). Die Abweisungs-Tests waren grün, weil der Zähler **blind** war. | Nicht dieses Muster, aber dessen Probe: **Kontrollabfrage, die genau +1 zählen muss** (Positivkontrolle) vor jeder „0“-Behauptung; siehe [Ehrliche Tests auf geteilten Ressourcen](../Ehrliche-Tests-auf-geteilten-Ressourcen/README.md). |
| **Aufräumer, der selbst prüft-dann-handelt** (Testwelt räumt eine Messsitzung der Datenbank auf) | `IF EXISTS (Sitzung) DROP`. Zwei Läufe (der eigene und ein fremder Start) erfassten dieselbe Sitzung zwischen `IF EXISTS` und `DROP`; auf dem echten Server scheiterte einer **mit Fehler 15151**. Der Test erwartete einen Zwischenstand („die Sitzung gibt es noch“), den ein anderer Lauf **rechtmäßig** beseitigt hatte. | B8: „schon weg“ ist Erfolg; **Endzustand** prüfen, nicht Zwischenstand. Probe: A allein, B zuerst, A und B zeitgleich auf dieselbe verwaiste Sitzung — kein Fehler, Sitzung weg; ohne jeden Aufräumer muss die Endkontrolle rot werden. |
| **Sperrfolge nicht bewiesen** (Entfernen/Ändern/Anlegen/Wiederherstellen gegen Verschieben, Board löschen) | Wettläufe nur auf Haken geprüft; die Folge „Aufgabe → Sicht → Teilaufgaben → Ereignisse“ stand einheitlich im Code, **aber nie als Zwei-Verbindungen-Probe in Gegenrichtung** (`sys.dm_tran_locks`). Bericht: „nicht oder nur teilweise bewiesen“. | B6 und seine Probe 9.3 (S5): zwei Wege in Gegenrichtung, Haken nach der ersten Sperre, **kein 1205**. |
| **Platzierung: offenes Anlegen in der Lücke** | Wer die Mitte zweier Nachbarn bildete, las ohne Sperre und traf den Wert eines **noch offenen** Anlegens: Fehler 2627. Gegenmittel im Code: die drei Lesungen sperren wie vor der Zeilenversionierung (`READCOMMITTEDLOCK`), „damit ein offenes Anlegen sichtbar oder abgewartet wird“. | B4 in der Form „Lesung mit Sperre trotz Zeilenversionierung“; 2627 bleibt als **Netz** (B3), nicht als Regelweg. |

Ein einziges Merkmal haben alle: **Der Test hätte die Lücke nur mit einem Haken in der Lücke gefunden.** Alle Tests, die grün blieben, riefen zwei Operationen nacheinander auf.

## 9. Tests und Abnahme-Proben mit Mutanten

### 9.1 Ebenen

| Ebene | Prüft | Wie |
|---|---|---|
| **Unit** | Ergebnis-Abbildung (`Ok`/`Veraltet`/`NichtGefunden`), Auswahl von 2627/2601 **mit Schlüsselname**, Sortierung der Sperrfolge | ohne Datenbank |
| **Integration (echte Datenbank)** | B1–B8 mit **zwei Verbindungen** und einem **Haken** zwischen Lesen und Schreiben | gegen eine Wegwerf-Datenbank desselben Systems; Haken = Tor (Semaphore), kein Warten |
| **Akzeptanz** | je Weg: ein Wettlauf über die Schnittstelle (zwei Anfragen, Reihenfolge erzwungen), Ergebnis **gegen SQL gelesen** | Endzustand, nicht Zwischenstand |

### 9.2 Haken, Positivkontrolle, Auswertung

- **Der Haken** hält die erste Verbindung zwischen Lesung (oder erster Schreibung) und letzter Schreibung an; die zweite schreibt in der Lücke. Kein `Thread.Sleep`, keine Wartezeit.
- **Positivkontrolle „Gegenseite blockiert“**: Wo eine Sperre schützt, wartet die zweite Verbindung. Das wird **gemessen**: `SELECT COUNT(*) FROM sys.dm_exec_requests WHERE session_id = @b AND wait_type LIKE 'LCK[_]M[_]%'` (die **untätige** Verbindung beobachtet). Ohne diese Kontrolle ist „grün“ auch ein Test, in dem die Gegenseite einfach nicht lief.
- **Beide Aufgaben auswerten**: jeder `Task` hat sein Ergebnis in der Bilanz (`angelegt + abgewiesen = Läufe`).
- **Endzustand** (Zeilen, Versionen, Verlauf) wird **mit SQL** gelesen, nicht aus der Antwort geschlossen.

### 9.3 Szenarien (geprobt)

| ID | Szenario | Rot gezeigt (naiv) | Grün (Referenz) |
|---|---|---|---|
| S1 | A liest Version 1; Haken: B schreibt (Version 1 → 2); A schreibt mit Version 1 | A bekommt Ok, B's Änderung ist verloren | A bekommt `Veraltet`, Titel = der von B; fehlende Id → `NichtGefunden` |
| S2 | A prüft „gibt es ‚ab‘?“; Haken: B legt ‚ab‘ an; A legt an | ohne Schlüssel: 2 Zeilen; mit Schlüssel: 2627 als Ausnahme | Einfügen direkt: `Vergeben`, 1 Zeile; mit Unique-Index: 2601 ebenso |
| S3 | A liest „Person aktiv?“ (RCSI); Haken: B stellt still; A schreibt Zuordnung | Zuordnung nach dem Stilllegen | B **blockiert** (gemessen), Zuordnung vor Stilllegen |
| S4 | A fügt 1, 2, 3 ein; 3 ist schon vergeben | 1, 2 bleiben stehen | 409, keine Teilmenge; Verlauf davor und danach bleibt |
| S5 | A sperrt `[1,2]`, B sperrt `[2,1]`; beide fordern die zweite | 1205 beim Opfer | sortiert: B wartet auf die erste Sperre, beide ok |
| S6 | A schreibt; Haken: B schreibt; A meldet die Version | A meldet 3 statt der eigenen 2 | `OUTPUT`: A meldet 2 |

### 9.4 Mutanten (Ergebnis der Probe, 2026-12-06, SQL Server 2025 RTM-CU11, .NET 10, Microsoft.Data.SqlClient; 3 Läufe der endgültigen Fassung, alle ohne Abweichung (die Vorfassung lief 3-mal ohne Abweichung; in ihr fing nur S1/id99 den Mutanten M2 — geschärft))

`Referenz/probe.sh` legt eine Wegwerf-Datenbank an (`READ_COMMITTED_SNAPSHOT ON`), spielt Referenz, naive Lösung und Mutanten gegen die Szenarien und löscht die Datenbank. Der Rückgabewert ist die Zahl der Abweichungen von der Erwartung (0 = jeder Mutant gefangen, jede Referenz grün). Vollständige Tabelle: `Referenz/mutanten-protokoll.md`.

| Schutzmechanismus | Mutant | gefangen von |
|---|---|---|
| B1 Bedingung im `UPDATE` | `UPDATE` ohne `AND Version = @Version` (naiv) | S1: Titel von A, B verloren |
| B1 Zeilenzahl auswerten | Bedingung da, Ergebnis immer „Ok“ (`M1`) | S1: A=Ok statt Veraltet, auch Id 99=Ok |
| B1 Version erhöhen | `SET` ohne `Version = Version + 1` (`M2`; auch B erhöht nicht) | S1: A=Ok statt Veraltet, Änderung von B verloren |
| B2 Unterscheiden | 0 Zeilen → immer „nicht gefunden“ (`M3`) | S1: A=NichtGefunden statt Veraltet |
| B3 Schlüssel im Schema | Tabelle ohne Einschränkung (`M5`, naiv-ohneSchlüssel) | S2: 2 Zeilen ‚ab‘ |
| B3 beide Fehlernummern | nur 2627 gefangen, Unique-Index meldet 2601 (`M4`) | S2: Fehler 2601 als FEHLER |
| B3 Schlüsselname prüfen | jedes 2627 als „vergeben“ (`M6`) | S2: Verstoß gegen **anderen** Schlüssel als „Konflikt“ gemeldet |
| B4 Sperre vor Lesung | Lesung ohne `UPDLOCK, HOLDLOCK` (naiv) | S3: Gegenseite nicht blockiert, 1 Zuordnung nach dem Stilllegen |
| B4 Sperre **in** der Transaktion | Sperrhinweis in einer Anweisung **außerhalb** der Transaktion (`M7`) | S3: ebenso rot — die Sperre ist mit der Anweisung weg |
| B5 Rücksprung | Fehler gefangen, kein `ROLLBACK TRANSACTION` (naiv) | S4: Teile=3 statt 1 |
| B5 Transaktion lebt | ganze Transaktion verwerfen (`M8`) | S4: Historie davor weg (1 statt 2) |
| B5 Fehlerverhalten | `SET XACT_ABORT ON` (`M9`) | S4: Fehler 3903 beim Rücksprung, Verlauf weg |
| B6 feste Sperrfolge | Eingangsreihenfolge (naiv) | S5: Fehler 1205 beim Opfer |
| B7 `OUTPUT` | Nachlesen | S6: gemeldet 3 statt 2 |

Ergebnis der Probe zu den **Fallstricken der Zeilenzahl** (Abschnitt 10): `ExecuteNonQuery` liefert nach `SET NOCOUNT ON` **−1**; mit einem Auslöser auf der Tabelle **2** bei einer Zeile; `OUTPUT` ohne `INTO` scheitert bei aktivem Auslöser (**Fehler 334**); `OUTPUT … INTO` zählt eigene Zeilen richtig.

### 9.5 Nicht geprobt (ehrlich)

- Variante E (`UPDATE`, bei 0 Zeilen `INSERT`, ohne Sperre der Elternzeile): **Ableitung, keine Messung** — zwei gleichzeitige „Anlegen oder Ändern“ treffen beide 0 Zeilen, und das zweite `INSERT` bekommt 2627. Gegenmittel B3 (Fang) oder D (Elternzeile sperren).
- `rowversion` (Variante B), `SNAPSHOT`-Isolation (F), `sp_getapplock` (G), Wiederholung bei 1205/1222 (B9 als Schleife) und andere Datenbanksysteme (PostgreSQL: `SELECT … FOR UPDATE`, `INSERT … ON CONFLICT`; SQLite) sind **nicht geprobt**; dieselbe Form, andere Syntax und Fehlernummern.
- Last, Durchsatz und Sperr-Eskalation: kein Lasttest. `HOLDLOCK` auf einer Tabelle ohne passenden Index sperrt **den Bereich** und damit andere Schreiber der Tabelle (Fallstrick 10).

### 9.6 Abnahme-Proben wörtlich

1. S1: A liest, B schreibt dazwischen, A schreibt: **Veraltet**; Titel danach der von B. Fehlende Id: **NichtGefunden**.
2. S2: B legt zuerst an, A legt an: **Vergeben**, eine Zeile; Verstoß gegen einen **anderen** Schlüssel: Ausnahme, kein „vergeben“.
3. S3: A liest unter Sperre; B stellt still: B **blockiert** (gemessen); A schreibt, bestätigt; erst dann endet B; keine Zuordnung nach dem Stilllegen.
4. S4: Zwei Einfügungen gelingen **vor** der Kollision; danach 409, keine Teilmenge, Verlauf vor **und** nach der Menge vorhanden.
5. S5: zwei Wege in Gegenrichtung: beide ok, **kein 1205**.
6. S6: die zurückgemeldete Version ist die des eigenen Schreibens, nicht die eines Fremden.
7. Jeder Mutant aus 9.4 macht **mindestens einen** Test rot; im Bericht steht, welchen.

## 10. Fallstricke

- **Die Zeilenzahl lügt, wo man sie nicht erwartet.** `SET NOCOUNT ON` (auch in einer Prozedur, die die Sitzung ändert) macht `ExecuteNonQuery` zu **−1**; ein Auslöser auf der Tabelle zählt **mit** (2 statt 1). Und `SET NOCOUNT ON` gilt für die ganze **Sitzung**, nicht für die Anweisung. Gegenmittel: Erfolg aus `OUTPUT`-Zeilen ableiten (B7), nicht aus der Zeilenzahl; mit Auslöser `OUTPUT … INTO @Variable`.
- **`OUTPUT` ohne `INTO` bei aktivem Auslöser** scheitert (Fehler 334). Gegenmittel: `INTO @Tabellenvariable` und danach `SELECT`.
- **Unter `READ_COMMITTED_SNAPSHOT` ist jede Lesung ohne Hinweis eine Vermutung.** „Wir haben es doch gelesen“ ist kein Schutz. Wer eine Lesung als Voraussetzung nutzt, schreibt `UPDLOCK, HOLDLOCK` an die Lesung — und prüft die Gegenseite mit der Positivkontrolle.
- **Der Sperrhinweis gilt nur in der Transaktion.** Ohne `BEGIN TRANSACTION` ist die Sperre mit der Anweisung weg (Mutant M7). Es hilft nichts, die Lesung „zur Sicherheit“ zu sperren, wenn der Weg im Auto-Commit läuft.
- **`HOLDLOCK` sperrt Bereiche.** Ist die Lesung nicht an einem passenden Index ausgerichtet (Vergleich mit anderer Sortierung, Funktion auf der Spalte), liest sie einen Bereich — Schreiber derselben Tabelle warten. Die gelesene Menge klein halten (höchstens bekannte 1000 Zeilen), und die Wartezeit im Test messen; Alternative: Sperrzeile (Variante D).
- **Ein Schlüsselfehler ohne Namen ist keiner.** `catch (SqlException e) when (e.Number == 2627)` fängt **jeden** Eindeutigkeitsverstoß, auch den anderen. Nummer **und** Name; Nummer **2601 und 2627** (Index und Einschränkung). Der Servertext setzt je nach Sprache Anführungszeichen — nur der nackte Name zählt.
- **`XACT_ABORT ON` bricht B5.** Mit `SET XACT_ABORT ON` rollt der erste Laufzeitfehler (auch 2627) die **ganze** Transaktion zurück; ein `ROLLBACK TRANSACTION <Name>` danach scheitert (Fehler 3903), und der Verlauf davor ist weg (Mutant M9). Entweder `XACT_ABORT OFF` in diesem Schritt oder 2627 per Vorprüfung unter Sperre vermeiden. Der Sicherungspunktname ist **groß-/kleinschreibungsabhängig** und auf 32 Zeichen begrenzt (Quelle 5).
- **Sicherungspunkt-Test mit der falschen Kollision.** Kollidiert schon die **erste** Einfügung, bleibt der Test ohne Rücksprung grün (Abschnitt 8). Die Kollision gehört an die **dritte** Stelle, vor ihr mindestens zwei erfolgreiche Zeilen.
- **Nach einem Rücksprung ist die Transaktion nicht „sauber“.** Sperren **vor** dem Sicherungspunkt bleiben, Sperren **danach** gehen. Wer danach weiterschreibt, muss weiterhin die Sperrfolge einhalten.
- **Deadlock durch Eingabereihenfolge.** `[1,2]` und `[2,1]` sind dieselbe Menge. Die Sperrfolge sortiert **vor** dem Sperren (`Distinct().Order()`), an einer Stelle, nicht im Aufrufer.
- **1205 ist kein Fehler des Aufrufers.** Antwort 503 (oder Wiederholung), nie 500, und die Wiederholung wiederholt die **ganze** Transaktion, nicht die letzte Anweisung.
- **Nachlesen nach dem Schreiben** liefert fremden Stand (Form 6). Ist `OUTPUT` nicht möglich, die Nachlesung **in derselben Transaktion unter Sperre**.
- **`MERGE` und `IF @@ROWCOUNT = 0 INSERT`** sind **nur** unter einer Sperre der Elternzeile oder mit Schlüsselfang sicher. Ein ungeschütztes „UPDATE, sonst INSERT“ scheitert bei zwei gleichzeitigen Aufrufern an 2627 (Ableitung).
- **Ein Test, der zwei Aufrufe nacheinander macht,** prüft nichts über Gleichzeitigkeit. Ein Test, der mit **Wartezeiten** „gleichzeitig“ macht, ist flackernd. Haken und Positivkontrolle (9.2).
- **Mutant ohne Positivkontrolle** ist zahnlos: Zeigt die Probe nicht, dass die Gegenseite im Schutzfall **wartet** und im Mutantenfall **durchläuft**, beweist „grün“ nichts.

## 11. Abgrenzung zu verwandten Mustern

| Muster | Unterschied |
|---|---|
| [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) | Client: wie eine **Folge** von Zügen geordnet und gegen frischen Stand gesendet wird. Hier: was der Server mit der gesendeten Version **tut**. Beides ergänzt sich: der Client sendet die frische Version, der Server prüft sie in der `WHERE`-Klausel. |
| [Abweisen vor dem Lesen](../Abweisen-vor-dem-Lesen/README.md) | Reihenfolge der Prüfungen (Ausweis → Zugang → Form → Daten). Die **Daten-Stufe** läuft unter einer Sperre — **diese** Sperre ist hier beschrieben. |
| **Optimistic Offline Lock** (Fowler) | Der Obergriff; B1 ist seine kleine, versionsgebundene Form. Dieses Muster fügt Sperre, Schlüssel, Menge und Sperrfolge hinzu. |
| **Pessimistic Offline Lock** (Fowler) | Langlebige Sperre über mehrere Anfragen („Dokument ausgecheckt“). Hier **nie** über Anfragen hinweg: Sperren leben nur bis zum Ende **einer** Transaktion. |
| **Idempotenter Empfänger** (EIP) | Gleiche Nachricht, gleicher Effekt. Hier: gleichzeitige **verschiedene** Schreibungen. Beide nutzen Schlüssel. |
| **Outbox / Saga / Kompensation** | Verteilte Folgen mehrerer Systeme. Hier: eine Datenbank, eine Transaktion. |
| **Event Sourcing / Anhängen mit erwarteter Version** | Dieselbe Idee in anderer Gestalt (erwartete Versionsnummer beim Anhängen); B1 ist das relationale Gegenstück. |
| **`MERGE`** | Eine Anweisung für „anlegen oder ändern“, **aber nicht ohne Sperre atomar** und mit bekannten Fehlern; hier als Variante E, nicht als Regel. |

## 12. Quellen

Abruf jeweils 2026-12-06.

1. Martin Fowler, **Optimistic Offline Lock** (PoEAA) — Konflikte werden beim Festschreiben erkannt, die Prüfung läuft zusammen mit der Schreibung in einer Systemtransaktion: <https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html> — die Seite selbst nennt weder Versionsspalte noch Zeilenzahl; das ist die gebräuchliche Umsetzung (B1).
2. Microsoft Learn, **OUTPUT clause (Transact-SQL)** — `OUTPUT inserted.*` liefert die geschriebenen Zeilen; ohne `INTO` darf die Zieltabelle keine aktivierten Auslöser für die Aktion haben; Zeilen werden auch bei einem Rollback zum Client geliefert („nicht verwenden, wenn ein Fehler auftritt“): <https://learn.microsoft.com/en-us/sql/t-sql/queries/output-clause-transact-sql>
3. Microsoft Learn, **Transaction locking and row versioning guide** — Update-Sperren (`UPDLOCK`) gegen das Deadlock-Muster „zwei lesen mit S-Sperre, beide wollen X“; `READ_COMMITTED_SNAPSHOT`: Lesungen ohne Zeilensperren, Stand vom Beginn der Anweisung: <https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide>
4. Microsoft Learn, **Table hints (Transact-SQL)** — `UPDLOCK` hält Update-Sperren bis zum Ende der Transaktion; `HOLDLOCK` = `SERIALIZABLE`, gilt für die Dauer der Transaktion der Anweisung: <https://learn.microsoft.com/en-us/sql/t-sql/queries/hints-transact-sql-table>
5. Microsoft Learn, **SAVE TRANSACTION (Transact-SQL)** — nach `ROLLBACK TRANSACTION <Sicherungspunkt>` muss die Transaktion mit weiteren Anweisungen und `COMMIT` fortgesetzt oder ganz zurückgerollt werden; Sperren nach dem Sicherungspunkt werden freigegeben; Name höchstens 32 Zeichen, groß-/kleinschreibungsabhängig: <https://learn.microsoft.com/en-us/sql/t-sql/language-elements/save-transaction-transact-sql>
6. Microsoft Learn, **Deadlocks guide** — Opfer bekommt Fehler 1205 und die Transaktion wird zurückgerollt; „Access objects in the same order“, „Keep transactions short“: <https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-deadlocks-guide>
7. Microsoft Learn, **SET XACT_ABORT (Transact-SQL)** — mit `ON` wird bei einem Laufzeitfehler die ganze Transaktion beendet und zurückgerollt; Vorgabe `OFF`, im Auslöser `ON`: <https://learn.microsoft.com/en-us/sql/t-sql/statements/set-xact-abort-transact-sql>
8. Hohpe/Woolf, **Idempotent Receiver** (Enterprise Integration Patterns) — zur Abgrenzung: <https://www.enterpriseintegrationpatterns.com/patterns/messaging/IdempotentReceiver.html> — nicht erneut abgerufen, nur als Verweis.

Fehlernummern 2601/2627 (Verletzung eines eindeutigen Index/einer Einschränkung), 334 (`OUTPUT` ohne `INTO` bei Auslöser), 1205 (Deadlock-Opfer), 3903 (`ROLLBACK` ohne passende Transaktion) und 15151 sind **im Probelauf gemessen**, nicht aus der Dokumentation abgeschrieben.

Der Name „Atomar prüfen und schreiben“ ist in der Literatur kein festes Muster. Er fasst **Optimistic Offline Lock** (Version im `WHERE`), **Einschränkung statt Prüfung**, **Sperre vor der Lesung unter Zeilenversionierung**, **Sicherungspunkt für Mengen** und **feste Sperrfolge** für eine einzelne Datenbank zusammen.

## 13. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Nacharbeits-Runden einer Webanwendung (kanbanE): Wettlauf Stilllegen ↔ Anlegen (Karte #134, Test mit überschriebenen Tasks, `HOLDLOCK`/`UPDLOCK` als Mutant), Mengen-Rücksprung mit `SAVE TRANSACTION` bei 2627 und Sperrfolge ohne 1205 (Karte #211, vier Muss-Befunde und zwei Folgebefunde zum Aufräumer), dazu der Bestand an bedingten `UPDATE`s mit Zeilenzahl, Schlüsselfang (2627/2601) und Sperrfolgen in den Repositories. Anfrage des Betreibers: „Es gibt SQL-Muster für Racing Conditions, zum Beispiel ein `UPDATE`, das seinen eigenen Änderungs-Rowcount prüft.“

Geprobt: **T-SQL** auf SQL Server 2025 (RTM-CU11) mit **C#/.NET** und Microsoft.Data.SqlClient (6 Szenarien, 9 Mutanten, 4 naive Lösungen, 5 Fallstrick-Messungen, 3 Läufe ohne Abweichung; zwei Verbindungen, Haken statt Pausen, Positivkontrolle über `sys.dm_exec_requests`). **Nicht geprobt:** JavaScript (zeigt die Form; die Client-Reihe ist in [Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) geprobt), andere Datenbanksysteme, Wiederholung bei 1205/1222, `rowversion`, `SNAPSHOT`-Isolation, Anwendungssperren, Last.
