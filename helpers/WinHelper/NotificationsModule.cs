// =============================================================================
//  NotificationsModule.cs — Escucha híbrida reactiva de notificaciones de Windows
// -----------------------------------------------------------------------------
//  Captura notificaciones del sistema en tiempo real SIN requerir paquete MSIX
//  y con consumo nulo (0% CPU) en reposo:
//    1. FileSystemWatcher reactivo sobre %LOCALAPPDATA%\Microsoft\Windows\Notifications
//       (wpndatabase.db / wpndatabase.db-wal) leyendo solo lectura con winsqlite3.dll.
//    2. WinRT UserNotificationListener (oportunista si Windows lo concede).
//    3. Estado unificado con FullscreenModule (QUNS_QUIET_TIME / pantalla completa),
//       WNF de No Molestar (Windows 11) y ajustes globales/por app del sistema.
//
//  Órdenes: notifications on | notifications off | notifications status
//  Salida:
//    {"type":"notifications-status","state":"on|off|error",...}
//    {"type":"windows-notification","id":...,"appId":"...","appName":"...","title":"...","body":"...","icon":"data:image/png;base64,...","timestamp":...,"dndActive":false,"appMuted":false}
// =============================================================================

using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Text;
using System.Xml.Linq;
using Microsoft.Win32;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace WinHelper;

internal static class NotificationsModule
{
    private const int SqliteOk = 0;
    private const int SqliteRow = 100;
    private const int SqliteOpenReadOnly = 0x00000001;
    private const int SqliteOpenUri = 0x00000040;
    private const int MaxIconCacheEntries = 48;
    private const int MaxRecentSeenEntries = 64;
    private const int DebounceMs = 100;

    // WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED (Windows 10/11 Focus Assist / DND)
    private static readonly ulong WnfQuietHoursProfile = 0x0D83063EA3BC1035;

    private sealed record CachedAppMeta(string DisplayName, string IconDataUrl);

    private static readonly object StateLock = new();
    private static readonly ConcurrentDictionary<string, CachedAppMeta> AppCache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly Dictionary<string, long> RecentSeen = new(StringComparer.Ordinal);

    private static FileSystemWatcher? _watcher;
    private static System.Threading.Timer? _debounceTimer;
    private static UserNotificationListener? _winrtListener;
    private static bool _winrtSubscribed;

    private static volatile bool _enabled;
    private static volatile bool _fullscreenActive;
    private static volatile bool _quietTimeActive;
    private static long _lastSeenOrder;
    private static string _dbPath = "";
    private static string _dbUri = "";
    private static int _processingFlag;

    public static void Start()
    {
        // En reposo espera la orden "notifications on" de Electron.
    }

    public static void Stop()
    {
        DisableInternal();
    }

