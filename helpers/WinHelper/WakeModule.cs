// =============================================================================
//  WakeModule.cs — «Hey Michi»: escucha local de la palabra de activación
// -----------------------------------------------------------------------------
//  Usa el detector de palabras clave de sherpa-onnx (Apache 2.0) con un modelo
//  pequeño que Michi descarga a la carpeta de modelos. Todo ocurre en este
//  equipo: el audio no se guarda ni sale de aquí; solo se avisa a Electron
//  cuando se oye la frase. Al oírla, el micrófono se libera para que
//  VoiceModule grabe la orden con Whisper.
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

                var waveIn = new WaveInEvent { WaveFormat = new WaveFormat(16000, 16, 1), BufferMilliseconds = 100 };
                waveIn.DataAvailable += OnData;
                waveIn.RecordingStopped += (_, e) =>
                {
                    if (e.Exception != null) { Error("device_error", e.Exception.Message); Stop("device"); }
                };
                _waveIn = waveIn;
                _ignoreUntil = Program.Now() + 600; // el clic del micrófono al abrirse no cuenta
                waveIn.StartRecording();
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
        lock (StateLock)
        {
            if (!_listening || _spotter == null || _stream == null) return;
            var samples = new float[e.BytesRecorded / 2];
            for (int i = 0, j = 0; j < samples.Length; i += 2, j++)
            {
                samples[j] = (short)(e.Buffer[i] | (e.Buffer[i + 1] << 8)) / 32768f;
            }
            _stream.AcceptWaveform(16000, samples);
            while (_spotter.IsReady(_stream))
            {
                _spotter.Decode(_stream);
                var keyword = _spotter.GetResult(_stream).Keyword;
                if (!string.IsNullOrEmpty(keyword))
                {
                    _spotter.Reset(_stream);
                    if (Program.Now() >= _ignoreUntil) { heard = keyword; break; }
                }
            }
        }
        if (heard == null) return;
        // Se suelta el micrófono antes de avisar: VoiceModule lo abre enseguida para la orden.
        Stop("detected");
        Program.Send(new { type = "wake", @event = "detected", keyword = heard, at = Program.Now() });
    }

    private static void Stop(string reason)
    {
        WaveInEvent? waveIn;
        lock (StateLock)
        {
            waveIn = _waveIn;
            _waveIn = null;
            var wasListening = _listening;
            _listening = false;
            if (waveIn != null) waveIn.DataAvailable -= OnData;
            ReleaseLocked();
            if (!wasListening && reason == "stopped") { EmitStatus("status"); return; }
        }
        if (waveIn != null)
        {
            // Detener desde el hilo de captura puede bloquearse: se libera aparte.
            _ = Task.Run(() =>
            {
                try { waveIn.StopRecording(); } catch { }
                try { waveIn.Dispose(); } catch { }
            });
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
