// =============================================================================
//  PrivacyModule.cs — ¿Alguien está usando el micrófono o la cámara?
// -----------------------------------------------------------------------------
//  Windows anota en el registro cada app que usa el micrófono o la cámara
//  (CapabilityAccessManager\ConsentStore\microphone y \webcam). Mientras una
//  app lo usa, su LastUsedTimeStop vale 0. Michi lo lee para pintar el punto
//  naranja (micrófono) o verde (cámara) junto a la isla, como el teléfono.
//
//  Sin sondeos: espera a que esas claves cambien (RegNotifyChangeKeyValue) y
//  solo entonces vuelve a leer. Si eso fallara, revisa cada 4 segundos.
//  El propio Michi no cuenta (su dictado y «Hey Michi» no encienden el punto).
//
//  Salida JSON hacia Electron (solo cuando cambia):
//    {"type":"privacy","mic":true,"cam":false,"micApps":["Discord"],"camApps":[]}
// =============================================================================

using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace WinHelper;

internal static class PrivacyModule
{
    private const string Root = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    private const int RegNotifyChangeName = 0x1;
    private const int RegNotifyChangeLastSet = 0x4;
    private const uint WaitTimeout = 0x102;

    private static Thread? _thread;
    private static string _last = "";

    public static void Start()
    {
        if (_thread != null) return;
        _thread = new Thread(Run) { IsBackground = true, Name = "Privacy", Priority = ThreadPriority.BelowNormal };
        _thread.Start();
    }

    private static void Run()
    {
        try { Publish(); } catch (Exception ex) { Program.LogError($"Privacidad: {ex.Message}"); }
        using var micEvent = new AutoResetEvent(false);
        using var camEvent = new AutoResetEvent(false);
        while (true)
        {
            var watching = Watch("microphone", micEvent) & Watch("webcam", camEvent);
            // espera un cambio (o 4 s si no se pudo vigilar)
            WaitHandle.WaitAny(new WaitHandle[] { micEvent, camEvent }, watching ? 60_000 : 4_000);
            Thread.Sleep(150); // varias claves cambian juntas: una sola lectura
            try { Publish(); } catch (Exception ex) { Program.LogError($"Privacidad: {ex.Message}"); }
        }
    }

    // Vigila una clave (y sus subclaves) una vez; RegNotifyChangeKeyValue avisa con el evento.
    private static readonly Dictionary<string, RegistryKey> Watched = new();
    private static bool Watch(string capability, AutoResetEvent signal)
    {
        try
        {
            if (!Watched.TryGetValue(capability, out var key))
            {
                key = Registry.CurrentUser.OpenSubKey($@"{Root}\{capability}", false)!;
                if (key == null) return false;
                Watched[capability] = key;
            }
            var rc = RegNotifyChangeKeyValue(key.Handle.DangerousGetHandle(), true, RegNotifyChangeName | RegNotifyChangeLastSet,
                signal.SafeWaitHandle.DangerousGetHandle(), true);
            return rc == 0;
        }
        catch { return false; }
    }

    private static void Publish()
    {
        var mic = InUse("microphone");
        var cam = InUse("webcam");
        var payload = new { type = "privacy", mic = mic.Count > 0, cam = cam.Count > 0, micApps = mic, camApps = cam };
        var key = string.Join("|", mic) + "#" + string.Join("|", cam);
        if (key == _last) return;
        _last = key;
        Program.Send(payload);
    }

    // Apps que lo están usando ahora (LastUsedTimeStart > 0 y LastUsedTimeStop == 0), sin Michi.
    private static List<string> InUse(string capability)
    {
        var apps = new List<string>();
        using var cap = Registry.CurrentUser.OpenSubKey($@"{Root}\{capability}", false);
        if (cap == null) return apps;
        void Check(RegistryKey parent, string name)
        {
            using var app = parent.OpenSubKey(name, false);
            if (app == null) return;
            var start = app.GetValue("LastUsedTimeStart") is long s ? s : 0;
            var stop = app.GetValue("LastUsedTimeStop") is long e ? e : -1;
            if (start <= 0 || stop != 0) return;
            var label = Pretty(name);
            if (IsMichi(label)) return;
            if (!apps.Contains(label)) apps.Add(label);
        }
        foreach (var name in cap.GetSubKeyNames())
        {
            if (name == "NonPackaged")
            {
                using var np = cap.OpenSubKey(name, false);
                if (np != null) foreach (var exe in np.GetSubKeyNames()) Check(np, exe);
            }
            else Check(cap, name);
        }
        return apps;
    }

    // «C:#Program Files#Discord#Discord.exe» → «Discord»; «Microsoft.WindowsCamera_8wekyb3d8bbwe» → «WindowsCamera»
    private static string Pretty(string name)
    {
        var s = name.Replace('#', '\\');
        var file = Path.GetFileNameWithoutExtension(s);
        if (!string.IsNullOrEmpty(file) && s.Contains('\\')) return file;
        var pkg = name.Split('_')[0];
        var dot = pkg.LastIndexOf('.');
        return dot >= 0 ? pkg[(dot + 1)..] : pkg;
    }

    private static bool IsMichi(string label)
    {
        var self = Path.GetFileNameWithoutExtension(Environment.ProcessPath ?? "");
        return label.Equals("Michi", StringComparison.OrdinalIgnoreCase)
            || label.Equals("WinHelper", StringComparison.OrdinalIgnoreCase)
            || label.Equals("electron", StringComparison.OrdinalIgnoreCase)
            || (!string.IsNullOrEmpty(self) && label.Equals(self, StringComparison.OrdinalIgnoreCase));
    }

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern int RegNotifyChangeKeyValue(IntPtr hKey, bool watchSubtree, int notifyFilter, IntPtr hEvent, bool asynchronous);
}
