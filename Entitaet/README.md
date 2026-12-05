# Entität

Eine Entität ist eine Tabelle, die Daten enthält.

Normalerweise brauchst du eine Tabelle und eine Benutzeroberfläche. Du willst wissen, wer was wann gespeichert hat und zumindest, wer „es“ zuletzt geändert hat.

## Basis-Tabellenstruktur

```sql
CREATE TABLE Apfel (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ErfasstAm DATETIME NOT NULL DEFAULT GETDATE(),
  ErfasstVon INT NOT NULL REFERENCES ...,
  ZuletztGeaendertAm DATETIME NOT NULL DEFAULT GETDATE(),
  ZuletztGeaendertVon INT NOT NULL REFERENCES ...,
  ...
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

Bitte beachten:
- der Name der Tabelle steht im Singular

## Umsetzung in C#

- ein schreibgeschütztes Interface für die Entität
- eine POCO-Klasse mit parametrisiertem Konstruktor
- ein Interface für das Repository
- ein Repository, das intern die POCO-Klasse verwendet, aber nur die Interface-Darstellung der Entität zurückgibt und/oder verwendet

Mit dem Interface, dem versteckten POCO und der Rückgabe ausschließlich von Arrays setzt du Unveränderlichkeit um, was meistens eine gute Sache ist, wenn man das
Durcheinander bedenkt, das Veränderlichkeit üblicherweise nach sich zieht. Du kannst so jede Verwendung der Daten wirksam kontrollieren, und der Compiler hilft dir bei jeder
Änderung, die du machst.

Die Interfaces erlauben dir außerdem, Tests effizienter umzusetzen. Statt Mock-Frameworks zu verwenden, implementierst du die Mocks einfach über deine Interfaces.
Das ist geradlinig, und du siehst leicht, was du tust.

## Beispiel

```sql
CREATE TABLE Auto (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  ErfasstAm DATETIME NOT NULL DEFAULT GETDATE(),
  ErfasstVon INT NOT NULL REFERENCES Mitarbeiter(Id),
  ZuletztGeaendertAm DATETIME NOT NULL DEFAULT GETDATE(),
  ZuletztGeaendertVon INT NOT NULL REFERENCES Mitarbeiter(Id),
  
  Kennzeichen VARCHAR(200) NOT NULL,
  Beschreibung VARCHAR(MAX) NOT NULL DEFAULT '',
  UeberlassenAnMitarbeiter INT REFERENCES Mitarbeiter(Id),
  
  IstAktiv BIT NOT NULL DEFAULT 1
)
```

```csharp
public interface IAuto {
  int Id { get; }
  DateTime ErfasstAm { get; }
  int ErfasstVon { get; }
  DateTime ZuletztGeaendertAm { get; }
  int ZuletztGeaendertVon { get; }
  string Kennzeichen { get; }
  string Beschreibung { get; }
  int UeberlassenAnMitarbeiter { get; }
  bool IstAktiv { get; }
}

public class Auto : IAuto {
  ...
  ctorp
}

public interface IAutoRepository {
  IAuto[] HoleListe();
  IAuto HoleNachKennzeichen(string kennzeichen);
  void Speichere(IAuto auto);
}

public class AutoRepository : IAutoRepository {
  ...
}

```
