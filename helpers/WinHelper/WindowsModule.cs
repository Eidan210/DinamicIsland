// =============================================================================
//  WindowsModule.cs — Ordenar ventanas por voz (Hey Michi, Premium)
// -----------------------------------------------------------------------------
//  stdin  ← "window show-desktop" | "window maximize" | "window minimize"
//           | "window restore" | "window snap-left" | "window snap-right"
//  stdout → {"type":"window-result","command":"maximize","ok":true,"app":"Code"}
//
//  Actúa sobre la ventana de la app que estás usando (nunca sobre la isla ni el
//  escritorio). Solo cambia el tamaño o la posición: no cierra nada ni escribe.
//  Acoplar a un lado usa Win+← / Win+→ para que Windows haga su ajuste normal.
// =============================================================================

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace WinHelper;

internal static class WindowsModule
{
    private const int SwMaximize = 3;
    private const int SwMinimize = 6;
    private const int SwRestore = 9;
    private const ushort VkLeftWin = 0x5B;
    private const ushort VkLeft = 0x25;
    private const ushort VkRight = 0x27;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "window") return false;
        var action = argument?.Trim().ToLowerInvariant() ?? "";
        var ok = false;
        var app = "";
        try
        {
            if (action == "show-desktop")
            {
                ok = ToggleDesktop();
            }
            else
            {
                var target = TargetWindow(out app);
                if (target != IntPtr.Zero)
                {
                    switch (action)
                    {
                        case "maximize": ShowWindow(target, SwMaximize); ok = true; break;
                        case "minimize": ShowWindow(target, SwMinimize); ok = true; break;
                        case "restore": ShowWindow(target, SwRestore); ok = true; break;
                        case "snap-left": ok = Snap(target, VkLeft); break;
                        case "snap-right": ok = Snap(target, VkRight); break;
                        default: action = ""; break;
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Program.LogError($"No se pudo ordenar la ventana: {ex.Message}");
            ok = false;
        }
        Program.Send(new { type = "window-result", command = action, ok, app });
        return true;
    }

    /// <summary>La ventana delante si es de otra app; si no, la última que lo estuvo.</summary>
    private static IntPtr TargetWindow(out string app)
    {
        app = "";
        foreach (var candidate in new[] { GetForegroundWindow(), ActiveAppModule.LastAppWindow() })
        {
            if (candidate == IntPtr.Zero || !IsWindow(candidate) || !IsWindowVisible(candidate) || IsShell(candidate)) continue;
            if (GetWindowThreadProcessId(candidate, out var pid) == 0) continue;
            try
            {
                using var process = Process.GetProcessById((int)pid);
                if (ActiveAppModule.IsNotchProcess(process.ProcessName)) continue;
                app = process.ProcessName;
            }
            catch (ArgumentException) { continue; }
            return candidate;
        }
        return IntPtr.Zero;
    }

    private static bool IsShell(IntPtr hwnd)
    {
        var name = new StringBuilder(64);
        if (GetClassName(hwnd, name, name.Capacity) == 0) return true;
        return name.ToString() is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd";
    }

    private static bool Snap(IntPtr target, ushort arrow)
    {
        if (IsIconic(target)) ShowWindow(target, SwRestore);
        if (!ActiveAppModule.FocusWindow(target)) return false;
        var inputs = new[]
        {
            Key(VkLeftWin, false), Key(arrow, false), Key(arrow, true), Key(VkLeftWin, true),
        };
        return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<INPUT>()) == inputs.Length;
    }

    /// <summary>Lo mismo que el botón «Mostrar escritorio» de la barra de tareas.</summary>
    private static bool ToggleDesktop()
    {
        var type = Type.GetTypeFromProgID("Shell.Application");
        if (type == null) return false;
        var shell = Activator.CreateInstance(type);
        if (shell == null) return false;
        try
        {
            type.InvokeMember("ToggleDesktop", System.Reflection.BindingFlags.InvokeMethod, null, shell, null);
            return true;
        }
        finally
        {
            Marshal.FinalReleaseComObject(shell);
        }
    }

    private static INPUT Key(ushort key, bool up) => new()
    {
        type = 1,
        u = new Union { ki = new KEYBDINPUT { wVk = key, dwFlags = (up ? 2u : 0u) | 1u } },
    };

    [StructLayout(LayoutKind.Sequential)] private struct INPUT { public uint type; public Union u; }
    [StructLayout(LayoutKind.Explicit)] private struct Union { [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public MOUSEINPUT mi; }
    [StructLayout(LayoutKind.Sequential)] private struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] private struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder name, int max);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
}
