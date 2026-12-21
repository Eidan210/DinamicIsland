// =============================================================================
//  VoiceModule.cs — Dictado por voz local en memoria con NAudio
// -----------------------------------------------------------------------------
//  Captura audio del micrófono a 16 kHz mono 16-bit PCM en memoria, transmite
//  niveles RMS en tiempo real a Electron y transcribe bajo demanda.
//  Dos motores, según lo que haya en `modelPath`:
//    • una carpeta con Parakeet → SpeechEngine (el preciso, recomendado);
//    • un archivo .bin → Whisper.net (el de siempre, o para otros idiomas).
//  En reposo no gasta procesador y el modelo se suelta de la memoria.
//  Mientras hablas, cada ~1 s vuelve a transcribir lo que llevas dicho y manda un
//  evento "partial" con el texto: la isla lo va escribiendo en vivo. Al terminar,
//  la transcripción completa ("transcript") es la que vale.
// =============================================================================

using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using NAudio.Utils;
using NAudio.Wave;
using Whisper.net;

namespace WinHelper;

internal static class VoiceModule
{
    private static readonly object StateLock = new();
    private static WaveInEvent? _waveIn;
    private static MemoryStream? _audioBuffer;
    private static WaveFileWriter? _waveWriter;
    private static TaskCompletionSource<bool>? _recordingStoppedTcs;
    private static Task? _teardownTask;
    private static CancellationTokenSource? _transcriptionCts;
    private static string _currentModelPath = "";
    private static string _currentLanguage = "es";
    private static bool _afterWake; // la orden que sigue a «Hey Michi»
    private static long _recordingStartTime;
    private static long _lastLevelEmitTime;
    private static DictationDraft? _draft; // el texto del dictado en curso (solo con Parakeet)
    private static volatile string _status = "idle"; // "idle" | "recording" | "transcribing"

    // Dictado en vivo: copia del audio en bruto (PCM 16 bits) y el bucle que transcribe a ratos
    private static MemoryStream? _livePcm;
    private static CancellationTokenSource? _liveCts;
    private const int LiveIntervalMs = 900;       // entre una pasada y la siguiente
    private const int LiveMinNewBytes = 16000;     // medio segundo de audio nuevo (16 kHz · 2 bytes)
    private const int LiveWindowBytes = 28 * 32000; // Whisper mira como mucho 30 s: usamos los últimos 28

    public static void Start()
    {
        // En reposo no se inicializa nada de audio ni de voz (0% CPU, 0 MB)
        SpeechEngine.OnUnloaded = ForceWorkingSetCleanup;
    }

    public static async Task<bool> TryRunCommandAsync(string command, string? argument)
    {
        switch (command)
        {
            case "voice":
            {
                var subParts = argument?.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
                var subCommand = subParts != null && subParts.Length > 0 ? subParts[0].ToLowerInvariant() : "";
                var subArg = subParts != null && subParts.Length > 1 ? subParts[1] : null;

                switch (subCommand)
                {
                    case "start":
                        await StartRecordingAsync(subArg);
                        return true;
                    case "stop":
                        await StopAndTranscribeAsync();
                        return true;
                    case "cancel":
                        CancelRecording();
                        return true;
                    case "status":
                        EmitStatus();
                        return true;
                    default:
                        return false;
                }
            }

            case "voice:start" or "voice-start":
                await StartRecordingAsync(argument);
                return true;

            case "voice:stop" or "voice-stop":
                await StopAndTranscribeAsync();
                return true;

            case "voice:cancel" or "voice-cancel":
                CancelRecording();
                return true;

            case "voice:status":
                EmitStatus();
                return true;

            default:
                return false;
        }
    }

