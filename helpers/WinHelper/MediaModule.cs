// =============================================================================
//  MediaModule.cs — La música que suena en Windows
// -----------------------------------------------------------------------------
//  Usa la sesión multimedia de Windows: la misma que ves en el panel de volumen
//  y que controlan las teclas multimedia del teclado
//  (GlobalSystemMediaTransportControlsSessionManager). Funciona con Apple Music,
//  Spotify, el navegador... con cualquier app que se integre con Windows: NO nos
//  conectamos a ninguna app en concreto.
//
//  Salida: {"type":"media", ...} cada vez que algo cambia. Campos: status
//  (playing, paused, stopped, changing, opened, closed o none), title, artist,
//  album, app, position y duration (en segundos), rate, timestamp (milisegundos
//  Unix: cuándo se midió la posición), canPlayPause, canNext, canPrevious,
//  canSeek y art.
//
//  Para que la letra vaya a tiempo mandamos también lo que dijo la app, sin
//  cuentas nuestras: rawPosition (su última posición) y updatedAt (cuándo la
//  midió), y cuándo avisó Windows de cada cosa: timelineAt, statusAt y mediaAt
//  (ms Unix, 0 = no avisó). Con eso main/media-clock.js calcula la posición.
//
//  La carátula ("art", JPEG en base64) solo viaja cuando cambia, para no mandar
//  decenas de KB en cada línea:
//    "art" no aparece → la misma de antes   |   "art": "" → no hay carátula
//
//  Órdenes: play | pause | toggle | next | previous | seek <segundos> | refresh
// =============================================================================

using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading.Channels;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Control;
using Windows.Storage.Streams;

using PlaybackStatus = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using SessionManager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;

namespace WinHelper;

/// <summary>Qué hay que volver a leer cuando llega un aviso de Windows.</summary>
[Flags]
internal enum Refresh
{
    None = 0,
    Playback = 1, // estado, posición y botones disponibles
    Media = 2, // título, artista, álbum y carátula
    Force = 4, // mandarlo todo aunque no haya cambiado (orden "refresh")
}

/// <summary>Una línea "media" de la salida.</summary>
internal sealed record MediaMessage
{
    public string Type { get; init; } = "media";
    public string Status { get; init; } = "none";
    public string Title { get; init; } = "";
    public string Artist { get; init; } = "";
    public string Album { get; init; } = "";
    public string App { get; init; } = "";
    public double Position { get; init; }
    public double Duration { get; init; }
    public double Rate { get; init; } = 1;
    public long Timestamp { get; init; }
    public double RawPosition { get; init; }
    public long UpdatedAt { get; init; }
    public long TimelineAt { get; init; }
    public long StatusAt { get; init; }
    public long MediaAt { get; init; }
    public bool CanPlayPause { get; init; }
    public bool CanNext { get; init; }
    public bool CanPrevious { get; init; }
    public bool CanSeek { get; init; }

    /// <summary>null = no se escribe en el JSON (la carátula no cambió).</summary>
    public string? Art { get; init; }
}

internal static class MediaModule
{
    /// <summary>Tamaño máximo (px) de la carátula que mandamos. Notch la muestra a 118 px.</summary>
    private const int MaxArtSize = 300;

    private static readonly object SessionLock = new();

    // Cola de "algo cambió": los avisos de Windows llegan desde varios hilos y un
    // único bucle (UpdateLoopAsync) los atiende en orden.
    private static readonly Channel<Refresh> Requests = Channel.CreateUnbounded<Refresh>();

    private static SessionManager? _manager;
    private static Session? _session; // la sesión que estamos escuchando

    // Cuándo avisó Windows (ms Unix), antes de esperar a juntar la ráfaga: del
    // cambio de estado y de canción nos vale el primer aviso; de la posición, el último.
    private static long _statusAt;
    private static long _mediaAt;
    private static long _timelineAt;

    // Estado que solo toca UpdateLoopAsync (un solo hilo lógico: sin carreras).
    private static string _title = "";
    private static string _artist = "";
    private static string _album = "";
    private static byte[]? _lastArtBytes;
    private static string _lastArtBase64 = "";
    private static MediaMessage? _lastSent;
    private static int _mediaTimeoutRetries;

