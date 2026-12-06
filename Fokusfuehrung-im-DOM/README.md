# Fokusführung im neu gezeichneten DOM (Focus continuity)

Englischer Alias: **Focus continuity** — „focus never lands on BODY“, „focus management on re-render“.

Eine Browser-Oberfläche **zeichnet neu**, sperrt sich beim Senden, blendet Zeilen aus, wechselt die Ansicht oder öffnet eine Liste. Bei jedem dieser Schritte kann das Element verschwinden, das den **Tastaturfokus** hält, oder der Fokus landet an einer Stelle, die niemand sieht oder die nicht angesagt wird. Dieses Muster legt fest, **wer den Fokus hält, solange sich das DOM ändert**: eine stabile Kennung statt eines Elements, eine Sperre, die fokussierbar bleibt, ein Fokusziel, das sichtbar ankommt, eine Taste, die nur einmal wirkt, und Ansagen, die von Anfang an im Dokument stehen.

Kurz: **Der Fokus wird nie dem Browser überlassen.** Wo er hingehört, entscheidet der Code — vor dem Zeichnen beschreiben, nach dem Zeichnen wiederherstellen, sichtbar machen, nie auf `BODY` fallen lassen.

Verwandt: [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) (dort: wann **nicht** gezeichnet werden darf — Gestenschutz; hier: wohin der Fokus geht, **wenn** gezeichnet wird) und [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) (jedes Nachlesen zeichnet neu und braucht deshalb diese Fokusführung).

## Inhalt

