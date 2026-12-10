using System.Runtime.InteropServices;
using System.Text.Json;

namespace WinHelper;

// Real cursor and input, scoped to one Notch task. No shell execution.
internal static class ComputerModule
{
    private static readonly object Sync = new();
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly HashSet<string> Cancelled = new();
    private static string ActiveSession = "";
    private static CancellationTokenSource? ActiveCancellation;

    internal static bool TryRunCommand(string command, string? argument)
    {
        if (command != "computer") return false;
        if (string.IsNullOrWhiteSpace(argument)) return true;
        var data = JsonDocument.Parse(argument).RootElement.Clone();
        string action = data.GetProperty("action").GetString() ?? "";
        string session = data.GetProperty("session").GetString() ?? "";
        if (action == "cancel")
        {
            lock (Sync)
            {
                Cancelled.Add(session);
                if (ActiveSession == session) ActiveCancellation?.Cancel();
            }
            return true;
        }
        _ = Task.Run(async () =>
        {
            // TryGetProperty: sin "id" la tarea fallaba fuera del try y Electron esperaba sin respuesta.
            string id = data.TryGetProperty("id", out var idElement) && idElement.ValueKind == JsonValueKind.String ? idElement.GetString() ?? "" : "";
            await Gate.WaitAsync();
            using var cts = new CancellationTokenSource();
            try
            {
                lock (Sync)
                {
                    if (Cancelled.Contains(session)) throw new OperationCanceledException();
                    ActiveSession = session;
                    ActiveCancellation = cts;
                }
                await Run(data, action, cts.Token);
                Program.Send(new { type = "computer", id, ok = true });
            }
            catch (OperationCanceledException)
            {
                Program.Send(new { type = "computer", id, ok = false, interrupted = true, error = "Control detenido: el usuario retomó el mouse o canceló la tarea." });
            }
            catch (Exception ex)
            {
                Program.Send(new { type = "computer", id, ok = false, error = ex.Message });
            }
            finally
            {
                lock (Sync) { ActiveSession = ""; ActiveCancellation = null; }
                Gate.Release();
            }
        });
        return true;
    }

    private static async Task Run(JsonElement data, string action, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        if (action == "status") return;
            if (action is "move" or "click" or "double_click" or "right_click" or "drag" or "scroll")
            {
                int x = data.GetProperty("x").GetInt32(), y = data.GetProperty("y").GetInt32();
                await Move(x, y, token);
                token.ThrowIfCancellationRequested();
                if (action == "move") return;
                if (action == "scroll")
                {
                    int amount = data.GetProperty("amount").GetInt32();
                    if (amount is < 1 or > 10) throw new ArgumentException("Scroll inválido.");
                    int delta = (data.GetProperty("direction").GetString() == "up" ? 1 : -1) * 120 * amount;
                    Mouse(0x0800, unchecked((uint)delta));
                    return;
                }
                if (action == "drag")
                {
                    Mouse(0x0002);
                    try { await Move(data.GetProperty("toX").GetInt32(), data.GetProperty("toY").GetInt32(), token); }
                    finally { Mouse(0x0004); }
                    return;
                }
                uint down = action == "right_click" ? 0x0008u : 0x0002u;
                uint up = action == "right_click" ? 0x0010u : 0x0004u;
                for (int i = 0; i < (action == "double_click" ? 2 : 1); i++)
                {
                    token.ThrowIfCancellationRequested();
                    Mouse(down);
                    try { await Task.Delay(35, token); }
                    finally { Mouse(up); }
                    if (action == "double_click" && i == 0) await Task.Delay(70, token);
                }
                return;
            }
            if (action == "type")
            {
                string text = data.GetProperty("text").GetString() ?? "";
                if (text.Length is 0 or > 4000 || text.Contains('\0')) throw new ArgumentException("Texto inválido.");
                if (!ActiveAppModule.EnsureDesktopInputFocus()) throw new InvalidOperationException("Selecciona la ventana donde quieres escribir.");
                foreach (char character in text)
                {
                    token.ThrowIfCancellationRequested();
                    Input(new INPUT { type = 1, u = new Union { ki = new KEYBDINPUT { wScan = character, dwFlags = 4 } } },
                          new INPUT { type = 1, u = new Union { ki = new KEYBDINPUT { wScan = character, dwFlags = 6 } } });
                    await Task.Delay(1, token);
                }
                return;
            }
            if (action == "key")
            {
                var keys = data.GetProperty("keys").EnumerateArray().Select(k => KeyCode(k.GetString() ?? "")).ToArray();
                if (keys.Length is < 1 or > 5 || keys.Distinct().Count() != keys.Length) throw new ArgumentException("Teclas inválidas.");
                if (!ActiveAppModule.EnsureDesktopInputFocus()) throw new InvalidOperationException("Selecciona la ventana que debe recibir el teclado.");
                var pressed = new List<ushort>();
                try
                {
                    foreach (var key in keys) { token.ThrowIfCancellationRequested(); Keyboard(key, false);pressed.Add(key); }
                    await Task.Delay(45, token);
                }
                finally { foreach (var key in pressed.AsEnumerable().Reverse()) Keyboard(key, true); }
                return;
            }
            throw new ArgumentException("Acción desconocida.");
    }