    /// <summary>Empieza a escuchar la música. Devuelve false si Windows no lo permite.</summary>
    public static async Task<bool> StartAsync()
    {
        try
        {
            _manager = await SessionManager.RequestAsync();
        }
        catch (Exception ex)
        {
            Program.Send(new { type = "error", message = "No se pudo acceder a la sesión multimedia de Windows: " + ex.Message });
            return false;
        }

        // Cambia la app "actual" (p. ej. pausas Apple Music y pones un vídeo) o
        // se abre/cierra alguna: volvemos a escuchar la sesión actual.
        _manager.CurrentSessionChanged += (_, _) => OnSessionsChanged();
        _manager.SessionsChanged += (_, _) => OnSessionsChanged();
        ListenToCurrentSession();

        _ = Task.Run(UpdateLoopAsync);
        return true;
    }

    /// <summary>Manda el estado completo (con carátula) aunque no haya cambiado.</summary>
    public static void RequestFullRefresh() => Request(Refresh.Media | Refresh.Playback | Refresh.Force);

    // -------------------------------------------------------------------------
    // Avisos de Windows
    // -------------------------------------------------------------------------

    private static void OnSessionsChanged()
    {
        ListenToCurrentSession();
        Request(Refresh.Media | Refresh.Playback);
    }

    /// <summary>Deja de escuchar la sesión anterior y empieza a escuchar la actual.</summary>
    private static void ListenToCurrentSession()
    {
        lock (SessionLock)
        {
            var previous = _session;
            Session? current = null;
            try
            {
                current = _manager?.GetCurrentSession();
            }
            catch (Exception ex)
            {
                Program.LogError("No se pudo obtener la sesión actual: " + ex.Message);
            }

            if (ReferenceEquals(previous, current)) return;

            if (previous is not null)
            {
                try { previous.MediaPropertiesChanged -= OnMediaPropertiesChanged; } catch { }
                try { previous.PlaybackInfoChanged -= OnPlaybackInfoChanged; } catch { }
                try { previous.TimelinePropertiesChanged -= OnTimelinePropertiesChanged; } catch { }
            }

            if (current is not null)
            {
                try
                {
                    current.MediaPropertiesChanged += OnMediaPropertiesChanged;
                    current.PlaybackInfoChanged += OnPlaybackInfoChanged;
                    current.TimelinePropertiesChanged += OnTimelinePropertiesChanged;
                }
                catch (Exception ex)
                {
                    Program.LogError("La sesión multimedia se cerró al conectar eventos: " + ex.Message);
                    current = null;
                }
            }

            Volatile.Write(ref _session, current);
        }
    }

    private static void OnMediaPropertiesChanged(Session sender, MediaPropertiesChangedEventArgs args)
    {
        Interlocked.CompareExchange(ref _mediaAt, Program.Now(), 0);
        Request(Refresh.Media);
    }

    private static void OnPlaybackInfoChanged(Session sender, PlaybackInfoChangedEventArgs args)
    {
        Interlocked.CompareExchange(ref _statusAt, Program.Now(), 0);
        Request(Refresh.Playback);
    }

    private static void OnTimelinePropertiesChanged(Session sender, TimelinePropertiesChangedEventArgs args)
    {
        Interlocked.Exchange(ref _timelineAt, Program.Now());
        Request(Refresh.Playback);
    }

    private static void Request(Refresh what) => Requests.Writer.TryWrite(what);

    // -------------------------------------------------------------------------
    // Bucle de actualización: lee la sesión y escribe una línea si algo cambió
    // -------------------------------------------------------------------------

    private static async Task UpdateLoopAsync()
    {
        var reader = Requests.Reader;
        while (await reader.WaitToReadAsync())
        {
            // Al cambiar de canción, las apps avisan varias veces seguidas (título,
            // carátula, posición...). Esperamos un instante para juntar esa ráfaga
            // en una sola línea. Esto NO es un sondeo: solo pasa tras un aviso.
            await Task.Delay(120);

            var what = Refresh.None;
            while (reader.TryRead(out var request)) what |= request;

            try
            {
                await PublishAsync(what);
            }
            catch (Exception ex)
            {
                // Pasa si la app se cierra justo mientras la leemos: el siguiente aviso lo arregla.
                Program.LogError("Error al leer la sesión multimedia: " + ex.Message);
            }
        }
    }

    private static void ResetMediaState(bool force, ref string? art)
    {
        if (_lastArtBytes is not null || !string.IsNullOrEmpty(_lastArtBase64) || force) art = "";
        _title = _artist = _album = "";
        _lastArtBytes = null;
        _lastArtBase64 = "";
        _mediaTimeoutRetries = 0;
    }

