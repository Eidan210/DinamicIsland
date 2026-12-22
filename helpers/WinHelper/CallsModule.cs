using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

namespace WinHelper;

/// <summary>Observa controles de llamada visibles; no lee audio, chats ni historiales.</summary>
internal static class CallsModule
{
    private static readonly ManualResetEvent StopEvent = new(false);
    private static readonly object Sync = new();
    private static Thread? _worker;
    private static IntPtr _window, _openWindow;
    private static string _id = "", _status = "idle", _app = "", _caller = "";
    private static int _missing;
    private delegate bool EnumWindowCallback(IntPtr hwnd, IntPtr extra);

    public static void Start()
    {
        if (_worker != null) return;
        _worker = new Thread(Watch) { IsBackground = true, Name = "Notch calls" };
        _worker.SetApartmentState(ApartmentState.MTA);
        _worker.Start();
    }
    public static void Stop() => StopEvent.Set();
    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "call-open") return false;
        IntPtr target;
        lock (Sync) target = _id == argument && _status != "idle" ? _openWindow : IntPtr.Zero;
        var ok = false;
        if (target != IntPtr.Zero && IsWindow(target))
        {
            if (IsIconic(target)) ShowWindowAsync(target, 9);
            ok = ActiveAppModule.FocusWindow(target);
        }
        Program.Send(new { type = "call-open-result", id = argument, ok });
        return true;
    }

    private static void Watch()
    {
        try
        {
            _ = AutomationElement.RootElement;
            Program.Send(new { type = "calls-status", status = "ok" });
            while (true)
            {
                // Un fallo puntual de UI Automation en un ciclo no debe parar la detección para siempre.
                try { Scan(); }
                catch (Exception ex) { Program.LogError($"Fallo al buscar llamadas: {ex.Message}"); }
                int waitMs;
                lock (Sync) waitMs = _status == "idle" ? 2250 : 1250;
                if (StopEvent.WaitOne(waitMs)) break;
            }
        }
        catch (Exception ex)
        {
            Program.LogError($"Detección de llamadas no disponible: {ex.Message}");
            Program.Send(new { type = "calls-status", status = "unavailable" });
        }
    }

    private static string? AppFor(string process) => process.ToLowerInvariant() switch
    {
        var s when s.StartsWith("whatsapp") => "WhatsApp",
        var s when s.StartsWith("discord") => "Discord",
        _ => null,
    };

    // De qué programa es cada ventana. Casi nunca cambia entre una revisión y la siguiente, así que se
    // recuerda en vez de preguntarlo a Windows cada vez. La clave es la ventana y su proceso: si Windows
    // reutiliza el número de un proceso, la ventana es otra. Se olvidan las que ya no están abiertas.
    private static Dictionary<(IntPtr Window, uint Pid), string> _names = new();
    private static Dictionary<(IntPtr Window, uint Pid), string> _seen = new();
    private static string ProcessOf(IntPtr hwnd, uint pid)
    {
        if (_seen.TryGetValue((hwnd, pid), out var name)) return name;
        if (!_names.TryGetValue((hwnd, pid), out name))
        {
            using var process = Process.GetProcessById((int)pid);
            name = process.ProcessName.ToLowerInvariant();
        }
        _seen[(hwnd, pid)] = name;
        return name;
    }

    private static void Scan()
    {
        // las de la revisión anterior siguen siendo válidas; las nuevas se van apuntando
        (_names, _seen) = (_seen, _names);
        _seen.Clear();
        var candidates = new List<(IntPtr Window, IntPtr OpenWindow, DetectedCall Call, string App)>();
        var windows = new List<IntPtr>();
        EnumWindows((hwnd, _) => { if (IsWindowVisible(hwnd)) windows.Add(hwnd); return true; }, IntPtr.Zero);
        foreach (var hwnd in windows)
        {
            try
            {
                GetWindowThreadProcessId(hwnd, out var pid);
                var processName = ProcessOf(hwnd, pid);
                var app = AppFor(processName);
                var toast = false;
                var title = "";
                if (app == null && processName is "shellexperiencehost" or "explorer" or "runtimebroker")
                {
                    var len = GetWindowTextLength(hwnd);
                    if (len is > 0 and < 128)
                    {
                        var titleBuffer = new StringBuilder(len + 1);
                        GetWindowText(hwnd, titleBuffer, titleBuffer.Capacity);
                        title = titleBuffer.ToString();
                        toast = title.Equals("New notification", StringComparison.OrdinalIgnoreCase)
                            || title.Equals("Nueva notificación", StringComparison.OrdinalIgnoreCase)
                            || title.Equals("Nuevo aviso", StringComparison.OrdinalIgnoreCase);
                    }
                }
                if (app == null && !toast) continue;
                if (app != null)
                {
                    var len = GetWindowTextLength(hwnd);
                    if (len > 0)
                    {
                        var titleBuffer = new StringBuilder(Math.Min(len + 1, 512));
                        GetWindowText(hwnd, titleBuffer, titleBuffer.Capacity);
                        title = titleBuffer.ToString();
                    }
                }
                var texts = ReadWindow(hwnd, toast, app);
                if (toast)
                {
                    var names = string.Join(" ", texts.Select(e => e.Name)).ToLowerInvariant();
                    app = new[] { "WhatsApp", "Discord" }.FirstOrDefault(a => names.Contains(a.ToLowerInvariant()));
                    if (app == null) continue;
                }
                var detected = CallDetection.Detect(texts, title, app!);
                if (detected != null)
                {
                    var openWindow = toast ? FindAppWindow(app!, windows) : hwnd;
                    candidates.Add((hwnd, openWindow, detected, app!));
                }
            }
            catch { /* La app puede cerrar la ventana mientras la consultamos. */ }
        }
        lock (Sync)
        {
            var candidate = candidates.OrderBy(c => c.Call.Status == "ringing" ? 0 : 1).ThenBy(c => c.Window == _window ? 0 : 1).FirstOrDefault();
            if (candidate.Call == null)
            {
                if (_status != "idle" && ++_missing >= 2) { _status = "idle";_window = _openWindow = IntPtr.Zero;_id = "";_app = "";_caller = "";Emit(); }
                return;
            }
            _missing = 0;
            var knownCaller = candidate.Call.Caller.Length > 0 && _caller.Length > 0;
            var newRinging = candidate.Call.Status == "ringing" && (_status == "active" || knownCaller && candidate.Call.Caller != _caller);
            var handoff = _status == "ringing" && candidate.Call.Status == "active" && (!knownCaller || candidate.Call.Caller == _caller);
            var continuing = _status != "idle" && candidate.App == _app && !newRinging && (candidate.Window == _window || knownCaller && candidate.Call.Caller == _caller || handoff);
            var caller = candidate.Call.Caller.Length > 0 ? candidate.Call.Caller : continuing ? _caller : "";
            var changed = !continuing || _status != candidate.Call.Status || caller != _caller || _window != candidate.Window || _openWindow != candidate.OpenWindow;
            if (!continuing) _id = Guid.NewGuid().ToString("N");
            _window = candidate.Window;_openWindow = candidate.OpenWindow;_status = candidate.Call.Status;_app = candidate.App;_caller = caller;
            if (changed) Emit();
        }
    }

    private static List<CallUiText> ReadWindow(IntPtr hwnd, bool toast, string? app)
    {
        var root = AutomationElement.FromHandle(hwnd);
        var cache = new CacheRequest();
        cache.Add(AutomationElement.NameProperty);cache.Add(AutomationElement.AutomationIdProperty);
        cache.Add(AutomationElement.ControlTypeProperty);cache.Add(AutomationElement.IsOffscreenProperty);
        cache.Add(AutomationElement.IsEnabledProperty);
        using (cache.Activate())
        {
            var elements = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
            if (elements.Count == 0 && app == "Discord")
            {
                // Chromium crea el árbol de accesibilidad de forma diferida. Consultar
                // su documento permite que la siguiente lectura vea también los avisos.
                var document = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
                document?.FindFirst(TreeScope.Children, Condition.TrueCondition);
                elements = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
            }
            var texts = new List<CallUiText>();
            var callButtons = new List<AutomationElement>();
            var minimized = IsIconic(hwnd);
            var compactDiscord = app == "Discord" && !minimized && GetWindowRect(hwnd, out var bounds) && bounds.Right - bounds.Left is > 0 and <= 800 && bounds.Bottom - bounds.Top is > 0 and <= 650;
            for (var index = 0; index < elements.Count; index++)
            {
                var info = elements[index].Cached;
                if (!info.IsEnabled) continue;
                var name = info.Name?.Trim() ?? "";
                if (name.Length is 0 or > 180) continue;
                var button = new CallUiText(name, true, info.AutomationId ?? "");
                if (info.IsOffscreen && !minimized && !(compactDiscord && CallDetection.IsCallControl(button))) continue;
                texts.Add(button);
                if (CallDetection.IsCallControl(button)) callButtons.Add(elements[index]);
            }
            if (callButtons.Count == 0) return texts;
            // Solo consulta texto dentro de un contenedor identificado como llamada.
            // Si la app no lo expone, muestra el nombre de la app, sin recorrer sus chats.
            var scopes = new HashSet<AutomationElement>();
            if (toast || compactDiscord && callButtons.Count >= 2) scopes.Add(root);
            foreach (var callButton in callButtons)
            {
                AutomationElement? scope = callButton;
                for (var depth = 0; depth < 12; depth++)
                {
                    scope = TreeWalker.ControlViewWalker.GetParent(scope);
                    if (scope == null || scope == root || scope.Current.ControlType == ControlType.Document) break;
                    var name = scope.Current.Name ?? "";
                    var id = scope.Current.AutomationId ?? "";
                    if (!System.Text.RegularExpressions.Regex.IsMatch(name + " " + id, @"call|llamad|incoming|ringing", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) continue;
                    if (scopes.Add(scope) && name.Length > 0) texts.Add(new CallUiText(name));
                    break;
                }
            }
            foreach (var callScope in scopes.Take(8))
            {
                var labels = callScope.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
                for (var index = 0; index < Math.Min(24, labels.Count); index++)
                {
                    var info = labels[index].Cached;
                    if ((!info.IsOffscreen || minimized || compactDiscord) && info.Name?.Length is > 0 and <= 180) texts.Add(new CallUiText(info.Name, false, info.AutomationId ?? ""));
                }
            }
            return texts;
        }
    }
    private static IntPtr FindAppWindow(string app, List<IntPtr> windows)
    {
        foreach (var hwnd in windows)
        {
            try { GetWindowThreadProcessId(hwnd, out var pid);using var process = Process.GetProcessById((int)pid);if (AppFor(process.ProcessName) == app) return hwnd; }
            catch { }
        }
        return IntPtr.Zero;
    }
    private static void Emit() => Program.Send(new { type = "call", status = _status, id = _id, app = _app, caller = _caller, canOpen = _openWindow != IntPtr.Zero });

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowCallback callback, IntPtr extra);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)] private struct WindowBounds { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out WindowBounds bounds);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextLength(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr hwnd, int command);
}
