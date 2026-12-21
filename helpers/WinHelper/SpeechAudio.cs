// =============================================================================
//  SpeechAudio.cs — Preparar la voz antes de reconocerla (sin nada de Windows)
// -----------------------------------------------------------------------------
//  Los modelos de voz aciertan mucho menos si el micrófono suena bajito, y en
//  Windows eso es lo normal: el micrófono del portátil o hablar a un metro.
//    • AutoGain: sube el volumen sobre la marcha (para «Hey Michi»).
//    • Normalize: iguala el volumen de un trozo ya grabado (para el dictado).
//    • HasSpeech: ¿hay voz de verdad? Con puro ruido los modelos inventan texto.
//    • FindCut: dónde partir un dictado largo sin cortar una palabra.
// =============================================================================

namespace WinHelper;

internal static class SpeechAudio
{
    public const int Rate = 16000;
    private const int Frame = 480; // 30 ms

    /** PCM de 16 bits a muestras entre -1 y 1. */
    public static float[] ToFloat(ReadOnlySpan<byte> pcm)
    {
        var samples = new float[pcm.Length / 2];
        for (var i = 0; i < samples.Length; i++) samples[i] = (short)(pcm[i * 2] | (pcm[i * 2 + 1] << 8)) / 32768f;
        return samples;
    }

    /** Copia con el volumen igualado. Un golpe suelto (teclado, clic) no cuenta como el máximo. */
    public static float[] Normalize(ReadOnlySpan<float> samples, float target = 0.7f, float maxGain = 40f)
    {
        var output = samples.ToArray();
        if (output.Length == 0) return output;
        var sorted = new float[output.Length];
        for (var i = 0; i < output.Length; i++) sorted[i] = Math.Abs(output[i]);
        Array.Sort(sorted);
        var peak = sorted[Math.Max(0, sorted.Length - Math.Max(1, sorted.Length / 2000))];
        var gain = Math.Min(maxGain, target / Math.Max(peak, 1e-4f));
        for (var i = 0; i < output.Length; i++) output[i] = Math.Clamp(output[i] * gain, -1f, 1f);
        return output;
    }

    private static float[] FrameLevels(ReadOnlySpan<float> samples)
    {
        var levels = new float[samples.Length / Frame];
        for (var f = 0; f < levels.Length; f++)
        {
            double sum = 0;
            foreach (var s in samples.Slice(f * Frame, Frame)) sum += s * s;
            levels[f] = (float)Math.Sqrt(sum / Frame);
        }
        return levels;
    }

    /** ¿Alguien habló aquí? Se compara lo más fuerte con el ruido de fondo del mismo trozo. */
    public static bool HasSpeech(ReadOnlySpan<float> samples)
    {
        var levels = FrameLevels(samples);
        if (levels.Length < 5) return false;
        var sorted = (float[])levels.Clone();
        Array.Sort(sorted);
        var noise = sorted[sorted.Length / 5];
        var loud = sorted[Math.Max(0, sorted.Length - 1 - Math.Max(3, sorted.Length / 50))];
        return loud >= 0.02f || (loud >= 0.0015f && loud >= noise * 2f);
    }

    /**
     * Dónde partir entre `min` y `max` muestras: en el centro de la pausa más larga. Si no hay
     * ninguna pausa clara devuelve 0, salvo que ya no quepa más: entonces, en el punto más callado.
     */
    public static int FindCut(ReadOnlySpan<float> samples, int min, int max)
    {
        var levels = FrameLevels(samples);
        var last = Math.Min(levels.Length, max / Frame);
        var first = Math.Min(min / Frame, last);
        if (last - first < 1) return 0;
        var sorted = (float[])levels.Clone();
        Array.Sort(sorted);
        var noise = sorted[sorted.Length / 10];
        var loud = sorted[Math.Max(0, sorted.Length - 1 - sorted.Length / 20)];
        var quiet = noise + (loud - noise) * 0.12f;

        int bestStart = -1, bestLength = 0, start = -1;
        for (var f = first; f <= last; f++)
        {
            if (f < last && levels[f] <= quiet) { if (start < 0) start = f; continue; }
            if (start >= 0 && f - start > bestLength) { bestStart = start; bestLength = f - start; }
            start = -1;
        }
        if (bestLength >= 10) return (bestStart + bestLength / 2) * Frame; // 300 ms o más: una pausa al hablar
        if (samples.Length < max) return 0;

        var lowest = first;
        for (var f = first; f < last; f++) if (levels[f] < levels[lowest]) lowest = f;
        return lowest * Frame + Frame / 2;
    }
}

/** Volumen automático: sigue el pico reciente de la voz y la lleva siempre al mismo nivel. */
internal sealed class AutoGain
{
    private const float Target = 0.5f;
    private const float MaxGain = 30f;
    private const float Decay = 0.966f; // por cada 100 ms: tarda unos 2 s en volver a subir

    private float _peak = 0.1f;
    private float _gain = 1f;

    public void Apply(Span<float> samples)
    {
        if (samples.Length == 0) return;
        var peak = 0f;
        foreach (var s in samples) peak = Math.Max(peak, Math.Abs(s));
        _peak = Math.Max(peak, _peak * MathF.Pow(Decay, samples.Length / 1600f));
        var next = Math.Clamp(Target / Math.Max(_peak, 1e-4f), 0.5f, MaxGain);
        // Al subir se hace poco a poco dentro del trozo; al bajar, de golpe, para no saturar.
        var gain = next > _gain ? _gain : next;
        var step = next > _gain ? (next - _gain) / samples.Length : 0f;
        for (var i = 0; i < samples.Length; i++)
        {
            samples[i] = Math.Clamp(samples[i] * gain, -1f, 1f);
            gain += step;
        }
        _gain = next;
    }
}
