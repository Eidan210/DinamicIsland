// =============================================================================
//  WakeModule.cs — «Hey Michi»: escucha local de la palabra de activación
// -----------------------------------------------------------------------------
//  Usa el detector de palabras clave de sherpa-onnx (Apache 2.0) con un modelo
//  pequeño que Michi descarga a la carpeta de modelos. Todo ocurre en este
//  equipo: el audio no se guarda ni sale de aquí; solo se avisa a Electron
//  cuando se oye la frase.
//
//  El volumen se iguala antes de escuchar (AutoGain): con el micrófono bajito el
//  detector no oía nada. Y al oír la frase el micrófono NO se cierra: se guarda lo
//  que se diga y VoiceModule lo toma tal cual (TryHandOff). Así «Hey Michi, pon
//  música» dicho de corrido no pierde el «pon» mientras se abre otra vez.
//
//  Órdenes:
//    wake start {"encoder":"…","decoder":"…","joiner":"…","tokens":"…","keywords":"…","threshold":0.25,"score":1.5}
//    wake stop
//  Mensajes: {type:"wake", event:"status"|"detected"|"error", …}
// =============================================================================

using System.Text.Json;
using NAudio.Wave;
using SherpaOnnx;

namespace WinHelper;

internal static class WakeModule
{
    private static readonly object StateLock = new();
    private static WaveInEvent? _waveIn;
    private static KeywordSpotter? _spotter;
    private static OnlineStream? _stream;
    private static bool _listening;
    private static long _ignoreUntil;
    private static AutoGain _gain = new();