    private static void DetachDeadSession(Session dead)
    {
        lock (SessionLock)
        {
            if (ReferenceEquals(_session, dead))
            {
                try { dead.MediaPropertiesChanged -= OnMediaPropertiesChanged; } catch { }
                try { dead.PlaybackInfoChanged -= OnPlaybackInfoChanged; } catch { }
                try { dead.TimelinePropertiesChanged -= OnTimelinePropertiesChanged; } catch { }
                Volatile.Write(ref _session, null);
            }
        }
    }

    private static async Task PublishAsync(Refresh what)
    {
        var session = Volatile.Read(ref _session);
        var force = what.HasFlag(Refresh.Force);
        string? art = null; // null = la carátula no cambia

        if (session is null)
        {
            ResetMediaState(force, ref art);
            SendIfChanged(new MediaMessage { Status = "none", Timestamp = Program.Now(), Art = art }, force);
            return;
        }

        Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackInfo? playback;
        Windows.Media.Control.GlobalSystemMediaTransportControlsSessionTimelineProperties timeline;
        string appId;
        // Se leen antes que la posición: un aviso que llegue en medio cuenta para la siguiente línea.
        var timelineAt = Interlocked.Exchange(ref _timelineAt, 0);
        var statusAt = Interlocked.Exchange(ref _statusAt, 0);
        var mediaAt = Interlocked.Exchange(ref _mediaAt, 0);
        try
        {
            playback = session.GetPlaybackInfo();
            timeline = session.GetTimelineProperties();
            appId = session.SourceAppUserModelId ?? "";
        }
        catch (Exception ex) when (ex is COMException or ObjectDisposedException or InvalidOperationException)
        {
            // El reproductor se cerró justo al leer su estado: limpiamos sin bloquear ni dejar datos viejos.
            DetachDeadSession(session);
            ListenToCurrentSession();
            if (Volatile.Read(ref _session) is not null)
            {
                Request(Refresh.Media | Refresh.Playback);
                return;
            }
            ResetMediaState(force, ref art);
            SendIfChanged(new MediaMessage { Status = "none", Timestamp = Program.Now(), Art = art }, force);
            return;
        }

        var status = StatusName(playback?.PlaybackStatus);
        if (status == "closed")
        {
            DetachDeadSession(session);
            ListenToCurrentSession();
            if (Volatile.Read(ref _session) is not null)
            {
                Request(Refresh.Media | Refresh.Playback);
                return;
            }
            ResetMediaState(force, ref art);
            SendIfChanged(new MediaMessage { Status = "none", Timestamp = Program.Now(), Art = art }, force);
            return;
        }

        // Título, artista, álbum y carátula: solo cuando la app avisa de que cambiaron.
        if (what.HasFlag(Refresh.Media) || force)
        {
            try
            {
                var properties = await session.TryGetMediaPropertiesAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                _mediaTimeoutRetries = 0;
                _title = properties?.Title ?? "";
                _artist = string.IsNullOrWhiteSpace(properties?.Artist) ? properties?.AlbumArtist ?? "" : properties.Artist;
                _album = properties?.AlbumTitle ?? "";

                var artBytes = await ReadThumbnailAsync(properties?.Thumbnail);
                if (!SameBytes(artBytes, _lastArtBytes))
                {
                    _lastArtBytes = artBytes;
                    _lastArtBase64 = artBytes is null ? "" : await ToSmallJpegBase64Async(artBytes);
                    art = _lastArtBase64;
                }
                else if (force)
                {
                    art = _lastArtBase64;
                }
            }
            catch (TimeoutException)
            {
                // Un cambio de canción o cierre lento no debe congelar ni ciclar el bucle multimedia.
                if (_mediaTimeoutRetries < 2)
                {
                    _mediaTimeoutRetries++;
                    Program.LogError($"Tiempo agotado leyendo metadatos de canción; reintento {_mediaTimeoutRetries}/2.");
                    _ = Task.Delay(250).ContinueWith(_ => Request(Refresh.Media | Refresh.Playback));
                }
                else
                {
                    Program.LogError("Tiempo agotado leyendo metadatos de canción; esperando próximo evento multimedia.");
                }
            }
            catch (Exception ex) when (ex is COMException or ObjectDisposedException or InvalidOperationException)
            {
                DetachDeadSession(session);
                ListenToCurrentSession();
                if (Volatile.Read(ref _session) is not null)
                {
                    Request(Refresh.Media | Refresh.Playback);
                    return;
                }
                ResetMediaState(force, ref art);
                SendIfChanged(new MediaMessage { Status = "none", Timestamp = Program.Now(), Art = art }, force);
                return;
            }
        }

        var rate = playback?.PlaybackRate ?? 1.0;
        if (rate <= 0) rate = 1.0;

        var duration = Math.Max(0, (timeline.EndTime - timeline.StartTime).TotalSeconds);
        var rawPosition = Math.Max(0, (timeline.Position - timeline.StartTime).TotalSeconds);
        var position = rawPosition;
        var updatedAt = timeline.LastUpdatedTime.Year > 2000 ? timeline.LastUpdatedTime.ToUnixTimeMilliseconds() : 0;

        // Windows nos da la posición tal y como estaba en "LastUpdatedTime" (muchas
        // apps solo la actualizan al pausar o saltar). Si está sonando, le sumamos
        // el tiempo que ha pasado desde entonces para que sea la posición de AHORA.
        if (status == "playing" && timeline.LastUpdatedTime.Year > 2000)
        {
            var elapsed = (DateTimeOffset.Now - timeline.LastUpdatedTime).TotalSeconds;
            if (elapsed > 0 && elapsed < 6 * 3600) position += elapsed * rate;
        }
        if (duration > 0) position = Math.Min(position, duration);

        var controls = playback?.Controls;
        var message = new MediaMessage
        {
            Status = status,
            Title = _title,
            Artist = _artist,
            Album = _album,
            App = appId,
            Position = Math.Round(position, 3),
            Duration = Math.Round(duration, 3),
            Rate = rate,
            Timestamp = Program.Now(),
            RawPosition = Math.Round(rawPosition, 3),
            UpdatedAt = updatedAt,
            TimelineAt = timelineAt,
            StatusAt = statusAt,
            MediaAt = mediaAt,
            CanPlayPause = controls is not null && (controls.IsPlayEnabled || controls.IsPauseEnabled),
            CanNext = controls?.IsNextEnabled == true,
            CanPrevious = controls?.IsPreviousEnabled == true,
            CanSeek = controls?.IsPlaybackPositionEnabled == true && duration > 0,
            Art = art,
        };
        SendIfChanged(message, force);
    }

