# Flexibler/komplexer Prozess

Ein Prozess, der einen Baum möglicher Schritte und/oder Schleifen irgendeiner Art enthält. Er kann auch endlos sein.

## SQL-Basisstruktur

```sql
/*
  Jeder Eintrag in dieser Tabelle steht für einen Prozess, der läuft oder abgeschlossen ist.
*/
CREATE TABLE HaveComplexLunchProcess (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  Gemeinsame Daten, die im Prozess geteilt werden, aber nur einmal vorhanden sind
  ...
  CurrentState ... 
  IsCompleted ...
  ...
  IsActive BIT NOT NULL DEFAULT 1
)

/*
  Das ist eine Tabelle, die als Aufzählungstabelle beginnt, aber wachsen kann,
  und die möglichen Zustände des Workflows beschreibt.
*/
CREATE TABLE HaveComplexLunchProcessState (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  IsActive BIT NOT NULL DEFAULT 1
)

/* Eine weitere optionale Tabelle, die einen Zustand referenziert
   und beschreibt, wohin du von dort aus gehen kannst...
*/
CREATE TABLE HaveComplexLunchProcessStateOption (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ...
  IsActive BIT NOT NULL DEFAULT 1
)

/*
  Das ist eine optionale Tabelle, in der du Informationen sammeln kannst,
  während der Prozess läuft.
*/
CREATE TABLE HaveComplexLunchProcessContext (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  Process INT NOT NULL REFERENCES HaveComplexLunchProcess(Id),
  ...
  [Name] VARCHAR(200) NOT NULL DEFAULT '',
  Value VARCHAR(200) NOT NULL DEFAULT '',
  ...
  IsActive BIT NOT NULL DEFAULT 1
)

/*
  Das ist die Log-Tabelle, die jeden Schritt auf dem Weg protokolliert und dabei auch
  einige Daten sammeln kann. Du solltest hier allerdings nicht zu viele Daten sammeln, denn
  wenn du einen laufenden Prozess wegen seltsamer fachlicher Probleme manipulieren
  musst, kann es sein, dass du Daten auf eine Weise ändern musst, die nicht gelingt,
  wenn sie an einen Schritt in deinem Log gebunden sind...
*/
CREATE TABLE HaveComplexLunchProcessLog (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  Process INT NOT NULL REFERENCES HaveComplexLunchProcess(Id),
  Timestamp DATETIME NOT NULL DEFAULT GETDATE(),
  
  ...Zusätzliche Daten...
  
  StepPerformedBy INT NOT NULL REFERENCE ...,
  IsActive BIT NOT NULL DEFAULT 1
)
```
