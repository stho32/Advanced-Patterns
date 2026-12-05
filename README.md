# Advanced-Patterns
Notizen zu fortgeschrittenen Software-Design-Patterns für datenbankbasierte Mehrschicht-Anwendungen in C#

Das sind meine Notizen zu fortgeschritteneren Patterns aus meiner Praxis in der Softwareentwicklung.
Nein, ich rede nicht von Adapter, Singleton oder Factory.
Ich rede von Design-Patterns und davon, wie ich gelernt habe, sie in T-SQL und C# einzusetzen, um ein flexibles System zu bekommen, das sich erweitern lässt.

## Allgemein

- [IsActive-Flag](IsActive/README.md)
- [Predecessor und IsActive](Predecessor-and-IsActive/README.md)

## Daten

- [Entität](Entity/README.md)
- [Aufzählungstabelle](Aufzaehlungstabelle/README.md)
- [Referenztabelle](Reference-Table/README.md)

## Spezielle Daten

- [Entitäten, die einander in/um ihren Gültigkeitszeitraum ablösen](Entity-with-validity-period-one-active/README.md)
- [Entitäten mit Gültigkeitszeitraum, die parallel existieren können](Entity-with-validity-period-that-can-exist-in-parallel/README.md)

## Prozesse abbilden

- [Einfacher linearer Prozess](Process-Simple/README.md)
- [Flexibler/komplexer Prozess](Process-Complex/README.md)
- [Flexibler/komplexer Prozess mit Versionierung](Process-Complex-Versioned/README.md)


## App-Architekturen

- [ ] Konsolen-Apps
  - [ ] Background-Worker-App
  - [ ] CLI-App
- [ ] WebApi
- [ ] WebApplication (WebForms)
- [ ] WebApplication (MVC)
- [ ] Environment-Factory -> gibt Zugriff auf Logging und Konfiguration. Wird von einer zentralen Instanz gesteuert, um beide Aspekte zu zentralisieren.
