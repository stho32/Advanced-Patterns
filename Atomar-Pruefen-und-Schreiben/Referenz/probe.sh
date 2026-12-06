#!/bin/sh
# Spielt Referenz, naive Lösungen und Mutanten gegen einen SQL Server (Wegwerf-Datenbank ap_muster_nl, wird gelöscht).
# Voraussetzung: MSSQL_SA_PASSWORD (und MSSQL_PORT) in der Umgebung. Rückgabewert = Zahl der Abweichungen von der Erwartung.
cd "$(dirname "$0")" && nice -n 10 dotnet run