    private static async Task StartRecordingAsync(string? optionsJson)
    {
        Task? pendingTeardown = null;
        lock (StateLock)
        {
            if (_status != "idle")
            {
                Program.LogError($"VoiceModule: no se puede iniciar, estado actual = {_status}");
                return;
            }
            pendingTeardown = _teardownTask;
        }

        // Si había una detención previa terminando de liberar el hardware, esperamos a que concluya
        if (pendingTeardown != null)
        {
            try { await pendingTeardown; } catch { }
        }

        lock (StateLock)
        {
            if (_status != "idle") return;

            // 1. Verificación de permisos de privacidad de Windows
            if (!IsMicrophoneAllowed())
            {
                Program.Send(new
                {
                    type = "voice",
                    @event = "error",
                    error = "mic_permission_denied",
                    message = "El acceso al micrófono está desactivado en la configuración de privacidad de Windows."
                });
                return;
            }

            // 2. Verificación de dispositivos disponibles
            if (WaveInEvent.DeviceCount == 0)
            {
                Program.Send(new
                {
                    type = "voice",
                    @event = "error",
                    error = "no_microphone",
                    message = "No se detectó ningún micrófono conectado en Windows."
                });
                return;
            }

            // 3. Parsear opciones
            ParseOptions(optionsJson);

            try
            {
                _audioBuffer = new MemoryStream();
                _waveWriter = new WaveFileWriter(_audioBuffer, new WaveFormat(16000, 16, 1));

                var tcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                _recordingStoppedTcs = tcs;

                _recordingStartTime = Program.Now();
                _lastLevelEmitTime = 0;
                _livePcm = new MemoryStream();
                _draft = SpeechEngine.IsModel(_currentModelPath) ? new DictationDraft() : null;

                // Grabar antes de emitir estado. Tras «Hey Michi» el micrófono ya está abierto y trae
                // lo que se dijo de corrido: se sigue con él para no perder ni una sílaba.
                if (_afterWake && WakeModule.TryHandOff(OnDataAvailable, OnRecordingStopped, out var wakeMic, out var head))
                {
                    _waveIn = wakeMic;
                    _waveWriter.Write(head, 0, head.Length);
                    _livePcm.Write(head, 0, head.Length);
                }
                else
                {
                    _waveIn = MicInput.Start(50, OnDataAvailable, _ => OnRecordingStopped);
                }

                // Solo tras éxito en hardware pasamos a recording y emitimos estado
                _status = "recording";
                EmitStatus();
                StartLiveLoop(_currentModelPath, _currentLanguage);
            }
            catch (Exception ex)
            {
                CleanupAudioStreams();
                _waveIn = null;
                _recordingStoppedTcs = null;
                _status = "idle";
                EmitStatus();
                Program.LogError($"Error al iniciar grabación: {ex.Message}");
                Program.Send(new
                {
                    type = "voice",
                    @event = "error",
                    error = "device_error",
                    message = ex.Message
                });
            }
        }
    }

    private static void ParseOptions(string? optionsJson)
    {
        _afterWake = false;
        if (string.IsNullOrWhiteSpace(optionsJson)) return;
        try
        {
            using var doc = JsonDocument.Parse(optionsJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("modelPath", out var mp) && mp.ValueKind == JsonValueKind.String)
            {
                _currentModelPath = mp.GetString() ?? "";
            }
            if (root.TryGetProperty("language", out var lang) && lang.ValueKind == JsonValueKind.String)
            {
                _currentLanguage = lang.GetString() ?? "es";
            }
            _afterWake = root.TryGetProperty("afterWake", out var aw) && aw.ValueKind == JsonValueKind.True;
        }
        catch
        {
            _currentModelPath = optionsJson.Trim('"', '\'');
        }
    }

