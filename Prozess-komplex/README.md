# Flexibler/komplexer Prozess

Ein Prozess, der einen Baum möglicher Schritte und/oder Schleifen irgendeiner Art enthält. Er kann auch endlos sein.

## SQL-Basisstruktur

```sql
/*
  Jeder Eintrag in dieser Tabelle steht für einen Prozess, der läuft oder abgeschlossen ist.
*/
CREATE TABLE KomplexesMittagessenProzess (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  Gemeinsame Daten, die im Prozess geteilt werden, aber nur einmal vorhanden sind
  ...
  AktuellerZustand ... 
  IstAbgeschlossen ...
  ...
  IstAktiv BIT NOT NULL DEFAULT 1
)

/*
  Das ist eine Tabelle, die als Aufzählungstabelle beginnt, aber wachsen kann,
  und die möglichen Zustände des Workflows beschreibt.
*/
CREATE TABLE KomplexesMittagessenProzessZustand (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  IstAktiv BIT NOT NULL DEFAULT 1
)

/* Eine weitere optionale Tabelle, die einen Zustand referenziert
   und beschreibt, wohin du von dort aus gehen kannst...
*/
CREATE TABLE KomplexesMittagessenProzessZustandOption (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  IstAktiv BIT NOT NULL DEFAULT 1
)

/*
  Das ist eine optionale Tabelle, in der du Informationen sammeln kannst,
  während der Prozess läuft.
*/
CREATE TABLE KomplexesMittagessenProzessKontext (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  Prozess INT NOT NULL REFERENCES KomplexesMittagessenProzess(Id),
  ...
  [Name] VARCHAR(200) NOT NULL DEFAULT '',
  Wert VARCHAR(200) NOT NULL DEFAULT '',
  ...
  IstAktiv BIT NOT NULL DEFAULT 1
)

/*
  Das ist die Log-Tabelle, die jeden Schritt auf dem Weg protokolliert und dabei auch
  einige Daten sammeln kann. Du solltest hier allerdings nicht zu viele Daten sammeln, denn
  wenn du einen laufenden Prozess wegen seltsamer fachlicher Probleme manipulieren
  musst, kann es sein, dass du Daten auf eine Weise ändern musst, die nicht gelingt,
  wenn sie an einen Schritt in deinem Log gebunden sind...
*/
CREATE TABLE KomplexesMittagessenProzessProtokoll (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  Prozess INT NOT NULL REFERENCES KomplexesMittagessenProzess(Id),
  Zeitstempel DATETIME NOT NULL DEFAULT GETDATE(),
  
  ...Zusätzliche Daten...
  
  SchrittAusgefuehrtVon INT NOT NULL REFERENCES ...,
  IstAktiv BIT NOT NULL DEFAULT 1
)
```
