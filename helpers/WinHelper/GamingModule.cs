using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace WinHelper;

internal static class GamingModule
{
    private const string GpuFields = "name,temperature.gpu,utilization.gpu,clocks.gr,power.draw,enforced.power.limit,memory.used,memory.total";
    private static readonly string[] ReasonFields = [",clocks_event_reasons.active", ",clocks_throttle_reasons.active", ""];
    private static readonly Lazy<string?> NvidiaPath = new(() => new[]
    {
        Path.Combine(Environment.SystemDirectory, "nvidia-smi.exe"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe"),
    }.FirstOrDefault(File.Exists));
    private static int reasonIndex;
    private static int sampling;

    internal static bool TryRunCommand(string command, string? argument)
    {
        if (command is not ("gaming-probe" or "gaming-sample")) return false;
        if (string.IsNullOrWhiteSpace(argument)) return true;
        using var document = JsonDocument.Parse(argument);
        var payload = document.RootElement;
        if (!payload.TryGetProperty("id", out var idValue) || !idValue.TryGetInt32(out var id) ||
            !payload.TryGetProperty("names", out var nameValues) || nameValues.ValueKind != JsonValueKind.Array) return true;
        var names = nameValues.EnumerateArray().Take(256)
            .Where(value => value.ValueKind == JsonValueKind.String)
            .Select(value => value.GetString()!)
            .Where(name => name.Length is > 0 and <= 80)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        _ = Task.Run(async () =>
        {
            try
            {
                if (command == "gaming-probe")
                {
                    Program.Send(new { type = "gaming-result", id, games = ReadGames(names, includeStartTime: true) });
                    return;
                }
                if (Interlocked.Exchange(ref sampling, 1) != 0) return;
                try
                {
                    var games = ReadGames(names, includeStartTime: false);
                    var gpu = await ReadGpuAsync();
                    Program.Send(new { type = "gaming-result", id, games, gpu, acOnline = ReadPowerStatus() });
                }
                finally { Volatile.Write(ref sampling, 0); }
            }
            catch (Exception ex)
            {
                Program.LogError($"No se pudo medir Gaming: {ex.Message}");
                Program.Send(new { type = "gaming-result", id, failed = true });
            }
        });
        return true;
    }

    private sealed record Game(string Name, int Pid, long Memory, long? StartedAt);

    private static Game[] ReadGames(HashSet<string> names, bool includeStartTime)
    {
        if (names.Count == 0) return [];
        var running = new List<Game>();
        var candidates = includeStartTime && names.Count == 1 ? Process.GetProcessesByName(names.First()) : Process.GetProcesses();
        foreach (var process in candidates)
        {
            using (process)
            {
                try
                {
                    if (!names.Contains(process.ProcessName)) continue;
                    long? startedAt = null;
                    if (includeStartTime)
                    {
                        try { startedAt = new DateTimeOffset(process.StartTime).ToUnixTimeMilliseconds(); }
                        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException) { }
                    }
                    running.Add(new Game(process.ProcessName, process.Id, process.WorkingSet64, startedAt));
                }
                catch (Exception ex) when (ex is Win32Exception or InvalidOperationException) { }
            }
        }
        return running.OrderByDescending(game => game.Memory).Take(12).ToArray();
    }

    private sealed record Gpu(string Name, double? Temp, double? Util, double? ClockGr, double? Power,
        double? PowerLimit, double? VramUsed, double? VramTotal, ulong Reasons);

    private static async Task<Gpu?> ReadGpuAsync()
    {
        if (NvidiaPath.Value is not { } executable) return null;
        for (var i = reasonIndex; i < ReasonFields.Length; i++)
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromMilliseconds(950));
            using var process = new Process
            {
                StartInfo = new ProcessStartInfo(executable)
                {
                    ArgumentList = { $"--query-gpu={GpuFields}{ReasonFields[i]}", "--format=csv,noheader,nounits" },
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                },
            };
            try
            {
                process.Start();
                var output = await process.StandardOutput.ReadToEndAsync(timeout.Token);
                await process.WaitForExitAsync(timeout.Token);
                if (process.ExitCode != 0) continue;
                var fields = output.Split('\n', 2)[0].Split(',', StringSplitOptions.TrimEntries);
                if (fields.Length < 8) return null;
                reasonIndex = i;
                var reasons = 0UL;
                if (fields.Length > 8 && fields[8].StartsWith("0x", StringComparison.OrdinalIgnoreCase))
                    ulong.TryParse(fields[8].AsSpan(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out reasons);
                return new Gpu(fields[0], Number(fields[1]), Number(fields[2]), Number(fields[3]), Number(fields[4]),
                    Number(fields[5]), Number(fields[6]), Number(fields[7]), reasons);
            }
            catch (OperationCanceledException)
            {
                try { if (!process.HasExited) process.Kill(); }
                catch (Exception ex) when (ex is Win32Exception or InvalidOperationException) { }
                return null;
            }
            catch (Win32Exception) { return null; }
        }
        return null;
    }

    private static double? Number(string value) =>
        double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var number) && double.IsFinite(number)
            ? number : null;

    [StructLayout(LayoutKind.Sequential)]
    private struct SystemPowerStatus
    {
        public byte AcLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public uint BatteryLifeTime;
        public uint BatteryFullLifeTime;
    }

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetSystemPowerStatus(out SystemPowerStatus status);

    private static bool? ReadPowerStatus() =>
        GetSystemPowerStatus(out var status) && status.AcLineStatus <= 1 ? status.AcLineStatus == 1 : null;
}
