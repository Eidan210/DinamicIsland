using System.Runtime.InteropServices;
using System.Text.Json;

namespace WinHelper;

// =============================================================================
//  ComputerModule.cs — El mouse y el teclado de verdad para «Usar mi PC»
// -----------------------------------------------------------------------------
//  Solo para la tarea que está en marcha, y sin ejecutar comandos.
//
//  stdin  ← computer {"action":"begin","session":"…","scale":1.5}   la IA empieza: su cursor y el vigilante
//           computer {"action":"click","session":"…","id":"…",…}    una acción
//           computer {"action":"hold","session":"…","on":true}      el mouse es tuyo hasta nueva orden
//           computer {"action":"cancel","session":"…"}              se acabó
//  stdout → {"type":"computer","id":"…","ok":true}                  la acción terminó
//           {"type":"computer","session":"…","event":"user"}        cogiste el mouse: la IA espera
//           {"type":"computer","session":"…","event":"back"}        lo soltaste: puede seguir
//           {"type":"computer","session":"…","event":"click"}       acaba de hacer clic (para la onda)
//
//  Si coges el mouse, la IA no pelea por él: suelta lo que hacía, vuelve tu cursor
//  y espera a que lleves un rato sin moverlo ni pulsar.
// =============================================================================
internal static class ComputerModule
{
    private static readonly object Sync = new();
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly HashSet<string> Cancelled = new();
    private static string ActiveSession = "";
    private static CancellationTokenSource? ActiveCancellation;

    // El vigilante: ¿de quién es el mouse ahora mismo?
    private const int WatchMs = 30;
    private const int NudgePx = 6;       // menos que esto es la mesa que tembló
    private const int TakePx = 24;       // durante un movimiento de la IA, lo que la desvías en total
    private const long IdleMs = 1200;    // sin tocarlo este rato, vuelve a la IA
    private static string Watched = "";
    private static double Scale = 1;
    private static CancellationTokenSource? WatchCancellation;
    private static volatile bool UserHasMouse, OnHold, PointerBusy;
    private static POINT Home;           // donde la IA lo dejó
    private static long LastTouch;

