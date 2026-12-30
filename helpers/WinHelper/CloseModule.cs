// =============================================================================
//  CloseModule.cs — Cierra el programa de la IA y comprueba que se cerró
// -----------------------------------------------------------------------------
//  stdin  ← proc-close {"id":"…","pid":1234}
//           proc-close {"id":"…","pid":1234,"name":"claude","started":1767100000000}
//  stdout → {"type":"proc-close","id":"…","ok":true,"found":true,"left":0}
//
//  Cierra el proceso y todo lo que abrió, espera a que Windows confirme que ya
//  no están y, si alguno resiste, lo intenta otra vez. `left` dice cuántos quedan.
//
//  Con «name» y «started» (lo que quedó de una vez anterior) solo se cierra si el
//  nombre y la hora de inicio son los mismos: Windows reparte otra vez los
//  números de los procesos que ya cerraron, y ese podría ser de otro programa.
// =============================================================================

using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace WinHelper;

internal static class CloseModule
{
    private const double SameStartMs = 5000;

    internal static bool TryRunCommand(string command, string? argument)
    {
        if (command != "proc-close") return false;
        var data = JsonDocument.Parse(argument ?? "{}").RootElement.Clone();
        _ = Task.Run(async () =>
        {
            var id = data.TryGetProperty("id", out var value) ? value.GetString() ?? "" : "";
            try
            {
                var (found, left) = await Close(data);
                Program.Send(new { type = "proc-close", id, ok = left == 0, found, left });
            }
            catch (Exception ex)
            {
                Program.Send(new { type = "proc-close", id, ok = false, found = true, left = -1, error = ex.Message });
            }
        });
        return true;
    }

    private static async Task<(bool Found, int Left)> Close(JsonElement data)
    {
        var pid = data.GetProperty("pid").GetInt32();
        if (pid <= 4 || pid == Environment.ProcessId) return (false, 0);
        using var root = Open(pid);
        if (root == null) return (false, 0);
        if (data.TryGetProperty("started", out var started))
        {
            var name = data.TryGetProperty("name", out var wanted) ? wanted.GetString() ?? "" : "";
            if (StartOf(root) is not { } at || Math.Abs((at.ToUniversalTime() - DateTime.UnixEpoch).TotalMilliseconds - started.GetDouble()) > SameStartMs) return (false, 0);
            if (!string.Equals(root.ProcessName, Path.GetFileNameWithoutExtension(name), StringComparison.OrdinalIgnoreCase)) return (false, 0);
        }
        var tree = Tree(root);
        try
        {
            for (var attempt = 0; attempt < 3; attempt++)
            {
                foreach (var process in tree) try { if (!process.HasExited) process.Kill(); } catch (Exception ex) when (ex is InvalidOperationException or Win32Exception) { }
                for (var wait = 0; wait < 20 && tree.Any(IsAlive); wait++) await Task.Delay(50);
                if (!tree.Any(IsAlive)) break;
            }
            return (true, tree.Count(IsAlive));
        }
        finally { foreach (var process in tree) if (!ReferenceEquals(process, root)) process.Dispose(); }
    }

    private static bool IsAlive(Process process)
    {
        try { return !process.HasExited; }
        catch (InvalidOperationException) { return false; }
        catch (Win32Exception) { return true; } // está, pero no deja ni mirarlo
    }

    private static Process? Open(int pid)
    {
        try { return Process.GetProcessById(pid); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return null; }
    }

    private static DateTime? StartOf(Process process)
    {
        try { return process.StartTime; }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException) { return null; }
    }

    /// <summary>El proceso y los que abrió. Un hijo tiene que ser más nuevo que su padre: si no, el número es de otro.</summary>
    private static List<Process> Tree(Process root)
    {
        var parents = Parents();
        var tree = new List<Process> { root };
        for (var i = 0; i < tree.Count && tree.Count < 200; i++)
        {
            var parent = tree[i];
            var since = StartOf(parent);
            foreach (var pid in parents.Where(entry => entry.Value == parent.Id && tree.All(known => known.Id != entry.Key)).Select(entry => entry.Key).ToList())
            {
                var child = Open(pid);
                if (child == null) continue;
                if (since is { } from && StartOf(child) is { } at && at >= from) tree.Add(child);
                else child.Dispose();
            }
        }
        return tree;
    }

    private static Dictionary<int, int> Parents()
    {
        var result = new Dictionary<int, int>();
        var snapshot = CreateToolhelp32Snapshot(2, 0);
        if (snapshot == new IntPtr(-1)) return result;
        try
        {
            var entry = new PROCESSENTRY32 { dwSize = (uint)Marshal.SizeOf<PROCESSENTRY32>() };
            for (var more = Process32First(snapshot, ref entry); more; more = Process32Next(snapshot, ref entry)) result[(int)entry.th32ProcessID] = (int)entry.th32ParentProcessID;
        }
        finally { CloseHandle(snapshot); }
        return result;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct PROCESSENTRY32
    {
        public uint dwSize, cntUsage, th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID, cntThreads, th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }
    [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint process);
    [DllImport("kernel32.dll", EntryPoint = "Process32FirstW", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool Process32First(IntPtr snapshot, ref PROCESSENTRY32 entry);
    [DllImport("kernel32.dll", EntryPoint = "Process32NextW", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool Process32Next(IntPtr snapshot, ref PROCESSENTRY32 entry);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
}
