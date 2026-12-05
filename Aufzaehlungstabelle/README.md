# Aufzählungstabelle

Eine Aufzählungstabelle ist eine spezialisierte Entität, die eine Liste von Zuständen oder Werten darstellt, von denen je referenzierender Entität oder Referenztabelle einer ausgewählt werden kann.

Indem du eine eigene Tabelle statt Flags innerhalb einer Entität verwendest, sagst du klar: Das ist eine Auswahl, du wählst *einen* Wert.
Hinzu kommt, dass mit der Zeit Leute vorbeikommen und Eigenschaften ergänzen wollen, zum Beispiel, dass bestimmte Zustände durch ein Bild dargestellt werden.
Oder dass einer der Werte ein Default ist. Dass sie in einer bestimmten Reihenfolge erscheinen, einen anderen Wert, eine Farbe oder was auch immer haben sollen.
So bist du frei, die zusätzlichen Eigenschaften hinzuzufügen.

## Basis-Tabellenstruktur

```sql
CREATE TABLE Zustand (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  [Name] VARCHAR(200) NOT NULL,
  Reihenfolge INT NOT NULL DEFAULT 0,
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

## Verwendungsbeispiel aus einer Entitätstabelle

```sql
CREATE TABLE EineEntitaet (
  ...
  Zustand INT NOT NULL REFERENCES Zustand(Id),
  ...
)
```

## Darstellung in C#

Von C# aus verwendest du das, als wäre es eine Liste. Verwende kein `enum`, denn es zwingt dich, den Code zu ändern, wenn sich der Inhalt der Tabelle ändert.
Referenziere in deinem Code keine besonderen Werte wie die IDs bestimmter Zustände.
Füge stattdessen Flags zur Basis-Tabellenstruktur hinzu und verwende sie, z. B. um den „Default-Standort für Statistiken, wenn nichts anderes angegeben ist“ festzulegen.

Verwende Repository, Interface, POCO-Entität.