    private sealed class UserTookMouse : Exception { }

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
                if (Watched == session) StopWatching();
            }
            return true;
        }
        if (action == "begin")
        {
            lock (Sync) { if (!Cancelled.Contains(session)) StartWatching(session, data.TryGetProperty("scale", out var scale) ? scale.GetDouble() : 1); }
            return true;
        }
        if (action == "hold")
        {
            lock (Sync) { if (Watched == session) Hold(data.TryGetProperty("on", out var on) && on.GetBoolean()); }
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
            catch (UserTookMouse)
            {
                Program.Send(new { type = "computer", id, ok = false, user = true, error = "La persona está usando el mouse." });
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
        ThrowIfTaken();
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
                    Clicked();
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
                    if (i == 0) Clicked();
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
                // un texto corto se ve escribir, letra a letra; uno largo va por tandas para no tardar
                int pause = (int)Math.Clamp(2400.0 / text.Length, 1, 70), typed = 0;
                foreach (char character in text)
                {
                    token.ThrowIfCancellationRequested();
                    ThrowIfTaken();
                    Input(new INPUT { type = 1, u = new Union { ki = new KEYBDINPUT { wScan = character, dwFlags = 4 } } },
                          new INPUT { type = 1, u = new Union { ki = new KEYBDINPUT { wScan = character, dwFlags = 6 } } });
                    if (pause > 1 || ++typed % 8 == 0) await Task.Delay(pause, token);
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
        PointerBusy = true;
        try
        {
            if (!GetCursorPos(out var start)) throw new InvalidOperationException("No se puede leer el mouse.");
            double dx = x - start.x, dy = y - start.y, driftX = 0, driftY = 0;
            double lasts = Math.Clamp(380 + Math.Sqrt(dx * dx + dy * dy) / Scale * 0.95, 380, 1000);
            var expected = start;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            while (true)
            {
                token.ThrowIfCancellationRequested();
                if (!GetCursorPos(out var actual)) throw new InvalidOperationException("No se puede leer el mouse.");
                // se suma lo que lo desvías: un empujón suave también cuenta (uno o dos puntos son redondeo de Windows)
                int offX = actual.x - expected.x, offY = actual.y - expected.y;
                if (Math.Abs(offX) > 2 || Math.Abs(offY) > 2) { driftX += offX; driftY += offY; }
                if (Math.Abs(driftX) > TakePx || Math.Abs(driftY) > TakePx) { lock (Sync) Taken(actual); throw new UserTookMouse(); }
                double t = Math.Min(1, clock.Elapsed.TotalMilliseconds / lasts), k = t * t * (3 - 2 * t), bow = Math.Sin(k * Math.PI);
                // sale y llega despacio, por una curva suave: como lo movería una mano
                expected = t >= 1 ? new POINT { x = x, y = y } : new POINT
                {
                    x = Math.Clamp(start.x + (int)Math.Round(dx * k - dy * 0.09 * bow), left, left + width - 1),
                    y = Math.Clamp(start.y + (int)Math.Round(dy * k + dx * 0.05 * bow), top, top + height - 1),
                };
                if (!SetCursorPos(expected.x, expected.y)) throw new InvalidOperationException("Windows bloqueó el mouse en esta ventana.");
                Home = expected;
                if (t >= 1) return;
                await Task.Delay(8, token);
            }
        }
        finally { PointerBusy = false; }
    }

    // -------------------------------------------------------------------------
    //  ¿De quién es el mouse?
    // -------------------------------------------------------------------------

    private static void StartWatching(string session, double scale)
    {
        if (Watched == session) return;
        StopWatching();
        Watched = session;
        Scale = scale is >= 0.5 and <= 6 ? scale : 1;
        UserHasMouse = OnHold = false;
        GetCursorPos(out Home);
        AiCursor.Show(Scale);
        var cancel = WatchCancellation = new CancellationTokenSource();
        _ = Task.Run(() => Watch(session, cancel.Token));
    }

    private static void StopWatching()
    {
        WatchCancellation?.Cancel();
        WatchCancellation = null;
        Watched = "";
        UserHasMouse = OnHold = false;
        AiCursor.Hide();
    }

    private static async Task Watch(string session, CancellationToken token)
    {
        var seen = Home;
        while (!token.IsCancellationRequested)
        {
            try { await Task.Delay(WatchMs, token); } catch (OperationCanceledException) { return; }
            if (PointerBusy || !GetCursorPos(out var now)) continue;
            lock (Sync)
            {
                if (token.IsCancellationRequested || Watched != session || PointerBusy) continue;
                if (!UserHasMouse)
                {
                    if (Math.Abs(now.x - Home.x) > NudgePx || Math.Abs(now.y - Home.y) > NudgePx) { seen = now; Taken(now); }
                    continue;
                }
                if (now.x != seen.x || now.y != seen.y || Pressed(1) || Pressed(2) || Pressed(4)) { seen = now; LastTouch = Environment.TickCount64; }
                if (!OnHold && Environment.TickCount64 - LastTouch >= IdleMs) Returned(now);
            }
        }
    }

    private static void Taken(POINT at)
    {
        if (UserHasMouse || Watched == "") return;
        UserHasMouse = true;
        LastTouch = Environment.TickCount64;
        AiCursor.Hide();
        Program.Send(new { type = "computer", session = Watched, @event = "user", at.x, at.y });
    }

    private static void Returned(POINT at)
    {
        UserHasMouse = false;
        Home = at;
        AiCursor.Show(Scale);
        Program.Send(new { type = "computer", session = Watched, @event = "back", at.x, at.y });
    }

    /// <summary>La IA no responde: el mouse es tuyo sin que tengas que quitárselo.</summary>
    private static void Hold(bool on)
    {
        OnHold = on;
        if (!on) { LastTouch = Environment.TickCount64; return; } // vuelve a la IA cuando lo sueltes
        if (GetCursorPos(out var at)) Taken(at);
    }

    private static void ThrowIfTaken()
    {
        if (UserHasMouse) throw new UserTookMouse();
    }

    private static void Clicked()
    {
        AiCursor.Press();
        string session;
        lock (Sync) session = Watched;
        if (session != "") Program.Send(new { type = "computer", session, @event = "click", Home.x, Home.y });
    }

    private static bool Pressed(int button) => (GetAsyncKeyState(button) & 0x8000) != 0;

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
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
}
