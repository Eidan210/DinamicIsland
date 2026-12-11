// =============================================================================
//  QuickControlsModule.cs — Control rápido (Michi Premium)
// -----------------------------------------------------------------------------
//  Volumen de cada app que suena y el Bluetooth del PC.
//    stdin  ← "app-volumes"                 → {"type":"app-volumes","apps":[{pid,name,volume,muted,active}]}
//             "app-volume <pid> <0-100>"     → cambia el volumen de esa app (y responde con la lista)
//             "app-mute <pid> on|off"        → la silencia o le quita el silencio
//             "bluetooth get|on|off"         → {"type":"bluetooth","available":true,"on":false,"ok":true}
//  Solo toca el volumen de las sesiones de audio de la salida predeterminada y
//  la radio Bluetooth (como el botón del centro de actividades). No graba nada.
// =============================================================================

using System.Diagnostics;
using NAudio.CoreAudioApi;
using Windows.Devices.Radios;

namespace WinHelper;

internal static class QuickControlsModule
{
    public static async Task<bool> TryRunCommandAsync(string command, string? argument)
    {
        switch (command)
        {
            case "app-volumes":
                SendApps();
                return true;
            case "app-volume":
            {
                var parts = (argument ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length == 2 && uint.TryParse(parts[0], out var pid) && int.TryParse(parts[1], out var value))
                    WithSession(pid, session => session.SimpleAudioVolume.Volume = Math.Clamp(value, 0, 100) / 100f);
                SendApps();
                return true;
            }
            case "app-mute":
            {
                var parts = (argument ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length == 2 && uint.TryParse(parts[0], out var pid))
                    WithSession(pid, session => session.SimpleAudioVolume.Mute = parts[1] == "on");
                SendApps();
                return true;
            }
            case "bluetooth":
                await Bluetooth(argument?.Trim().ToLowerInvariant() ?? "get");
                return true;
            default:
                return false;
        }
    }

    private static void WithSession(uint pid, Action<AudioSessionControl> change)
    {
        try
        {
            using var enumerator = new MMDeviceEnumerator();
            using var device = enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            var sessions = device.AudioSessionManager.Sessions;
            for (var i = 0; i < sessions.Count; i++)
            {
                var session = sessions[i];
                if (session.GetProcessID == pid) change(session);
            }
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo cambiar el volumen de la app: " + ex.Message);
        }
    }

    private static string AppName(AudioSessionControl session, uint pid)
    {
        if (session.IsSystemSoundsSession) return "Sonidos del sistema";
        try
        {
            using var process = Process.GetProcessById((int)pid);
            var description = process.MainModule?.FileVersionInfo.FileDescription;
            if (!string.IsNullOrWhiteSpace(description)) return description.Trim();
            return process.ProcessName;
        }
        catch
        {
            return string.IsNullOrWhiteSpace(session.DisplayName) ? $"App {pid}" : session.DisplayName;
        }
    }

    private static void SendApps()
    {
        var apps = new List<object>();
        try
        {
            using var enumerator = new MMDeviceEnumerator();
            using var device = enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            device.AudioSessionManager.RefreshSessions();
            var sessions = device.AudioSessionManager.Sessions;
            var seen = new HashSet<uint>();
            for (var i = 0; i < sessions.Count; i++)
            {
                var session = sessions[i];
                if (session.State == NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateExpired) continue;
                var pid = session.GetProcessID;
                if (!seen.Add(pid)) continue;
                apps.Add(new
                {
                    pid,
                    name = AppName(session, pid),
                    volume = (int)Math.Round(session.SimpleAudioVolume.Volume * 100),
                    muted = session.SimpleAudioVolume.Mute,
                    active = session.State == NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateActive,
                    system = session.IsSystemSoundsSession,
                });
            }
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo leer el volumen de las apps: " + ex.Message);
        }
        Program.Send(new { type = "app-volumes", apps });
    }

    private static async Task Bluetooth(string action)
    {
        try
        {
            var access = await Radio.RequestAccessAsync();
            var radios = await Radio.GetRadiosAsync();
            var radio = radios.FirstOrDefault(r => r.Kind == RadioKind.Bluetooth);
            if (radio is null)
            {
                Program.Send(new { type = "bluetooth", available = false, on = false, ok = action == "get" });
                return;
            }
            var ok = true;
            if (action is "on" or "off")
            {
                var result = access == RadioAccessStatus.Allowed
                    ? await radio.SetStateAsync(action == "on" ? RadioState.On : RadioState.Off)
                    : RadioAccessStatus.DeniedByUser;
                ok = result == RadioAccessStatus.Allowed;
            }
            Program.Send(new { type = "bluetooth", available = true, on = radio.State == RadioState.On, ok });
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo usar el Bluetooth: " + ex.Message);
            Program.Send(new { type = "bluetooth", available = false, on = false, ok = false });
        }
    }
}