    private static async Task Move(int x, int y, CancellationToken token)
    {
        // A DPI context is thread-local: restore it before any await.
        var previousDpi = SetThreadDpiAwarenessContext(new IntPtr(-4));
        int left, top, width, height;
        try { left = GetSystemMetrics(76); top = GetSystemMetrics(77); width = GetSystemMetrics(78); height = GetSystemMetrics(79); }
        finally { if (previousDpi != IntPtr.Zero) SetThreadDpiAwarenessContext(previousDpi); }
        if (x < left || y < top || x >= left + width || y >= top + height) throw new ArgumentException("Punto fuera del escritorio.");
        if (!GetCursorPos(out var start)) throw new InvalidOperationException("No se puede leer el mouse.");
        var expected = start;
        for (int step = 1; step <= 20; step++)
        {
            token.ThrowIfCancellationRequested();
            if (!GetCursorPos(out var actual)) throw new InvalidOperationException("No se puede leer el mouse.");
            if (Math.Abs(actual.x - expected.x) > 32 || Math.Abs(actual.y - expected.y) > 32) throw new OperationCanceledException();
            double t = step / 20.0;
            double eased = t * t * (3 - 2 * t);
            expected = new POINT { x = start.x + (int)Math.Round((x - start.x) * eased), y = start.y + (int)Math.Round((y - start.y) * eased) };
            if (!SetCursorPos(expected.x, expected.y)) throw new InvalidOperationException("Windows bloqueó el mouse en esta ventana.");
            await Task.Delay(16, token);
        }
    }

    private static ushort KeyCode(string key)
    {
        if (key.Length == 1 && (key[0] is >= 'A' and <= 'Z' or >= '0' and <= '9')) return key[0];
        if (key.StartsWith('F') && int.TryParse(key[1..], out int f) && f is >= 1 and <= 12) return (ushort)(111 + f);
        return key switch { "CTRL" => 0x11, "ALT" => 0x12, "SHIFT" => 0x10, "WIN" => 0x5B, "ENTER" => 0x0D, "ESC" => 0x1B, "TAB" => 0x09, "BACKSPACE" => 0x08, "DELETE" => 0x2E, "SPACE" => 0x20, "LEFT" => 0x25, "UP" => 0x26, "RIGHT" => 0x27, "DOWN" => 0x28, "HOME" => 0x24, "END" => 0x23, "PAGEUP" => 0x21, "PAGEDOWN" => 0x22, _ => throw new ArgumentException("Tecla desconocida.") };
    }
    private static void Keyboard(ushort key, bool up) => Input(new INPUT { type = 1, u = new Union { ki = new KEYBDINPUT { wVk = key, dwFlags = (up ? 2u : 0u) | (key is >= 0x21 and <= 0x28 or 0x2E or 0x5B ? 1u : 0u) } } });
    private static void Mouse(uint flags, uint data = 0) => Input(new INPUT { type = 0, u = new Union { mi = new MOUSEINPUT { dwFlags = flags, mouseData = data } } });
    private static void Input(params INPUT[] events)
    {
        if (SendInput((uint)events.Length, events, Marshal.SizeOf<INPUT>()) != events.Length) throw new InvalidOperationException("Windows bloqueó la entrada. La ventana puede estar elevada o protegida.");
    }
    [StructLayout(LayoutKind.Sequential)] private struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] private struct INPUT { public uint type; public Union u; }
    [StructLayout(LayoutKind.Explicit)] private struct Union { [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public MOUSEINPUT mi; }
    [StructLayout(LayoutKind.Sequential)] private struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] private struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll", EntryPoint = "GetPhysicalCursorPos")] private static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll", EntryPoint = "SetPhysicalCursorPos", SetLastError = true)] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
}
