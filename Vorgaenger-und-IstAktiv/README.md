# Vorgaenger und IstAktiv (auch „nie aktualisieren, nur speichern“)

Mit diesem Pattern hast du immer eine Revisionshistorie der Entität.

## Tabellenstruktur

```sql
CREATE TABLE Entitaet (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  Zeitstempel DATETIME NOT NULL DEFAULT GETDATE(),
  ...
  Vorgaenger INT REFERENCES Entitaet(Id),
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

Beim Speichern setzt du den Vorgaenger auf den Datensatz der letzten Version und das IstAktiv-Flag der letzten Version auf 0.
Die erste Version hat keinen Vorgänger, dort bleibt Vorgaenger NULL.
So hast du immer eine saubere Liste von allem, was „jetzt gilt“.

Wenn du einen Zeitstempel und vielleicht eine Referenz auf den Mitarbeiter hinzufügst, der den Datensatz in die Datenbank geschrieben hat, hast du eine vollständige Historie darüber,
was von wem und wann geändert wurde. Das gibt dir die Möglichkeit, sehr genau zu sein, wenn du Detektiv spielst oder plötzlich
eine Statistik erstellen musst, die ein paar Jahre zurückreicht.