    public static void OnSystemStateChanged(bool isFullscreen, bool isQuietTime)
    {
        _fullscreenActive = isFullscreen;
        _quietTimeActive = isQuietTime;
    }

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "notifications") return false;
        var subParts = argument?.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var sub = subParts != null && subParts.Length > 0 ? subParts[0].ToLowerInvariant() : "";
        var subArg = subParts != null && subParts.Length > 1 ? subParts[1] : null;
        switch (sub)
        {
            case "on":
                Enable();
                break;
            case "off":
                Disable();
                break;
            case "status":
                EmitStatus();
                break;
            case "selftest":
                RunSelfTest(subArg);
                break;
            default:
                Program.LogError("Uso: notifications on | notifications off | notifications status");
                break;
        }
        return true;
    }

    private static void RunSelfTest(string? json)
    {
        string xml = "<toast><visual><binding template=\"ToastGeneric\"><text>Sherly</text><text>See you at 3 PM!</text></binding></visual></toast>";
        string appId = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App";
        if (!string.IsNullOrWhiteSpace(json))
        {
            try
            {
                using var doc = System.Text.Json.JsonDocument.Parse(json);
                if (doc.RootElement.TryGetProperty("xml", out var xProp) && xProp.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    xml = xProp.GetString() ?? xml;
                }
                if (doc.RootElement.TryGetProperty("appId", out var aProp) && aProp.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    appId = aProp.GetString() ?? appId;
                }
            }
            catch { }
        }
        bool ok = TryParseToastXml(xml, out var title, out var body, out var logoPath, out var suppressPopup);
        Program.Send(new
        {
            type = "notifications-selftest",
            ok,
            appId,
            appName = FriendlyAppId(appId),
            title,
            body,
            logoPath,
            suppressPopup,
        });
    }

    private static void EmitStatus()
    {
        Program.Send(new
        {
            type = "notifications-status",
            state = _enabled ? "on" : "off",
            dbAvailable = !string.IsNullOrEmpty(_dbPath) && File.Exists(_dbPath),
            winrtAvailable = _winrtSubscribed,
            dndActive = IsSystemDndOrDisabled(),
        });
    }

    private static void Enable()
    {
        lock (StateLock)
        {
            if (_enabled)
            {
                EmitStatus();
                return;
            }
            _enabled = true;
        }

        try
        {
            var notifDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Microsoft", "Windows", "Notifications");
            _dbPath = Path.Combine(notifDir, "wpndatabase.db");
            _dbUri = "file:///" + _dbPath.Replace('\\', '/') + "?mode=ro";

            // Punto de partida: no reproducir historial antiguo previo al arranque de Notch
            _lastSeenOrder = QueryMaxToastOrder();

            if (Directory.Exists(notifDir))
            {
                _debounceTimer ??= new System.Threading.Timer(_ => ProcessDatabaseChanges(), null, Timeout.Infinite, Timeout.Infinite);
                var watcher = new FileSystemWatcher(notifDir)
                {
                    NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.CreationTime | NotifyFilters.FileName,
                    IncludeSubdirectories = false,
                    EnableRaisingEvents = true,
                };
                watcher.Changed += OnNotificationsDirectoryChanged;
                watcher.Created += OnNotificationsDirectoryChanged;
                watcher.Renamed += OnNotificationsDirectoryChanged;
                _watcher = watcher;
            }

            TryAttachWinRtListener();
            EmitStatus();
        }
        catch (Exception ex)
        {
            Program.LogError("Error activando NotificationsModule: " + ex.Message);
            Program.Send(new { type = "notifications-status", state = "error", message = ex.Message });
        }
    }

    private static void Disable()
    {
        DisableInternal();
        EmitStatus();
    }

    private static void DisableInternal()
    {
        lock (StateLock)
        {
            _enabled = false;
            try
            {
                if (_watcher != null)
                {
                    _watcher.EnableRaisingEvents = false;
                    _watcher.Changed -= OnNotificationsDirectoryChanged;
                    _watcher.Created -= OnNotificationsDirectoryChanged;
                    _watcher.Renamed -= OnNotificationsDirectoryChanged;
                    _watcher.Dispose();
                    _watcher = null;
                }
            }
            catch { }

            try
            {
                _debounceTimer?.Dispose();
                _debounceTimer = null;
            }
            catch { }

            if (_winrtListener != null && _winrtSubscribed)
            {
                try { _winrtListener.NotificationChanged -= OnWinRtNotificationChanged; } catch { }
            }
            _winrtSubscribed = false;
        }
    }

    private static void TryAttachWinRtListener()
    {
        try
        {
            var listener = UserNotificationListener.Current;
            if (listener == null) return;
            var access = listener.GetAccessStatus();
            if (access != UserNotificationListenerAccessStatus.Allowed) return;

            _winrtListener = listener;
            if (!_winrtSubscribed)
            {
                listener.NotificationChanged += OnWinRtNotificationChanged;
                _winrtSubscribed = true;
            }
        }
        catch
        {
            // Sin identidad MSIX o bloqueado por privacidad: el canal wpndatabase.db sigue activo.
            _winrtSubscribed = false;
        }
    }

    private static void OnNotificationsDirectoryChanged(object sender, FileSystemEventArgs e)
    {
        if (!_enabled) return;
        var name = e.Name ?? "";
        if (!name.StartsWith("wpndatabase.db", StringComparison.OrdinalIgnoreCase)) return;

        try
        {
            _debounceTimer?.Change(DebounceMs, Timeout.Infinite);
        }
        catch { }
    }

    private static void OnWinRtNotificationChanged(UserNotificationListener sender, UserNotificationChangedEventArgs args)
    {
        if (!_enabled || args.ChangeKind != UserNotificationChangedKind.Added) return;
        _ = Task.Run(async () =>
        {
            try
            {
                var notif = sender.GetNotification(args.UserNotificationId);
                if (notif == null) return;

                string appId = "";
                string appName = "";
                string iconDataUrl = "";

                try
                {
                    appId = notif.AppInfo?.AppUserModelId ?? "";
                    appName = notif.AppInfo?.DisplayInfo?.DisplayName ?? "";
                    if (IsOwnNotchApp(appId, appName)) return;

                    var logoRef = notif.AppInfo?.DisplayInfo?.GetLogo(new Windows.Foundation.Size(48, 48));
                    if (logoRef != null)
                    {
                        iconDataUrl = await ReadStreamReferenceAsPngDataUrlAsync(logoRef);
                    }
                }
                catch { }

                string title = "";
                string body = "";
                try
                {
                    var binding = notif.Notification?.Visual?.GetBinding(KnownNotificationBindings.ToastGeneric);
                    var texts = binding?.GetTextElements();
                    if (texts != null)
                    {
                        var list = texts.Select(t => t.Text?.Trim() ?? "").Where(s => !string.IsNullOrEmpty(s)).ToList();
                        if (list.Count > 0) title = list[0];
                        if (list.Count > 1) body = string.Join(" · ", list.Skip(1));
                    }
                }
                catch { }

                if (string.IsNullOrWhiteSpace(title) && string.IsNullOrWhiteSpace(body)) return;

                if (string.IsNullOrEmpty(iconDataUrl) && !string.IsNullOrEmpty(appId))
                {
                    var cached = ResolveAppMeta(appId, null, appName);
                    if (string.IsNullOrEmpty(appName)) appName = cached.DisplayName;
                    iconDataUrl = cached.IconDataUrl;
                }
                else if (!string.IsNullOrEmpty(appId) && !string.IsNullOrEmpty(appName))
                {
                    CacheAppMeta(appId, new CachedAppMeta(appName, iconDataUrl));
                }

                PublishIfNew(
                    notifId: (long)notif.Id,
                    appId: appId,
                    appName: string.IsNullOrWhiteSpace(appName) ? FriendlyAppId(appId) : appName,
                    title: title,
                    body: body,
                    iconDataUrl: iconDataUrl,
                    appMuted: false
                );
            }
            catch
            {
                // El canal de base de datos recoge cualquier notificación si WinRT falla sin MSIX.
            }
        });
    }

    private static void ProcessDatabaseChanges()
    {
        if (!_enabled || string.IsNullOrEmpty(_dbPath) || !File.Exists(_dbPath)) return;
        if (Interlocked.Exchange(ref _processingFlag, 1) == 1) return;

        try
        {
            if (!TryOpenDb(out var db)) return;
            try
            {
                long maxOrder = QueryMaxToastOrderInternal(db);
                if (maxOrder < _lastSeenOrder)
                {
                    // La base de datos se reinició o compactó: resincronizar sin inundar
                    _lastSeenOrder = maxOrder;
                    return;
                }
                if (maxOrder == _lastSeenOrder) return;

                const string sql =
                    "SELECT n.[Order], n.Id, h.PrimaryId, h.ParentId, n.Payload, " +
                    "  (SELECT AssetValue FROM HandlerAssets a WHERE a.HandlerId = h.RecordId AND a.AssetKey = 'DisplayName' LIMIT 1) AS AssetName, " +
                    "  (SELECT Value FROM HandlerSettings s WHERE s.HandlerId = h.RecordId AND s.SettingKey = 's:toast' LIMIT 1) AS ToastSetting " +
                    "FROM Notification n " +
                    "JOIN NotificationHandler h ON n.HandlerId = h.RecordId " +
                    "WHERE n.[Order] > ?1 AND n.Type = 'toast' " +
                    "ORDER BY n.[Order] ASC " +
                    "LIMIT 16;";

                if (!Prepare(db, sql, out var stmt)) return;
                try
                {
                    sqlite3_bind_int64(stmt, 1, _lastSeenOrder);
                    while (sqlite3_step(stmt) == SqliteRow)
                    {
                        long order = sqlite3_column_int64(stmt, 0);
                        if (order > _lastSeenOrder) _lastSeenOrder = order;

                        long notifId = sqlite3_column_int64(stmt, 1);
                        string primaryId = ColumnText(stmt, 2);
                        string parentId = ColumnText(stmt, 3);
                        byte[]? payloadBytes = ColumnBlob(stmt, 4);
                        string assetName = ColumnText(stmt, 5);
                        int toastSetting = sqlite3_column_type(stmt, 6) == 5 /* SQLITE_NULL */ ? 1 : (int)sqlite3_column_int64(stmt, 6);

                        if (IsOwnNotchApp(primaryId, assetName)) continue;
                        if (payloadBytes == null || payloadBytes.Length == 0) continue;

                        var xml = Encoding.UTF8.GetString(payloadBytes);
                        if (!TryParseToastXml(xml, out var title, out var body, out var logoOverridePath, out var suppressPopup))
                        {
                            continue;
                        }
                        if (suppressPopup) continue;
                        if (string.IsNullOrWhiteSpace(title) && string.IsNullOrWhiteSpace(body)) continue;

                        var meta = ResolveAppMeta(primaryId, parentId, assetName);
                        string iconDataUrl = "";
                        if (!string.IsNullOrEmpty(logoOverridePath))
                        {
                            iconDataUrl = LoadLocalImageAsPngDataUrl(logoOverridePath);
                        }
                        if (string.IsNullOrEmpty(iconDataUrl))
                        {
                            iconDataUrl = meta.IconDataUrl;
                        }

                        PublishIfNew(
                            notifId: notifId,
                            appId: primaryId,
                            appName: meta.DisplayName,
                            title: title,
                            body: body,
                            iconDataUrl: iconDataUrl,
                            appMuted: toastSetting == 0
                        );
                    }
                }
                finally
                {
                    sqlite3_finalize(stmt);
                }
            }
            finally
            {
                sqlite3_close_v2(db);
            }
        }
        catch (Exception ex)
        {
            Program.LogError("Error leyendo notificaciones de Windows: " + ex.Message);
        }
        finally
        {
            Interlocked.Exchange(ref _processingFlag, 0);
        }
    }

    private static void PublishIfNew(
        long notifId,
        string appId,
        string appName,
        string title,
        string body,
        string iconDataUrl,
        bool appMuted)
    {
        if (!_enabled) return;

        long now = Program.Now();
        string idKey = $"id:{notifId}";
        string sigKey = $"sig:{appId}|{title}|{body}";

        lock (StateLock)
        {
            if (RecentSeen.TryGetValue(idKey, out var seenAt) && now - seenAt < 10_000) return;
            if (RecentSeen.TryGetValue(sigKey, out var sigAt) && now - sigAt < 5_000) return;

            if (RecentSeen.Count >= MaxRecentSeenEntries)
            {
                var expired = RecentSeen.Where(kv => now - kv.Value > 15_000).Select(kv => kv.Key).ToList();
                foreach (var k in expired) RecentSeen.Remove(k);
                if (RecentSeen.Count >= MaxRecentSeenEntries) RecentSeen.Clear();
            }

            RecentSeen[idKey] = now;
            RecentSeen[sigKey] = now;
        }

        bool dndActive = IsSystemDndOrDisabled();
        Program.Send(new
        {
            type = "windows-notification",
            id = notifId,
            appId = appId ?? "",
            appName = string.IsNullOrWhiteSpace(appName) ? "Windows" : appName,
            title = title ?? "",
            body = body ?? "",
            icon = iconDataUrl ?? "",
            timestamp = now,
            dndActive,
            appMuted,
        });
    }

    internal static bool TryParseToastXml(
        string xml,
        out string title,
        out string body,
        out string logoOverridePath,
        out bool suppressPopup)
    {
        title = "";
        body = "";
        logoOverridePath = "";
        suppressPopup = false;

        if (string.IsNullOrWhiteSpace(xml)) return false;

        try
        {
            var doc = XDocument.Parse(xml, LoadOptions.None);
            var root = doc.Root;
            if (root == null) return false;

            var suppressAttr = root.Attribute("suppressPopup")?.Value;
            if (string.Equals(suppressAttr, "true", StringComparison.OrdinalIgnoreCase))
            {
                suppressPopup = true;
            }

            var bindings = root.Descendants().Where(e => e.Name.LocalName == "binding").ToList();
            var primaryScope = bindings.FirstOrDefault(b =>
                    string.Equals(b.Attribute("template")?.Value, "ToastGeneric", StringComparison.OrdinalIgnoreCase))
                ?? bindings.FirstOrDefault()
                ?? root;

            var texts = new List<string>();
            string attribution = "";
            string headerTitle = root.Descendants()
                .FirstOrDefault(e => e.Name.LocalName == "header")
                ?.Attribute("title")?.Value?.Trim() ?? "";

            foreach (var el in primaryScope.Descendants())
            {
                var localName = el.Name.LocalName;
                if (localName == "text")
                {
                    var val = (el.Value ?? "").Trim();
                    if (string.IsNullOrEmpty(val)) continue;
                    var placement = el.Attribute("placement")?.Value ?? "";
                    if (string.Equals(placement, "attribution", StringComparison.OrdinalIgnoreCase))
                    {
                        if (string.IsNullOrEmpty(attribution)) attribution = val;
                    }
                    else
                    {
                        texts.Add(val);
                    }
                }
                else if (localName == "image" && string.IsNullOrEmpty(logoOverridePath))
                {
                    var placement = el.Attribute("placement")?.Value ?? "";
                    if (string.Equals(placement, "appLogoOverride", StringComparison.OrdinalIgnoreCase))
                    {
                        logoOverridePath = el.Attribute("src")?.Value?.Trim() ?? "";
                    }
                }
            }

            if (texts.Count > 0)
            {
                title = texts[0];
                if (texts.Count > 1)
                {
                    var firstTitle = title;
                    body = string.Join(" · ", texts.Skip(1)
                        .Where(s => !string.Equals(s, firstTitle, StringComparison.Ordinal))
                        .Distinct(StringComparer.Ordinal));
                }
                else if (!string.IsNullOrEmpty(attribution))
                {
                    body = attribution;
                }
                else if (!string.IsNullOrEmpty(headerTitle) && !string.Equals(headerTitle, title, StringComparison.Ordinal))
                {
                    body = title;
                    title = headerTitle;
                }
            }
            else if (!string.IsNullOrEmpty(headerTitle))
            {
                title = headerTitle;
                body = attribution;
            }
            else if (!string.IsNullOrEmpty(attribution))
            {
                title = attribution;
            }

            return true;
        }
        catch
        {
            return false;
        }
    }

    private static bool IsOwnNotchApp(string? appId, string? appName)
    {
        if (!string.IsNullOrWhiteSpace(appId))
        {
            if (appId.Equals("com.eidancuadros.notch", StringComparison.OrdinalIgnoreCase)) return true;
            if (appId.Equals("Michi", StringComparison.OrdinalIgnoreCase) || appId.Equals("Notch", StringComparison.OrdinalIgnoreCase)) return true;
        }
        if (!string.IsNullOrWhiteSpace(appName) && (appName.Equals("Michi", StringComparison.OrdinalIgnoreCase) || appName.Equals("Notch", StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }
        return false;
    }

    internal static bool IsSystemDndOrDisabled()
    {
        if (_fullscreenActive || _quietTimeActive) return true;

        try
        {
            using var notifKey = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings");
            if (notifKey?.GetValue("NOC_GLOBAL_SETTING_TOASTS_ENABLED") is int globalEnabled && globalEnabled == 0)
            {
                return true;
            }

            using var pushKey = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\PushNotifications");
            if (pushKey?.GetValue("ToastEnabled") is int toastEnabled && toastEnabled == 0)
            {
                return true;
            }
        }
        catch { }

        // Windows 11 No Molestar / Quiet Hours vía WNF
        try
        {
            ulong stateName = WnfQuietHoursProfile;
            uint size = 16;
            var buffer = new byte[16];
            int status = NtQueryWnfStateData(ref stateName, IntPtr.Zero, IntPtr.Zero, out _, buffer, ref size);
            if (status == 0 && size >= 4)
            {
                uint activeProfile = BitConverter.ToUInt32(buffer, 0);
                if (activeProfile != 0) return true;
            }
        }
        catch { }

        return false;
    }

    // -------------------------------------------------------------------------
    // Resolución de nombre amigable e icono de la app (sin MSIX)
    // -------------------------------------------------------------------------

    private static CachedAppMeta ResolveAppMeta(string? primaryId, string? parentId, string? assetDisplayName)
    {
        var key = !string.IsNullOrWhiteSpace(primaryId) ? primaryId! : (parentId ?? "");
        if (!string.IsNullOrEmpty(key) && AppCache.TryGetValue(key, out var cached))
        {
            if (!string.IsNullOrWhiteSpace(assetDisplayName) && cached.DisplayName != assetDisplayName)
            {
                return new CachedAppMeta(assetDisplayName!, cached.IconDataUrl);
            }
            return cached;
        }

        string displayName = !string.IsNullOrWhiteSpace(assetDisplayName) ? assetDisplayName!.Trim() : "";
        string iconDataUrl = "";

        foreach (var candidate in new[] { primaryId, parentId }.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (TryResolveShellApp(candidate!, out var shellName, out var shellIcon))
            {
                if (string.IsNullOrWhiteSpace(displayName) && !string.IsNullOrWhiteSpace(shellName))
                {
                    displayName = shellName;
                }
                if (string.IsNullOrEmpty(iconDataUrl) && !string.IsNullOrEmpty(shellIcon))
                {
                    iconDataUrl = shellIcon;
                }
                if (!string.IsNullOrWhiteSpace(displayName) && !string.IsNullOrEmpty(iconDataUrl)) break;
            }
        }

        if (string.IsNullOrWhiteSpace(displayName))
        {
            displayName = FriendlyAppId(primaryId ?? parentId ?? "");
        }

        var result = new CachedAppMeta(displayName, iconDataUrl);
        if (!string.IsNullOrEmpty(key)) CacheAppMeta(key, result);
        return result;
    }

    private static void CacheAppMeta(string key, CachedAppMeta meta)
    {
        if (AppCache.Count >= MaxIconCacheEntries) AppCache.Clear();
        AppCache[key] = meta;
    }

    private static bool TryResolveShellApp(string aumid, out string displayName, out string iconDataUrl)
    {
        displayName = "";
        iconDataUrl = "";
        try
        {
            SHCreateItemFromParsingName(
                "shell:AppsFolder\\" + aumid,
                IntPtr.Zero,
                new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"),
                out var item);
            if (item == null) return false;

            try
            {
                item.GetDisplayName(0 /* SIGDN_NORMALDISPLAY */, out var name);
                if (!string.IsNullOrWhiteSpace(name)) displayName = name.Trim();
            }
            catch { }

            try
            {
                if (item is IShellItemImageFactory factory)
                {
                    factory.GetImage(new SIZE { cx = 48, cy = 48 }, 0x04 /* SIIGBF_ICONONLY */, out var hBitmap);
                    if (hBitmap == IntPtr.Zero)
                    {
                        factory.GetImage(new SIZE { cx = 48, cy = 48 }, 0x00 /* SIIGBF_RESIZETOFIT */, out hBitmap);
                    }
                    if (hBitmap != IntPtr.Zero)
                    {
                        try
                        {
                            iconDataUrl = HBitmapToPngDataUrl(hBitmap);
                        }
                        finally
                        {
                            DeleteObject(hBitmap);
                        }
                    }
                }
            }
            catch { }

            Marshal.FinalReleaseComObject(item);
            return !string.IsNullOrWhiteSpace(displayName) || !string.IsNullOrEmpty(iconDataUrl);
        }
        catch
        {
            return false;
        }
    }

    private static string HBitmapToPngDataUrl(IntPtr hBitmap)
    {
        if (GetObjectW(hBitmap, Marshal.SizeOf<BITMAP>(), out var bmp) == 0) return "";
        int w = bmp.bmWidth;
        int h = Math.Abs(bmp.bmHeight);
        if (w <= 0 || h <= 0 || w > 256 || h > 256) return "";

        var pixels = new byte[w * h * 4];
        var screenDc = GetDC(IntPtr.Zero);
        if (screenDc == IntPtr.Zero) return "";
        try
        {
            var bmi = new BITMAPINFO
            {
                bmiHeader = new BITMAPINFOHEADER
                {
                    biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                    biWidth = w,
                    biHeight = -h, // top-down
                    biPlanes = 1,
                    biBitCount = 32,
                    biCompression = 0,
                }
            };
            if (GetDIBits(screenDc, hBitmap, 0, (uint)h, pixels, ref bmi, 0) == 0) return "";
        }
        finally
        {
            ReleaseDC(IntPtr.Zero, screenDc);
        }

        // Algunos iconos heredados dejan alfa en 0; si ocurre, hacemos opacos los píxeles visibles
        bool hasAlpha = false;
        for (int i = 3; i < pixels.Length; i += 4)
        {
            if (pixels[i] != 0)
            {
                hasAlpha = true;
                break;
            }
        }
        if (!hasAlpha)
        {
            for (int i = 0; i < pixels.Length; i += 4)
            {
                if (pixels[i] != 0 || pixels[i + 1] != 0 || pixels[i + 2] != 0) pixels[i + 3] = 255;
            }
        }

        return EncodeBgraToPngDataUrlAsync(pixels, (uint)w, (uint)h).GetAwaiter().GetResult();
    }

    private static async Task<string> EncodeBgraToPngDataUrlAsync(byte[] bgra, uint w, uint h)
    {
        using var output = new InMemoryRandomAccessStream();
        var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.PngEncoderId, output);
        encoder.SetPixelData(
            BitmapPixelFormat.Bgra8,
            BitmapAlphaMode.Premultiplied,
            w,
            h,
            96,
            96,
            bgra);
        await encoder.FlushAsync();

        output.Seek(0);
        using var ms = new MemoryStream();
        await output.AsStreamForRead().CopyToAsync(ms);
        return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
    }

    private static async Task<string> ReadStreamReferenceAsPngDataUrlAsync(IRandomAccessStreamReference streamRef)
    {
        try
        {
            using var stream = await streamRef.OpenReadAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1000));
            if (stream.Size == 0 || stream.Size > 2_000_000) return "";
            var decoder = await BitmapDecoder.CreateAsync(stream);
            if (decoder.PixelWidth == 0 || decoder.PixelHeight == 0) return "";

            uint targetW = Math.Min(64u, decoder.PixelWidth);
            uint targetH = Math.Min(64u, decoder.PixelHeight);
            var transform = new BitmapTransform
            {
                ScaledWidth = targetW,
                ScaledHeight = targetH,
                InterpolationMode = BitmapInterpolationMode.Fant,
            };
            var pixelData = await decoder.GetPixelDataAsync(
                BitmapPixelFormat.Bgra8,
                BitmapAlphaMode.Premultiplied,
                transform,
                ExifOrientationMode.RespectExifOrientation,
                ColorManagementMode.DoNotColorManage);
            return await EncodeBgraToPngDataUrlAsync(pixelData.DetachPixelData(), targetW, targetH);
        }
        catch
        {
            return "";
        }
    }

    private static string LoadLocalImageAsPngDataUrl(string rawSrc)
    {
        try
        {
            string localPath = Environment.ExpandEnvironmentVariables(rawSrc.Trim());
            if (localPath.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
            {
                if (!Uri.TryCreate(localPath, UriKind.Absolute, out var uri) || !uri.IsFile) return "";
                localPath = uri.LocalPath;
            }
            else if (localPath.Contains("://", StringComparison.Ordinal))
            {
                return ""; // Nunca descargar URLs remotas ni ms-appx sin resolver
            }

            if (!File.Exists(localPath)) return "";
            var info = new FileInfo(localPath);
            if (info.Length <= 0 || info.Length > 2_000_000) return "";

            var bytes = File.ReadAllBytes(localPath);
            using var ms = new MemoryStream(bytes);
            var decoder = BitmapDecoder.CreateAsync(ms.AsRandomAccessStream()).AsTask().GetAwaiter().GetResult();
            if (decoder.PixelWidth == 0 || decoder.PixelHeight == 0) return "";

            double scale = Math.Min(1.0, 64.0 / Math.Max(decoder.PixelWidth, decoder.PixelHeight));
            uint targetW = (uint)Math.Max(1, Math.Round(decoder.PixelWidth * scale));
            uint targetH = (uint)Math.Max(1, Math.Round(decoder.PixelHeight * scale));
            var transform = new BitmapTransform
            {
                ScaledWidth = targetW,
                ScaledHeight = targetH,
                InterpolationMode = BitmapInterpolationMode.Fant,
            };
            var pixelData = decoder.GetPixelDataAsync(
                BitmapPixelFormat.Bgra8,
                BitmapAlphaMode.Premultiplied,
                transform,
                ExifOrientationMode.RespectExifOrientation,
                ColorManagementMode.DoNotColorManage).AsTask().GetAwaiter().GetResult();
            return EncodeBgraToPngDataUrlAsync(pixelData.DetachPixelData(), targetW, targetH).GetAwaiter().GetResult();
        }
        catch
        {
            return "";
        }
    }

    internal static string FriendlyAppId(string? appId)
    {
        if (string.IsNullOrWhiteSpace(appId)) return "Windows";
        var raw = appId.Trim();
        var bang = raw.IndexOf('!');
        if (bang > 0) raw = raw[..bang];
        var underscore = raw.IndexOf('_');
        if (underscore > 0) raw = raw[..underscore];

        var lower = raw.ToLowerInvariant();
        if (lower == "chrome") return "Google Chrome";
        if (lower == "msedge") return "Microsoft Edge";
        if (lower == "firefox") return "Mozilla Firefox";
        if (lower.Contains("whatsapp")) return "WhatsApp";
        if (lower.Contains("discord")) return "Discord";
        if (lower.Contains("telegram")) return "Telegram";
        if (lower.Contains("slack")) return "Slack";
        if (lower.Contains("teams")) return "Microsoft Teams";
        if (lower.Contains("yourphone")) return "Enlace Móvil";
        if (lower.Contains("antigravity")) return "Antigravity";
        if (lower.Contains("code") && lower.Contains("visual")) return "VS Code";

        var dot = raw.LastIndexOf('.');
        var leaf = dot >= 0 && dot + 1 < raw.Length ? raw[(dot + 1)..] : raw;
        return string.IsNullOrWhiteSpace(leaf) ? "Windows" : char.ToUpperInvariant(leaf[0]) + leaf[1..];
    }

    // -------------------------------------------------------------------------
    // winsqlite3.dll (SQLite integrado en Windows, modo solo lectura)
    // -------------------------------------------------------------------------

    private static long QueryMaxToastOrder()
    {
        if (string.IsNullOrEmpty(_dbPath) || !File.Exists(_dbPath)) return 0;
        if (!TryOpenDb(out var db)) return 0;
        try
        {
            return QueryMaxToastOrderInternal(db);
        }
        finally
        {
            sqlite3_close_v2(db);
        }
    }

    private static long QueryMaxToastOrderInternal(IntPtr db)
    {
        if (!Prepare(db, "SELECT COALESCE(MAX([Order]), 0) FROM Notification WHERE Type = 'toast';", out var stmt))
        {
            return 0;
        }
        try
        {
            return sqlite3_step(stmt) == SqliteRow ? sqlite3_column_int64(stmt, 0) : 0;
        }
        finally
        {
            sqlite3_finalize(stmt);
        }
    }

    private static bool TryOpenDb(out IntPtr db)
    {
        db = IntPtr.Zero;
        var utf8 = Encoding.UTF8.GetBytes(_dbUri + "\0");
        int rc = sqlite3_open_v2(utf8, out db, SqliteOpenReadOnly | SqliteOpenUri, IntPtr.Zero);
        if (rc != SqliteOk || db == IntPtr.Zero)
        {
            if (db != IntPtr.Zero) sqlite3_close_v2(db);
            db = IntPtr.Zero;
            return false;
        }
        sqlite3_busy_timeout(db, 150);
        return true;
    }

    private static bool Prepare(IntPtr db, string sql, out IntPtr stmt)
    {
        stmt = IntPtr.Zero;
        var sqlBytes = Encoding.UTF8.GetBytes(sql + "\0");
        return sqlite3_prepare_v2(db, sqlBytes, -1, out stmt, out _) == SqliteOk && stmt != IntPtr.Zero;
    }

    private static string ColumnText(IntPtr stmt, int col)
    {
        var ptr = sqlite3_column_text(stmt, col);
        return ptr == IntPtr.Zero ? "" : (Marshal.PtrToStringUTF8(ptr) ?? "");
    }

    private static byte[]? ColumnBlob(IntPtr stmt, int col)
    {
        int len = sqlite3_column_bytes(stmt, col);
        if (len <= 0) return null;
        var ptr = sqlite3_column_blob(stmt, col);
        if (ptr == IntPtr.Zero) return null;
        var buf = new byte[len];
        Marshal.Copy(ptr, buf, 0, len);
        return buf;
    }

    // -------------------------------------------------------------------------
    // P/Invoke winsqlite3, Shell, GDI y ntdll (WNF)
    // -------------------------------------------------------------------------

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_open_v2(byte[] filename, out IntPtr db, int flags, IntPtr zVfs);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_busy_timeout(IntPtr db, int ms);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_close_v2(IntPtr db);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int nByte, out IntPtr stmt, out IntPtr tail);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_bind_int64(IntPtr stmt, int index, long value);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_step(IntPtr stmt);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_column_type(IntPtr stmt, int col);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern long sqlite3_column_int64(IntPtr stmt, int col);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern IntPtr sqlite3_column_text(IntPtr stmt, int col);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern IntPtr sqlite3_column_blob(IntPtr stmt, int col);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_column_bytes(IntPtr stmt, int col);

    [DllImport("winsqlite3.dll", CallingConvention = CallingConvention.Winapi)]
    private static extern int sqlite3_finalize(IntPtr stmt);

    [DllImport("ntdll.dll")]
    private static extern int NtQueryWnfStateData(
        ref ulong stateName, IntPtr typeId, IntPtr explicitScope, out uint changeStamp, byte[] buffer, ref uint bufferSize);

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid bhid, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItemImageFactory
    {
        void GetImage(SIZE size, int flags, out IntPtr phbm);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SIZE { public int cx, cy; }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAP
    {
        public int bmType;
        public int bmWidth;
        public int bmHeight;
        public int bmWidthBytes;
        public ushort bmPlanes;
        public ushort bmBitsPixel;
        public IntPtr bmBits;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFO
    {
        public BITMAPINFOHEADER bmiHeader;
        public uint bmiColors;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(
        string pszPath, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItem ppv);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetObjectW(IntPtr h, int c, out BITMAP pv);

    [DllImport("gdi32.dll")]
    private static extern int GetDIBits(IntPtr hdc, IntPtr hbm, uint start, uint cLines, [Out] byte[] lpvBits, ref BITMAPINFO lpbmi, uint usage);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteObject(IntPtr ho);
}
