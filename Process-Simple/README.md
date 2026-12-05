# Einfacher linearer Prozess

In einem einfachen linearen Prozess werden alle Zustände in der Zeile einer Tabelle nachgehalten, wobei jede Tabellenzeile einen Prozess darstellt.
Jeder Zustand ist mindestens ein Datetime-Feld mit einem Zeitstempel, der entweder NULL ist (Zustand noch nicht erreicht) oder den Zeitpunkt enthält, zu dem der Zustand erreicht wurde.
Felder, die mit zusätzlichen Informationen gefüllt werden müssen, kommen einfach ebenfalls in die Tabelle.

## SQL-Basisstruktur

```sql
CREATE TABLE Mittagessen (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ProzessGestartet DATETIME NOT NULL DEFAULT GETDATE(),
  EssenderMitarbeiter INT NOT NULL REFERENCES ...,
  
  RestaurantGewaehlt DATETIME,
  RestaurantGewaehltVon INT REFERENCES ...,
  Restaurant INT REFERENCES ...,
  
  EssenGewaehlt DATETIME,
  EssenGewaehltVon INT REFERENCES ...,
  Essen VARCHAR(MAX),
  
  ...
  
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

## Fragen und Antworten

### Was ist der aktuelle Zustand?

Der aktuelle Zustand ist der, dessen DATETIME-Zeitstempel NULL ist.

### Wann ist der Prozess abgeschlossen?

Wenn alle Zustände Zeitstempel haben, die nicht NULL sind.
Um es ausdrücklich zu machen, kannst du ein „IstAbgeschlossen“-Flag hinzufügen.

### Kann ich den Zustand auf etwas anderes zurücksetzen?

Klar. Setze alle Werte einschließlich der Zeitstempel der Zustände, die du zurücksetzen willst, auf NULL.

### Kann ich herumspringen und bestimmte Schritte wiederholen?

Nun, nein. Dafür ist das Modell zu einfach.