    // Lo último que se oyó (PCM en bruto): incluye «Hey Michi», que ayuda a entender lo que sigue
    private const int HeadBytes = 13 * 3200;          // 1,3 s
    private const int MaxHandOffBytes = 60 * 3200;    // 6 s: si nadie lo toma, no crece más
    private const int HandOffMs = 4000;
    private static readonly MemoryStream Heard = new();
    private static bool _handOff;                      // se oyó la frase y el micrófono espera a VoiceModule
    private static Timer? _handOffTimer;
    private static EventHandler<WaveInEventArgs>? _forward; // ya lo tiene VoiceModule: cada trozo va para allá
    private static WaveInEvent? _forwardMic;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "wake") return false;
        var parts = argument?.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries) ?? Array.Empty<string>();
        var sub = parts.Length > 0 ? parts[0].ToLowerInvariant() : "";
        if (sub == "start") Start(parts.Length > 1 ? parts[1] : null);
        else if (sub == "stop") Stop("stopped");
        else if (sub == "status") EmitStatus("status");
        else return false;
        return true;
    }

    private static void Start(string? optionsJson)
    {
        lock (StateLock)
        {
            if (_listening) { EmitStatus("already"); return; }
            DropHandOffLocked();
            _forward = null;
            _forwardMic = null;
            if (!VoiceModule.IsMicrophoneAllowed()) { Error("mic_permission_denied", "Windows no permite usar el micrófono."); return; }
            if (WaveInEvent.DeviceCount == 0) { Error("no_microphone", "No hay ningún micrófono conectado."); return; }

            string encoder, decoder, joiner, tokens, keywords;
            float threshold, score;
            try
            {
                using var doc = JsonDocument.Parse(optionsJson ?? "{}");
                var root = doc.RootElement;
                string FilePath(string key)
                {
                    var value = root.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                    if (value.Length == 0 || !File.Exists(value)) throw new FileNotFoundException(key);
                    return value;
                }
                float Number(string key, float fallback, float min, float max)
                {
                    if (!root.TryGetProperty(key, out var v) || v.ValueKind != JsonValueKind.Number) return fallback;
                    return Math.Clamp((float)v.GetDouble(), min, max);
                }
                encoder = FilePath("encoder");
                decoder = FilePath("decoder");
                joiner = FilePath("joiner");
                tokens = FilePath("tokens");
                keywords = FilePath("keywords");
                threshold = Number("threshold", 0.25f, 0.05f, 0.9f);
                score = Number("score", 1.5f, 0.5f, 5f);
            }
            catch (Exception)
            {
                Error("model_missing", "Falta el modelo de Hey Michi.");
                return;
            }

            try
            {
                var config = new KeywordSpotterConfig();
                config.FeatConfig.SampleRate = 16000;
                config.FeatConfig.FeatureDim = 80;
                config.ModelConfig.Transducer.Encoder = encoder;
                config.ModelConfig.Transducer.Decoder = decoder;
                config.ModelConfig.Transducer.Joiner = joiner;
                config.ModelConfig.Tokens = tokens;
                config.ModelConfig.Provider = "cpu";
                config.ModelConfig.NumThreads = 1;
                config.ModelConfig.Debug = 0;
                config.KeywordsFile = keywords;
                config.KeywordsThreshold = threshold;
                config.KeywordsScore = score;

                _spotter = new KeywordSpotter(config);
                _stream = _spotter.CreateStream();

                _gain = new AutoGain();
                Heard.SetLength(0);
                _ignoreUntil = Program.Now() + 600; // el clic del micrófono al abrirse no cuenta
                _waveIn = MicInput.Start(100, OnData, mic => (_, e) =>
                {
                    if (e.Exception == null || !ReferenceEquals(mic, _waveIn)) return;
                    Error("device_error", e.Exception.Message);
                    Stop("device");
                });
                _listening = true;
                EmitStatus("status");
            }
            catch (Exception ex)
            {
                Program.LogError($"WakeModule: no se pudo iniciar: {ex.Message}");
                ReleaseLocked();
                Error("start_failed", "No se pudo empezar a escuchar.");
            }
        }
    }

    private static void OnData(object? sender, WaveInEventArgs e)
    {
        if (e.BytesRecorded <= 0) return;
        string? heard = null;
        EventHandler<WaveInEventArgs>? forward = null;
        lock (StateLock)
        {
            if (_forward != null && ReferenceEquals(sender, _forwardMic)) forward = _forward;
            else if (!ReferenceEquals(sender, _waveIn)) return;
            else if (_handOff) { if (Heard.Length < MaxHandOffBytes) Heard.Write(e.Buffer, 0, e.BytesRecorded); return; }
            else
            {
                if (!_listening || _spotter == null || _stream == null) return;
                Remember(e.Buffer, e.BytesRecorded);
                var samples = SpeechAudio.ToFloat(e.Buffer.AsSpan(0, e.BytesRecorded));
                _gain.Apply(samples);
                _stream.AcceptWaveform(SpeechAudio.Rate, samples);
                while (_spotter.IsReady(_stream))
                {
                    _spotter.Decode(_stream);
                    var keyword = _spotter.GetResult(_stream).Keyword;
                    if (string.IsNullOrEmpty(keyword)) continue;
                    _spotter.Reset(_stream);
                    if (Program.Now() >= _ignoreUntil) { heard = keyword; break; }
                }
                if (heard != null)
                {
                    // El micrófono sigue abierto y guardando hasta que VoiceModule lo tome (o caduque).
                    _listening = false;
                    _handOff = true;
                    TrimHeard();
                    _handOffTimer = new Timer(_ => { lock (StateLock) DropHandOffLocked(); }, null, HandOffMs, Timeout.Infinite);
                    ReleaseLocked();
                }
            }
        }
        if (forward != null) { forward(sender, e); return; }
        if (heard == null) return;
        EmitStatus("detected");
        Program.Send(new { type = "wake", @event = "detected", keyword = heard, at = Program.Now() });
    }

    /** Guarda solo los últimos 1,3 s: se deja crecer al doble y entonces se recorta. */
    private static void Remember(byte[] buffer, int count)
    {
        Heard.Write(buffer, 0, count);
        if (Heard.Length < HeadBytes * 2) return;
        TrimHeard();
    }

    private static void TrimHeard()
    {
        var extra = (int)Heard.Length - HeadBytes;
        if (extra <= 0) return;
        var all = Heard.GetBuffer();
        Buffer.BlockCopy(all, extra, all, 0, HeadBytes);
        Heard.SetLength(HeadBytes);
        Heard.Position = HeadBytes;
    }

    /**
     * VoiceModule se queda con el micrófono abierto y con lo que ya se oyó. Desde aquí cada trozo
     * nuevo le llega a `onData`; él lo cierra al terminar.
     */
    internal static bool TryHandOff(EventHandler<WaveInEventArgs> onData, EventHandler<StoppedEventArgs> onStopped, out WaveInEvent? mic, out byte[] head)
    {
        lock (StateLock)
        {
            mic = null;
            head = Array.Empty<byte>();
            if (!_handOff || _waveIn == null) return false;
            mic = _waveIn;
            head = Heard.ToArray();
            _forwardMic = mic;
            _forward = onData;
            mic.RecordingStopped += onStopped;
            _waveIn = null;
            _handOff = false;
            _handOffTimer?.Dispose();
            _handOffTimer = null;
            Heard.SetLength(0);
            return true;
        }
    }

    // Se llama con StateLock tomado
    private static void DropHandOffLocked()
    {
        _handOffTimer?.Dispose();
        _handOffTimer = null;
        if (!_handOff) return;
        _handOff = false;
        Heard.SetLength(0);
        var mic = _waveIn;
        _waveIn = null;
        CloseLater(mic);
    }

    // Detener desde el hilo de captura puede bloquearse: se libera aparte.
    private static void CloseLater(WaveInEvent? mic)
    {
        if (mic == null) return;
        _ = Task.Run(() =>
        {
            try { mic.StopRecording(); } catch { }
            try { mic.Dispose(); } catch { }
        });
    }

    private static void Stop(string reason)
    {
        lock (StateLock)
        {
            DropHandOffLocked();
            var mic = _waveIn;
            _waveIn = null;
            var wasListening = _listening;
            _listening = false;
            Heard.SetLength(0);
            ReleaseLocked();
            CloseLater(mic);
            if (!wasListening && reason == "stopped") { EmitStatus("status"); return; }
        }
        EmitStatus(reason);
    }

    private static void ReleaseLocked()
    {
        try { _stream?.Dispose(); } catch { }
        try { _spotter?.Dispose(); } catch { }
        _stream = null;
        _spotter = null;
    }

    private static void EmitStatus(string reason) =>
        Program.Send(new { type = "wake", @event = "status", listening = _listening, reason });

    private static void Error(string code, string message) =>
        Program.Send(new { type = "wake", @event = "error", error = code, message });
}
