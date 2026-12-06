using Microsoft.Data.SqlClient;

// Probe zum Muster „Nebenläufigkeit in der Datenbank ohne Prüfen-dann-Schreiben“.
// Zwei Verbindungen je Fall, Haken statt Pausen; „blockiert“ wird über sys.dm_exec_requests gemessen.
var pw = Environment.GetEnvironmentVariable("MSSQL_SA_PASSWORD") ?? throw new Exception("Umgebung fehlt");
var port = Environment.GetEnvironmentVariable("MSSQL_PORT") ?? "14330";
const string DbName = "ap_muster_nl";
string Cs(string db) => $"Server=127.0.0.1,{port};Database={db};User Id=sa;Password={pw};TrustServerCertificate=true;Pooling=false;Application Name=ap_muster_probe";

static async Task<SqlConnection> Open(string cs) { var c = new SqlConnection(cs); await c.OpenAsync(); return c; }
static async Task<int> Exec(SqlConnection c, string sql, SqlTransaction? tx = null, params (string, object)[] p)
{ using var k = c.CreateCommand(); k.CommandText = sql; k.Transaction = tx; foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v); return await k.ExecuteNonQueryAsync(); }
static async Task<object?> Scalar(SqlConnection c, string sql, SqlTransaction? tx = null, params (string, object)[] p)
{ using var k = c.CreateCommand(); k.CommandText = sql; k.Transaction = tx; foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v); var r = await k.ExecuteScalarAsync(); return r is DBNull ? null : r; }
static async Task<int> Spid(SqlConnection c) => Convert.ToInt32(await Scalar(c, "SELECT @@SPID;"));
static async Task<bool> IstBlockiert(SqlConnection beobachter, int spid) =>
    Convert.ToInt32(await Scalar(beobachter, """
        SELECT COUNT(*)
          FROM sys.dm_exec_requests
         WHERE session_id = @s
           AND wait_type LIKE 'LCK[_]M[_]%';
        """, null, ("@s", spid))) > 0;
// Wartet auf eine Bedingung (kein Zeitraum); Abbruch nur als Sicherung gegen Hänger.
static async Task Bis(Func<Task<bool>> bedingung)
{ var ende = DateTime.UtcNow.AddSeconds(60); while (!await bedingung()) { if (DateTime.UtcNow > ende) throw new TimeoutException(); await Task.Delay(2); } }

var ergebnisse = new List<(string Schutz, string Variante, bool Erwartetrot, bool IstRot, string Detail)>();
void Melde(string schutz, string variante, bool erwartetRot, bool istRot, string detail) => ergebnisse.Add((schutz, variante, erwartetRot, istRot, detail));

