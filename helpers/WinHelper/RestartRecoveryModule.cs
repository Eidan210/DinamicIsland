// =============================================================================
//  RestartRecoveryModule.cs — Reapertura tras reinicios de Windows Update
// -----------------------------------------------------------------------------
//  Registra Notch ante el Restart Manager de Windows (RegisterApplicationRestart)
//  con RESTART_NO_CRASH | RESTART_NO_HANG para que Windows lo reabra solamente
//  después de actualizaciones del sistema o reinicios ordenados, nunca por fallo.
//  Cuando el usuario cierra Notch manualmente, Electron manda "unregister-restart".
// =============================================================================

using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace WinHelper;

internal static class RestartRecoveryModule
{
    private const string RelaunchFlag = "--relaunch-notch";
    // Restart Manager: no relanzar tras bloqueo o cierre inesperado; sí tras patch (Windows Update) o reboot.
    private const uint RestartNoCrash = 0x1;
    private const uint RestartNoHang = 0x2;

    private sealed record RelaunchTarget(string Exe, string[]? Args);

    public static bool TryHandleRelaunchArgs(string[] args)
    {
        for (var i = 0; i < args.Length; i++)
        {
            if (!string.Equals(args[i], RelaunchFlag, StringComparison.OrdinalIgnoreCase)) continue;
            var encoded = i + 1 < args.Length ? args[i + 1] : null;
            if (!string.IsNullOrWhiteSpace(encoded))
            {
                RelaunchNotch(encoded);
            }
            return true;
        }
        return false;
    }

    public static bool TryRunCommand(string command, string? argument)
    {
        switch (command)
        {
            case "register-restart":
                Register(argument);
                return true;
            case "unregister-restart":
                Unregister();
                return true;
            default:
                return false;
        }
    }

    private static void Register(string? payloadJson)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(payloadJson)) return;
            var target = JsonSerializer.Deserialize<RelaunchTarget>(payloadJson, new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true,
            });
            if (target is null || string.IsNullOrWhiteSpace(target.Exe) || !File.Exists(target.Exe)) return;

            var normalizedJson = JsonSerializer.Serialize(new RelaunchTarget(target.Exe, target.Args ?? []));
            var encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes(normalizedJson));
            // Limitación de RegisterApplicationRestart: línea de comandos compacta (< 1024 caracteres).
            if (encoded.Length > 900) return;

            var hr = RegisterApplicationRestart($"{RelaunchFlag} {encoded}", RestartNoCrash | RestartNoHang);
            if (hr != 0) Program.LogError($"RegisterApplicationRestart devolvió 0x{hr:X8}");
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo registrar reapertura automática: " + ex.Message);
        }
    }

    public static void Unregister()
    {
        try
        {
            UnregisterApplicationRestart();
        }
        catch
        {
            // En cierres del sistema no pasa nada si ya se había limpiado.
        }
    }

    private static void RelaunchNotch(string encoded)
    {
        try
        {
            var json = Encoding.UTF8.GetString(Convert.FromBase64String(encoded));
            var target = JsonSerializer.Deserialize<RelaunchTarget>(json, new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true,
            });
            if (target is null || string.IsNullOrWhiteSpace(target.Exe) || !File.Exists(target.Exe)) return;

            var startInfo = new ProcessStartInfo
            {
                FileName = target.Exe,
                WorkingDirectory = Path.GetDirectoryName(target.Exe) ?? Environment.CurrentDirectory,
                UseShellExecute = false,
            };
            var hasHidden = false;
            if (target.Args is not null)
            {
                foreach (var arg in target.Args)
                {
                    if (string.IsNullOrWhiteSpace(arg)) continue;
                    if (string.Equals(arg, "--hidden", StringComparison.OrdinalIgnoreCase)) hasHidden = true;
                    startInfo.ArgumentList.Add(arg);
                }
            }
            if (!hasHidden) startInfo.ArgumentList.Add("--hidden");
            Process.Start(startInfo);
        }
        catch (Exception ex)
        {
            Program.LogError("Error relanzando Notch tras reinicio: " + ex.Message);
        }
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegisterApplicationRestart(string? pwzCommandline, uint dwFlags);

    [DllImport("kernel32.dll")]
    private static extern int UnregisterApplicationRestart();
}
