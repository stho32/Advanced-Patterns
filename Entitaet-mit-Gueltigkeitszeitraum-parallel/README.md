# Entität mit Gültigkeitszeitraum, die parallel existieren kann

Beispiele: Teams, Dokumente

## Basis-Tabellenstruktur

```sql
CREATE TABLE Team (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  
  [Name] VARCHAR(200) NOT NULL,
  GueltigVon DATETIME NOT NULL,
  GueltigBis DATETIME,
  
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

## T-SQL: Welche Elemente sind „zum gegebenen Zeitpunkt“ aktiv

Verwende eine Tabellenwertfunktion wie diese:

```sql
CREATE FUNCTION dbo.TeamsZumZeitpunkt(@Zeitpunkt DATETIME)
RETURNS @Ergebnis TABLE (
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
    INSERT INTO @Ergebnis (Id, [Name], GueltigVon, GueltigBis, IstAktiv)
    SELECT Id, [Name], GueltigVon, GueltigBis, IstAktiv
      FROM Team
     WHERE IstAktiv = 1
       AND @Zeitpunkt BETWEEN GueltigVon AND ISNULL(GueltigBis, @Zeitpunkt);

    RETURN;
END
```

- Teams, die „inaktiv“ sind (IstAktiv = 0), werden nicht aufgelistet. Sie sind „gelöscht“ und damit unsichtbar.
- Teams, die noch nicht existieren, werden nicht aufgelistet.
- Teams ohne Wert in GueltigBis werden ab „GueltigVon“ immer aufgelistet.
- Teams mit gesetztem GueltigBis werden nur aufgelistet, bis der Zeitpunkt nach diesem Wert liegt.


