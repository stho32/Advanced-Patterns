# Entität

Eine Entität ist eine Tabelle, die Daten enthält.

Normalerweise brauchst du eine Tabelle und eine Benutzeroberfläche. Du willst wissen, wer was wann gespeichert hat und zumindest, wer „es“ zuletzt geändert hat.

## Basis-Tabellenstruktur

```sql
CREATE TABLE Apple (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  RecordedAt DATETIME NOT NULL DEFAULT GETDATE(),
  RecordedBy INT NOT NULL REFERENCES ...,
  LastChangedAt DATETIME NOT NULL DEFAULT GETDATE(),
  LastChangedBy INT NOT NULL REFERENCES ...,
  ...
  IsActive BIT NOT NULL DEFAULT 1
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
CREATE TABLE Car (
  Id INT NOT NULL PRIMARY KEY IDENTITY,
  RecordedAt DATETIME NOT NULL DEFAULT GETDATE(),
  RecordedBy INT NOT NULL REFERENCES Employee(Id),
  LastChangedAt DATETIME NOT NULL DEFAULT GETDATE(),
  LastChangedBy INT NOT NULL REFERENCES Employee(Id),
  
  Sign VARCHAR(200) NOT NULL,
  Description VARCHAR(MAX) NOT NULL DEFAULT '',
  GivenToEmployee INT REFERENCES Employee(Id),
  
  IsActive BIT NOT NULL DEFAULT 1
)
```

```csharp
public interface ICar {
  int Id { get; }
  DateTime RecordedAt { get; }
  int RecordedBy { get; }
  DateTime LastChangedAt { get; }
  int LastChangedBy { get; }
  string Sign { get; }
  string Description { get; }
  int GivenToEmployee { get; }
  bool IsActive { get; }
}

public class Car : ICar {
  ...
  ctorp
}

public interface ICarRepository {
  ICar[] GetList();
  ICar GetBySign(string sign);
  void Save(ICar car);
}

public class CarRepository : ICarRepository {
  ...
}

```
