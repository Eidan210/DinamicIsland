// =============================================================================
//  MusicPulseModule.cs — La isla al ritmo de la música (Michi Premium)
// -----------------------------------------------------------------------------
//  Mientras Notch lo pide ("pulse on"), escucha lo que suena por los altavoces
//  (WASAPI loopback, el mismo audio que oyes) y lo resume 24 veces por segundo
//  en cuatro bandas (graves, medios graves, medios, agudos), un nivel y si hay
//  un golpe de graves (el "bombo"). Todo en memoria: no se guarda audio ni se
//  manda a ningún sitio, solo esos seis números.
//
//  Cuando hay silencio manda un último cuadro a cero y se calla hasta que
//  vuelva a sonar algo. Si cambias de altavoces o auriculares, vuelve a
//  engancharse a la salida nueva.
//
//  Protocolo:
//    pulse on | pulse off
//  Respuestas (type = "pulse"):
//    { bands:[b,lm,m,h], level, beat }     (0..1; beat true/false)
//    { event:"error", error:"capture_failed" }
// =============================================================================

using NAudio.CoreAudioApi;
using NAudio.Dsp;
using NAudio.Wave;

namespace WinHelper;

internal static class MusicPulseModule
{
    private const int FftOrder = 10;                 // 2^10 = 1024 muestras por análisis
    private const int FftSize = 1 << FftOrder;
    private const int FramesPerSecond = 24;
    private const float Silence = 0.0015f;           // RMS por debajo: silencio
    private const int BeatRefractoryMs = 180;        // no más de ~5 golpes por segundo

    // Bordes de las cuatro bandas, en Hz.
    private static readonly double[] BandEdges = { 40, 160, 600, 2500, 10000 };

    private static readonly object Gate = new();
    private static WasapiLoopbackCapture? _capture;
    private static MMDeviceEnumerator? _enumerator;
    private static DeviceWatcher? _watcher;
    private static bool _wanted;

