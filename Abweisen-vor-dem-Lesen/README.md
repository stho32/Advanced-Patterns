# Abweisen vor dem Lesen, Recht je Zugang (Deny before read)

Englischer Alias: **Deny before read** — verwandt: „deny by default“, „fail-safe defaults“, „complete mediation“, „no oracle“, „parse, don’t validate“.

Eine Schnittstelle nimmt Aufrufe von mehreren **Zugangswegen** an (Sitzung im Browser, Schlüssel eines Agenten) und von Aufrufern mit verschiedenen **Rollen**. Dieses Muster legt fest, **in welcher Reihenfolge ein Aufruf geprüft wird** und **wovon ein Recht abhängt**: Alles, was sich ohne Daten entscheiden lässt, wird abgewiesen, **bevor** die Anwendung einen Körper oder eine Datenbankzeile liest; das Recht hängt an **Rolle ∧ Zugangsweg**, nie nur an der Rolle; die Fehlerantworten verraten nichts, was der Aufrufer nicht auch anders lesen dürfte; unbekannte Werte öffnen nie (fail-closed); das Protokoll nennt Kennungen und Zahlen, nie Inhalt.

Kurz: **eine Prüfstelle**, feste Reihenfolge **Ausweis → Zugang/Recht der Route → Form → (erst jetzt Daten) Sicht → Recht an der Sache → Kennungen → Stand**, **byte-gleiche 404**, **zwei Antworttypen statt `null`-Feldern**, **Vorgaben, die verweigern**, **Protokoll ohne Inhalt**. Die Prüfung der Daten-Stufe läuft **unter der Sperre**, nicht davor.