1. Problemstellung
2. Erkennungszeichen
3. Kontext
4. Lösung (Aufbau, Datenfluss)
5. Varianten
6. Beispiele (JavaScript geprobt in Chromium, C#, SQL)
7. Anti-Beispiele aus der Praxis
8. Tests und Abnahme-Proben mit Mutanten
9. Fallstricke
10. Abgrenzung zu verwandten Mustern
11. Quellen
12. Herkunft

## 1. Problemstellung

Der Browser kennt genau **ein** fokussiertes Element. Wird es entfernt, versteckt oder unbedienbar, verliert die Tastatur ihren Ort: Die Aufmerksamkeit fällt auf das Dokument (`document.activeElement === document.body`), der nächste Tab beginnt am Seitenanfang, ein Screenreader liest nichts Brauchbares vor. Die WAI-ARIA Authoring Practices sagen es so: Ohne Behandlung „browsers move focus to the body element, effectively causing a loss of focus within the user interface“ (Quelle 1). Das geschieht in einer Oberfläche nicht an einer Stelle, sondern an **fünf**:

| Form | Was geschieht | Sichtbares Fehlerbild |
|---|---|---|
| **Sperre nimmt den Fokus** | Beim Senden setzt die Maske den Auslöser auf `disabled` (oder blendet die Meldung aus, in der der fokussierte „Erneut versuchen“ steht). | Ein weiterer Tab bei laufender Anfrage führt auf `BODY`; Umschalt+Tab ebenso; nach „Erneut versuchen“ ist der Fokus weg. |
| **Neuzeichnen ersetzt das Element** | Ein Fremdstand, eine Antwort oder das Abhaken baut die Liste per `innerHTML` neu. Das fokussierte Element ist ein **anderes** Objekt mit gleichem Aussehen. | Der Fokus liegt auf `BODY`, obwohl die Zeile noch da ist; oder die Zeile ist weg und niemand sagt, wohin der Fokus gehört. |
| **Fokusziel unsichtbar** | Der Fokus wird richtig gesetzt, aber `focus({ preventScroll: true })` scrollt nicht; das Ziel liegt unter der haftenden Leiste oder außerhalb des Bildes. | Der Fokusring ist nicht zu sehen; wer mit Tastatur arbeitet, weiß nicht, wo er ist. Ein Fokus, der bei **jedem** Neuzeichnen springt, ist der gegenteilige Fehler. |
| **Gehaltene Taste wirkt weiter** | Enter wählt einen Treffer und schließt die Liste. Wird die Taste gehalten, erreichen die Wiederholungen **die nächste Aktion** (Absenden), Esc schließt dann auch den Dialog. | Ein Dialog wird angelegt oder geschlossen, ohne dass die Person ein zweites Mal gedrückt hat. |
| **Ansagen kommen nicht an** | Die Statusregion entsteht erst mit der Meldung oder ist mit `display:none` aus dem Zugänglichkeitsbaum genommen, bis Text darin steht; Spaltenköpfe sind auf dem Telefon per `display:none` weg. | Sende- und Erfolgsmeldungen werden nicht vorgelesen; „mit/ohne“ steht ohne Bezug zur Spalte. |

Gemeinsame Wurzel: Der Fokus (und die Ansage) hängt an einem **Zufallsobjekt des Browsers** — an dem Element, das gerade da ist —, statt an einer **Beschreibung des Ziels**, die jedes Neuzeichnen übersteht. Und wo der Fokus hinfällt, wenn nichts beschrieben ist, bestimmt der Browser: `BODY`.

## 2. Erkennungszeichen

Das Muster greift, wenn beim Entwurf einer Teilaufgabe eines der folgenden Merkmale zutrifft:

- Ein **Sende-, Speichern- oder Bestätigen-Knopf** wird während der Anfrage „gesperrt“, „ausgegraut“, „deaktiviert“; die Anforderung nennt „genau eine Anfrage“, „Doppelklick verhindern“, „Erneut versuchen“.
- Der Code setzt `disabled` (`button.disabled = true`, `setAttribute("disabled", …)`) auf **ein Element, das den Fokus haben kann**.
- Ein Bereich wird **neu gezeichnet** (`innerHTML = …`, Rendern aus dem Zustand, Austausch einer Liste, Ansichtswechsel), während die Person ein Element darin bedient.
- Zeilen **verschwinden** durch eine Handlung der Person selbst (Abhaken mit Filter „Erledigte ausblenden“, Löschen, Verschieben, Stilllegen) oder durch einen Fremdstand (Strom, Abruf).
- Eine Anforderung sagt **„der Fokus bleibt“**, „der Fokus folgt“, „nach … liegt der Fokus auf …“, „nie auf `BODY`“, „der Fokusring ist sichtbar“, „Tastaturbedienung“.
- Die Oberfläche hat eine **haftende Leiste, Kopfzeile oder Reiterleiste** (`position: sticky/fixed`) über einem scrollenden Bereich.
- Eine **Auswahlliste, Combobox, Autovervollständigung** schließt sich mit Enter oder Esc, **in einem Dialog oder Formular**, das auf dieselben Tasten reagiert.
- Eine **Statusmeldung, Trefferzahl, Lade- oder Erfolgsanzeige** muss angesagt werden („Screenreader“, „4.1.3“, „Statusnachricht“); Spalten oder Beschriftungen werden **für schmale Schirme ausgeblendet**.
- Im Review fällt auf: `.disabled = true` am Auslöser; ein Neuzeichnen ohne `document.activeElement` davor; `focus({ preventScroll: true })` ohne Gegenstück; ein Tastenhandler für `Enter`/`Escape` ohne Blick auf `event.repeat`; ein `<div role="status">`, das erst beim Melden erzeugt wird; `display:none` an einer Region oder Tabellenkopfzeile; ein Test, der den Fokus **nur nach Klick** misst, **nie nach Tab**.

## 3. Kontext

Typisch: eine Browser-Oberfläche aus Formularen, Dialogen und Listen, die vom Server oder vom lokalen Zustand neu gezeichnet werden; mit Tastatur- **und** Touch-Bedienung (auch Touch-Geräte lösen Fokus aus). Eine Zugänglichkeitsanforderung (WCAG 2.2: 2.4.3 Fokusreihenfolge, 2.4.7 Fokus sichtbar, 2.4.11 Fokus nicht verdeckt, 4.1.3 Statusmeldungen) verlangt, dass ein Fokus **nie verloren geht** und **sichtbar** ist.

Voraussetzungen:

- Jedes fokussierbare Element hat eine **stabile Kennung** (Primärschlüssel der Zeile, Name des Knopfes), die ein Neuzeichnen übersteht. Nie Position, nie Zeilennummer.
- Das Neuzeichnen läuft über **eine** Funktion, in die der Fokusschutz eingehängt werden kann. (Zehn Stellen mit eigenem `innerHTML` bedeuten zehn Stellen, die den Fokus verlieren.)
- Es gibt **eine** Stelle, die Schreibungen sperrt (Sendesperre), nicht je Maske eine eigene.

Nicht gemeint: das **Zeichnen selbst** während einer Zeigergeste (dort greift der Gestenschutz der [Schreibreihe](../Schreibreihe-mit-Absicht/README.md)); Fokusfallen modaler Dialoge (das ist ein Teil, kein Gegenstand: Abschnitt 4.2); echte Sprachausgabe (bleibt Handarbeit).

## 4. Lösung

### 4.1 Bausteine

| Baustein | Aufgabe | Schlüssel |
|---|---|---|
| **Fokusanker** | Jedes fokussierbare Element trägt eine stabile Kennung (`data-fokus`), jede Zeile ihre (`data-zeile`). Die **Beschreibung** des Fokus (`{ kennung, zeile, reihenfolge }`) wird **vor** dem Zeichnen aus `document.activeElement` gebildet — kein Verweis auf ein Element. | `merkeFokus` |
| **Wiederherstellung mit Fallbackkette** | Nach dem Zeichnen: Element mit gleicher Kennung; fehlt es, die **nächste überlebende Zeile dahinter**, sonst **davor**, zuletzt der **Behälter** (`tabindex="-1"`). Nie `BODY`. | `findeZiel`, `zeichneMitFokus` |
| **Sendesperre ohne `disabled`** | Auslöser und Formular bleiben fokussierbar: `aria-disabled="true"` an Knöpfen, `readOnly` an Textfeldern, `aria-busy` am Formular; ein **Capture-Wächter** fängt Klick, Zeigerdruck, Tasten (auch Tab), `change` und `submit` ab. Entsperren stellt den Vorzustand her. | `sperreBeimSenden` |
| **Sichtbar machen, nur so weit wie nötig** | `focus({ preventScroll: true })`, danach `scrollIntoView({ block: "nearest", inline: "nearest" })`. Das CSS hält den Platz frei: `scroll-padding-top` am scrollenden Bereich (Höhe der haftenden Leiste), `scroll-margin` am Ziel (Platz für den Fokusring). Ist das Ziel schon im Bild, passiert nichts. | `sichtbarMachen` |
| **Verbrauchte Taste** | Eine Taste, die eine Liste bedient hat (Enter wählt, Esc schließt), wird bis zu ihrem **eigenen Neudruck** gemerkt; ihre Wiederholungen (`event.repeat`) werden verschluckt. Eine andere Taste (Shift, Strg) ändert die Merkung nicht. | `baueTastenverbrauch` |
| **Ansage von Anfang an** | Die Region (`role="status"`) steht **leer im ersten Markup**; die Anwendung ändert nur ihren Text. Nie: Region mit Meldung erzeugen, nie: `display:none` bis Text da ist (dann „1 px geklippt“). Dasselbe für Tabellenköpfe: **optisch** ausblenden, nicht aus dem Baum nehmen. | `ansage` |
| **Fokus beim Ansichtswechsel** | Wer die Ansicht wechselt, wohin der Fokus gehört, steht im Markup (`tabindex="-1"` an der Überschrift, `data-ansichtsfokus`); `zeigeAnsicht` setzt ihn. | `zeigeAnsicht` |

### 4.2 Datenfluss

```text
Auslöser (Klick/Enter/Tippen)
   |
   v
sperreBeimSenden(maske, an)           aria-disabled + readOnly + Wächter; Fokus bleibt am Auslöser (Tab/Umschalt+Tab/Klick wirkungslos)
ansage("Wird gesendet …")             Text in die schon vorhandene Region
   |
   v   ... Anfrage unterwegs ...
Antwort
   |-- 200 --> sperre(aus); ansage("Gesendet."); zeigeAnsicht(Ziel)   -> Fokus auf Überschrift der Zielansicht
   |-- 5xx/Netz --> sperre(aus); Fehlerblock zeigen; Fokus auf „Erneut versuchen“
   |                (Wiederholen: Meldung BLEIBT sichtbar, bis die neue Antwort sie ersetzt)

Neuzeichnen (Fremdstand, Abhaken, Ausblenden)
   |
   v
ziel = merkeFokus(bereich)            { kennung, zeile, reihenfolge }  — vor dem Zeichnen
zeichne()                             innerHTML o. ä.
element = findeZiel(bereich, ziel)    gleiche Kennung | nächste Zeile | vorige | Behälter
element.focus({ preventScroll: true })
sichtbarMachen(element)               block:"nearest"; scroll-padding/-margin im CSS

Taste in Liste/Dialog
   |-- Enter wählt / Esc schließt --> verbrauche(Taste)
   |-- event.repeat der verbrauchten Taste --> preventDefault (kein Absenden, kein Schließen)
   |-- neuer Druck derselben Taste --> Merkung endet
```

### 4.3 Aufbau nach IOSP

- **Integration**: `zeichneMitFokus(bereich, zeichne)` (Merken → Zeichnen → Wiederherstellen → Sichtbarmachen); `sperreBeimSenden`; `zeigeAnsicht`.
- **Operationen** (klein, einzeln prüfbar): `merkeFokus`, `findeZiel` (die Fallbackkette ist reine Logik über Kennungen), `sichtbarMachen`, `Tastenverbrauch.pruefe`.
- **Daten**: die Fokusbeschreibung `{ kennung, zeile, reihenfolge }`, die verbrauchte Taste, die Sperre je Formular (`WeakMap`).
- **Ressourcen/Adapter**: DOM (`document.activeElement`, `focus`, `scrollIntoView`), Browser-Ereignisse. Die Operationen kennen keine Anwendung; die Anwendung kennt nur die Integration.

### 4.4 Warum `aria-disabled` statt `disabled`

Das native `disabled` nimmt den Knopf **aus der Tabfolge**, und ein Element, das den Fokus hält und disabled wird, verliert ihn (in Chromium bleibt `activeElement` zunächst stehen, der nächste Tab oder Umschalt+Tab zeigt die Lücke, Abschnitt 8.3). Die APG formuliert zwei Regeln: Ist das gesperrte Element von den Nachbarn **ableitbar**, ist `disabled` richtig; muss es **auffindbar** bleiben, nimmt man `aria-disabled="true"` (Quelle 1). Ein **Senden-Knopf, der gerade sendet**, ist beides: Er soll als „nicht verfügbar“ ansagbar bleiben, und die Person soll nicht auf einmal woanders stehen. `aria-disabled` bedeutet laut WAI-ARIA nur „perceivable but disabled, so it is not editable or otherwise operable“ (Quelle 2) — **es verhindert nichts**, deshalb gehört der Wächter dazu (Abschnitt 9, Fallstrick „aria-disabled ohne Wächter“). Das GOV.UK Design System rät aus Kontrastgründen sogar generell von deaktivierten Knöpfen ab und bietet den Schutz „zweiten Klick ignorieren“ (Quelle 9).

### 4.5 Fokusfalle nur beim Senden

Im modalen Dialog bleibt der Fokus per Fokusfalle (Tab am Rand springt zum anderen Rand) im Dialog. Das reicht beim Senden **nicht**: Der Fokus springt an den Dialogrand, statt am Auslöser zu bleiben. Während des Sendens schluckt der Wächter **Tab ganz** (Fokus bleibt exakt am Auslöser). Ausnahmen — ein nichtmodales Popover, das die Person mit Tab verlassen darf — werden **ausdrücklich per Parameter** zugelassen (`tabVerlaesstErlaubt`), nie stillschweigend. `Escape` bleibt frei, jede Maske entscheidet selbst.

## 5. Varianten

| Variante | Wann | Preis |
|---|---|---|
| **A. Fokusanker + Wiederherstellung nach dem Zeichnen** (Referenz) | Zeichnen per `innerHTML`, Rendern aus dem Zustand. | Jede Stelle, die zeichnet, geht durch `zeichneMitFokus`; Kennungen müssen stabil sein. |
| **B. Nur ändern, nicht ersetzen** (Diffing, `morphdom`, Framework-Schlüssel `key=`) | Bibliothek mit stabilen Elementen. | Der Fokus bleibt von selbst — **solange die Kennung gleich bleibt**; Löschen der fokussierten Zeile braucht trotzdem die Fallbackkette (Abschnitt 4.1). |
| **C. `aria-disabled` + Wächter** (Referenz) | Knopf muss bei Sperre fokussierbar und ansagbar bleiben. | Der Wächter ist Pflichtbestandteil; Stil der gesperrten Knöpfe über `[aria-disabled=true]`. |
| **D. Natives `disabled` mit Fokusumzug** (Fokus vorher auf Container/Statusregion setzen) | Auslöser verschwindet für den Rest der Aktion ohnehin. | Der Fokus wandert weg vom Auslöser; „Erneut versuchen“ braucht ein neues Ziel; im Test Tab- und Umschalt+Tab-Pfade eigens prüfen. |
| **E. Modaler Zustand statt Sperre** (`inert` am Rest, Ladeoverlay) | Ganze Seite ist beim Senden tot. | `inert` setzt Fokus ebenfalls zurück; der Auslöser darf nicht inert werden. Nicht geprobt. |
| **F. Roving tabindex / `aria-activedescendant`** | Zusammengesetzte Widgets (Listbox, Baum, Tabelle). | Eigenes Muster (APG, Quelle 1); die Fokusführung hier gilt zusätzlich, wenn das Widget neu gezeichnet wird. |
| **G. `scrollIntoView({ block: "center" })`** | Fokus soll in die Mitte. | Springt auch dann, wenn das Ziel schon sichtbar ist; für Tastaturbedienung unruhig. Nicht empfohlen (Mutant `scrollImmer` zeigt die Familie). |

## 6. Beispiele

JavaScript ist in echtem Chromium **geprobt** ([`Referenz/`](Referenz/): Bausteine `fokusfuehrung.js`, Probeseite, 14 Tests, 15 Mutanten). C# zeigt die Browserprobe in einer .NET-Testbibliothek, SQL die Server-Seite, die die Beschriftung liefert; beides ist **nicht in diesem Verzeichnis ausgeführt**.

### 6.1 JavaScript (geprobt)

Fokus beschreiben und wiederfinden — gekürzt aus [`Referenz/fokusfuehrung.js`](Referenz/fokusfuehrung.js):

```js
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
  if (direkt !== null) return direkt;
  // Zeile ist weg: die nächste überlebende dahinter, sonst davor; zuletzt der Behälter selbst.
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
  const ziel = merkeFokus(wurzel);
  zeichne();
  if (ziel === null) return;
  const element = findeZiel(wurzel, ziel);
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
}
```

CSS, das das Sichtbarmachen trägt (die Höhe der Leiste im scrollenden Bereich, Platz für den Ring am Ziel):

```css
.rolle    { overflow: auto; scroll-padding-top: var(--leiste); }  /* Leiste bleibt frei */
.leiste   { position: sticky; top: 0; height: var(--leiste); }
.kaestchen{ scroll-margin: 4px; }                                  /* Fokusring passt ins Bild */
```

Sendesperre (gekürzt): `aria-disabled` statt `disabled`, Wächter in der Capture-Phase.

```js
function sperreBeimSenden(form, gesperrt, tabVerlaesstErlaubt = false) {
  form.setAttribute("aria-busy", String(gesperrt));
  if (!gesperrt) { /* Wächter abbrechen, Freigaben ausführen */ return; }
  for (const knopf of form.querySelectorAll("button")) knopf.setAttribute("aria-disabled", "true");
  for (const feld of form.querySelectorAll("input[type=text],textarea")) feld.readOnly = true;
  for (const typ of ["pointerdown", "click", "keydown", "change", "submit"]) {
    form.addEventListener(typ, ereignis => {
      const istEscape = ereignis.type === "keydown" && ereignis.key === "Escape";
      const istTab = ereignis.type === "keydown" && ereignis.key === "Tab";
      if (istEscape || (istTab && tabVerlaesstErlaubt)) return;   // Tab wird sonst verschluckt: der Fokus bleibt am Auslöser
      ereignis.preventDefault();
      ereignis.stopImmediatePropagation();
    }, { capture: true, signal: wachen.signal });
  }
}
```

Verbrauchte Taste:

```js
function baueTastenverbrauch() {
  let verbraucht = null;
  return {
    verbrauche(taste) { verbraucht = taste; },
    pruefe(ereignis) {                       // true = Wiederholung der verbrauchten Taste
      if (!ereignis.repeat && ereignis.key === verbraucht) verbraucht = null;   // Neudruck beendet die Merkung
      return ereignis.repeat && ereignis.key === verbraucht;                    // Shift/Strg dazwischen ändern nichts
    }
  };
}
// Dialog: dlg.addEventListener("keydown", e => { if (verbrauch.pruefe(e)) e.preventDefault(); }, true);
```

Region von Anfang an, Köpfe nur optisch weg:

```html
<p id="status" role="status" class="nur-screen"></p>    <!-- steht leer im ersten Markup; nur textContent ändert sich -->
```
```css
.nur-screen, table.uebersicht thead /* @media schmal */ { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
```

### 6.2 C# (nicht in diesem Verzeichnis ausgeführt)

Die Probe selbst läuft in .NET mit Playwright; der Halter hält die Antwort, die Abtastung drückt **Tab** und **Umschalt+Tab** und misst den Fokus nach 100 und 1200 ms. Die Form (aus der Praxis, bereinigt; `HalteAntwortAsync` und `ClickOrPressAsync` sind angenommene Hilfen der Testsprache):

```csharp
[TestCase("Klick")]
[TestCase("Enter")]
public async Task Wenn_nach_einem_Fehler_erneut_versucht_wird_dann_bleibt_der_Fokus_am_Knopf_und_es_geht_nur_eine_weitere_Anfrage_hinaus(string ausloeser)
{
    await using var halter = await seite.HalteAntwortAsync("/api/aufgaben", status: 500);
    await seite.Locator("#senden").PressAsync("Enter");
    await halter.GibFreiAsync();                                   // 500 → „Erneut versuchen“ ist das Fehlerziel

    await seite.Locator("#erneut").ClickOrPressAsync(ausloeser);
    await seite.Locator("#erneut").PressAsync("Tab");              // Tab während der zweiten Anfrage
    Assert.That(await seite.EvaluateAsync<string>("document.activeElement.id"), Is.EqualTo("erneut"));
    Assert.That(halter.Anfragen, Has.Count.EqualTo(2));            // genau eine Wiederholung
    Assert.That(await seite.GetByRole(AriaRole.Button, new() { Name = "Erneut versuchen", Disabled = true }).CountAsync(), Is.EqualTo(1));
}
```

Und die Statusregion mit `GetByRole(AriaRole.Status)`, die **verborgene Elemente überspringt** — genau deshalb deckt sie `display:none` auf:

```csharp
Assert.That(await seite.GetByRole(AriaRole.Status).CountAsync(), Is.EqualTo(1));   // vor dem Text vorhanden
```

### 6.3 SQL

Fokus und Ansage haben keine SQL-Seite — außer einer: **Was die Oberfläche in den zugänglichen Namen schreibt, muss der Server liefern.** Eine Auswahlliste nannte drei gleichnamige Personen alle „Mensch“, weil das Merkmal „hat ein Benutzerkonto“ im Suchvertrag fehlte; das Auge sah es auf einer anderen Seite, der Screenreader-Baum nie. Die Antwort trägt es (ein `LEFT JOIN`, ein berechnetes Bit, höchstens eine Zeile je Person):

```sql
SELECT TOP (@Hoechstens)
       p.Kuerzel, p.Name, p.Art,
       CAST(CASE
                WHEN b.Id IS NULL
                THEN 0
                ELSE 1
            END AS BIT) AS MitBenutzer
  FROM dbo.Person p
  LEFT JOIN dbo.Benutzer b ON b.PersonId = p.Id
 WHERE p.StillgelegtAm IS NULL
 ORDER BY p.Name, p.Kuerzel;
```

Der Test dazu steht in Abschnitt 8.2 (Zugänglichkeitsbaum): drei gleichnamige Zeilen, drei verschiedene Optionsnamen.

## 7. Anti-Beispiele aus der Praxis

Jedes Beispiel ist ein Befund aus einer Review- oder Nacharbeitsrunde derselben Anwendung. „Heute rot“ nennt die Abnahme-Probe, mit der er gefunden wurde.

| # | Anti-Beispiel | Warum falsch | Gegenmittel im Muster |
|---|---|---|---|
| 7.1 | **Tab verlässt den Auslöser beim Senden.** In „Neue Aufgabe“ und „Klasse ändern“ liegt der Fokus nach Enter am Sendeknopf; ein weiterer Tab verschiebt ihn bei laufender Anfrage auf `BODY` (360 und 1120 px). 47 Browser-Tests waren grün. | Die Abtastung drückte nach dem Senden nie Tab. In Dialogen ohne Fokusfalle verlässt Tab die Maske, mit Falle springt er an den Dialogrand (UX-Review #223). | Sendesperre mit Tab-Wächter (4.5); Abtastung **über alle Sendewege**, Tab und Umschalt+Tab (S1). |
| 7.2 | **„Erneut versuchen“ blendet sich selbst aus.** Beim erneuten Senden löschte `leereAusgang()` die Meldung mit dem fokussierten Knopf. | Der Fokus lag auf einem Element, das für die Dauer der zweiten Anfrage nicht mehr im Bild/Baum war → `BODY`. | Meldung bleibt beim Wiederholen sichtbar und weicht erst der Antwort (S3). |
| 7.3 | **Erfolg nach 200: Fokus auf `BODY`.** Auf vier von zehn Sendewegen lag der Fokus nach dem Ansichtswechsel (Touch, 375/768 px, Antwort 1,5 s verzögert) auf `BODY`; mit Maus bei 1280 px hatten dieselben Fälle ein Ziel. | Nur der Fehlerpfad war gemessen; der Erfolgspfad verlässt die Ansicht, in der der Fokus lag (UX-Review #224). | Ansichtsfokus im Markup (`data-ansichtsfokus`), Abtastung auch nach 2xx (S4). |
| 7.4 | **Ziel unter der haftenden Leiste.** Nach dem Abhaken bekam das richtige Kästchen den Fokus, lag aber bei 360 × 640 px bei y = 6…54 px **hinter der Reiterleiste** (andere Richtung: bei y = 795…843 px unter dem Bild, auch nach der Serverantwort). | `focus({ preventScroll: true })` ohne Gegenstück; die Leiste verdeckt den Ring (WCAG 2.4.11; UX-Review #236). | `scrollIntoView({ block: "nearest" })` + `scroll-padding-top` am Bereich + `scroll-margin` am Ziel (V1, V2); „kein Sprung bei sichtbarem Ziel“ (V3). |
| 7.5 | **Fokus folgt der Karte, aber unsichtbar.** Nach einem fremden Zug folgte der Tastaturfokus der richtigen Karte in eine andere Spalte; bei 375 px begann der Link erst bei x = 568, in einer gescrollten Spalte lag er vollständig oberhalb des Ausschnitts. | Der Fokus wanderte mit `preventScroll` (richtig: nicht springen) ohne zu prüfen, ob das Ziel im Bild ist (UX-Review #232). | `sichtbarMachen` mit `block: "nearest"` (wirkungslos bei sichtbarem Ziel); Fokus, der nicht in der gezeichneten Bahn lag, wird nicht angefasst (`merkeFokus` liefert `null`); V1–V3. |
| 7.6 | **Gehaltenes Enter legt an, gehaltenes Esc schließt den Dialog.** Enter wählt einen Treffer, die Wiederholungen erreichten das Absenden; Esc schloss erst die Liste, dann den Dialog. Die Tests drückten Enter und Esc nur **einmal** (`PressAsync`). | `repeat`-Ereignisse wirken auf die nächste Aktion; als „Zwischentaste“ (Shift) war außerdem die Merkung verloren gegangen (Code-Review #194, B1). | Verbrauchte Taste bis zum eigenen Neudruck (T1–T3). |
| 7.7 | **Statusregion fehlt im Baum.** Dialog- und Listenregion hatten vor dem Textwechsel `display:none`; Chromium zeigte vorher keine Statusregion, erst mit Text (UX-Review #134, UX1). Gleiches bei der Trefferzahl und dem Ladehinweis (`aria-busy` blieb gesetzt, UX-Review #238). | Eine Region, die erst mit der Meldung entsteht oder verborgen war, wird nicht zuverlässig angesagt (Quelle 3, Quelle 6). | Region von Anfang an, „1 px geklippt“ statt `display:none` (B1). |
| 7.8 | **Spaltenköpfe weg auf dem Telefon.** Bei 320–375 px hatte der Barrierefreiheitsbaum keine Spaltenköpfe (bei 1120 px fünf); „mit“, „ohne“, „gelöscht“ standen ohne Bezug (UX-Review #238). | Köpfe wurden für das kleine Layout ausgeblendet statt nur optisch versteckt. | Köpfe bleiben im Baum, nur optisch ausgeblendet (B2). |
| 7.9 | **Test misst nur den Fehlerpfad, nur nach Klick, nur eine Taste.** In jeder der Runden war der Befund eine Fokusmessung, die der Test nie gemacht hatte (Tab, Erfolgspfad, Touch, gehaltene Taste, schmale Breite, verdecktes Ziel). | Die Abnahme-Probe muss das **Ereignis** (Tab, Wiederholung, Breite) enthalten, nicht den Zustand. | Die Tabelle der Proben in 8.2; je Schutz ein Mutant (8.3). |

## 8. Tests und Abnahme-Proben mit Mutanten

### 8.1 Prinzip: Chromium, gehaltene Antworten, echte Tasten

Die Referenz läuft in **echtem Chromium** (Playwright über Node, ohne Server: die Seite und die Skripte werden über `page.route` ausgeliefert, die Schreibanfrage wird von einem **Halter** gehalten und vom Test freigegeben — keine Wartezeiten, keine Ports). Gemessen wird, was ein Mensch erleben würde: `document.activeElement` nach Tab und Umschalt+Tab, `elementFromPoint` auf dem Mittelpunkt des Fokusziels (**ist es verdeckt?**), `scrollTop` vor und nach, `keyboard.down` mehrfach (setzt `repeat`), `getByRole('status')` und `getByRole('columnheader')` (Zugänglichkeitsbaum; Playwright überspringt verborgene Elemente). Eine Anfrage „zählen“ heißt: vorher eine Schranke durch denselben Kanal schicken, damit eine verspätet ankommende zweite Anfrage nicht übersehen wird (die erste Fassung hat das übersehen, siehe 8.3).

Playwright wird nicht mitgeliefert: `PLAYWRIGHT_PFAD` zeigt auf ein vorhandenes `playwright-core`; Chromium muss installiert sein (Node 20).

### 8.2 Testfälle (Referenz: [`Referenz/fokus.test.mjs`](Referenz/fokus.test.mjs))

| Nr | Probe | Erwartung |
|---|---|---|
| S1 | Enter auf „Senden“, Antwort gehalten; zweites Enter; Tab; Umschalt+Tab | Fokus bleibt am Auslöser; genau **eine** Anfrage; im Zugänglichkeitsbaum „nicht verfügbar“ (`aria-disabled`) |
| S2 | dreimal Klick (auch erzwungen) | genau eine Anfrage |
| S3 | 500; „Erneut versuchen“ per Klick und per Enter; Tab während der zweiten Anfrage | Fokus erst am Fehlerziel, dann bleibt er am Knopf; genau eine Wiederholung |
| S4 | **Touch** (`tap`), 200 | Fokus auf der Überschrift der Zielansicht (nie `BODY`) |
| N1 | Fremdstand zeichnet die Liste neu, Fokus auf Kästchen B | **neues** Element, gleiche Kennung |
| N2 | fokussierte Zeile verschwindet: mit Nachfolger, am Ende, bei leerer Liste | nächste, vorige, Behälter — nie `BODY` |
| V1 | Ziel liegt über dem Bild, Inhalt schrumpft nicht (Fuß) | Ziel im Bild, **unter** der Leiste, Mittelpunkt trifft das Ziel |
| V2 | Ziel durch Fremdstand unter das Bild geschoben | dasselbe |
| V3 | Ziel ist schon im Bild | `scrollTop` unverändert |
| T1 | Treffer wählen, Enter gehalten (Wiederholungen), **Shift** dazwischen, Enter weiter gehalten | 0 Anlegen; nach Loslassen und neuem Enter: genau 1 |
| T2 | Esc gehalten | nur die Liste ist zu, Dialog offen; erst ein neuer Druck schließt ihn |
| T3 | nach der Merkung: Textfeld, Enter gehalten | zwei Zeilenumbrüche (die Merkung endete mit dem Neudruck) |
| B1 | Region vor jedem Text im Baum; „Wird gesendet …“; Fehlertext | Region (1×) vorhanden, Texte dort, Fokus unverändert |
| B2 | 360 px | drei Spaltenköpfe im Baum |

Zusätzlich auf den oberen Ebenen: die Abtastung der Praxis läuft **über alle Sendewege** (Tab, Umschalt+Tab, Klick und Enter, 360/1120 px, hell/dunkel) als Datenreihe — und je **neuem Sendeweg** kommt eine Zeile dazu (Fallstrick „Sendeweg vergessen“).

### 8.3 Mutanten (Ergebnis der Probe, 2026-12-06, Chromium über Playwright 1.64.1, Node 20)

[`Referenz/mutanten.sh`](Referenz/mutanten.sh) spielt Referenz, naive Lösung und je einen Mutanten gegen die Tests (Ausgabe: [`mutanten-lauf.txt`](mutanten-lauf.txt)).

| Lösung / Schutzmechanismus | Mutant | gefangen von |
|---|---|---|
| Referenz | — | 14/14 grün |
| naive Lösung (alle Schutzmechanismen aus) | `naiv` | 12 von 14 rot; S2 und T3 bleiben grün (siehe Befunde) |
| fokussierbare Sperre statt `disabled` | `nativDisabled` | S1 (Umschalt+Tab), S3, B1 |
| Wächter gegen Mehrfachbedienung | `keineSendewache` | S1, S2, S3 |
| Tab beim Senden schlucken | `tabFrei` | S1, S3 |
| Meldung mit „Erneut versuchen“ bleibt beim Wiederholen | `erneutBlendetAus` | S3 |
| Fokus beim Ansichtswechsel | `keinAnsichtsfokus` | S4 |
| Fokus merken und wiederherstellen | `keineFokusrettung` | N1, N2, V1, V2, V3 |
| Fallbackkette (nächste/vorige/Behälter) | `keinFokusfallback` | N2, V1, V2, V3 |
| Fokusziel sichtbar machen | `keinScrollSichtbar` | V1, V2 |
| `scroll-padding`/`scroll-margin` im CSS | `ohneScrollPadding` | V1 |
| „nearest“ statt Sprung | `scrollImmer` | V3 |
| Taste verbrauchen | `tasteNichtVerbraucht` | T1, T2 |
| Merkung endet mit dem Neudruck | `verbrauchtNieZurueck` | T3 |
| Zwischentaste ändert die Merkung nicht | `zwischentasteSetztZurueck` | T1 |
| Region von Anfang an im Baum (nicht `display:none`) | `regionVersteckt` | B1 |
| Region schon im ersten Markup | `regionSpaeter` | B1 |
| Spaltenköpfe nur optisch weg | `kopfAusgeblendet` | B2 |

Befunde der Probe:

- **T3 ist in der naiven Lösung grün**, weil dort gar nichts verbraucht wird und also nichts zurückzusetzen ist; T3 prüft nur den Rücksetz-Schutz (Mutant `verbrauchtNieZurueck`).
- **Natives `disabled` schützt vor Doppelsenden — deshalb ist S2 in der naiven Lösung grün.** Der Preis ist der Fokus: In Chromium blieb `activeElement` beim ersten Tab noch am gesperrten Knopf, Umschalt+Tab (und die Wiederholung nach 500) zeigten den Verlust. Wer nur S2 prüft, hält `disabled` für sicher. Deshalb sind S1 und S3 Pflicht.
- **Drei Mutanten überlebten den ersten Entwurf der Proben** und erzwangen bessere Szenarien: `ohneScrollPadding` und `keinScrollSichtbar` (V1 schrumpfte beim Abhaken den Inhalt, der Browser rückte den Bildlauf von selbst zurecht → Fuß-Element hält den Inhalt gleich hoch), `scrollImmer` (V3 stand am Seitenanfang; das Ziel war schon da → Probe verlegt in die Mitte mit Fuß), `verbrauchtNieZurueck` (der Neudruck wurde wegen der `repeat`-Prüfung ohnehin nicht verschluckt → erst ein Textfeld mit **gehaltenem** Enter nach der Merkung trennt Original und Mutant).
- **Die erste Fassung von S1 maß falsch:** ein Mausklick „zur Probe“ auf die Seite nahm den Fokus selbst. Und das Zählen der Anfragen war racy (die zweite Anfrage kam nach dem Zählen an): seitdem die Schranke durch denselben Kanal (8.1).
- **Nicht gefangen, nicht Teil dieser Proben:** echte Sprachausgabe (Region, Fehlerton), Firefox/WebKit, IME-Eingabe (`isComposing`), Bildschirmtastatur auf echten Geräten (Touch ist per `tap` emuliert), Textauswahl nach dem Neuzeichnen (`setSelectionRange`; in der Praxis erhalten, hier nicht geprobt).

### 8.4 Abnahme-Proben wörtlich

1. Maske mit gültiger Eingabe per Tastatur senden, Antwort 1,5 s zurückhalten: Tab und Umschalt+Tab lassen den Fokus am Auslöser; genau eine Anfrage; Knopf im Baum „nicht verfügbar“ (360/1120 px, hell/dunkel).
2. Antwort 500: Fehlerziel hat den Fokus; „Erneut versuchen“ per Klick **und** Enter: Fokus bleibt am Knopf, genau eine weitere Anfrage.
3. Antwort 200 bei **Touch** (375/768 px): nach dem Ansichtswechsel liegt der Fokus auf dem Ziel der neuen Ansicht, nicht auf `BODY`.
4. Liste neu zeichnen, während ein Kästchen den Fokus hat: anderes Element, gleiche Kennung. Fokussierte Zeile entfernen: nächste, sonst vorige, sonst Behälter.
5. Zwei offene Zeilen, eine kurz, eine mit 480 `W`; Kästchen abhaken (Leertaste): Zielkästchen aktiv, Ring sichtbar, Mittelpunkt unverdeckt (320/360 px); ist das Ziel schon sichtbar, ändert sich `scrollTop` nicht.
6. Treffer mit Enter wählen, Enter **halten**: Feld gefüllt, Dialog offen, 0 Anlegen; erst ein neuer Druck legt an. Esc **gehalten**: nur die Liste schließt.
7. Statusregion ist **vor** dem Text im Barrierefreiheitsbaum; Sende- und Erfolgstext erscheinen dort; der Fokus bleibt an der Aktion.
8. Spaltenköpfe sind bei 320–375 px im Baum.
9. Mutanten `nativDisabled`, `keineFokusrettung`, `ohneScrollPadding`, `tasteNichtVerbraucht` und `regionVersteckt` entfernt: mindestens ein Test rot; dokumentieren, welcher.

## 9. Fallstricke

- **`disabled` am fokussierten Auslöser.** Der erste Tab zeigt es oft noch nicht; Umschalt+Tab, Wiederholen und Touch zeigen es. Prüffrage: *Was hat der Fokus, wenn die Sperre greift — und wohin geht der nächste Tab?*
- **`aria-disabled` ohne Wächter.** Das Attribut sperrt nichts: Ohne Capture-Wächter geht die zweite Anfrage hinaus (Mutant `keineSendewache`). Der Wächter gehört in **einen** Baustein, nicht in jede Maske.
- **Die Maske setzt `aria-disabled` selbst.** Eine Maske, die den Baustein umgeht (eigener `setAttribute`), wird von der Fokusfalle des Dialogs zum Rand gezogen; Sperre immer über den Baustein.
- **Neuzeichnen mit `innerHTML` ohne Fokusschutz.** Jede Stelle, die zeichnet, ist eine mögliche `BODY`-Falle. Suche im Review: `innerHTML`, `replaceChildren`, `.remove()`, `hidden = true` an Elementen, die den Fokus haben können.
- **Fokus nur auf „dasselbe Element“ wiederherstellen.** Das Element ist weg. Die Beschreibung (Kennung, Zeile, Reihenfolge) überlebt; die Fallbackkette braucht die **alte Reihenfolge**.
- **Fokus nur auf die Kennung stützen, die es nicht mehr gibt.** Ohne Fallbackkette fällt der Fokus auf `BODY`, sobald die Person die Zeile selbst abhakt (N2).
- **`preventScroll` ohne Gegenstück — oder `scrollIntoView()` ohne `block: "nearest"`.** Das eine verdeckt das Ziel, das andere springt. `scroll-padding` und `scroll-margin` im CSS **vergessen**: dann liegt das Ziel genau am Rand unter der Leiste.
- **Inhalt schrumpft beim Probetest.** Der Browser rückt den Bildlauf von selbst zurecht und der Test wird grün, ohne dass der Schutz wirkt. Szenario so bauen, dass der Schutz **fehlen könnte** (Mutant als Prüfstein, 8.3).
- **Nur `keydown` einmal gedrückt.** Enter und Esc müssen **gehalten** getestet werden (`keyboard.down` mehrfach); sonst bleibt `repeat` unentdeckt.
- **Die Merkung bei jeder Taste löschen.** Shift/Strg dazwischen darf die Merkung nicht beenden (`zwischentasteSetztZurueck`); sie endet nur mit einem **neuen** Druck derselben Taste.
- **Region mit Meldung erzeugen oder per `display:none` verbergen.** Die Region steht leer im ersten Markup; „unsichtbar“ heißt geklippt, nicht `display:none`. MDN: „The most reliable way to ensure that live regions are registered is to include them in the initial markup“ (Quelle 3).
- **Köpfe und Beschriftungen für das Telefon wegnehmen.** Optisch ausblenden, nicht aus dem Baum.
- **Nur den Fehlerpfad messen.** Der Erfolgspfad verlässt die Ansicht (7.3); der Touch-Pfad hat andere Fokusregeln als die Maus (7.3). Je Befund sechs Achsen: Weg (Klick/Enter/Tippen), Antwort (200/500), Taste (Tab/Umschalt+Tab/gehalten), Breite, Thema, Eingabegerät.
- **Sendeweg vergessen.** Eine Datenreihe der Wege (alle Masken) ist Teil der Probe; ein neuer Weg ohne Zeile ist der häufigste Rückfall.
- **Echte Sprachausgabe behaupten.** Die Probe prüft Baum und Attribute, nicht die Stimme. Im Bericht so benennen.

## 10. Abgrenzung zu verwandten Mustern

| Muster | Unterschied |
|---|---|
| [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md) | Regelt **was gezeichnet werden darf und was ein Zug enthält**. Der Gestenschutz („in der Geste nicht zeichnen“) verhindert, dass der Griff ersetzt wird; dieses Muster regelt, wohin der Fokus geht, **wenn** gezeichnet wird, auch bei Tastatur und Menü. |
| [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md) | Regelt, welche Antwort zeichnen darf; jede gezeichnete Antwort geht durch `zeichneMitFokus`. |
| **Roving tabindex / `aria-activedescendant`** (APG) | Verschiebt den Fokus **innerhalb eines Widgets**; dieses Muster gilt, wenn das Widget oder seine Umgebung neu gezeichnet wird. |
| **Fokusfalle im modalen Dialog** (APG, `inert`) | Hält den Fokus im Dialog; dieses Muster hält ihn am **richtigen Element** im Dialog. Beim Senden wird Tab geschluckt, nicht gekreist. |
| **Prevent double click** (GOV.UK) | Ignoriert den zweiten Klick; hier: auch Tab, Enter, Wiederholen, Fokus und Ansage. Serverseitig ergänzt ein Idempotenzschutz (Quelle 9). |
| **Skip link / Fokus nach Navigation** | Fokus auf das neue Ziel nach einem Ansichtswechsel (Baustein `zeigeAnsicht`); hier mit definiertem Ziel im Markup. |
| **ARIA live regions** (MDN) | Mechanik der Ansage; dieses Muster legt fest, **wann die Region da sein muss** (vor dem Text) und was sie nicht tun darf (`display:none`). |

## 11. Quellen

Abruf jeweils 2026-12-06.

1. W3C WAI, **ARIA Authoring Practices Guide — Developing a Keyboard Interface** — Fokusverlust beim Entfernen: „browsers move focus to the body element, effectively causing a loss of focus within the user interface“; Fokus auf Auslöser oder Folgeeintrag setzen; Regeln für `disabled` vs. `aria-disabled` (ableitbar → `disabled`, auffindbar → `aria-disabled="true"`); Roving tabindex scrollt das Ziel von selbst: <https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/>
2. W3C, **Accessible Rich Internet Applications (WAI-ARIA) 1.2** — `aria-disabled`: „Indicates that the element is perceivable but disabled, so it is not editable or otherwise operable.“ (Nur am Begriffsverzeichnis belegt; die Definitionsseite war beim Abruf nicht im Auszug): <https://www.w3.org/TR/wai-aria-1.2/#aria-disabled>
3. MDN, **ARIA live regions** — „Establish the live region before updating its content … The most reliable way to ensure that live regions are registered is to include them in the initial markup“; `role="status"` ist von sich aus eine Live-Region (Redundanz `aria-live="polite"` empfohlen): <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions> — zu `display:none` sagt die Seite nichts (das ist an der Probe belegt: `getByRole('status')` findet die Region vorher nicht).
4. MDN, **HTMLElement.focus()** — Option `preventScroll`: Standard `false` (scrollt das Ziel ins Bild), `true` (kein Scrollen); `focus()` auf nicht fokussierbare Elemente macht nichts (nur die erste Aussage am Wortlaut): <https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/focus>
5. W3C, **Understanding SC 2.4.11 Focus Not Obscured (Minimum)** — das fokussierte Element darf nicht **vollständig** durch Inhalte des Autors verdeckt sein; haftende Kopf-/Fußleisten als typischer Fall; Technik C43 „CSS scroll-padding to un-obscure content“: <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html> — C43 selbst nicht gelesen, nur über diese Seite.
6. W3C, **Understanding SC 4.1.3 Status Messages** und **Technique ARIA22 (role=status)** — Statusmeldungen programmatisch ohne Fokusverschiebung bestimmbar; ARIA22: das Element hat `role="status"` **bevor** die Meldung auftritt: <https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html>, <https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22>
7. W3C, **Understanding SC 2.4.3 Focus Order** — Fokus nach Schließen eines Dialogs: Auslöser oder Folgeelement; die Seite hat **keine allgemeine Regel** für das Entfernen des fokussierten Elements (Lücke, die dieses Muster schließt): <https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html>
8. MDN, **KeyboardEvent.repeat** — `true`, wenn die Taste gehalten wird und sich selbst wiederholt: <https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/repeat>; MDN, **scroll-margin** — Außenabstand des Scrollbereichs eines Elements (Beschreibung am Snapping; zum Fokus-Scroll sagt die Seite nichts): <https://developer.mozilla.org/en-US/docs/Web/CSS/scroll-margin>
9. GOV.UK Design System, **Button** — „Disabled buttons have poor contrast and can confuse some users, so avoid them if possible“; `data-prevent-double-click` ignoriert den zweiten Klick, „you should also think about the issue server-side“: <https://design-system.service.gov.uk/components/button/>
10. WHATWG, **HTML Standard — Focus** (`interaction.html#focus`): „One focusable area in each Document is designated the focused area of the document.“ Die Regel, wohin der Fokus fällt, wenn das Element entfernt wird („focus fixup“), war beim Abruf im Text nicht auffindbar und ist **nicht am Wortlaut belegt**; die Folge (`BODY`) ist durch Quelle 1 und die Probe belegt: <https://html.spec.whatwg.org/multipage/interaction.html#focus>
11. Verwandt in diesem Repo: [Optimistische Schreibreihe mit Absicht](../Schreibreihe-mit-Absicht/README.md), [Nachlesen: der letzte Stand gewinnt](../Nachlesen-Latest-wins/README.md).

Der Name „Fokusführung“ ist in der Literatur kein festes Muster. Die APG kennt „managing focus“ (Roving tabindex, `aria-activedescendant`) und die Regel, den Fokus nach dem Entfernen zu setzen; WCAG kennt die Erfolgskriterien. Der Beitrag dieses Eintrags ist die **Zusammenführung für eine neu zeichnende Oberfläche**: Fokusbeschreibung statt Elementverweis, Fallbackkette, fokussierbare Sendesperre mit Wächter, Sichtbarmachen mit `nearest` und CSS-Abstand, verbrauchte Taste und Ansage von Anfang an — jeweils mit einem Mutanten als Prüfstein.

## 12. Herkunft

Entstanden 2026-12-06 aus wiederkehrenden Befunden in Review- und Nacharbeitsrunden einer Browser-Anwendung (kanbanE): Senden hält den Fokus (Karten #223 und #224: zehn Sendewege, Tab im Editor, Touch nach Ansichtswechsel, „Erneut versuchen“), Ziel unter der Reiterleiste (#236), Fokus folgt fremd bewegter Karte, unsichtbar (#232), gehaltenes Enter/Esc und Zwischentaste (#194, Code-Review B1), Statusregion und Spaltenköpfe im Zugänglichkeitsbaum (#134 UX1, #238 UX). Die Abnahme-Proben wörtlich stammen aus den UX-Reviews dieser Karten; die Beispiele sind bereinigt.

Geprobt: JavaScript in Chromium (Playwright 1.64.1 über Node 20, `node --test`, 14 Tests, 15 Mutanten, 1 naive Lösung). **Nicht geprobt:** C# und SQL (zeigen die Form; die Praxisproben laufen in der .NET-Testbibliothek der Anwendung), Firefox/WebKit, echte Sprachausgabe, Bildschirmtastatur, IME, Textauswahl nach dem Neuzeichnen.
