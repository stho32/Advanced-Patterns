# Advanced-Patterns
Notizen zu fortgeschrittenen Software-Design-Patterns für datenbankbasierte Mehrschicht-Anwendungen in C#

Das sind meine Notizen zu fortgeschritteneren Patterns aus meiner Praxis in der Softwareentwicklung.
Nein, ich rede nicht von Adapter, Singleton oder Factory.
Ich rede von Design-Patterns und davon, wie ich gelernt habe, sie in T-SQL und C# einzusetzen, um ein flexibles System zu bekommen, das sich erweitern lässt.

## Allgemein

- [IsActive-Flag](IsActive.md)
- [Predecessor und IsActive](Predecessor-and-IsActive.md)

## Daten

- [Entität](Entity.md)
- [Enumeration](Enumeration.md)
- [Referenztabelle](Reference-Table.md)

## Spezielle Daten

- [Entitäten, die einander in/um ihren Gültigkeitszeitraum ablösen](Entity-with-validity-period-one-active.md)
- [Entitäten mit Gültigkeitszeitraum, die parallel existieren können](Entity-with-validity-period-that-can-exist-in-parallel.md)

## Prozesse abbilden

- [Einfacher linearer Prozess](Process-Simple.md)
- [Flexibler/komplexer Prozess](Process-Complex.md)
- [Flexibler/komplexer Prozess mit Versionierung](Process-Complex-Versioned.md)


## App-Architekturen

- [ ] Konsolen-Apps
  - [ ] Background-Worker-App
  - [ ] CLI-App
- [ ] WebApi
- [ ] WebApplication (WebForms)
- [ ] WebApplication (MVC)
- [ ] Environment-Factory -> gibt Zugriff auf Logging und Konfiguration. Wird von einer zentralen Instanz gesteuert, um beide Aspekte zu zentralisieren.