Verwandt: [Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) und [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) (Browser-Seite derselben Schreibwege; hier die Server-Tür), [Fokusführung im DOM](../Fokusfuehrung-im-DOM/README.md) (Gegenstück in der Oberfläche) — dort nicht doppelt beschrieben.

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (JavaScript geprobt, C#, SQL)
7. Protokoll ohne Inhalt
8. Anti-Beispiele aus der Praxis
9. Tests und Abnahme-Proben mit Mutanten
10. Fallstricke
11. Abgrenzung zu verwandten Mustern
12. Quellen
13. Herkunft

## 1. Problemstellung

Jeder Weg zu den Daten wird einzeln gebaut, und jeder Bauer ordnet die Prüfungen so, wie sie ihm beim Schreiben einfallen: erst lesen, was man braucht, dann prüfen. Das öffnet fünf Lücken, die einzeln harmlos aussehen und im Test grün bleiben, weil ein Test den **Status** prüft, nicht, **was gelesen wurde**.

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Lesen vor Prüfen** | Der Weg liest den Körper (oder die Datenbank), bevor Ausweis, Zugang oder Form geprüft sind. | Ein 1-MB-Körper an einem Weg, der keinen braucht, wird bis zum Ende gelesen; eine Abfrage mit ungültiger Kennung läuft bis in die Datenbank und antwortet dann erst 400. Der Status ist richtig, die Last und die Angriffsfläche nicht. |
| **Recht nur an der Rolle** | Das Recht „Verwaltung sehen“ fragt `IstAdmin`. Der Weg ist aber auch mit einem **Schlüssel** erreichbar, und der Schlüssel des Admins ist ein anderer Zugang als seine Sitzung. | Der Schlüssel eines Agenten (oder eines Skripts) liest Anmeldenamen, die nur der Mensch mit Sitzung sehen sollte. |
| **Antwort verrät Existenz (Orakel)** | „Gibt es nicht“ und „darfst du nicht“ antworten verschieden: 404 gegen 403, anderer Wortlaut, andere Länge; die Suche trifft ein Feld, das nie angezeigt wird. | Wer rät, erfährt, ob eine Mappe, ein Eintrag, ein Anmeldename existiert — ohne je eine Berechtigung zu haben. |
| **Fehlende Felder als `null`, Vorgabewerte öffnen** | Die Antwort enthält `anmeldename: null` statt das Feld wegzulassen; ein Benutzerobjekt hat den Vorgabewert `Zugang = Sitzung`; ein unbekannter Filter liefert „alle“. | „Feld fehlt“ ist nicht mehr prüfbar; wer den Zugang beim Bauen vergisst, baut einen Sitzungsbenutzer; ein Tippfehler im Filter zeigt die ungefilterte Liste. Alles **fail-open**. |
| **Protokoll mit Inhalt** | Die Fehlerzeile oder die Erfolgszeile enthält den Text, den Anmeldenamen, den Suchbegriff, die Adresse samt Abfrage. | Das Protokoll wird zum Datenleck, das nie Rechte geprüft hat. |

Gemeinsame Wurzel: **Die Prüfung liegt verstreut und in der falschen Reihenfolge.** Mal liest der Weg, bevor er prüft; mal prüft er die Rolle, aber nicht den Weg, auf dem sie ankommt; mal antwortet er ehrlich, wo er schweigen müsste. Ein Befund in einem Weg sagt nichts über den nächsten.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf einer Teilaufgabe eines der folgenden Merkmale zutrifft:

- Ein neuer **Schreib- oder Lese-Weg** kommt dazu — besonders mit **Kennungen in Pfad, Adresse oder Körper**, einer **Menge** („1 bis 100 Einträge in einer Anfrage“) oder einem **Löschen/Wiederherstellen**.
- Die Schnittstelle hat **zwei Zugangswege** (Sitzung/Cookie und Schlüssel/Bearer, Dienstkonto, Skript) — und die Anforderung sagt „nur der Admin“, „nur der Mensch“, „nicht für Agenten“.
- Eine Liste oder **Suche** kann **mehr Felder durchsuchen, als sie anzeigt** („auch nach Anmeldename suchen“, „Filter nach Anmeldung“).
- Die Anforderung nennt **404 oder 403**, „gibt es nicht“, „keine Auskunft“, „darf nichts verraten“, „Orakel“, „byte-gleich“.
- Ein Parameter hat einen **Vorgabewert** („wenn nicht angegeben, dann …“), eine Aufzählung hat einen **Rest-Fall** („sonst: alle“), ein Record hat ein **Standardargument** für den Zugang oder die Rolle.
- Das **Protokoll** soll „zeigen, was passiert ist“ („Text kürzen und mitschreiben“, „Suchbegriff loggen“).
- Im Review fällt auf: ein `await liesKoerper(…)` steht vor dem ersten `if`; ein Test prüft `Status == 400`, aber nicht, ob die Datenbank berührt wurde; `DarfX(benutzer)` prüft nur die Rolle; die Abweisung hat zwei verschiedene Texte für „fremd“ und „unbekannt“; `anmeldename = null` steht in einer Antwort.

## 3. Kontext

Typisch: HTTP-Schnittstelle (REST) einer Anwendung mit Datenbank, **mehrere Zugangswege** zum selben Weg, **Rollen** und **Sichtbarkeit je Gegenstand** (Mitgliedschaft in einer Mappe, einem Board, einem Mandanten). Die Sicht hängt an **Daten** (wer ist Mitglied?) und kann deshalb erst nach einer Lesung entschieden werden; Ausweis, Zugangsweg und Form hängen nur an der **Anfrage** und können vorher abgewiesen werden. Dieser Unterschied ist die Naht des Musters.

Voraussetzungen:

- Jede Route **deklariert** ihre erlaubten Zugangswege und ob sie einen Körper erwartet (Metadaten an der Route, nicht im Handler).
- Ein einziger Ort **löst den Ausweis auf** und baut den Aufrufer (Benutzer mit Rolle und Zugang).
- Es gibt einen **Zähler** für fachliche Datenbankabfragen und für vom Handler gelesene Körper-Bytes, wenigstens im Test (Abschnitt 9).
- Kennungen sind **Primärschlüssel** oder GUIDs mit fester Form, nie Namen.

Nicht gemeint: Authentifizierung selbst (Passwortprüfung, Mehrfaktor, Sitzungsverwaltung), Mandantentrennung in der Datenbank (Row-Level-Security), Ratenbegrenzung. Das Muster legt nur fest, **wo in der Reihe** sie eingreifen.

## 4. Lösung

### 4.1 Bausteine

| Baustein | Aufgabe | Eigenschaft |
|---|---|---|
| **Route mit Vorgabe** | Jede Route trägt `zugang` (Liste: `sitzung`, `key`) und `koerper` (`keiner`/`json`). Eine Route ohne Vorgabe verhindert den **Start**. | deny by default, fail-fast |
| **Ausweis auflösen** (ein Ort) | Der `Authorization`-Kopf ist, wenn vorhanden, der **einzige** Ausweis; sonst das Cookie. Ungültig → 401, **kein Rückfall** auf das Cookie. | der Aufrufer kennt seinen `Zugang` ausdrücklich, ohne Vorgabewert |
| **Zugang prüfen** | `route.zugang` enthält `benutzer.zugang`? Sonst 403 `anmeldung.sitzung-erforderlich`. | vor jedem Lesen |
| **Form prüfen** (Parsen, nicht Validieren) | Kennungen (GUID-Form, normalisiert), Adressparameter (`version`: `^[1-9][0-9]{0,8}$`), Filter (feste Menge), Suche (Länge, keine Steuerzeichen), doppelte Schlüssel → 400. | vor jedem Lesen |
| **Körper lesen, begrenzt** | Erst Inhaltstyp (415), dann angekündigte Länge (413), dann gelesen **mit Grenze** (gestückelt: bei Überschreitung **nicht weiterlesen**), dann JSON-Form (400). Wege ohne Körper lesen **nie**. | der Körper ist Eingabe; er wird erst gelesen, wenn der Aufrufer ihn lesen darf |
| **Recht je Zugang** | Funktionen `DarfX(benutzer)` fragen **Rolle ∧ Zugang**. Die Wahrheitstafel ist ein Test. | Schlüssel des Admins ≠ Sitzung des Admins |
| **Daten-Stufe unter Sperre** | Sperre der Sache → **Sicht** (404 byte-gleich für „gibt es nicht“ und „sehe ich nicht“) → **Recht an der Sache** (403) → **Kennungen** (404, byte-gleich für fremd und unbekannt) → **Stand** (409). Erst dann schreiben. | die Prüfung liegt **nach** der Sperre, nicht davor |
| **Zwei Antworttypen** | `Öffentlich` und `Verwaltung` sind zwei Formen, nicht eine Form mit `null`. Das Feld **fehlt**, es ist nicht `null`. | „Feld fehlt“ bleibt prüfbar |
| **Antworten an einem Ort** | Jede Abweisung läuft durch **eine** Funktion mit Code → Status → Körper. Die 404 sind dieselben Bytes. | kein Wortlaut „aus Versehen“ verschieden |
| **Protokoll mit Positivliste** | Feldnamen und Wertformen sind erlaubt (Kennung, Zahl, Wort); alles andere wirft. Abweisungen schreiben **nur** Grund und Status. | Protokoll ohne Inhalt (Abschnitt 7) |

### 4.2 Reihenfolge und Datenfluss

```text
Anfrage
  |
  v  Stufe A: ohne Daten (nichts gelesen, kein Körper-Byte, keine fachliche Abfrage)
  1. Route?                    nein -> 404 weg.unbekannt
  2. Ausweis auflösen          ungültig/fehlt -> 401 anmeldung.erforderlich  (Kopf ist einziger Ausweis)
  3. Zugang der Route          nicht erlaubt  -> 403 anmeldung.sitzung-erforderlich
  4. Form: Pfad, Adresse       ungültig       -> 400 (mappe.ungueltig | eintrag.kennung-ungueltig | version.ungueltig | lesen.filter-ungueltig ...)
  5. Körper (nur Route mit Körper): Typ 415 -> Länge 413 -> gelesen mit Grenze 413 -> JSON-Form 400
  |
  v  Stufe B: mit Daten, unter der Sperre der Sache
  6. Sperre nehmen             (dann erst lesen)
  7. Sicht                     keine / unbekannt -> 404 mappe.nicht-gefunden        (byte-gleich)
  8. Recht an der Sache        zu wenig          -> 403 recht.fehlt
  9. Kennungen der Menge       eine fremd/unbekannt -> 404 eintrag.nicht-gefunden   (byte-gleich, alles oder nichts)
 10. Stand                     veraltet          -> 409 eintrag.veraltet
 11. Schreiben, Meldung, Protokoll (Kennungen und Zahlen)
```

Die Reihenfolge der Stufe B ist **Sicht → Recht → Kennung → Stand**, nicht „Kennung vor Recht“: Ein Leser, der eine fremde Kennung nennt, bekommt 403 (er darf an dieser Sache nichts schreiben), nie 404. Und: **404 vor 409** — wer eine fremde Kennung und einen falschen Stand nennt, erfährt über den Stand fremder Zeilen nichts.

### 4.3 Aufbau nach IOSP

- **Integration**: `bearbeite` (Prüfstelle: Reihenfolge Stufe A, dann die Route), je Weg `fuehreAus` (Sperre → Sicht/Recht → Kennungen → Stand → schreiben).
- **Operationen** (rein, einzeln testbar): `Recht.darfVerwaltungSehen`, `Recht.sichtbar`, `Recht.darfSchreiben`, `parseVersion`, `formDesKoerpers`, `baueBenutzer` (wirft bei fehlendem Zugang).
- **Daten**: `Benutzer {id, rolle, zugang}` (unveränderlich, Zugang ohne Vorgabewert), `Route {methode, muster, zugang, koerper}`, Zähler `{fachlich, koerperBytes}`.
- **Ressourcen/Adapter**: Speicher (Datenbank), Protokoll, Meldungen. Der Test ersetzt sie durch einen **zählenden** Speicher.

### 4.4 Warum diese Form

- **„Complete mediation“ und „fail-safe defaults“** (Saltzer/Schroeder, Quelle 1): jeder Zugriff wird geprüft, die Vorgabe ist Verweigerung. Das Muster macht daraus eine **Reihenfolge**: Was ohne Daten abgewiesen werden kann, wird abgewiesen, bevor Daten angefasst werden. Das hält die fachlichen Abfragen und die gelesenen Bytes bei Abweisungen bei **null** — und genau das lässt sich zählen.
- **„Deny by default“, „einmal bauen, überall wiederverwenden“** (OWASP, Quellen 2–4): die Route trägt ihre Vorgabe, eine fehlende ist ein Startfehler, nicht ein offener Weg.
- **Recht je Zugang**: ein Schlüssel ist eine **andere Vollmacht** als die Sitzung desselben Menschen. Die Rolle allein ist keine Entscheidung (Kontext: „confused deputy“, Hardy 1988, siehe Quellen).
- **Byte-gleiche Antworten** (CWE-204, Quelle 7; OWASP Authentication Cheat Sheet, Quelle 6): Unterscheiden sich zwei Fälle in Status, Wortlaut oder Länge, ist der Unterschied ein Orakel. RFC 9110 erlaubt ausdrücklich 404 statt 403, um die Existenz zu verbergen (Quelle 8).
- **Parsen statt Validieren** (King, Quelle 9): die Form wird **einmal** an der Tür in einen engen Typ überführt; danach kann der Rest des Weges sie nicht mehr falsch verstehen.

### 4.5 Grenze des Musters (wichtig)

Das **Orakelverbot gilt nur, wo die Information nicht ohnehin lesbar ist.** Ist die Existenz einer Person über eine für jeden Angemeldeten offene Liste lesbar, ist „404 vor 403“ dort kein Orakel; verlangt bleibt Byte-Gleichheit **je Antwortklasse** (Beleg: Angriffsmatrix „Person stilllegen“, Entscheidung E1). Wer „alles byte-gleich“ als Dogma verlangt, baut Wortlaute, die niemand braucht. Der Entwurf fragt je Antwort: **Darf der Aufrufer das auch anders lesen?** Wenn nein, byte-gleich.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A. Prüfstelle als Middleware + Routenmetadaten + Handler ohne Recht** (Referenz) | Eine Anwendung, viele Wege; Zugang, Körper und Form stehen an der Route. | Ein Test je Weg über die **Abtastung der Routentabelle** („jede Route hat eine Vorgabe“). |
| **B. Handler prüft selbst, Hilfsfunktionen** | Wenige Wege. | Reihenfolge hängt am Disziplin des Bauers; jeder neue Weg ist eine neue Gelegenheit zum Fehler. Nur mit Abtast- und Zählertest tragbar. |
| **C. Policy Enforcement Point + Entscheidungsdienst** (ABAC/ReBAC, XACML-Art) | Rechte hängen an vielen Attributen/Beziehungen. | Ein Dienst mehr; die **Reihenfolge der Stufen bleibt** — die Entscheidung der Daten-Stufe zieht in den Dienst, der Aufrufer fragt weiter erst nach Stufe A. |
| **D. Zwei Stufen als zwei Schichten** (Filter vor der Fachschicht, Entscheidung in der Fachschicht) | Fachschicht (BL) soll ohne HTTP testbar sein. | Die Entscheidung `Entscheide(benutzer, gespeichert, sichtbar, version)` ist eine **reine Funktion**; die Sperre und die Lesungen bleiben im Aufrufer (siehe C#, 6.2). |
| **E. Zugang als Eigenschaft des Rechts statt der Route** | Wenige Rechte, viele Wege. | Gut für `DarfKuerzelAendern` (Rolle ∧ Zugang); die Route trägt **zusätzlich** die grobe Vorgabe — doppelt gesichert, nie nur eines. |
| **F. Schlüssel haben eigene Wege** | Agenten brauchen wenige Wege. | Zwei API-Flächen; vermeidet die Mischfrage, kostet Pflege. |

## 6. Beispiele

JavaScript ist **geprobt** (Referenz und Tests in [`Referenz/`](Referenz/), Node 20, ein kleiner HTTP-Dienst auf freiem Port zwischen 20000 und 29999, deterministisch, ohne Wartezeiten). **C# und SQL sind nicht geprobt in diesem Repo**; sie zeigen die Form der Fixes, aus denen das Muster entstand.

### 6.1 JavaScript (geprobt)

Routen mit Vorgabe — ohne `zugang` startet der Dienst nicht ([`Referenz/dienst.mjs`](Referenz/dienst.mjs)):

```js
const routen = [
  { methode: "DELETE", muster: /^\/mappen\/([^/]+)\/eintraege\/([^/]+)$/, zugang: ["sitzung"], koerper: "keiner", lauf: entferneEinen },
  { methode: "POST",   muster: /^\/mappen\/([^/]+)\/eintraege\/entfernen$/,  zugang: ["sitzung"], koerper: "json",   lauf: entferneMenge },
  { methode: "GET",    muster: /^\/personen$/,                                zugang: ["sitzung", "key"], koerper: "keiner", lauf: listePersonen }
];
for (const r of routen) {
  const klar = Array.isArray(r.zugang) && r.zugang.length > 0 && r.zugang.every(z => ZUGAENGE.includes(z));
  if (!klar) throw new Error(`Route ohne Zugangsvorgabe: ${r.methode} ${r.muster}`);
}
```

Der Benutzer hat **keinen** Vorgabewert für den Zugang; das Recht fragt Rolle **und** Zugang:

```js
export function baueBenutzer(daten) {
  if (!ZUGAENGE.includes(daten.zugang)) throw new Error(`Zugang fehlt oder unbekannt: ${String(daten.zugang)}`);
  return Object.freeze({ ...daten });
}
export const Recht = {
  darfVerwaltungSehen: b => b.rolle === "admin" && b.zugang === "sitzung",
  sichtbar: (b, mappe) => b.rolle === "admin" || mappe.mitglieder.has(b.id),
  darfSchreiben: (b, mappe) => b.rolle === "admin" || mappe.mitglieder.get(b.id) === "schreiben"
};
```

Die Prüfstelle — Stufe A, eine Funktion, feste Reihenfolge, erst danach die Route:

```js
async function bearbeite(req, res) {
  const route = routen.find(r => r.methode === req.method && r.muster.test(url.pathname));
  if (!route) return weiseAb(res, "weg.unbekannt");
  const benutzer = await loeseAusweisAuf(req);                       // 2 Ausweis (Kopf = einziger Ausweis, kein Rückfall)
  if (!benutzer) return weiseAb(res, "anmeldung.erforderlich");
  if (!route.zugang.includes(benutzer.zugang)) return weiseAb(res, "anmeldung.sitzung-erforderlich");   // 3 Zugang
  const fehler = formFehler(teile);                                  // 4 Form von Pfad und Adresse
  if (fehler) return weiseAb(res, fehler);
  if (route.koerper === "json") {                                    // 5 Körper: Typ, Länge, begrenzt lesen, Form
    const kopfFehler = pruefeKopfDesKoerpers(req); if (kopfFehler) return weiseAb(res, kopfFehler);
    const bytes = await liesKoerper(req, HOECHSTGROESSE);            // über der Grenze: nicht weiterlesen
    if (bytes === null) return weiseAb(res, "anfrage.zu-gross");
    const gelesen = formDesKoerpers(route, bytes); if (typeof gelesen === "string") return weiseAb(res, gelesen);
    ctx.koerper = gelesen;
  }
  return route.lauf(ctx);                                            // erst jetzt Daten (Stufe B)
}
```

Stufe B — Sperre, dann Sicht → Recht → Kennungen → Stand:

```js
return mitSperre(mappeId, benutzer, async () => {
  const mappe = await pruefeSichtUndRecht(res, benutzer, mappeId);   // 404 (byte-gleich) | 403
  if (mappe === false) return;
  if (!eintragIds.every(e => mappe.eintraege.has(e))) return weiseAb(res, "eintrag.nicht-gefunden");   // fremd = unbekannt
  if (stand.some(Boolean)) return weiseAb(res, "eintrag.veraltet");                                    // 404 vor 409
  /* schreiben, Meldung, Protokoll mit Kennungen */
});
```

Zwei Antworttypen: das Feld fehlt, es ist nicht `null`:

```js
const oeffentlich = { name: p.name, kuerzel: p.kuerzel, zustand: p.zustand };
return Recht.darfVerwaltungSehen(benutzer) ? { ...oeffentlich, anmeldename: p.anmeldename } : oeffentlich;
```

### 6.2 C# (nicht geprobt; angelehnt an die Fixes)

Zugang ohne Vorgabewert, Recht als Rolle ∧ Zugang (Befund: das Verwaltungsrecht prüfte nur die Rolle, am schlüsselfähigen Weg hätte der Schlüssel des Admins die Anmeldenamen gesehen):

```csharp
public enum Zugangsart { Sitzung, Key }

// Kein Standardargument für den Zugang: wer ihn weglässt, bekommt einen Übersetzungsfehler, keinen Sitzungsbenutzer.
public sealed record AngemeldeterBenutzer(int Id, string Anmeldename, bool IstSuperadmin, bool MussPasswortAendern, Zugangsart Zugang);

public static class Instanzrecht
{
    public static bool DarfAnmeldungenSehen(AngemeldeterBenutzer benutzer) =>
        benutzer.IstSuperadmin && benutzer.Zugang == Zugangsart.Sitzung;      // Rolle UND Weg

    public static bool DarfKuerzelAendern(AngemeldeterBenutzer benutzer) =>
        benutzer.IstSuperadmin && benutzer.Zugang == Zugangsart.Sitzung;
}
```

Die Entscheidung als reine Funktion mit festgelegter Reihenfolge (Sicht vor Recht vor Stand; Kennungen zwischen Recht und Stand im Aufrufer):

```csharp
internal static class Aenderungsentscheidung
{
    public static Schreibausgang? Entscheide(AngemeldeterBenutzer benutzer, GesperrterStand? gespeichert, SichtbarePlaetze plaetze, int? version)
    {
        var siehtNichts = plaetze.Platzanzahl == 0 && !benutzer.IstSuperadmin;
        if (gespeichert is null || siehtNichts)
        {
            return Schreibausgang.NichtGefunden;          // „gibt es nicht“ und „sehe ich nicht“: dieselbe Antwort
        }

        if (!Bearbeitungsrecht.Gilt(benutzer, plaetze))
        {
            return Schreibausgang.OhneBearbeitungsrecht;  // 403
        }

        var istVeraltet = version is int gelesen && gelesen != gespeichert.Version;
        return istVeraltet ? Schreibausgang.Veraltet : null;   // 409 erst nach den Kennungen
    }
}
```

Der Adapter prüft vor jedem Lesen — Formen kommen aus Typen, die nur **gültige** Werte tragen (`Aufgabenkennung.Aus(text)` liefert `null` bei ungültiger Form):

```csharp
var kennung = Aufgabenkennung.Aus(guid);
if (kennung is null) return WeiseAb(kontext, 400, "aufgabe.ungueltig");
var koerper = await LiesKoerperAsync(kontext);                      // begrenzt, Typ und Länge zuvor geprüft
if (koerper.Abweisung is IResult abweisung) return abweisung;
var gelesen = Teilaufgabenanfrageleser.LiesAnlage(koerper.Bytes!);   // Form, noch ohne Datenbank
if (gelesen.Grund is string grund) return WeiseAb(kontext, 400, grund);
var benutzer = Anmeldepflicht.BenutzerAus(kontext);                  // Ausweis und Zugang hat die Prüfstelle vorher erledigt
var ergebnis = await anlegen.AusfuehrenAsync(benutzer, kennung, gelesen.Anfrage!, kontext.RequestAborted);   // erst hier Daten
```

Der Zähler als Test (Positivkontrolle ist Pflicht, Abschnitt 9.1):

```csharp
var vorher = await zaehler.FachlicheAbfragenAsync();
var antwort = await client.DeleteAsync($"/api/aufgaben/{aufgabe}/teilaufgaben/{kennung}?version=x");
Assert.That(antwort.StatusCode, Is.EqualTo(HttpStatusCode.BadRequest));
Assert.That(await zaehler.FachlicheAbfragenAsync() - vorher, Is.Zero);          // nichts gelesen
// Positivkontrolle: ein gültiger Aufruf zählt > 0, sonst misst der Zähler nichts
```

### 6.3 SQL (nicht geprobt)

Die Verlaufssuche der Anlage-Sperre trägt **immer** die Kennung der Sache; ein fremder Verlauf wird nie gefragt (sonst Orakel: „diese Kennung wurde irgendwo entfernt“):

```sql
SELECT TOP (1) 1
  FROM dbo.AufgabeEreignis AS e
 WHERE e.AufgabeId = @AufgabeId             -- nie ohne die Sache
   AND e.Art       = N'teilaufgabe.entfernt'
   AND JSON_VALUE(e.Inhalt, '$.teilaufgabeId') = @TeilaufgabeId;
```

Die Sperre vor dem Lesen von Sicht und Recht, damit ein Wartender nach seinem Warten **neu** prüft:

```sql
BEGIN TRANSACTION;

SELECT a.Id
     , a.Version
  FROM dbo.Aufgabe AS a WITH (UPDLOCK, HOLDLOCK)
 WHERE a.Id = @AufgabeId;
-- erst danach: Sichtbarkeit der Plätze lesen, Recht entscheiden, Kennungen prüfen, Stand prüfen, schreiben
```

## 7. Protokoll ohne Inhalt

Das Protokoll ist eine Ausgabe wie jede andere: es gilt dieselbe Positivliste wie für Antworten. Es nennt **Kennungen, Zahlen und feste Wörter** — nie Fremdtext, nie Anmeldenamen, Schlüssel, Cookies, Suchbegriffe, nie die Adresse samt Abfrage.

| Erlaubt | Verboten |
|---|---|
| `mappeId`, `eintragId`, `benutzerId` (Kennungen), `anzahl`, `laenge`, `treffer`, `status` (Zahlen), `grund`, `zugang` (feste Wörter wie `eintrag.nicht-gefunden`, `key`) | Text des Eintrags, Name, Anmeldename, Schlüssel/Token/Cookie, Suchbegriff, Rohadresse mit Abfrage, Ausnahmetext mit Eingabewert |

Regeln:

1. **Positivliste im Code** (Feldname und Wertform): ein unbekanntes Feld ist ein **Programmfehler** (wirft), nicht ein Logeintrag. So kann ein späterer Bauer nicht „kurz den Text mitschreiben“.
2. **Abweisungen schreiben nur Grund und Status** (und, wenn sichtbar, die Kennung der Sache) — keine Meldung an andere Sitzungen, keinen Verlaufseintrag, nichts Bleibendes.
3. **Ströme tragen Kennungen, nicht Inhalt** (Weckruf mit Kennung; der Empfänger liest über die rechtegeprüfte Lese-Schnittstelle nach). Ein Strom ist ein zweiter Ausgang desselben Musters.
4. Der Test sucht **Kanarien-Werte** im gesamten Protokoll (Text, Anmeldename, Schlüssel, Cookie, Suchbegriff, Anzeigename) und prüft zusätzlich die **Feldnamen** gegen die Positivliste.
5. Das Protokoll von Fehlern der Anwendung (500) nennt die Ausnahmeart, nie die Nutzdaten. Bei Fehlerprotokollen **strukturiert** schreiben, nie Text zusammensetzen (Log-Injection, OWASP Logging Cheat Sheet, Quelle 5).

## 8. Anti-Beispiele aus der Praxis

Die Belege stammen aus den Läufen einer Anwendung (Abschnitt 13); die Beispiele sind bereinigt. Die Spalte **Art** trennt, was **tatsächlich** zur Nacharbeit führte (**Befund**: im Code-Review oder in der Probe rot gezeigt), was die **Angriffsmatrix vor dem Bau** als Fehlerform am Bestand erkannte (**Matrix**) und was als **Muss** mit Mutant festgelegt wurde, bevor es schiefging (**Vorsorge**).

| Art | Anti-Beispiel | Was daraus wurde | Gegenmittel im Muster |
|---|---|---|---|
| Befund | **Grenztests prüfen den Status, zählen nichts** (Entfernen/Wiederherstellen: „400 bei Formfehler“, „413 zu groß“) | Der Code-Review wies in der Nacharbeit nach: Der SQL-Zähler meldete trotz ausgeführter Lesung **0** Abfragen (eine Abfrage mit `OPTION (RECOMPILE)` blieb im Plan-Cache unsichtbar); ein DELETE mit angekündigtem 1-MB-Körper las bei einem anderen Inhaltstyp **1 Byte**, und alle eingecheckten Tests blieben grün. Erst Zähler mit Positivkontrolle und Ein-Byte-Mutant machten es rot. | Zähler **mit Positivkontrolle** (ein gültiger Aufruf zählt genau +1), Körper-Bytes zählen, **Ein-Byte-Mutant** (Abschnitt 9). |
| Matrix | **Recht nur an der Rolle** (`DarfBenutzerVerwalten = IstSuperadmin`) | Die Angriffsmatrix vor dem Bau der Seite „Benutzer“ stellte fest: Am schlüsselfähigen Personenweg hätte der **Schlüssel** des Superadmin die Anmeldenamen gesehen; der bisherige Weg war nur wegen eines fehlenden `.AuchMitKey()` geschützt. Ein früherer Review hatte dieselbe Uneinheitlichkeit schon notiert (`DarfSignalePflegen` kannte den Zugang, `DarfBenutzerVerwalten` nicht). | Alle Rechte **Rolle ∧ Zugang**; Wahrheitstafel als Test; Probe über die **echte** Auflösung des Schlüssels. |
| Matrix | **Vorgabewert `Zugang = Sitzung`** am Benutzer-Record | Wer den Zugang beim Bauen (oder in einer Test-Hilfe) wegließ, baute einen Sitzungsbenutzer — fail-open. Entscheidung: Vorgabewert entfernen. | Kein Vorgabewert; Pflichtargument; Bauer wirft bei unbekanntem Wert. |
| Matrix | **Suche als Orakel**: Anmeldename im Suchfeld | Die Suche in der Personenliste durfte auch für den Superadmin nie den Anmeldenamen durchsuchen; ein Treffer verriete, dass der Name existiert, ohne dass er angezeigt wird. Fixture-Falle: Namen wie `mira`/`superadmin` stecken im Anzeigenamen und beweisen nichts. | Suche trifft nur **angezeigte** Felder; Paarvergleich byte-gleich gegen „Suche ohne Treffer“ für jeden Zugang; Anmeldenamen kommen in keinem Anzeigenamen vor. |
| Matrix | **`null` statt fehlendes Feld** | Der öffentliche Anmeldewert bekam einen eigenen Feldnamen, das Feld der Verwaltungssicht muss als **Schlüssel fehlen**, sonst ist „Feld fehlt“ nicht prüfbar. | Zwei Antworttypen. |
| Befund | **Ungültiger Altlink zeigt „Alle“** (Oberfläche) | Der Code-Review fand: Ein überlanger oder zeilenumbruchhaltiger Suchtext in der alten Adresse lud die ungefilterte Liste statt den Suchfehler zu zeigen — die Vorgabe öffnet still. | Ungültig → Fehlerzustand, nie „alle“; Zielabfrage aus erlaubten Teilen neu bauen (`URLSearchParams`). |
| Befund | **Vorgabe im Papier, anderes Verhalten** (Filter) | Die Matrix sagte „Parameter fehlt = Vorgabe“; `filter=` und `filter=alle` lieferten 400. Der Review verlangte den Abgleich. Die Sicherheitsprobe deckte 36 Varianten × 4 Zugänge ab (Groß/Klein, Leerraum, `%00`, Unicode-Doppelgänger, doppelt) — alle 400 vor dem Lesen. | Eine Tabelle: fehlt = Vorgabe, leer/doppelt/unbekannt = 400; die Tests und das Papier nennen dieselben Fälle. |
| Befund | **Pfadkürzel mit Leerzeichen/Vollbreite trifft die Spalte** (Probe der Angriffsmatrix) | Die Spaltenkollation der Datenbank trifft `entw`, `entw ` und Vollbreite-Zeichen; ein Kürzel im Pfad adressierte so die falsche Zeile. Erst `BIN2` plus `DATALENGTH` trennte alle. | Form der Kennung **vor** der Datenbank prüfen (feste Zeichenmenge), Vergleich binär mit Längenvergleich. |
| Befund | **Zuständige-Auflösung ohne Sperrhinweis** (Stilllegen gegen neue Zuständigkeit) | Die Probe zeigte: Stilllegen committete nach 8 ms, das Anlegen schrieb danach die Zuständigkeit einer Stillgelegten. Mit `HOLDLOCK` wartete das Stilllegen bis zum Commit (seriell). Zwei gleichzeitige Stilllegungen erzeugten ohne `UPDLOCK, HOLDLOCK` zwei Ereignisse. | Stufe B: Sperre zuerst, **dann** lesen und entscheiden (unter RCSI liest ein Zählen ohne Sperre den alten Stand). |
| Vorsorge | **404 nach 409** (Menge: fremde Kennung und falscher Stand) | Matrix-Muss und Review: „alle Kennungen (404) vor jedem Stand (409)“ — sonst erführe, wer eine fremde Kennung nennt, den Stand einer fremden Zeile. | Reihenfolge Sicht → Recht → **Kennung (404)** → Stand (409); Probe mit beidem zugleich (C4). |
| Vorsorge | **Verlaufssuche der Anlage-Sperre ohne die Sache** | Matrix-Muss mit Mutanten: Wiederherstellen und Anlage-Sperre lesen nie fremde Verläufe; sonst verriete „Kennung vergeben“, dass sie **irgendwo** entfernt wurde. | Suche immer mit der Kennung der Sache; fremd entfernt = wie nie benutzt (201); fremd **lebend** = 409 byte-gleich zur eigenen entfernten (C5). |
| Vorsorge | **Leser mit fremder Kennung bekommt 404** | Matrix-Muss: Ein Leser mit fremder Kennung bekommt 403 (`recht.fehlt`), nicht 404 — Recht an der Sache **vor** der Kennung. | C2: für eigene, fremde, unbekannte Kennung immer 403. |
| Vorsorge | **Recht und Sicht nur beim ersten Mal prüfen** | Matrix-Muss: Recht und Sicht gelten **bei jedem Aufruf neu**; nach entzogenem Recht 403, nach entzogener Sicht 404; geprüft in der Sperre (Haken). | B5 und D1. |
| Vorsorge | **Protokoll mit Text** (mehrere Karten) | Matrix-Muss „Protokoll nie Text“, Mutant „Text im Protokoll“ rot (Kommentare); Probe „Protokoll ohne Füllzeichen“ (Namenseindeutigkeit: 298 Zeilen, 0 mit Füllzeichen); Abweisungen schreiben nichts. | Positivliste; E1; A10. |

## 9. Tests und Abnahme-Proben mit Mutanten

### 9.1 Prinzip: zählen, was gelesen wurde

Ein Test, der nur den **Status** prüft, bemerkt einen Weg nicht, der erst liest und dann 400 sagt. Die Proben messen deshalb zwei Zähler im Speicher und im Körper-Leser:

- **fachliche Abfragen** (ohne Ausweis-Nachschlagen) — bei jeder Stufe-A-Abweisung **null**;
- **gelesene Körper-Bytes** — bei Abweisung vor dem Körper **null**; bei gestückeltem Körper über der Grenze **kleiner** als der gesendete Körper (nicht weiterlesen).

Zwei Regeln für Zähler: **Positivkontrolle** (ein gültiger Aufruf zählt > 0, sonst misst der Zähler nichts — in einer Datenbank kann ein Plan-Cache oder `OPTION (RECOMPILE)` das Zählen verfälschen); und **echte Auflösung** (der Schlüssel geht durch die echte Ausweis-Auflösung, nicht durch einen gebauten Testbenutzer, sonst fehlt genau der Zugang).

Zeit und Nebenläufigkeit deterministisch: Die Prüfung unter der Sperre (D1) nutzt einen **Haken** nach dem Nehmen der Sperre; der Test hält den ersten Aufruf dort, startet den zweiten (er wartet an der Sperre; die Anzahl Wartender ist abfragbar), entzieht das Recht, gibt frei. Keine Wartezeit.

### 9.2 Testfälle (Referenz: [`Referenz/dienst.test.mjs`](Referenz/dienst.test.mjs))

| Nr | Probe | Erwartung |
|---|---|---|
| K0 | gültiger DELETE, Menge, Anlage, Personenliste mit Schlüssel | 200/201; fachliche Abfragen > 0 (Positivkontrolle) |
| A1 | kein/leerer/kaputter Ausweis an allen drei Schreibwegen | 401, **0 Abfragen, 0 Körper-Bytes** |
| A2 | Schlüssel (auch des Admin) an den Schreibwegen | 403 `anmeldung.sitzung-erforderlich`, **0/0** |
| A3 | ungültige Mappen- und Eintragskennung, 10 Lesarten von `?version`, kaputtes JSON, doppelte Kennung (Groß/Klein), 101 Kennungen, fremdes Feld, `version` 0, leerer Text | 400 mit passendem Code, **0 Abfragen** |
| A4 | `text/plain` an den Mengenweg; angekündigte Länge 16 KiB + 1 | 415 / 413, **0/0** |
| A5 | gestückelter 1-MB-Körper ohne Länge | 413, **weniger als 200 000 Bytes gelesen**, 0 Abfragen |
| A6 | DELETE mit angekündigtem 1-MB-Körper | 404, **0 Körper-Bytes** (Positivkontrolle: Abfragen > 0) |
| A7 | ungültiger Filter (8 Lesarten: leer, Groß/Klein, Leerzeichen, `0`, `null`, `%00`, doppelt, Unicode-Umkehr) und Suche > 64 Zeichen, drei Zugänge | 400 `lesen.filter-ungueltig`/`lesen.suche-ungueltig`, **0 Abfragen**; fehlender Filter = alle |
| A8 | ungültiger Bearer **mit** gültigem Cookie | 401, kein Rückfall |
| A9 | unbekannter Weg, falsche Methode | 404, 0 Abfragen |
| A10 | sieben abgewiesene Aufrufe | Bestand und Verlauf unverändert, **0 Meldungen** |
| A11 | Route ohne/leere/unbekannte Zugangsvorgabe | Start schlägt fehl |
| B1 | Wahrheitstafel Rolle × Zugang für „Verwaltung sehen“ | nur Admin ∧ Sitzung |
| B2 | Benutzer ohne oder mit unbekanntem Zugang bauen | wirft |
| B3 | Antwortformen: Admin/Sitzung, Admin/Schlüssel, Mitglied/Sitzung, Mitglied/Schlüssel | genau dort `anmeldename`, sonst **Feld fehlt** (Schlüsselmenge geprüft, kein `null`) |
| B4 | Suche nach Anmeldename, vier Zugänge | 0 Treffer, **byte-gleich** zu Suche ohne Treffer; Positivkontrolle: Suche nach Name trifft |
| B5 | Recht gesenkt / Mitgliedschaft entzogen zwischen zwei Aufrufen | 403 `recht.fehlt` / 404; Bestand unverändert |
| C1 | unbekannte Mappe gegen unsichtbare Mappe, drei Wege | **byte-gleiche** 404 |
| C2 | Leser mit eigener, fremder, unbekannter Kennung | immer 403 `recht.fehlt`, keine Meldung |
| C3 | fremde gegen unbekannte Kennung, DELETE und Menge | byte-gleiche 404; alles oder nichts |
| C4 | fremde Kennung + falscher Stand zugleich; nur falscher Stand | 404; 409 ohne Teilwirkung |
| C5 | Anlage-Sperre: eigene entfernte, fremd entfernte, nie benutzte, fremde lebende Kennung | 409 / 201 / 201 / 409; 409er **byte-gleich** |
| D1 | Haken: erster Aufruf hält die Sperre, zweiter wartet, sein Recht wird entzogen | zweiter bekommt 404, Bestand unverändert |
| E1 | Protokoll nach Anlage, Suche (Schlüssel und Sitzung), abgewiesenem und erfolgreichem Entfernen | **keiner** der Kanarienwerte; Feldnamen aus der Positivliste; Positivkontrolle |

### 9.3 Mutanten (Ergebnis der Probe, 2026-12-06, Node 20, `Referenz/mutanten.sh`)

Referenz: 24 Tests grün (dreimal nacheinander). Naiv (alle Schutzmechanismen aus): 19 von 24 rot — die fünf grünen (K0, A1, A2, A9, C3) sind die Wege, die in dieser Referenz **strukturell** nie falsch sind (Ausweis, Route, byte-gleiche Fremd/Unbekannt-Antwort); die naive Variante ist **derselbe Code mit allen Schaltern aus**, keine Neuschreibung.

| Schutz | Mutant | gefangen von |
|---|---|---|
| Stufe A vor jedem Lesen | `keinAbweisenVorLesen` (liest die Mappe, dann prüft die Form) | A3, A4, A5, A7 |
| Körper erst nach Typ/Länge | `koerperVorForm` | A4 |
| Wege ohne Körper lesen nie | `deleteLiestKoerper` | A6 |
| Recht = Rolle ∧ Zugang | `rechtNurRolle` | B1, B3 |
| Zugang ohne Vorgabewert | `zugangVorgabeSitzung` | B2 (Hinweis in Abschnitt 10) |
| Suche trifft nur Angezeigtes | `sucheMitAnmeldename` | B4 |
| Zwei Antworttypen | `nullFelder` | B3 |
| 404 byte-gleich (Sicht) | `existenzOrakel` (403 `mappe.nicht-sichtbar` für Unsichtbare) | B5, C1, D1 |
| 404 vor 409 | `konfliktVorKennung` | C4 |
| Recht vor Kennung | `kennungVorRecht` | C2 |
| Anlage-Sperre nur eigener Verlauf | `anlageSperreFremderVerlauf` | C5 |
| Prüfung unter der Sperre | `pruefungVorDerSperre` | D1 |
| Protokoll ohne Inhalt | `protokollMitText` (Text und Suchbegriff, keine Positivliste) | E1 |
| Route ohne Vorgabe verhindert den Start | `routeOhneVorgabeOffen` | A11 |
| Unbekannter Wert verweigert | `filterUnbekanntLiefertAlle` | A7 |
| Kopf ist einziger Ausweis | `ausweisRueckfallCookie` | A8 |
| Abweisung schreibt nichts | `abweisungSchreibt` | A10 (und C2) |
| `version` streng | `versionLax` (`parseInt`, Unlesbares = „ohne Stand“) | A3, A10 |

18 Mutanten, 18 gefangen; kein Mutant überlebt.

### 9.4 Abnahme-Proben wörtlich

- **Gegeben** ein Mitglied mit Schreibrecht und der Schlüssel des Admins; **wenn** sie je Schreibweg mit gültiger Kennung aufrufen (Schlüssel) bzw. mit Formfehler (Sitzung); **dann** 403 bzw. 400, der Bestand unverändert, **null** fachliche Abfragen, **null** gelesene Körper-Bytes; eine ungezählte Kontrolle (gültiger Aufruf) zählt genau einmal.
- **Gegeben** ein DELETE mit angekündigtem Körper von 1 000 000 Byte; **wenn** der Aufruf vollständig gesendet wird; **dann** 200/404 und **0** vom Handler gelesene Bytes; der Ein-Byte-Mutant macht den eingecheckten Test rot.
- **Gegeben** eine Mappe, die der Aufrufer nicht sieht, und eine, die es nicht gibt; **wenn** je Weg dieselbe Anfrage gestellt wird; **dann** Status und Körper **byte-gleich**.
- **Gegeben** der Schlüssel des Admins und ein Mitglied; **wenn** die Personenliste mit und ohne Suche nach einem Anmeldenamen gelesen wird; **dann** in keiner Antwort ein Feld `anmeldename` (außer Admin mit Sitzung), die Suche nach dem Anmeldenamen ist byte-gleich zu einer Suche ohne Treffer.
- **Gegeben** Text, Anmeldename, Schlüssel und Suchbegriff als Kanarienwerte; **wenn** alle Wege (auch abgewiesene) durchlaufen; **dann** kein Wert im Protokoll, jedes Feld in der Positivliste.

## 10. Fallstricke

| Fallstrick | Gegenmittel |
|---|---|
| **Status geprüft, nicht gezählt**: Tests bleiben grün, obwohl erst gelesen wird. | Zähler für Abfragen und Körper-Bytes; **Positivkontrolle**; Ein-Byte-Mutant. |
| **Der Zähler misst nicht**: Plan-Cache, `OPTION (RECOMPILE)`, parallele Testläufe in derselben Instanz verfälschen ihn. | Auf die eigene Test-Datenbank filtern; Positivkontrolle +1; bei Zählerfehlern wiederholen statt abschalten. |
| **Zugang vergessen, Test baut den Benutzer von Hand**: der Mutant „Vorgabewert“ ist nur im Aufbau fassbar, die Ende-zu-Ende-Tests laufen immer über die echte Auflösung und sehen ihn nicht. | Kein Vorgabewert **und** Unit-Test auf `baueBenutzer`; Ende-zu-Ende-Proben mit echten Schlüsseln. |
| **404 überall als Dogma**: Antworten, die die Information ohnehin nicht verbergen, werden verschleiert. | Je Antwort fragen: Darf der Aufrufer das auch anders lesen? Erst wenn nein: byte-gleich (Abschnitt 4.5). |
| **Byte-gleich nur im Körper**: Statuszeile, `content-length`, Kopfzeilen, Zeit unterscheiden sich. | Vergleich auf Status und Rohkörper (Länge ergibt sich); Zeitorakel nur als Hinweis, nicht unter Last werten. |
| **Prüfung vor der Sperre**: wer wartet, prüft mit altem Wissen. | Sperre nehmen, dann Sicht und Recht lesen. |
| **Gestückelter Körper ohne Länge**: die Grenze greift erst nach dem Lesen. | Beim Überschreiten **aufhören zu lesen**; Antwort mit `Connection: close`. |
| **Chunk-Größe, Tiefe, Duplikate im JSON** erzeugen 500 statt 400. | Fehler beim Lesen/Parsen auf 400/413/408 abbilden; die Probe enthält die ungewöhnlichen Formen. |
| **Pfad-Kodierung** (`%2e%2e`, doppelt kodiert, `//`, Großschreibung): ein zweites Dekodieren verschiebt den Weg. | Einmal dekodieren, Form streng, dann nicht mehr anfassen; rohe Verbindungsprobe in der Sicherheitsprüfung. |
| **Doppelte Schlüssel** in Adresse oder JSON („der erste gewinnt“). | Doppelt = 400. |
| **`null`-Felder entstehen durch Serialisierer-Vorgaben.** | Zwei Typen; Test auf die **Schlüsselmenge** der Antwort. |
| **Neuer Weg, alte Gewohnheit**: der Weg bekommt das Recht der Nachbarn nicht. | Abtastung der Routentabelle (jede Route trägt Zugang und Körper), Wahrheitstafel je Recht. |
| **Fixture-Falle**: Anmeldename steckt im Anzeigenamen, die Suchprobe beweist nichts. | Eigene Namen, die in keinem Anzeigenamen vorkommen. |
| **Protokoll „nur kurz zum Debuggen“**. | Positivliste, die wirft; Test mit Kanarienwerten. |

## 11. Abgrenzung zu verwandten Mustern

- **Authentifizierung** (Passwort, Mehrfaktor, Sitzungsverwaltung) liefert den Ausweis; dieses Muster ordnet, **was danach in welcher Reihenfolge** geprüft wird.
- **Autorisierung (RBAC/ABAC/ReBAC)** entscheidet, **ob**; dieses Muster legt fest, **wann in der Reihe** und **mit welchem Zugangsweg als Eingabe**.
- **Optimistische Sperre / bedingtes UPDATE** (`If-Match`, Versionsvergleich) betrifft den **Stand** (409) — hier nur als letzte Stufe, nach den Kennungen.
- **Idempotenz-Schlüssel / Wiederholung** (Anlage mit Client-Kennung) gehört in die Daten-Stufe; die Anlage-Sperre ist hier die Folge der Kennungsregel (nur eigener Verlauf).
- **Ratenbegrenzung** ist ein weiteres Tor **vor** Stufe A; sie ersetzt sie nicht.
- **Eingabevalidierung** allgemein: Stufe A „Form“ ist ihr Teil, aber **vor** dem Lesen und **ohne** Existenzaussage.

## 12. Quellen

Abgerufen am 2026-12-06.

1. Saltzer, Schroeder: The Protection of Information in Computer Systems (1975), Entwurfsprinzipien „Fail-safe defaults“, „Complete mediation“, „Least privilege“ — https://www.cs.virginia.edu/~evans/cs551/saltzer/
2. OWASP Cheat Sheet Series: Authorization Cheat Sheet („Deny by Default“, „Validate the Permissions on Every Request“, „Exit Safely when Authorization Checks Fail“) — https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
3. OWASP Top 10:2021, A01 Broken Access Control, „How to Prevent“ („Except for public resources, deny by default.“, Zugriffssteuerung einmal bauen und wiederverwenden) — https://top10.owasp.org/2021/A01_2021-Broken_Access_Control
4. OWASP API Security Top 10:2023, API5 Broken Function Level Authorization, „How To Prevent“ („The enforcement mechanism(s) should deny all access by default“) — https://api-security.owasp.org/editions/2023/en/0xa5-broken-function-level-authorization
5. OWASP Cheat Sheet Series: Logging Cheat Sheet (Daten, die nicht ins Protokoll gehören: Sitzungskennungen, Zugangstoken, Passwörter, personenbezogene Daten; strukturiertes Format, Eingabe begrenzen) — https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
6. OWASP Cheat Sheet Series: Authentication Cheat Sheet, „Authentication and Error Messages“ (generische Antworten; unterschiedliche Statuscodes und Laufzeiten verraten gültige Konten) — https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
7. MITRE: CWE-204 Observable Response Discrepancy — https://cwe.mitre.org/data/definitions/204.html; CWE-636 Not Failing Securely („Failing Open“) — https://cwe.mitre.org/data/definitions/636.html; CWE-1188 Initialization of a Resource with an Insecure Default — https://cwe.mitre.org/data/definitions/1188.html
8. IETF RFC 9110 HTTP Semantics, Abschnitt 15.5.4 „403 Forbidden“ und 15.5.5 „404 Not Found“ („An origin server that wishes to ‚hide‘ the current existence of a forbidden target resource MAY instead respond with a status code of 404 (Not Found).“) — https://www.rfc-editor.org/rfc/rfc9110.html
9. Alexis King: Parse, don’t validate (2019) — https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/
10. OWASP Cheat Sheet Series: Error Handling Cheat Sheet (generische Antwort an den Aufrufer, Einzelheiten nur im Protokoll, zentraler Fehlerbehandler) — https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html
11. Martin Fowler: Special Case (Patterns of Enterprise Application Architecture) — https://martinfowler.com/eaaCatalog/specialCase.html (verwandt: ein eigener Typ je Fall statt `null`)

Hinweis: N. Hardy, „The Confused Deputy“ (1988) wurde zitiert, aber in diesem Lauf nicht abgerufen (der Abruf scheiterte); der Bezug ist ein Literaturhinweis, kein geprüftes Zitat.

## 13. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Review- und Nacharbeitsrunden einer Browser-Anwendung (kanbanE): Entfernen und Wiederherstellen von Teilaufgaben (Karte #211: Fehlerreihenfolge 404 vor 409, Anlage-Sperre nur im eigenen Verlauf, Zähler für Abfragen und Körper-Bytes, Protokoll nie Text), die Angriffsmatrix und der Bau der Seite „Benutzer“ (Karten #238/#243: Recht an Rolle ∧ Zugang, Vorgabewert `Zugang = Sitzung`, Suche als Orakel, ungültiger Filter und Altlink), Person stilllegen (#134: 404-Wortlaut, Recht und Kürzelform, byte-gleiche 403), Eindeutigkeit von Namen (#222: Protokoll ohne Füllzeichen), Kommentare (#105: Protokoll nur Kennungen), Strom (#232: Weckrufe tragen Kennungen, Inhalt über die rechtegeprüfte Lese-Schnittstelle). Die Abnahme-Proben wörtlich stammen aus den Code- und Sicherheitsprüfungen dieser Karten; die Beispiele sind bereinigt.

Geprobt: JavaScript/Node 20 (`node --test`, 24 Tests, 18 Mutanten, 1 naive Variante, HTTP-Dienst auf freiem Port 20000–29999). **Nicht geprobt:** C# und SQL (zeigen die Form; die Praxisproben laufen in der .NET-Testbibliothek der Anwendung gegen SQL Server), echte Fremdsysteme (Reverse-Proxy, TLS), Zeitorakel (Laufzeitunterschiede), Ratenbegrenzung, Mandantentrennung in der Datenbank.
