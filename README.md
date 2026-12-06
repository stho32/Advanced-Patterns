# Advanced-Patterns
Notizen zu fortgeschrittenen Software-Design-Patterns für datenbankbasierte Mehrschicht-Anwendungen in C#

Das sind meine Notizen zu fortgeschritteneren Patterns aus meiner Praxis in der Softwareentwicklung.
Nein, ich rede nicht von Adapter, Singleton oder Factory.
Ich rede von Design-Patterns und davon, wie ich gelernt habe, sie in T-SQL und C# einzusetzen, um ein flexibles System zu bekommen, das sich erweitern lässt.

## Allgemein

- [IstAktiv-Flag](IstAktiv/README.md)
- [Vorgaenger und IstAktiv](Vorgaenger-und-IstAktiv/README.md)

## Daten

- [Entität](Entitaet/README.md)
- [Aufzählungstabelle](Aufzaehlungstabelle/README.md)
- [Referenztabelle](Referenztabelle/README.md)

## Spezielle Daten

- [Entitäten, die einander in/um ihren Gültigkeitszeitraum ablösen](Entitaet-mit-Gueltigkeitszeitraum-eine-aktiv/README.md)
- [Entitäten mit Gültigkeitszeitraum, die parallel existieren können](Entitaet-mit-Gueltigkeitszeitraum-parallel/README.md)

## Oberflächen und Zustand

- [Nachlesen: der letzte Stand gewinnt (Latest wins)](Nachlesen-Latest-wins/README.md) — asynchrone Lesungen, Strom neben Abruf, Rückgängig aus der Historie
- [Optimistische Schreibreihe mit Absicht (Intent, not preview)](Schreibreihe-mit-Absicht/README.md) — sofort angezeigte Züge in einer Sendereihe, Fremdstände während des Wartens, Gestenschutz
- [Fokusführung im neu gezeichneten DOM (Focus continuity)](Fokusfuehrung-im-DOM/README.md) — Fokus nie auf BODY: Sendesperre ohne `disabled`, Fokus nach dem Neuzeichnen wiederherstellen und sichtbar machen, gehaltene Tasten, Statusregionen im Zugänglichkeitsbaum
- [Abweisen vor dem Lesen, Recht je Zugang (Deny before read)](Abweisen-vor-dem-Lesen/README.md) — Reihenfolge Ausweis → Zugang → Form → erst dann Daten, Recht = Rolle ∧ Zugangsweg, byte-gleiche 404, zwei Antworttypen statt `null`, Protokoll ohne Inhalt
- [Ehrliche Tests auf geteilten Ressourcen (Honest tests on shared resources)](Ehrliche-Tests-auf-geteilten-Ressourcen/README.md) — Endzustand statt Zwischenstand, Port-Reservierung bis Testende (nie `bind(0)`), Messen am Ereignis mit Positivkontrolle, wirksame Laufzeitliste statt Quelltext, Werte statt Rohtext, relative statt absolute Zahlen, keine stillen Vorgabewerte, gesteuerte Überlappung, Mutanten als Beweis
- [Atomar prüfen und schreiben in der Datenbank (Atomic check-and-write)](Atomar-Pruefen-und-Schreiben/README.md) — Bedingung in die Anweisung (bedingtes `UPDATE … AND Version`, Zeilenzahl, `OUTPUT`), Schlüssel statt Existenzprüfung (2627/2601 mit Namen), Sperre vor der Lesung auch unter Zeilenversionierung, Menge mit Sicherungspunkt, feste Sperrfolge, Aufräumen idempotent

## Prozesse abbilden

- [Einfacher linearer Prozess](Prozess-einfach/README.md)
- [Flexibler/komplexer Prozess](Prozess-komplex/README.md)
- [Flexibler/komplexer Prozess mit Versionierung](Prozess-komplex-versioniert/README.md)


## App-Architekturen

- [ ] Konsolen-Apps
  - [ ] Background-Worker-App
  - [ ] CLI-App
- [ ] WebApi
- [ ] WebApplication (WebForms)
- [ ] WebApplication (MVC)
- [ ] Environment-Factory -> gibt Zugriff auf Logging und Konfiguration. Wird von einer zentralen Instanz gesteuert, um beide Aspekte zu zentralisieren.