// ---- Datenbank anlegen ----
using (var m = await Open(Cs("master")))
{
    await Exec(m, $"IF DB_ID(N'{DbName}') IS NOT NULL BEGIN ALTER DATABASE {DbName} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {DbName}; END;");
    await Exec(m, $"CREATE DATABASE {DbName};");
    await Exec(m, $"ALTER DATABASE {DbName} SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;");
}
try
{
    var cs = Cs(DbName);
    using (var a = await Open(cs))
    {
        await Exec(a, """
            CREATE SEQUENCE dbo.Folge AS BIGINT START WITH 1;
            CREATE TABLE dbo.Aufgabe (Id INT NOT NULL CONSTRAINT PK_Aufgabe PRIMARY KEY, Titel NVARCHAR(50) NOT NULL, Version INT NOT NULL);
            CREATE TABLE dbo.Person (Id INT NOT NULL CONSTRAINT PK_Person PRIMARY KEY, StillSeq BIGINT NULL);
            CREATE TABLE dbo.Zuordnung (Id INT IDENTITY CONSTRAINT PK_Zuordnung PRIMARY KEY, PersonId INT NOT NULL, Seq BIGINT NOT NULL);
            CREATE TABLE dbo.KuerzelOhne (Id INT IDENTITY CONSTRAINT PK_KuerzelOhne PRIMARY KEY, Kuerzel VARCHAR(10) NOT NULL, Nr INT NULL);
            CREATE TABLE dbo.KuerzelCon (Id INT IDENTITY CONSTRAINT PK_KuerzelCon PRIMARY KEY, Kuerzel VARCHAR(10) NOT NULL CONSTRAINT UQ_KuerzelCon_Kuerzel UNIQUE, Nr INT NULL CONSTRAINT UQ_KuerzelCon_Nr UNIQUE);
            CREATE TABLE dbo.KuerzelIdx (Id INT IDENTITY CONSTRAINT PK_KuerzelIdx PRIMARY KEY, Kuerzel VARCHAR(10) NOT NULL, Nr INT NULL);
            CREATE UNIQUE INDEX UX_KuerzelIdx_Kuerzel ON dbo.KuerzelIdx (Kuerzel);
            CREATE TABLE dbo.Teil (Id INT NOT NULL CONSTRAINT PK_Teil PRIMARY KEY, Text NVARCHAR(20) NOT NULL);
            CREATE TABLE dbo.Historie (Id INT IDENTITY CONSTRAINT PK_Historie PRIMARY KEY, Text NVARCHAR(40) NOT NULL);
            CREATE TABLE dbo.Sperre (Id INT NOT NULL CONSTRAINT PK_Sperre PRIMARY KEY);
            INSERT INTO dbo.Sperre (Id) VALUES (1), (2);
            CREATE TABLE dbo.Protokoll (Id INT NOT NULL);
            """);
        await Exec(a, "CREATE TRIGGER dbo.TR_Aufgabe_Protokoll ON dbo.Aufgabe AFTER UPDATE AS INSERT INTO dbo.Protokoll (Id) SELECT Id FROM inserted;");
        await Exec(a, "DISABLE TRIGGER TR_Aufgabe_Protokoll ON dbo.Aufgabe;");
    }
    async Task Reset(SqlConnection c) => await Exec(c, """
        DELETE FROM dbo.Aufgabe; DELETE FROM dbo.Zuordnung; DELETE FROM dbo.Person; DELETE FROM dbo.KuerzelOhne; DELETE FROM dbo.KuerzelCon;
        DELETE FROM dbo.KuerzelIdx; DELETE FROM dbo.Teil; DELETE FROM dbo.Historie; DELETE FROM dbo.Protokoll;
        INSERT INTO dbo.Aufgabe (Id, Titel, Version) VALUES (1, N'alt', 1);
        INSERT INTO dbo.Person (Id, StillSeq) VALUES (1, NULL);
        """);

    // =================== S1 bedingtes UPDATE mit Zeilenzahl ===================
    foreach (var v in new[] { "naiv", "referenz", "M1-ZeilenzahlIgnoriert", "M2-VersionNichtErhoeht", "M3-KeineUnterscheidung404" })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        // A hat Version 1 gelesen; Haken: B schreibt dazwischen (mit der Referenz-Schreibung, damit B immer gelingt)
        var lesestandA = Convert.ToInt32(await Scalar(a, "SELECT Version FROM dbo.Aufgabe WHERE Id = 1;"));
        var rb = await S1Schreibe(b, v.StartsWith("M2") ? v : "referenz", 1, "B", lesestandA); // M2: auch B erhöht die Version nicht
        var ra = await S1Schreibe(a, v, 1, "A", lesestandA);
        var rx = await S1Schreibe(a, v, 99, "X", 1);
        var titel = (string)(await Scalar(a, "SELECT Titel FROM dbo.Aufgabe WHERE Id = 1;"))!;
        var rot = ra != "Veraltet" || titel != "B" || rx != "NichtGefunden";
        Melde("bedingtes UPDATE + Zeilenzahl", v, v != "referenz", rot, $"B={rb}, A={ra}, id99={rx}, Titel danach={titel}");
    }
    // Fallstricke der Zeilenzahl
    using (var a = await Open(cs))
    {
        await Reset(a);
        var n1 = await Exec(a, "SET NOCOUNT ON; UPDATE dbo.Aufgabe SET Version = Version + 1 WHERE Id = 1;");
        await Exec(a, "SET NOCOUNT OFF;"); // gilt sonst für die ganze Sitzung
        await Exec(a, "ENABLE TRIGGER TR_Aufgabe_Protokoll ON dbo.Aufgabe;");
        var n2 = await Exec(a, "UPDATE dbo.Aufgabe SET Version = Version + 1 WHERE Id = 1;");
        var n3 = await Exec(a, "UPDATE dbo.Aufgabe SET Version = Version + 1 WHERE Id = 99;");
        // Referenz: OUTPUT zählt nur die eigene Zeile; mit Auslöser ist nur OUTPUT … INTO erlaubt (Fehler 334 sonst)
        var nr334 = 0;
        try { using var k = a.CreateCommand(); k.CommandText = "UPDATE dbo.Aufgabe SET Version = Version + 1 OUTPUT inserted.Version WHERE Id = 1;"; await k.ExecuteScalarAsync(); }
        catch (SqlException e) { nr334 = e.Number; }
        var zeilen = Convert.ToInt32(await Scalar(a, """
            DECLARE @Neu TABLE (Version INT NOT NULL);
            UPDATE dbo.Aufgabe SET Version = Version + 1 OUTPUT inserted.Version INTO @Neu WHERE Id = 1;
            SELECT COUNT(*) FROM @Neu;
            """));
        await Exec(a, "DISABLE TRIGGER TR_Aufgabe_Protokoll ON dbo.Aufgabe;");
        Melde("Fallstrick Zeilenzahl", "NOCOUNT ON", true, n1 == -1, $"ExecuteNonQuery liefert {n1} statt 1");
        Melde("Fallstrick Zeilenzahl", "Auslöser", true, n2 == 2, $"ExecuteNonQuery liefert {n2} bei einer Zeile (Auslöser zählt mit)");
        Melde("Fallstrick Zeilenzahl", "keine Zeile", false, n3 != 0, $"ExecuteNonQuery liefert {n3} (0 = gewünscht)");
        Melde("Fallstrick Zeilenzahl", "OUTPUT … INTO zählt eigene Zeilen", false, zeilen != 1, $"OUTPUT INTO liefert {zeilen} Zeile trotz Auslöser");
        Melde("Fallstrick Zeilenzahl", "OUTPUT ohne INTO + Auslöser", true, nr334 == 334, $"SQL-Fehler {nr334}");
    }

    // =================== S2 atomares Einfügen statt Prüfen ===================
    foreach (var (v, tabelle) in new[] { ("naiv-ohneSchluessel", "KuerzelOhne"), ("naiv-mitSchluessel", "KuerzelCon"), ("referenz-Constraint", "KuerzelCon"), ("referenz-Index", "KuerzelIdx"),
        ("M4-nur2627-Index", "KuerzelIdx"), ("M5-ohneSchluessel", "KuerzelOhne"), ("M6-ohneNamenspruefung", "KuerzelCon") })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        string a1; string fehler = "";
        if (v.StartsWith("naiv"))
        {
            // prüfen, Haken (B schreibt dazwischen), dann schreiben
            var da = Convert.ToInt32(await Scalar(a, $"SELECT COUNT(*) FROM dbo.{tabelle} WHERE Kuerzel = 'ab';")) > 0;
            await Exec(b, $"INSERT INTO dbo.{tabelle} (Kuerzel, Nr) VALUES ('ab', 100);");
            try { await Exec(a, $"INSERT INTO dbo.{tabelle} (Kuerzel, Nr) VALUES ('ab', 101);"); a1 = da ? "Konflikt" : "Angelegt"; }
            catch (SqlException e) { a1 = "FEHLER"; fehler = $"{e.Number}"; }
        }
        else
        {
            await Exec(b, $"INSERT INTO dbo.{tabelle} (Kuerzel, Nr) VALUES ('ab', 100);");
            (a1, fehler) = await S2Lege(a, v, tabelle, "ab", 101, "UQ_KuerzelCon_Kuerzel", "UX_KuerzelIdx_Kuerzel");
        }
        var anzahl = Convert.ToInt32(await Scalar(a, $"SELECT COUNT(*) FROM dbo.{tabelle} WHERE Kuerzel = 'ab';"));
        // fremder Schlüssel (Nr) darf nicht als Kürzel-Konflikt gemeldet werden; nur Tabelle mit Constraint auf Nr
        var fremd = "-";
        if (tabelle == "KuerzelCon")
        {
            await Exec(a, "INSERT INTO dbo.KuerzelCon (Kuerzel, Nr) VALUES ('c1', 5);");
            (fremd, _) = await S2Lege(a, v.StartsWith("naiv") ? "referenz-Constraint" : v, tabelle, "c2", 5, "UQ_KuerzelCon_Kuerzel", "UX_KuerzelIdx_Kuerzel");
        }
        var rot = a1 != "Konflikt" || anzahl != 1 || (fremd != "-" && fremd != "FEHLER");
        Melde("atomares Einfügen (Schlüssel, 2627/2601)", v, !v.StartsWith("referenz"), rot, $"A={a1}{(fehler != "" ? " (SQL " + fehler + ")" : "")}, Zeilen 'ab'={anzahl}, fremder Schlüssel={fremd}");
    }

    // =================== S3 Lesen-dann-Schreiben unter Sperre ===================
    foreach (var v in new[] { "naiv-ohneSperre", "referenz-UPDLOCK-HOLDLOCK", "M7-SperreOhneTransaktion" })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        var spidB = await Spid(b);
        var hint = v.StartsWith("referenz") || v.StartsWith("M7") ? " WITH (UPDLOCK, HOLDLOCK)" : "";
        bool still;
        if (v.StartsWith("M7")) // Sperre in einer eigenen, sofort beendeten Anweisung, Transaktion erst danach
        { still = await Scalar(a, $"SELECT StillSeq FROM dbo.Person{hint} WHERE Id = 1;") != null; await Exec(a, "BEGIN TRANSACTION;"); }
        else
        { await Exec(a, "BEGIN TRANSACTION;"); still = await Scalar(a, $"SELECT StillSeq FROM dbo.Person{hint} WHERE Id = 1;") != null; }
        var tB = Task.Run(() => Exec(b, "UPDATE dbo.Person SET StillSeq = NEXT VALUE FOR dbo.Folge WHERE Id = 1;"));
        var bBlockiert = false;
        await Bis(async () => { if (tB.IsCompleted) return true; if (await IstBlockiert(a, spidB)) { bBlockiert = true; return true; } return false; });
        if (!still) await Exec(a, "INSERT INTO dbo.Zuordnung (PersonId, Seq) VALUES (1, NEXT VALUE FOR dbo.Folge);");
        await Exec(a, "COMMIT;");
        await tB;
        var verstoss = Convert.ToInt32(await Scalar(a, "SELECT COUNT(*) FROM dbo.Zuordnung z JOIN dbo.Person p ON p.Id = z.PersonId WHERE z.Seq > p.StillSeq;"));
        var rot = verstoss > 0 || (v.StartsWith("referenz") && !bBlockiert);
        Melde("Sperre beim Lesen-dann-Schreiben (RCSI)", v, !v.StartsWith("referenz"), rot, $"Gegenseite blockiert={bBlockiert}, Zuordnungen nach dem Stilllegen={verstoss}");
    }

    // =================== S4 Menge mit Savepoint ===================
    foreach (var v in new[] { "naiv-Commit-trotz-Fehler", "referenz-Savepoint", "M8-ganzeTransaktionVerwerfen", "M9-XACT_ABORT-ON" })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        await Exec(b, "INSERT INTO dbo.Teil (Id, Text) VALUES (3, N'fremd');"); // dritte Kennung ist schon vergeben
        await Exec(a, "BEGIN TRANSACTION;");
        string ergebnis; string fehler = "";
        try
        {
            if (v.StartsWith("M9")) await Exec(a, "SET XACT_ABORT ON;");
            await Exec(a, "INSERT INTO dbo.Historie (Text) VALUES (N'vorher');");
            if (v.StartsWith("referenz") || v.StartsWith("M9")) await Exec(a, "SAVE TRANSACTION Schreibbeginn;");
            try { for (var i = 1; i <= 3; i++) await Exec(a, "INSERT INTO dbo.Teil (Id, Text) VALUES (@i, N'neu');", null, ("@i", i)); ergebnis = "Angelegt"; }
            catch (SqlException e) when (e.Number == 2627)
            {
                if (v.StartsWith("referenz") || v.StartsWith("M9")) await Exec(a, "ROLLBACK TRANSACTION Schreibbeginn;");
                if (v.StartsWith("M8")) { await Exec(a, "ROLLBACK;"); await Exec(a, "BEGIN TRANSACTION;"); }
                ergebnis = "Konflikt";
            }
            await Exec(a, "INSERT INTO dbo.Historie (Text) VALUES (N'danach');");
            await Exec(a, "COMMIT;");
        }
        catch (Exception e) { ergebnis = "FEHLER"; fehler = e is SqlException s ? $"SQL {s.Number}" : e.GetType().Name; try { await Exec(a, "IF @@TRANCOUNT > 0 ROLLBACK;"); } catch { } }
        var teile = Convert.ToInt32(await Scalar(a, "SELECT COUNT(*) FROM dbo.Teil;"));
        var hist = Convert.ToInt32(await Scalar(a, "SELECT COUNT(*) FROM dbo.Historie;"));
        // gewünscht: Konflikt, nur die fremde Zeile, Historie 'vorher' und 'danach' beide da
        var rot = ergebnis != "Konflikt" || teile != 1 || hist != 2;
        Melde("Menge: alles oder nichts über Savepoint", v, !v.StartsWith("referenz"), rot, $"{ergebnis}{(fehler != "" ? " (" + fehler + ")" : "")}, Teile={teile} (soll 1), Historie={hist} (soll 2)");
    }

    // =================== S5 feste Sperrfolge ===================
    foreach (var v in new[] { "naiv-Eingangsreihenfolge", "referenz-sortiert" })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        int[] idsA = [1, 2], idsB = [2, 1];
        if (v.StartsWith("referenz")) { Array.Sort(idsA); Array.Sort(idsB); }
        var spidA = await Spid(a); var spidB = await Spid(b);
        await Exec(a, "BEGIN TRANSACTION;"); await Exec(b, "BEGIN TRANSACTION;");
        Task<int> Sperr(SqlConnection c, int id) => Exec(c, "SELECT Id FROM dbo.Sperre WITH (UPDLOCK, ROWLOCK) WHERE Id = @i;", null, ("@i", id));
        async Task<string> Lauf(SqlConnection c, int id)
        { try { await Sperr(c, id); await Exec(c, "COMMIT;"); return "ok"; } catch (SqlException e) { try { await Exec(c, "IF @@TRANCOUNT > 0 ROLLBACK;"); } catch { } return $"SQL {e.Number}"; } }
        await Sperr(a, idsA[0]);
        var bErsterFertig = new TaskCompletionSource(); var bZweiterFrei = new TaskCompletionSource();
        var rB = Task.Run(async () =>
        { try { await Sperr(b, idsB[0]); bErsterFertig.SetResult(); await bZweiterFrei.Task; await Sperr(b, idsB[1]); await Exec(b, "COMMIT;"); return "ok"; }
          catch (SqlException e) { try { await Exec(b, "IF @@TRANCOUNT > 0 ROLLBACK;"); } catch { } return $"SQL {e.Number}"; } });
        var bBlockiert = false;
        await Bis(async () => { if (bErsterFertig.Task.IsCompleted) return true; if (await IstBlockiert(a, spidB)) { bBlockiert = true; return true; } return false; });
        Task<string> rA;
        if (bBlockiert) { bZweiterFrei.SetResult(); rA = Lauf(a, idsA[1]); }
        else
        {
            rA = Lauf(a, idsA[1]);
            await Bis(async () => rA.IsCompleted || await IstBlockiert(b, spidA)); // A hängt an B: erst jetzt fordert B seine zweite Sperre
            bZweiterFrei.SetResult();
        }
        var ergA = await rA; var ergB = await rB;
        var rot = ergA.Contains("1205") || ergB.Contains("1205") || ergA != "ok" || ergB != "ok";
        Melde("feste Sperrfolge (Deadlock-Vermeidung)", v, v.StartsWith("naiv"), rot, $"A={ergA}, B={ergB}, B wartete auf A bei der ersten Sperre={bBlockiert}");
    }

    // =================== S6 OUTPUT statt Nachlesen ===================
    foreach (var v in new[] { "naiv-Nachlesen", "referenz-OUTPUT" })
    {
        using var a = await Open(cs); using var b = await Open(cs);
        await Reset(a);
        int gemeldet;
        if (v.StartsWith("naiv"))
        {
            await Exec(a, "UPDATE dbo.Aufgabe SET Titel = N'A', Version = Version + 1 WHERE Id = 1 AND Version = 1;");
            await Exec(b, "UPDATE dbo.Aufgabe SET Titel = N'B', Version = Version + 1 WHERE Id = 1;"); // Haken
            gemeldet = Convert.ToInt32(await Scalar(a, "SELECT Version FROM dbo.Aufgabe WHERE Id = 1;"));
        }
        else
        {
            using var k = a.CreateCommand(); k.CommandText = "UPDATE dbo.Aufgabe SET Titel = N'A', Version = Version + 1 OUTPUT inserted.Version WHERE Id = 1 AND Version = 1;";
            gemeldet = Convert.ToInt32(await k.ExecuteScalarAsync());
            await Exec(b, "UPDATE dbo.Aufgabe SET Titel = N'B', Version = Version + 1 WHERE Id = 1;");
        }
        Melde("OUTPUT statt Nachlesen", v, v.StartsWith("naiv"), gemeldet != 2, $"A meldet Version {gemeldet} (soll 2, der eigene Stand)");
    }
}
finally
{
    using var m = await Open(Cs("master"));
    await Exec(m, $"IF DB_ID(N'{DbName}') IS NOT NULL BEGIN ALTER DATABASE {DbName} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {DbName}; END;");
    Console.WriteLine($"Datenbank {DbName} gelöscht: {await Scalar(m, $"SELECT CASE WHEN DB_ID(N'{DbName}') IS NULL THEN 'ja' ELSE 'nein' END;")}");
}

