# Entität mit Gültigkeitszeitraum, die parallel existieren kann

Beispiele: Teams, Dokumente

## Basis-Tabellenstruktur

```sql
CREATE TABLE Team (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  
  [Name] VARCHAR(200) NOT NULL,
  ValidFrom DATETIME NOT NULL,
  ValidUntil DATETIME,
  
  IsActive BIT NOT NULL DEFAULT 1
)
```

## T-SQL: Welche Elemente sind „zum gegebenen Zeitpunkt“ aktiv

Verwende eine Tabellenwertfunktion wie diese:

```sql
CREATE FUNCTION dbo.TeamsAtPointInTime(@PointInTime DATETIME)
RETURNS @Result TABLE (
  ... alle Spalten der Tabelle, aber durchgehend mit erlaubtem NULL ...
  Id INT,
  [Name] VARCHAR(200),
  ...
)
AS
BEGIN
  /*
    Das ist eine Liste der aktiven Teams zu einem bestimmten Zeitpunkt
  */
  SELECT Id, Name, ValidFrom, ValidUntil, IsActive
    FROM Team
   WHERE IsActive = 1
     AND @PointInTime BETWEEN ValidFrom AND ISNULL(ValidUntil, @PointInTime)

  RETURN
END
```

- Teams, die „inaktiv“ sind (IsActive = 0), werden nicht aufgelistet. Sie sind „gelöscht“ und damit unsichtbar.
- Teams, die noch nicht existieren, werden nicht aufgelistet.
- Teams ohne Wert in ValidUntil werden ab „ValidFrom“ immer aufgelistet.
- Teams mit gesetztem ValidUntil werden nur aufgelistet, bis der Zeitpunkt nach diesem Wert liegt.


