// =============================================================================
//  LiveAudioModule.cs — Escucha continua para subtítulos y notas de reunión
// -----------------------------------------------------------------------------
//  Captura el audio del sistema (WASAPI loopback: videos, llamadas) y/o el
//  micrófono, lo pasa a 16 kHz mono en memoria, lo corta en frases por los
//  silencios y lo transcribe con Whisper.net en este equipo (GPU por Vulkan si
//  la hay, si no CPU). Nunca guarda audio en disco: solo envía el texto.
//
//  Protocolo (una línea por orden):
//    listen start {"sources":["system","mic"],"model":"…","language":"auto",
//                  "translate":false,"live":true}
//    listen stop
//  Respuestas (type = "listen"):
//    { event:"state", state:"listening"|"idle", sources }
//    { event:"segment", source:"system"|"mic", text, startMs, endMs }
//    { event:"level", system, mic }      (cada ~250 ms)
//    { event:"error", error, message }
// =============================================================================

using System.Collections.Concurrent;
using System.Text.Json;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using Whisper.net;

namespace WinHelper;

internal static class LiveAudioModule
{
    private const int SampleRate = 16_000;
    private const int FrameSamples = SampleRate / 10;      // 100 ms
    private const float SilenceRms = 0.008f;
    private const int MinSpeechFrames = 8;                  // 0,8 s de voz como mínimo
    private const int EndSilenceFrames = 6;                 // 0,6 s de silencio cierra la frase
    private const int MaxChunkFrames = 80;                  // 8 s como máximo por frase

    private static readonly object Gate = new();
    private static Session? _session;

    private sealed class Source
    {
        public required string Name;
        public IWaveIn? Capture;
        public WaveFormat? Format;
        public readonly List<float> Pending = new();        // muestras a 16 kHz sin trocear
        public readonly List<float> Chunk = new();
        public int SpeechFrames;
        public int SilentFrames;
        public long ChunkStartMs = -1;
        public double ResamplePos;
        public float Level;
    }

