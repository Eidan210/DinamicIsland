using Windows.Devices.Bluetooth.Advertisement;
using Windows.Storage.Streams;

namespace WinHelper;

// Escaneo pasivo y acotado al panel: no empareja, cambia perfiles ni mantiene
// el adaptador buscando continuamente cuando el usuario cierra el apartado.
internal static class AirPodsModule
{
    private static BluetoothLEAdvertisementWatcher? _watcher;
    private static readonly Dictionary<ulong, long> LastSent = new();
    private static readonly object Gate = new();
    private static Timer? _deadline;
    private static bool _enabled;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "airpods-scan") return false;
        if (argument?.Trim() != "on") { Stop(); return true; }
        try
        {
            if (_watcher is null)
            {
                _watcher = new BluetoothLEAdvertisementWatcher { ScanningMode = BluetoothLEScanningMode.Passive };
                _watcher.Received += OnReceived;
                _watcher.Stopped += (_, _) => Program.Send(new { type = "airpods-scan", status = _enabled ? "unavailable" : "idle" });
            }
            _enabled = true;
            if (_watcher.Status != BluetoothLEAdvertisementWatcherStatus.Started) _watcher.Start();
            _deadline ??= new Timer(_ => Stop());
            _deadline.Change(TimeSpan.FromSeconds(35), Timeout.InfiniteTimeSpan);
            Program.Send(new { type = "airpods-scan", status = "scanning" });
        }
        catch (Exception)
        {
            _enabled = false;
            Program.Send(new { type = "airpods-scan", status = "unavailable" });
        }
        return true;
    }

    private static void Stop()
    {
        _enabled = false;
        _deadline?.Change(Timeout.Infinite, Timeout.Infinite);
        try { _watcher?.Stop(); } catch (Exception) { }
        lock (Gate) LastSent.Clear();
    }

    private static void OnReceived(BluetoothLEAdvertisementWatcher sender, BluetoothLEAdvertisementReceivedEventArgs args)
    {
        if (!_enabled || args.RawSignalStrengthInDBm < -65) return;
        foreach (var item in args.Advertisement.ManufacturerData)
        {
            if (item.CompanyId != 0x004c || item.Data.Length != 27) continue;
            var data = new byte[27];
            using (var reader = DataReader.FromBuffer(item.Data)) reader.ReadBytes(data);
            if (data[0] != 7 || data[1] != 25 || data[2] != 1 || data[4] != 0x20 || (data[3] != 0x14 && data[3] != 0x24)) continue;
            var now = Environment.TickCount64;
            lock (Gate)
            {
                if (LastSent.TryGetValue(args.BluetoothAddress, out var last) && now - last < 1000) continue;
                if (LastSent.Count > 64) LastSent.Clear();
                LastSent[args.BluetoothAddress] = now;
            }
            Program.Send(new { type = "airpods-ble", address = args.BluetoothAddress.ToString("X12"), rssi = args.RawSignalStrengthInDBm, data = Convert.ToHexString(data) });
        }
    }
}