Console.WriteLine("| Schutz | Variante | erwartet | Probe | Beleg |\n|---|---|---|---|---|");
var fehlerzahl = 0;
foreach (var (s, v, er, ist, d) in ergebnisse)
{
    var ok = er == ist; if (!ok) fehlerzahl++;
    Console.WriteLine($"| {s} | {v} | {(er ? "rot" : "grün")} | {(ist ? "rot" : "grün")}{(ok ? "" : " **ABWEICHUNG**")} | {d} |");
}
Console.WriteLine($"\nAbweichungen von der Erwartung: {fehlerzahl}");
return fehlerzahl;

// ---- Referenz- und Mutanten-Schreibungen ----
static async Task<string> S1Schreibe(SqlConnection c, string variante, int id, string titel, int version)
{
    switch (variante)
    {
        case "naiv":
            return await Exec(c, "UPDATE dbo.Aufgabe SET Titel = @t, Version = Version + 1 WHERE Id = @id;", null, ("@t", titel), ("@id", id)) == 1 ? "Ok" : "NichtGefunden";
        case "M1-ZeilenzahlIgnoriert":
            await Exec(c, "UPDATE dbo.Aufgabe SET Titel = @t, Version = Version + 1 WHERE Id = @id AND Version = @v;", null, ("@t", titel), ("@id", id), ("@v", version));
            return "Ok";
        case "M2-VersionNichtErhoeht":
            return await Exec(c, "UPDATE dbo.Aufgabe SET Titel = @t WHERE Id = @id AND Version = @v;", null, ("@t", titel), ("@id", id), ("@v", version)) == 1 ? "Ok" : "Veraltet";
        case "M3-KeineUnterscheidung404":
            return await Exec(c, "UPDATE dbo.Aufgabe SET Titel = @t, Version = Version + 1 WHERE Id = @id AND Version = @v;", null, ("@t", titel), ("@id", id), ("@v", version)) == 1 ? "Ok" : "NichtGefunden";
        default: // referenz
            using (var k = c.CreateCommand())
            {
                k.CommandText = """
                    UPDATE dbo.Aufgabe
                       SET Titel   = @t,
                           Version = Version + 1
                    OUTPUT inserted.Version
                     WHERE Id      = @id
                       AND Version = @v;
                    """;
                k.Parameters.AddWithValue("@t", titel); k.Parameters.AddWithValue("@id", id); k.Parameters.AddWithValue("@v", version);
                if (await k.ExecuteScalarAsync() is not null) return "Ok";
            }
            return await Scalar(c, "SELECT 1 FROM dbo.Aufgabe WHERE Id = @id;", null, ("@id", id)) is null ? "NichtGefunden" : "Veraltet";
    }
}

static async Task<(string, string)> S2Lege(SqlConnection c, string variante, string tabelle, string kuerzel, int? nr, string constraintName, string indexName)
{
    var fehler = "";
    try
    {
        await Exec(c, $"INSERT INTO dbo.{tabelle} (Kuerzel, Nr) VALUES (@k, @n);", null, ("@k", kuerzel), ("@n", (object?)nr ?? DBNull.Value));
        return ("Angelegt", "");
    }
    catch (SqlException e)
    {
        var schluessel = tabelle == "KuerzelIdx" ? indexName : "UQ_KuerzelCon_Kuerzel";
        var nummernOk = variante.StartsWith("M4") ? e.Number == 2627 : e.Number is 2601 or 2627;
        var nameOk = variante.StartsWith("M6") || e.Message.Contains(schluessel, StringComparison.Ordinal);
        if (nummernOk && nameOk) return ("Konflikt", "");
        fehler = $"{e.Number}";
        return ("FEHLER", fehler);
    }
}