    // Estado del análisis (siempre bajo Gate).
    private static WaveFormat? _format;
    private static readonly float[] Ring = new float[FftSize];
    private static int _ringPos;
    private static int _sinceLast;
    private static readonly Complex[] Fft = new Complex[FftSize];
    private static readonly float[] BandPeak = { 1e-3f, 1e-3f, 1e-3f, 1e-3f };
    private static float _levelPeak = 1e-3f;
    private static float _bassAverage;
    private static long _lastBeatAt;
    private static bool _silentSent = true;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "pulse") return false;
        var verb = (argument ?? "").Trim().ToLowerInvariant();
        if (verb == "on") Start();
        else if (verb == "off") Stop();
        return true;
    }

    private static void Start()
    {
        lock (Gate)
        {
            _wanted = true;
            if (_capture != null) return;
            WatchDevices();
            OpenCapture();
        }
    }

    private static void Stop()
    {
        lock (Gate)
        {
            _wanted = false;
            CloseCapture();
            if (_watcher != null && _enumerator != null)
            {
                try { _enumerator.UnregisterEndpointNotificationCallback(_watcher); } catch { }
            }
            _watcher = null;
            try { _enumerator?.Dispose(); } catch { }
            _enumerator = null;
        }
    }

    /** Abre la salida de audio predeterminada en modo "escuchar lo que suena". Llamar bajo Gate. */
    private static void OpenCapture()
    {
        try
        {
            var capture = new WasapiLoopbackCapture();
            _format = capture.WaveFormat;
            _ringPos = 0;
            _sinceLast = 0;
            Array.Clear(Ring);
            capture.DataAvailable += (_, e) => OnData(capture, e.Buffer, e.BytesRecorded);
            capture.RecordingStopped += (_, e) =>
            {
                if (e.Exception == null) return;
                // Se perdió el dispositivo (p. ej. desenchufaste los auriculares): reintenta en un momento.
                _ = Task.Delay(1000).ContinueWith(_ => Reopen(capture));
            };
            _capture = capture;
            capture.StartRecording();
        }
        catch (Exception ex)
        {
            Program.LogError($"Isla al ritmo: {ex.Message}");
            CloseCapture();
            Program.Send(new { type = "pulse", @event = "error", error = "capture_failed" });
        }
    }

    private static void CloseCapture()
    {
        var capture = _capture;
        _capture = null;
        if (capture == null) return;
        try { capture.StopRecording(); } catch { }
        try { capture.Dispose(); } catch { }
        if (!_silentSent) SendSilence();
    }

    private static void Reopen(WasapiLoopbackCapture? failed)
    {
        lock (Gate)
        {
            if (!_wanted) return;
            if (failed != null && _capture != failed) return; // ya se reabrió por otro motivo
            CloseCapture();
            OpenCapture();
        }
    }

    private static void WatchDevices()
    {
        if (_watcher != null) return;
        try
        {
            _enumerator = new MMDeviceEnumerator();
            _watcher = new DeviceWatcher();
            _enumerator.RegisterEndpointNotificationCallback(_watcher);
        }
        catch (Exception ex)
        {
            Program.LogError($"Isla al ritmo (dispositivos): {ex.Message}");
        }
    }

    private sealed class DeviceWatcher : NAudio.CoreAudioApi.Interfaces.IMMNotificationClient
    {
        public void OnDefaultDeviceChanged(DataFlow flow, Role role, string defaultDeviceId)
        {
            if (flow != DataFlow.Render || role != Role.Multimedia) return;
            // No se puede tocar la captura desde el aviso de Windows: lo hacemos aparte.
            _ = Task.Run(() => Reopen(null));
        }
        public void OnDeviceStateChanged(string deviceId, DeviceState newState) { }
        public void OnDeviceAdded(string pwstrDeviceId) { }
        public void OnDeviceRemoved(string deviceId) { }
        public void OnPropertyValueChanged(string pwstrDeviceId, NAudio.CoreAudioApi.PropertyKey key) { }
    }

    // ---------------------------------------------------------------------
    //  Audio → bandas
    // ---------------------------------------------------------------------

    private static void OnData(WasapiLoopbackCapture source, byte[] buffer, int bytes)
    {
        lock (Gate)
        {
            if (source != _capture || _format == null || bytes <= 0) return;
            var format = _format;
            var channels = Math.Max(1, format.Channels);
            var isFloat = format.Encoding == WaveFormatEncoding.IeeeFloat
                || (format.Encoding == WaveFormatEncoding.Extensible && format.BitsPerSample == 32);
            var bytesPerSample = format.BitsPerSample / 8;
            if (bytesPerSample is not (2 or 4)) return;
            var hop = Math.Max(1, format.SampleRate / FramesPerSecond);
            var frames = bytes / (bytesPerSample * channels);
            for (var i = 0; i < frames; i++)
            {
                float sum = 0;
                for (var c = 0; c < channels; c++)
                {
                    var offset = (i * channels + c) * bytesPerSample;
                    sum += isFloat && bytesPerSample == 4
                        ? BitConverter.ToSingle(buffer, offset)
                        : bytesPerSample == 2 ? BitConverter.ToInt16(buffer, offset) / 32768f
                        : BitConverter.ToInt32(buffer, offset) / 2147483648f;
                }
                Ring[_ringPos] = sum / channels;
                _ringPos = (_ringPos + 1) % FftSize;
                if (++_sinceLast >= hop)
                {
                    _sinceLast = 0;
                    Analyze(format.SampleRate);
                }
            }
        }
    }

    private static void Analyze(int sampleRate)
    {
        double energy = 0;
        for (var i = 0; i < FftSize; i++)
        {
            var sample = Ring[(_ringPos + i) % FftSize];
            energy += sample * sample;
            Fft[i].X = (float)(sample * FastFourierTransform.HannWindow(i, FftSize));
            Fft[i].Y = 0;
        }
        var rms = (float)Math.Sqrt(energy / FftSize);
        if (rms < Silence)
        {
            if (!_silentSent) SendSilence();
            return;
        }
        _silentSent = false;

        FastFourierTransform.FFT(true, FftOrder, Fft);
        var binHz = (double)sampleRate / FftSize;
        var bands = new float[4];
        for (var b = 0; b < 4; b++)
        {
            var from = Math.Max(1, (int)(BandEdges[b] / binHz));
            var to = Math.Min(FftSize / 2 - 1, Math.Max(from, (int)(BandEdges[b + 1] / binHz)));
            double sum = 0;
            for (var k = from; k <= to; k++) sum += Math.Sqrt(Fft[k].X * Fft[k].X + Fft[k].Y * Fft[k].Y);
            var magnitude = (float)(sum / (to - from + 1));
            // Ganancia que se adapta a la canción: el pico de cada banda baja
            // despacio (~4 s), así una canción suave también llena las barras.
            BandPeak[b] = Math.Max(magnitude, BandPeak[b] * 0.992f);
            bands[b] = Math.Clamp(magnitude / Math.Max(BandPeak[b], 1e-4f), 0f, 1f);
        }
        _levelPeak = Math.Max(rms, _levelPeak * 0.995f);
        var level = Math.Clamp(rms / Math.Max(_levelPeak, 1e-4f), 0f, 1f);

        // Golpe de graves: la energía de graves salta claramente por encima de su media reciente.
        var bass = bands[0];
        var now = Environment.TickCount64;
        var beat = bass > 0.55f && bass > _bassAverage * 1.35f && now - _lastBeatAt >= BeatRefractoryMs;
        if (beat) _lastBeatAt = now;
        _bassAverage = _bassAverage * 0.92f + bass * 0.08f;

        Program.Send(new
        {
            type = "pulse",
            bands = bands.Select(v => Math.Round(v, 3)).ToArray(),
            level = Math.Round(level, 3),
            beat,
        });
    }

    private static void SendSilence()
    {
        _silentSent = true;
        _bassAverage = 0;
        Program.Send(new { type = "pulse", bands = new[] { 0, 0, 0, 0 }, level = 0, beat = false });
    }
}