    /// <summary>
    /// Escribe la línea solo si aporta algo: si todo es igual y la app no volvió a
    /// decir por dónde va, no hace falta (Electron ya lo calcula por su cuenta).
    /// </summary>
    private static void SendIfChanged(MediaMessage message, bool force)
    {
        var last = _lastSent;
        if (!force && message.Art is null && last is not null && IsSameState(last, message)) return;
        Program.Send(message);
        _lastSent = message with { Art = null };
    }

    private static bool IsSameState(MediaMessage before, MediaMessage now)
    {
        if (before.Status != now.Status || before.Title != now.Title || before.Artist != now.Artist ||
            before.Album != now.Album || before.App != now.App || before.CanPlayPause != now.CanPlayPause ||
            before.CanNext != now.CanNext || before.CanPrevious != now.CanPrevious || before.CanSeek != now.CanSeek ||
            Math.Abs(before.Duration - now.Duration) > 0.5 || Math.Abs(before.Rate - now.Rate) > 0.01)
        {
            return false;
        }

        // Cada posición nueva cuenta, aunque se parezca a la esperada: antes se perdonaba
        // hasta 1,5 s y la letra se quedaba con ese desfase toda la canción.
        return before.RawPosition == now.RawPosition && before.UpdatedAt == now.UpdatedAt;
    }

    // -------------------------------------------------------------------------
    // Carátula
    // -------------------------------------------------------------------------

    private static async Task<byte[]?> ReadThumbnailAsync(IRandomAccessStreamReference? thumbnail)
    {
        if (thumbnail is null) return null;
        try
        {
            using var stream = await thumbnail.OpenReadAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
            if (stream.Size == 0 || stream.Size > 20_000_000) return null;
            using var input = stream.AsStreamForRead();
            using var memory = new MemoryStream();
            await input.CopyToAsync(memory).WaitAsync(TimeSpan.FromMilliseconds(1500));
            return memory.ToArray();
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo leer la carátula: " + ex.Message);
            return null;
        }
    }

