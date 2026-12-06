Datenbank ap_muster_nl gelöscht: ja
| Schutz | Variante | erwartet | Probe | Beleg |
|---|---|---|---|---|
| bedingtes UPDATE + Zeilenzahl | naiv | rot | rot | B=Ok, A=Ok, id99=NichtGefunden, Titel danach=A |
| bedingtes UPDATE + Zeilenzahl | referenz | grün | grün | B=Ok, A=Veraltet, id99=NichtGefunden, Titel danach=B |
| bedingtes UPDATE + Zeilenzahl | M1-ZeilenzahlIgnoriert | rot | rot | B=Ok, A=Ok, id99=Ok, Titel danach=B |
| bedingtes UPDATE + Zeilenzahl | M2-VersionNichtErhoeht | rot | rot | B=Ok, A=Ok, id99=Veraltet, Titel danach=A |
| bedingtes UPDATE + Zeilenzahl | M3-KeineUnterscheidung404 | rot | rot | B=Ok, A=NichtGefunden, id99=NichtGefunden, Titel danach=B |
| Fallstrick Zeilenzahl | NOCOUNT ON | rot | rot | ExecuteNonQuery liefert -1 statt 1 |
| Fallstrick Zeilenzahl | Auslöser | rot | rot | ExecuteNonQuery liefert 2 bei einer Zeile (Auslöser zählt mit) |
| Fallstrick Zeilenzahl | keine Zeile | grün | grün | ExecuteNonQuery liefert 0 (0 = gewünscht) |
| Fallstrick Zeilenzahl | OUTPUT … INTO zählt eigene Zeilen | grün | grün | OUTPUT INTO liefert 1 Zeile trotz Auslöser |
| Fallstrick Zeilenzahl | OUTPUT ohne INTO + Auslöser | rot | rot | SQL-Fehler 334 |
| atomares Einfügen (Schlüssel, 2627/2601) | naiv-ohneSchluessel | rot | rot | A=Angelegt, Zeilen 'ab'=2, fremder Schlüssel=- |
| atomares Einfügen (Schlüssel, 2627/2601) | naiv-mitSchluessel | rot | rot | A=FEHLER (SQL 2627), Zeilen 'ab'=1, fremder Schlüssel=FEHLER |
| atomares Einfügen (Schlüssel, 2627/2601) | referenz-Constraint | grün | grün | A=Konflikt, Zeilen 'ab'=1, fremder Schlüssel=FEHLER |
| atomares Einfügen (Schlüssel, 2627/2601) | referenz-Index | grün | grün | A=Konflikt, Zeilen 'ab'=1, fremder Schlüssel=- |
| atomares Einfügen (Schlüssel, 2627/2601) | M4-nur2627-Index | rot | rot | A=FEHLER (SQL 2601), Zeilen 'ab'=1, fremder Schlüssel=- |
| atomares Einfügen (Schlüssel, 2627/2601) | M5-ohneSchluessel | rot | rot | A=Angelegt, Zeilen 'ab'=2, fremder Schlüssel=- |
| atomares Einfügen (Schlüssel, 2627/2601) | M6-ohneNamenspruefung | rot | rot | A=Konflikt, Zeilen 'ab'=1, fremder Schlüssel=Konflikt |
| Sperre beim Lesen-dann-Schreiben (RCSI) | naiv-ohneSperre | rot | rot | Gegenseite blockiert=False, Zuordnungen nach dem Stilllegen=1 |
| Sperre beim Lesen-dann-Schreiben (RCSI) | referenz-UPDLOCK-HOLDLOCK | grün | grün | Gegenseite blockiert=True, Zuordnungen nach dem Stilllegen=0 |
| Sperre beim Lesen-dann-Schreiben (RCSI) | M7-SperreOhneTransaktion | rot | rot | Gegenseite blockiert=False, Zuordnungen nach dem Stilllegen=1 |
| Menge: alles oder nichts über Savepoint | naiv-Commit-trotz-Fehler | rot | rot | Konflikt, Teile=3 (soll 1), Historie=2 (soll 2) |
| Menge: alles oder nichts über Savepoint | referenz-Savepoint | grün | grün | Konflikt, Teile=1 (soll 1), Historie=2 (soll 2) |
| Menge: alles oder nichts über Savepoint | M8-ganzeTransaktionVerwerfen | rot | rot | Konflikt, Teile=1 (soll 1), Historie=1 (soll 2) |
| Menge: alles oder nichts über Savepoint | M9-XACT_ABORT-ON | rot | rot | FEHLER (SQL 3903), Teile=1 (soll 1), Historie=0 (soll 2) |
| feste Sperrfolge (Deadlock-Vermeidung) | naiv-Eingangsreihenfolge | rot | rot | A=ok, B=SQL 1205, B wartete auf A bei der ersten Sperre=False |
| feste Sperrfolge (Deadlock-Vermeidung) | referenz-sortiert | grün | grün | A=ok, B=ok, B wartete auf A bei der ersten Sperre=True |
| OUTPUT statt Nachlesen | naiv-Nachlesen | rot | rot | A meldet Version 3 (soll 2, der eigene Stand) |
| OUTPUT statt Nachlesen | referenz-OUTPUT | grün | grün | A meldet Version 2 (soll 2, der eigene Stand) |

Abweichungen von der Erwartung: 0
