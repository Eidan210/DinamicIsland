// =============================================================================
//  SpeechEngine.cs — Dictado preciso con Parakeet TDT 0.6B v3 (sin nada de Windows)
// -----------------------------------------------------------------------------
//  Parakeet (NVIDIA, CC-BY-4.0) corre en este equipo con sherpa-onnx. En español
//  se equivoca unas cuatro veces menos que Whisper «base» y además va más rápido.
//
//  Ocupa bastante memoria mientras trabaja, así que solo está cargado mientras
//  dictas y unos segundos después (por si dictas otra vez); luego se suelta.
//
//  DictationDraft lleva el texto de un dictado: lo que ya quedó cerrado en una
//  pausa no se vuelve a transcribir. Así el texto en vivo cuesta siempre lo
//  mismo, dure lo que dure el dictado, y al terminar solo falta el último trozo.
// =============================================================================

using SherpaOnnx;

namespace WinHelper;

internal static class SpeechEngine
{
    private const int KeepWarmMs = 25_000;
    private static readonly string[] Files = { "encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt" };
    private static readonly long[] MinBytes = { 100_000_000, 1_000_000, 1_000_000, 10_000 };

    private static readonly object Gate = new();
    private static OfflineRecognizer? _recognizer;
    private static string _loadedFrom = "";
    private static int _users;
    private static Timer? _unloadTimer;

    /** ¿Es una carpeta con el modelo completo? Un archivo a medias tumbaría el motor nativo. */
    public static bool IsModel(string? folder)
    {
        if (string.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder)) return false;
        for (var i = 0; i < Files.Length; i++)
        {
            var info = new FileInfo(Path.Combine(folder, Files[i]));
            if (!info.Exists || info.Length < MinBytes[i]) return false;
        }
        return true;
    }

    /** Mientras haya alguien usándolo no se descarga de la memoria. Carga el modelo si hace falta. */
    public static IDisposable Use(string folder)
    {
        lock (Gate)
        {
            _unloadTimer?.Dispose();
            _unloadTimer = null;
            if (_recognizer == null || _loadedFrom != folder)
            {
                if (_users == 0) Unload();
                var config = new OfflineRecognizerConfig();
                config.FeatConfig.SampleRate = SpeechAudio.Rate;
                config.FeatConfig.FeatureDim = 80;
                config.ModelConfig.Transducer.Encoder = Path.Combine(folder, Files[0]);
                config.ModelConfig.Transducer.Decoder = Path.Combine(folder, Files[1]);
                config.ModelConfig.Transducer.Joiner = Path.Combine(folder, Files[2]);
                config.ModelConfig.Tokens = Path.Combine(folder, Files[3]);
                config.ModelConfig.ModelType = "nemo_transducer";
                config.ModelConfig.Provider = "cpu";
                config.ModelConfig.NumThreads = Math.Clamp(Environment.ProcessorCount / 2, 1, 4);
                config.ModelConfig.Debug = 0;
                config.DecodingMethod = "greedy_search";
                _recognizer = new OfflineRecognizer(config);
                _loadedFrom = folder;
            }
            _users++;
        }
        return new Lease();
    }

    /** Transcribe un trozo. Solo dentro de un Use(). */
    public static string Transcribe(float[] samples)
    {
        if (!SpeechAudio.HasSpeech(samples)) return "";
        lock (Gate)
        {
            if (_recognizer == null) return "";
            using var stream = _recognizer.CreateStream();
            stream.AcceptWaveform(SpeechAudio.Rate, SpeechAudio.Normalize(samples));
            _recognizer.Decode(stream);
            return (stream.Result.Text ?? "").Trim();
        }
    }

    private static void Release()
    {
        lock (Gate)
        {
            _users = Math.Max(0, _users - 1);
            if (_users > 0 || _recognizer == null) return;
            _unloadTimer?.Dispose();
            _unloadTimer = new Timer(_ =>
            {
                lock (Gate) { if (_users > 0) return; Unload(); }
                OnUnloaded?.Invoke();
            }, null, KeepWarmMs, Timeout.Infinite);
        }
    }

    /** Se avisa al soltar el modelo, para devolver la memoria a Windows. */
    public static Action? OnUnloaded { get; set; }

    private static void Unload()
    {
        try { _recognizer?.Dispose(); } catch { }
        _recognizer = null;
        _loadedFrom = "";
    }

    private sealed class Lease : IDisposable
    {
        private int _released;
        public void Dispose() { if (Interlocked.Exchange(ref _released, 1) == 0) Release(); }
    }
}

/** El texto de un dictado que va creciendo. */
internal sealed class DictationDraft
{
    private const int MinSegment = 10 * SpeechAudio.Rate;
    private const int CloseAfter = 16 * SpeechAudio.Rate;
    private const int MaxSegment = 26 * SpeechAudio.Rate;

    private readonly object _gate = new();
    private readonly List<string> _closed = new();
    private int _closedSamples;

    /** Hasta qué muestra está ya cerrado el texto: lo de antes no hace falta volver a pasarlo. */
    public int ClosedSamples { get { lock (_gate) return _closedSamples; } }

    /**
     * `read(desde)` devuelve el audio desde esa muestra. Cierra los trozos que ya se pueden cerrar y
     * devuelve todo el texto; con `final` a falso, lo último es provisional.
     */
    public string Update(Func<int, float[]> read, Func<float[], string> transcribe, CancellationToken token)
    {
        lock (_gate)
        {
            var pending = read(_closedSamples);
            while (pending.Length > CloseAfter)
            {
                token.ThrowIfCancellationRequested();
                var cut = SpeechAudio.FindCut(pending, MinSegment, Math.Min(pending.Length, MaxSegment));
                // Aún sin pausa clara y todavía cabe: se espera a la siguiente vuelta.
                if (cut == 0 && pending.Length < MaxSegment) break;
                if (cut == 0) cut = MaxSegment;
                var text = transcribe(pending[..cut]);
                if (text.Length > 0) _closed.Add(text);
                _closedSamples += cut;
                pending = pending[cut..];
            }
            token.ThrowIfCancellationRequested();
            var tail = transcribe(pending);
            return string.Join(" ", tail.Length > 0 ? _closed.Append(tail) : _closed).Trim();
        }
    }
}