    private static void OnDataAvailable(object? sender, WaveInEventArgs e)
    {
        if (e.BytesRecorded <= 0) return;

        lock (StateLock)
        {
            if (_status != "recording" || _waveWriter == null) return;
            try
            {
                _waveWriter.Write(e.Buffer, 0, e.BytesRecorded);
                _livePcm?.Write(e.Buffer, 0, e.BytesRecorded);
            }
            catch { return; }
        }

        // Cálculo de nivel RMS
        int sampleCount = e.BytesRecorded / 2;
        double sumSquare = 0;
        for (int i = 0; i < e.BytesRecorded; i += 2)
        {
            short sample = (short)(e.Buffer[i] | (e.Buffer[i + 1] << 8));
            float norm = sample / 32768f;
            sumSquare += norm * norm;
        }

        double rms = sampleCount > 0 ? Math.Sqrt(sumSquare / sampleCount) : 0;
        float level = (float)Math.Clamp(rms * 3.0, 0.0, 1.0);

        long now = Program.Now();
        if (now - _lastLevelEmitTime >= 45) // ~20 Hz
        {
            _lastLevelEmitTime = now;
            Program.Send(new
            {
                type = "voice",
                @event = "level",
                level = Math.Round(level, 3),
                rms = Math.Round(rms, 4)
            });
        }
    }

    private static async Task StopAndTranscribeAsync()
    {
        byte[]? wavData = null;
        long durationMs = 0;
        string modelPath = "";
        string language = "es";
        DictationDraft? draft = null;
        WaveInEvent? waveIn = null;
        TaskCompletionSource<bool>? stoppedTcs = null;

        lock (StateLock)
        {
            if (_status != "recording") return;

            _status = "transcribing";
            EmitStatus();
            StopLiveLoop();

            durationMs = Program.Now() - _recordingStartTime;
            modelPath = _currentModelPath;
            language = _currentLanguage;
            draft = _draft;
            _draft = null;

            waveIn = _waveIn;
            stoppedTcs = _recordingStoppedTcs;
            _waveIn = null;
            _recordingStoppedTcs = null;
        }

        // Iniciar parada de hardware de forma segura y esperar a que complete la escritura
        if (waveIn != null)
        {
            _teardownTask = SafeTeardownWaveInAsync(waveIn, stoppedTcs);
            if (stoppedTcs != null)
            {
                try { await Task.WhenAny(stoppedTcs.Task, Task.Delay(150)); } catch { }
            }
        }

        lock (StateLock)
        {
            try
            {
                _waveWriter?.Flush();
                _waveWriter?.Dispose();
                _waveWriter = null;
                wavData = _audioBuffer?.ToArray();
            }
            catch { }
            finally
            {
                CleanupAudioStreams();
            }
        }

        if (wavData == null || wavData.Length <= 44) // 44 bytes es solo la cabecera WAV vacía
        {
            lock (StateLock)
            {
                if (_status == "transcribing")
                {
                    _status = "idle";
                    EmitStatus();
                }
            }
            ForceWorkingSetCleanup();
            return;
        }

        // Lanzar transcripción en segundo plano sin bloquear el bucle de órdenes de stdin
        var cts = new CancellationTokenSource();
        lock (StateLock)
        {
            if (_status != "transcribing") return;
            _transcriptionCts = cts;
        }

        _ = Task.Run(async () =>
        {
            if (draft != null) FinishDraft(draft, wavData, durationMs, modelPath, cts);
            else await ExecuteWhisperTranscriptionAsync(wavData, durationMs, modelPath, language, cts);
        });
    }

    // ------------------------------------------------------------------
    //  Dictado en vivo
    // ------------------------------------------------------------------
    private static void StartLiveLoop(string modelPath, string language)
    {
        var cts = new CancellationTokenSource();
        _liveCts = cts;
        var draft = _draft;
        _ = Task.Run(() => draft != null ? RunDraftLoopAsync(draft, modelPath, cts.Token) : RunLiveLoopAsync(modelPath, language, cts.Token));
    }