    private sealed class Session
    {
        public readonly CancellationTokenSource Cts = new();
        public readonly BlockingCollection<(string Source, float[] Samples, long StartMs, long EndMs)> Queue = new(new ConcurrentQueue<(string, float[], long, long)>());
        public readonly List<Source> Sources = new();
        public readonly long StartedAt = Environment.TickCount64;
        public long LastLevelAt;
        public bool Live = true;
        public Task? Worker;
    }

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "listen") return false;
        var text = (argument ?? "").Trim();
        var space = text.IndexOf(' ');
        var verb = space < 0 ? text : text[..space];
        var options = space < 0 ? "" : text[(space + 1)..];
        switch (verb)
        {
            case "start": Start(options); break;
            case "stop": Stop(); break;
            default: Program.Send(new { type = "listen", @event = "error", error = "bad_command", message = "Orden de escucha desconocida." }); break;
        }
        return true;
    }

    public static void Shutdown() => Stop(quiet: true);

    private static void Start(string optionsJson)
    {
        string[] sources = { "system" };
        string model = "", language = "auto";
        bool translate = false, live = true;
        try
        {
            if (!string.IsNullOrWhiteSpace(optionsJson))
            {
                using var doc = JsonDocument.Parse(optionsJson);
                var root = doc.RootElement;
                if (root.TryGetProperty("sources", out var list) && list.ValueKind == JsonValueKind.Array)
                    sources = list.EnumerateArray().Select(e => e.GetString() ?? "").Where(s => s is "system" or "mic").Distinct().ToArray();
                if (root.TryGetProperty("model", out var m)) model = m.GetString() ?? "";
                if (root.TryGetProperty("language", out var l)) language = l.GetString() ?? "auto";
                if (root.TryGetProperty("translate", out var t)) translate = t.ValueKind == JsonValueKind.True;
                if (root.TryGetProperty("live", out var v)) live = v.ValueKind != JsonValueKind.False;
            }
        }
        catch (JsonException)
        {
            Program.Send(new { type = "listen", @event = "error", error = "bad_options", message = "Opciones de escucha no válidas." });
            return;
        }
        if (sources.Length == 0) sources = new[] { "system" };
        if (language is not ("auto" or "es" or "en" or "pt" or "fr" or "de" or "it" or "ja" or "ko" or "zh")) language = "auto";

        if (string.IsNullOrWhiteSpace(model) || !File.Exists(model))
        {
            var fallback = Path.Combine(AppContext.BaseDirectory, "models", "ggml-base.bin");
            if (!File.Exists(fallback))
            {
                Program.Send(new { type = "listen", @event = "error", error = "model_missing", message = "Falta el modelo de Whisper." });
                return;
            }
            model = fallback;
        }
        if (sources.Contains("mic") && !VoiceModule.IsMicrophoneAllowed())
        {
            Program.Send(new { type = "listen", @event = "error", error = "mic_permission_denied", message = "Windows no deja usar el micrófono." });
            return;
        }

        Stop(quiet: true);
        var session = new Session { Live = live };
        try
        {
            foreach (var name in sources)
            {
                var source = new Source { Name = name };
                if (name == "system")
                {
                    var loopback = new WasapiLoopbackCapture();
                    source.Capture = loopback;
                    source.Format = loopback.WaveFormat;
                }
                else
                {
                    if (WaveInEvent.DeviceCount == 0)
                    {
                        Program.Send(new { type = "listen", @event = "error", error = "no_microphone", message = "No hay micrófono conectado." });
                        continue;
                    }
                    var mic = new WaveInEvent { WaveFormat = new WaveFormat(SampleRate, 16, 1), BufferMilliseconds = 100 };
                    source.Capture = mic;
                    source.Format = mic.WaveFormat;
                }
                var captured = source;
                source.Capture.DataAvailable += (_, e) => OnData(session, captured, e.Buffer, e.BytesRecorded);
                session.Sources.Add(source);
            }
            if (session.Sources.Count == 0) return;
            session.Worker = Task.Run(() => TranscribeLoop(session, model, language, translate));
            lock (Gate) _session = session;
            foreach (var source in session.Sources) source.Capture!.StartRecording();
            Program.Send(new { type = "listen", @event = "state", state = "listening", sources = session.Sources.Select(s => s.Name).ToArray() });
        }
        catch (Exception ex)
        {
            Program.LogError($"Escucha continua: {ex.Message}");
            Teardown(session);
            lock (Gate) if (_session == session) _session = null;
            Program.Send(new { type = "listen", @event = "error", error = "capture_failed", message = "No se pudo abrir el audio del equipo." });
        }
    }

    private static void Stop(bool quiet = false)
    {
        Session? session;
        lock (Gate) { session = _session; _session = null; }
        if (session == null)
        {
            if (!quiet) Program.Send(new { type = "listen", @event = "state", state = "idle" });
            return;
        }
        foreach (var source in session.Sources)
        {
            try { source.Capture?.StopRecording(); } catch { }
            // Lo último que se dijo también cuenta.
            lock (source) FlushChunk(session, source, force: true);
        }
        session.Queue.CompleteAdding();
        _ = Task.Run(async () =>
        {
            try { if (session.Worker != null) await session.Worker.WaitAsync(TimeSpan.FromSeconds(60)); } catch { }
            Teardown(session);
            if (!quiet) Program.Send(new { type = "listen", @event = "state", state = "idle" });
        });
    }

    private static void Teardown(Session session)
    {
        session.Cts.Cancel();
        foreach (var source in session.Sources)
        {
            try { source.Capture?.Dispose(); } catch { }
        }
    }

    // ---------------------------------------------------------------------
    //  Audio → 16 kHz mono → frases
    // ---------------------------------------------------------------------

    private static void OnData(Session session, Source source, byte[] buffer, int bytes)
    {
        if (bytes <= 0 || source.Format == null) return;
        lock (source)
        {
            AppendResampled(source, buffer, bytes);
            while (source.Pending.Count >= FrameSamples)
            {
                var frame = source.Pending.GetRange(0, FrameSamples);
                source.Pending.RemoveRange(0, FrameSamples);
                OnFrame(session, source, frame);
            }
        }
        var now = Environment.TickCount64;
        if (now - session.LastLevelAt >= 250)
        {
            session.LastLevelAt = now;
            var system = session.Sources.FirstOrDefault(s => s.Name == "system")?.Level ?? 0f;
            var mic = session.Sources.FirstOrDefault(s => s.Name == "mic")?.Level ?? 0f;
            Program.Send(new { type = "listen", @event = "level", system = Math.Round(system, 3), mic = Math.Round(mic, 3) });
        }
    }

    /** Lee PCM de 16 bits o float de 32 bits, mezcla los canales y remuestrea (lineal) a 16 kHz. */
    private static void AppendResampled(Source source, byte[] buffer, int bytes)
    {
        var format = source.Format!;
        var channels = Math.Max(1, format.Channels);
        var isFloat = format.Encoding == WaveFormatEncoding.IeeeFloat
            || (format.Encoding == WaveFormatEncoding.Extensible && format.BitsPerSample == 32);
        var bytesPerSample = format.BitsPerSample / 8;
        if (bytesPerSample is not (2 or 4)) return;
        var frames = bytes / (bytesPerSample * channels);
        var mono = new float[frames];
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
            mono[i] = sum / channels;
        }
        if (format.SampleRate == SampleRate)
        {
            source.Pending.AddRange(mono);
            return;
        }
        var step = (double)format.SampleRate / SampleRate;
        var pos = source.ResamplePos;
        while (pos < frames - 1)
        {
            var index = (int)pos;
            var frac = (float)(pos - index);
            source.Pending.Add(mono[index] * (1 - frac) + mono[index + 1] * frac);
            pos += step;
        }
        source.ResamplePos = pos - frames;
        if (source.ResamplePos < 0) source.ResamplePos = 0;
    }

    private static void OnFrame(Session session, Source source, List<float> frame)
    {
        double sum = 0;
        foreach (var sample in frame) sum += sample * sample;
        var rms = (float)Math.Sqrt(sum / frame.Count);
        source.Level = Math.Min(1f, rms * 4);
        var speaking = rms >= SilenceRms;
        var nowMs = Environment.TickCount64 - session.StartedAt;

        if (speaking)
        {
            if (source.ChunkStartMs < 0) source.ChunkStartMs = Math.Max(0, nowMs - 100);
            source.SpeechFrames++;
            source.SilentFrames = 0;
            source.Chunk.AddRange(frame);
        }
        else if (source.ChunkStartMs >= 0)
        {
            source.SilentFrames++;
            source.Chunk.AddRange(frame);
            if (source.SilentFrames >= EndSilenceFrames) FlushChunk(session, source, force: false);
        }
        if (source.Chunk.Count >= MaxChunkFrames * FrameSamples) FlushChunk(session, source, force: true);
    }

    private static void FlushChunk(Session session, Source source, bool force)
    {
        if (source.ChunkStartMs >= 0 && (source.SpeechFrames >= MinSpeechFrames || (force && source.SpeechFrames >= 3)))
        {
            var endMs = Environment.TickCount64 - session.StartedAt;
            // En subtítulos en vivo, si Whisper se queda atrás se salta lo viejo.
            while (session.Live && session.Queue.Count >= 3 && session.Queue.TryTake(out _)) { }
            if (!session.Queue.IsAddingCompleted)
                session.Queue.TryAdd((source.Name, source.Chunk.ToArray(), source.ChunkStartMs, endMs));
        }
        source.Chunk.Clear();
        source.SpeechFrames = 0;
        source.SilentFrames = 0;
        source.ChunkStartMs = -1;
    }

    // ---------------------------------------------------------------------
    //  Whisper
    // ---------------------------------------------------------------------

    private static async Task TranscribeLoop(Session session, string model, string language, bool translate)
    {
        try
        {
            using var factory = WhisperFactory.FromPath(model);
            var builder = factory.CreateBuilder()
                .WithLanguage(language)
                .WithThreads(Math.Clamp(Environment.ProcessorCount / 2, 1, 4))
                .WithNoContext()
                .WithSingleSegment();
            if (translate) builder = builder.WithTranslate();
            using var processor = builder.Build();
            foreach (var (name, samples, startMs, endMs) in session.Queue.GetConsumingEnumerable())
            {
                if (session.Cts.IsCancellationRequested && session.Live) break;
                var text = new System.Text.StringBuilder();
                await foreach (var segment in processor.ProcessAsync(samples, CancellationToken.None))
                    text.Append(segment.Text);
                var clean = text.ToString().Trim();
                if (clean.Length > 0)
                    Program.Send(new { type = "listen", @event = "segment", source = name, text = clean, startMs, endMs });
            }
        }
        catch (Exception ex)
        {
            Program.LogError($"Whisper en escucha continua: {ex.Message}");
            Program.Send(new { type = "listen", @event = "error", error = "transcribe_failed", message = "Whisper no pudo transcribir el audio." });
            Stop(quiet: true);
        }
    }
}
