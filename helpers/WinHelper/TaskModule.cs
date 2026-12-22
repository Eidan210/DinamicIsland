// =============================================================================
//  TaskModule.cs — Los comandos de «michi-actividad» (actividades en vivo, Premium)
// -----------------------------------------------------------------------------
//  stdin  ← "task-info <proceso>"             de qué ventana salió y desde cuándo corre
//           "task-stop <proceso> <inicio>"    lo cancela, con todo lo que abrió
//           "task-show <ventana> <proceso>"   trae su terminal al frente
//  stdout → {"type":"task","command":"task-info","id":1234,"ok":true,"started":…,"hwnd":…,"window":…}
//           {"type":"task","command":"task-stop","id":1234,"ok":true}
//
//  Solo cancela lo que lanzó michi-actividad: tiene que ser un PowerShell que
//  arrancó en el mismo instante que se apuntó. Windows reparte otra vez los
//  números de los procesos que ya cerraron, y ese podría ser de otro programa.
// =============================================================================

using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;

namespace WinHelper;

internal static class TaskModule
{
    private const int SwRestore = 9;
    private const int MaxAncestors = 10;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command is not ("task-info" or "task-stop" or "task-show")) return false;
        var parts = (argument ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var id = Number(parts, 0);
        var extra = Number(parts, 1);
        switch (command)
        {
            case "task-info": SendInfo(id); break;
            case "task-stop": Program.Send(new { type = "task", command, id, ok = Stop(id, extra) }); break;
            default: Program.Send(new { type = "task", command, id, ok = Show(id, extra) }); break;
        }
        return true;
    }

    private static long Number(string[] parts, int index) =>
        parts.Length > index && long.TryParse(parts[index], NumberStyles.None, CultureInfo.InvariantCulture, out var value) ? value : 0;

    private static void SendInfo(long id)
    {
        try
        {
            using var process = Process.GetProcessById((int)id);
            var window = TerminalOf(process, out var owner);
            Program.Send(new { type = "task", command = "task-info", id, ok = true, started = StartedAt(process), hwnd = window.ToInt64(), window = (long)owner });
        }
        catch (Exception ex) when (IsGone(ex))
        {
            Program.Send(new { type = "task", command = "task-info", id, ok = false, started = 0L, hwnd = 0L, window = 0L });
        }
    }

    private static bool Stop(long id, long started)
    {
        if (id <= 0 || started <= 0) return false;
        try
        {
            using var process = Process.GetProcessById((int)id);
            if (!IsPowerShell(process.ProcessName) || StartedAt(process) != started) return false;
            process.Kill(entireProcessTree: true);
            return process.WaitForExit(2500);
        }
        catch (Exception ex) when (IsGone(ex) || ex is AggregateException or NotSupportedException)
        {
            return false;
        }
    }

    private static bool Show(long handle, long owner)
    {
        var window = new IntPtr(handle);
        // La ventana pudo cerrarse y su número pasar a otra: tiene que seguir siendo del mismo programa.
        if (window == IntPtr.Zero || !IsWindow(window) || GetWindowThreadProcessId(window, out var pid) == 0 || pid != owner) return false;
        if (IsIconic(window)) ShowWindow(window, SwRestore);
        return ActiveAppModule.FocusWindow(window);
    }

    /// <summary>
    /// La ventana donde se escribió el comando. Lo normal es que siga delante (acabas de pulsar Entrar);
    /// si no, la del programa que lo abrió: la consola, Windows Terminal o el editor con su terminal.
    /// </summary>
    private static IntPtr TerminalOf(Process process, out uint owner)
    {
        var family = Ancestors(process);
        var front = GetForegroundWindow();
        if (front != IntPtr.Zero && GetWindowThreadProcessId(front, out owner) != 0 && (family.Contains((int)owner) || IsTerminal((int)owner))) return front;

        var found = IntPtr.Zero;
        uint foundOwner = 0;
        var nearest = int.MaxValue;
        EnumWindows((window, _) =>
        {
            if (!IsWindowVisible(window) || GetWindowTextLength(window) == 0 || GetWindowThreadProcessId(window, out var pid) == 0) return true;
            var distance = family.IndexOf((int)pid);
            if (distance < 0 || distance >= nearest) return true;
            (found, foundOwner, nearest) = (window, pid, distance);
            return true;
        }, IntPtr.Zero);
        owner = foundOwner;
        return found;
    }

    /// <summary>El proceso y quienes lo abrieron, del más cercano al más lejano (sin el Explorador de Windows).</summary>
    private static List<int> Ancestors(Process process)
    {
        var family = new List<int> { process.Id };
        var current = process;
        var born = StartedAt(process);
        try
        {
            while (family.Count < MaxAncestors)
            {
                var parent = current.Parent();
                if (current != process) current.Dispose();
                if (parent == null) break;
                current = parent;
                var started = StartedAt(parent);
                // Un «padre» más joven que su hijo es otro programa con el número del que ya cerró.
                if (started > born || parent.ProcessName.Equals("explorer", StringComparison.OrdinalIgnoreCase)) break;
                born = started;
                family.Add(parent.Id);
            }
        }
        catch (Exception ex) when (IsGone(ex)) { }
        if (current != process) current.Dispose();
        return family;
    }

    private static bool IsTerminal(int pid)
    {
        try
        {
            using var process = Process.GetProcessById(pid);
            return process.ProcessName.ToLowerInvariant() is "windowsterminal" or "openconsole" or "conhost";
        }
        catch (Exception ex) when (IsGone(ex)) { return false; }
    }

    private static bool IsPowerShell(string name) =>
        name.Equals("powershell", StringComparison.OrdinalIgnoreCase) || name.Equals("pwsh", StringComparison.OrdinalIgnoreCase);

    private static long StartedAt(Process process) => new DateTimeOffset(process.StartTime).ToUnixTimeMilliseconds();

    /// <summary>Ya cerró, o Windows no deja mirarlo (abierto como administrador).</summary>
    private static bool IsGone(Exception ex) => ex is ArgumentException or InvalidOperationException or Win32Exception;

    private delegate bool EnumWindowsProc(IntPtr window, IntPtr data);

    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr data);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextLength(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
}