    /// <summary>
    /// Reduce la carátula a 300 px como mucho y la guarda como JPEG: pasa de
    /// cientos de KB a unos 20-40 KB. Si algo falla, manda la imagen original.
    /// </summary>
    private static async Task<string> ToSmallJpegBase64Async(byte[] original)
    {
        try
        {
            using var source = new MemoryStream(original);
            var decoder = await BitmapDecoder.CreateAsync(source.AsRandomAccessStream());
            var maxDim = Math.Max(decoder.PixelWidth, decoder.PixelHeight);
            if (maxDim == 0) return "";
            var scale = Math.Min(1.0, (double)MaxArtSize / maxDim);
            var transform = new BitmapTransform
            {
                ScaledWidth = (uint)Math.Max(1, Math.Round(decoder.PixelWidth * scale)),
                ScaledHeight = (uint)Math.Max(1, Math.Round(decoder.PixelHeight * scale)),
                InterpolationMode = BitmapInterpolationMode.Fant,
            };
            var pixels = await decoder.GetPixelDataAsync(
                BitmapPixelFormat.Bgra8,
                BitmapAlphaMode.Ignore,
                transform,
                ExifOrientationMode.RespectExifOrientation,
                ColorManagementMode.DoNotColorManage);

            using var output = new InMemoryRandomAccessStream();
            var options = new Dictionary<string, BitmapTypedValue>
            {
                // 0.85f (float): Windows espera un "Single", no un double.
                ["ImageQuality"] = new BitmapTypedValue(0.85f, PropertyType.Single),
            };
            var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId, output, options);
            encoder.SetPixelData(
                BitmapPixelFormat.Bgra8,
                BitmapAlphaMode.Ignore,
                transform.ScaledWidth,
                transform.ScaledHeight,
                96,
                96,
                pixels.DetachPixelData());
            await encoder.FlushAsync();

            output.Seek(0);
            using var result = new MemoryStream();
            await output.AsStreamForRead().CopyToAsync(result);
            return Convert.ToBase64String(result.ToArray());
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudo reducir la carátula, mando la original: " + ex.Message);
            return original.Length <= 512_000 ? Convert.ToBase64String(original) : "";
        }
    }

    private static bool SameBytes(byte[]? a, byte[]? b) =>
        a is null || b is null ? a == b : a.AsSpan().SequenceEqual(b);

    // -------------------------------------------------------------------------
    // Órdenes
    // -------------------------------------------------------------------------

    /// <summary>Ejecuta una orden de música. Devuelve false si no es una orden de música.</summary>
    public static async Task<bool> TryRunCommandAsync(string command, string? argument)
    {
        if (command == "refresh")
        {
            RequestFullRefresh();
            return true;
        }

        if (command is not ("play" or "pause" or "toggle" or "next" or "previous" or "seek")) return false;
        var session = Volatile.Read(ref _session);
        if (session is null) return true;
        try
        {
            switch (command)
            {
                case "play":
                    await session.TryPlayAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    return true;
                case "pause":
                    await session.TryPauseAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    return true;
                case "toggle":
                    await session.TryTogglePlayPauseAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    return true;
                case "next":
                    await session.TrySkipNextAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    return true;
                case "previous":
                    await session.TrySkipPreviousAsync().AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    return true;
                case "seek":
                    if (double.TryParse(argument, NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds) &&
                        seconds >= 0 && double.IsFinite(seconds))
                    {
                        // Windows mide la posición en "ticks" (diezmillonésimas de segundo).
                        var start = session.GetTimelineProperties().StartTime;
                        await session.TryChangePlaybackPositionAsync((start + TimeSpan.FromSeconds(seconds)).Ticks)
                            .AsTask().WaitAsync(TimeSpan.FromMilliseconds(1500));
                    }
                    return true;
            }
        }
        catch (Exception ex)
        {
            Program.LogError($"Orden multimedia \"{command}\" interrumpida al cambiar/cerrar reproductor: {ex.Message}");
            DetachDeadSession(session);
            ListenToCurrentSession();
            Request(Refresh.Media | Refresh.Playback);
        }
        return true;
    }

    private static string StatusName(PlaybackStatus? status) => status switch
    {
        PlaybackStatus.Playing => "playing",
        PlaybackStatus.Paused => "paused",
        PlaybackStatus.Stopped => "stopped",
        PlaybackStatus.Changing => "changing",
        PlaybackStatus.Opened => "opened",
        PlaybackStatus.Closed => "closed",
        _ => "none",
    };
}