    // Parakeet: el modelo se carga mientras hablas, y cada vuelta solo pasa lo que aún no está cerrado.
    private static async Task RunDraftLoopAsync(DictationDraft draft, string folder, CancellationToken token)
    {
        try
        {
            using var engine = SpeechEngine.Use(folder);
            long lastLength = 0, passMs = 0;
            var lastText = "";
            while (!token.IsCancellationRequested)
            {
                // Descansa al menos el triple de lo que trabajó: en un equipo lento el texto sale
                // más espaciado, pero no se come el procesador.
                await Task.Delay((int)Math.Clamp(passMs * 3, LiveIntervalMs, 5000), token);
                lock (StateLock)
                {
                    if (_status != "recording" || _livePcm == null) return;
                    if (_livePcm.Length - lastLength < LiveMinNewBytes) continue;
                    lastLength = _livePcm.Length;
                }
                var watch = Stopwatch.StartNew();
                var text = draft.Update(from => ReadLive(from), SpeechEngine.Transcribe, token);
                passMs = watch.ElapsedMilliseconds;
                if (token.IsCancellationRequested) return;
                if (text.Length == 0 || text == lastText) continue;
                lastText = text;
                lock (StateLock) { if (_status != "recording") return; }
                Program.Send(new { type = "voice", @event = "partial", text });
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            // El dictado en vivo es un extra: si falla, la transcripción final sigue igual
            Program.LogError($"VoiceModule: dictado en vivo: {ex.Message}");
        }
    }

    private static float[] ReadLive(int fromSample)
    {
        lock (StateLock)
        {
            if (_livePcm == null) return Array.Empty<float>();
            var start = Math.Min(fromSample * 2L, _livePcm.Length);
            return SpeechAudio.ToFloat(_livePcm.GetBuffer().AsSpan((int)start, (int)(_livePcm.Length - start)));
        }
    }

    private static void FinishDraft(DictationDraft draft, byte[] wavData, long durationMs, string folder, CancellationTokenSource cts)
    {
        const int header = 44; // cabecera WAV
        try
        {
            using var engine = SpeechEngine.Use(folder);
            var text = draft.Update(
                from => SpeechAudio.ToFloat(wavData.AsSpan(Math.Min(header + from * 2, wavData.Length))),
                SpeechEngine.Transcribe, cts.Token);
            if (cts.IsCancellationRequested) return;
            Program.Send(new { type = "voice", @event = "transcript", text, durationMs });
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            if (cts.IsCancellationRequested) return;
            Program.LogError($"Error al transcribir con Parakeet: {ex.Message}");
            Program.Send(new { type = "voice", @event = "error", error = "transcription_error", message = ex.Message });
        }
        finally { EndTranscription(cts); }
    }

    // Se llama con StateLock tomado
    private static void StopLiveLoop()
    {
        try { _liveCts?.Cancel(); } catch { }
        _liveCts = null;
        try { _livePcm?.Dispose(); } catch { }
        _livePcm = null;
    }

    private static string ResolveModelPath(string modelPath)
    {
        if (!string.IsNullOrWhiteSpace(modelPath) && File.Exists(modelPath)) return modelPath;
        var fallback = Path.Combine(AppContext.BaseDirectory, "models", "ggml-base.bin");
        return File.Exists(fallback) ? fallback : "";
    }

    private static async Task RunLiveLoopAsync(string modelPath, string language, CancellationToken token)
    {
        var path = ResolveModelPath(modelPath);
        if (path.Length == 0) return; // sin modelo: el error lo avisa la transcripción final
        try
        {
            using var factory = WhisperFactory.FromPath(path);
            using var processor = factory.CreateBuilder()
                .WithLanguage(string.IsNullOrWhiteSpace(language) ? "auto" : language)
                .WithThreads(Math.Clamp(Environment.ProcessorCount / 2, 1, 4))
                .Build();
            long lastLength = 0;
            string lastText = "";
            while (!token.IsCancellationRequested)
            {
                await Task.Delay(LiveIntervalMs, token);
                byte[]? pcm = null;
                lock (StateLock)
                {
                    if (_status != "recording" || _livePcm == null) return;
                    var len = _livePcm.Length;
                    if (len - lastLength < LiveMinNewBytes) continue;
                    lastLength = len;
                    var start = Math.Max(0, len - LiveWindowBytes);
                    start -= start % 2;
                    pcm = new byte[len - start];
                    var buffer = _livePcm.GetBuffer();
                    Buffer.BlockCopy(buffer, (int)start, pcm, 0, pcm.Length);
                }
                if (pcm == null) continue;
                using var wav = new MemoryStream();
                using (var writer = new WaveFileWriter(new IgnoreDisposeStream(wav), new WaveFormat(16000, 16, 1)))
                {
                    writer.Write(pcm, 0, pcm.Length);
                }
                wav.Position = 0;
                var sb = new StringBuilder();
                await foreach (var segment in processor.ProcessAsync(wav, token))
                {
                    sb.Append(segment.Text);
                }
                var text = sb.ToString().Trim();
                if (token.IsCancellationRequested) return;
                if (text.Length == 0 || text == lastText) continue;
                lastText = text;
                lock (StateLock)
                {
                    if (_status != "recording") return;
                }
                Program.Send(new
                {
                    type = "voice",
                    @event = "partial",
                    text
                });
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            // El dictado en vivo es un extra: si falla, la transcripción final sigue igual
            Program.LogError($"VoiceModule: dictado en vivo: {ex.Message}");
        }
    }

    private static async Task ExecuteWhisperTranscriptionAsync(
        byte[] wavData,
        long durationMs,
        string modelPath,
        string language,
        CancellationTokenSource cts)
    {
        try
        {
            if (cts.IsCancellationRequested) return;

            if (string.IsNullOrWhiteSpace(modelPath) || !File.Exists(modelPath))
            {
                var fallback = Path.Combine(AppContext.BaseDirectory, "models", "ggml-base.bin");
                if (File.Exists(fallback))
                {
                    modelPath = fallback;
                }
                else
                {
                    Program.Send(new
                    {
                        type = "voice",
                        @event = "error",
                        error = "model_missing",
                        message = $"No se encontró el modelo de voz en: '{modelPath}'."
                    });
                    return;
                }
            }

            if (cts.IsCancellationRequested) return;

            using var wavStream = new MemoryStream(wavData);
            using var factory = WhisperFactory.FromPath(modelPath);
            using var processor = factory.CreateBuilder()
                .WithLanguage(string.IsNullOrWhiteSpace(language) ? "auto" : language)
                .WithThreads(Math.Clamp(Environment.ProcessorCount, 1, 4))
                .Build();

            var sb = new StringBuilder();
            await foreach (var segment in processor.ProcessAsync(wavStream, cts.Token))
            {
                if (cts.IsCancellationRequested) return;
                sb.Append(segment.Text);
            }

            if (cts.IsCancellationRequested) return;

            var text = sb.ToString().Trim();
            Program.Send(new
            {
                type = "voice",
                @event = "transcript",
                text,
                durationMs
            });
        }
        catch (OperationCanceledException)
        {
            // Cancelado intencionalmente por voz:cancel
        }
        catch (Exception ex)
        {
            if (!cts.IsCancellationRequested)
            {
                Program.LogError($"Error en transcripción Whisper: {ex.Message}");
                Program.Send(new
                {
                    type = "voice",
                    @event = "error",
                    error = "transcription_error",
                    message = ex.Message
                });
            }
        }
        finally { EndTranscription(cts); }
    }

    private static void EndTranscription(CancellationTokenSource cts)
    {
        lock (StateLock)
        {
            // Si se canceló y ya hay otro dictado en marcha, el estado es del nuevo.
            if (_transcriptionCts == cts)
            {
                _transcriptionCts = null;
                if (_status == "transcribing")
                {
                    _status = "idle";
                    EmitStatus();
                }
            }
        }
        ForceWorkingSetCleanup();
    }

    private static void CancelRecording()
    {
        lock (StateLock)
        {
            if (_status == "idle") return;

            if (_status == "transcribing")
            {
                // Cancelar transcripción activa en segundo plano
                try { _transcriptionCts?.Cancel(); } catch { }
                _transcriptionCts = null;
                _status = "idle";
                EmitStatus();
                ForceWorkingSetCleanup();
                return;
            }

            _status = "idle";
            EmitStatus();
            StopLiveLoop();
            _draft = null;

            CleanupAudioStreams();
            var waveIn = _waveIn;
            var tcs = _recordingStoppedTcs;
            _waveIn = null;
            _recordingStoppedTcs = null;

            _teardownTask = SafeTeardownWaveInAsync(waveIn, tcs);
            ForceWorkingSetCleanup();
        }
    }

    private static void OnRecordingStopped(object? sender, StoppedEventArgs e)
    {
        _recordingStoppedTcs?.TrySetResult(true);

        if (e.Exception != null)
        {
            Program.LogError($"WaveIn stopped con error: {e.Exception.Message}");
            lock (StateLock)
            {
                if (_status == "recording")
                {
                    _status = "idle";
                    EmitStatus();
                    Program.Send(new
                    {
                        type = "voice",
                        @event = "error",
                        error = "device_error",
                        message = e.Exception.Message
                    });
                }
            }
        }
    }

    private static async Task SafeTeardownWaveInAsync(WaveInEvent? waveIn, TaskCompletionSource<bool>? stoppedTcs)
    {
        if (waveIn == null) return;

        try
        {
            waveIn.StopRecording();
        }
        catch { }

        if (stoppedTcs != null)
        {
            // Si StopRecording fue llamado casi simultáneamente con StartRecording,
            // reintentamos para asegurar que RecordThread no se quede esperando.
            for (int i = 0; i < 5 && !stoppedTcs.Task.IsCompleted; i++)
            {
                await Task.Delay(25);
                if (!stoppedTcs.Task.IsCompleted)
                {
                    try { waveIn.StopRecording(); } catch { }
                }
            }

            try { await Task.WhenAny(stoppedTcs.Task, Task.Delay(500)); } catch { }
        }

        try
        {
            waveIn.Dispose();
        }
        catch { }
    }

    private static void CleanupAudioStreams()
    {
        try { _waveWriter?.Dispose(); } catch { }
        _waveWriter = null;
        try { _audioBuffer?.Dispose(); } catch { }
        _audioBuffer = null;
    }

    private static void ResetToIdle()
    {
        _status = "idle";
        EmitStatus();
    }

    private static void EmitStatus()
    {
        Program.Send(new
        {
            type = "voice",
            @event = "status",
            status = _status
        });
    }

    internal static void ForceWorkingSetCleanup()
    {
        try
        {
            // las capturas y el audio son arreglos grandes: se compactan para que el proceso no se quede con ellos
            System.Runtime.GCSettings.LargeObjectHeapCompactionMode = System.Runtime.GCLargeObjectHeapCompactionMode.CompactOnce;
            GC.Collect(2, GCCollectionMode.Forced, true);
            GC.WaitForPendingFinalizers();
            GC.Collect(2, GCCollectionMode.Forced, true);
            EmptyWorkingSet(Process.GetCurrentProcess().Handle);
        }
        catch { }
    }

    internal static bool IsMicrophoneAllowed()
    {
        try
        {
            using var rootKey = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone");
            if (rootKey?.GetValue("Value") is string gVal && gVal.Equals("Deny", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            using var npKey = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone\NonPackaged");
            if (npKey?.GetValue("Value") is string npVal && npVal.Equals("Deny", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            using var lmKey = Registry.LocalMachine.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone");
            if (lmKey?.GetValue("Value") is string lmVal && lmVal.Equals("Deny", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            return true;
        }
        catch
        {
            return true;
        }
    }

    [DllImport("psapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EmptyWorkingSet(IntPtr hProcess);
}
