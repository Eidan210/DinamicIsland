// =============================================================================
//  MicInput.cs — Abrir el micrófono que la persona eligió en Windows
// -----------------------------------------------------------------------------
//  NAudio abre por defecto el dispositivo 0, que no siempre es el micrófono
//  predeterminado (puede ser la webcam o un cable virtual). El número -1 pide a
//  Windows el predeterminado; si eso falla, se usa el 0 como siempre.
// =============================================================================

using NAudio.Wave;

namespace WinHelper;

internal static class MicInput
{
    private const int WindowsDefault = -1;

    /** Abre el micrófono a 16 kHz mono y ya grabando. Lanza la excepción de NAudio si no se puede. */
    public static WaveInEvent Start(int bufferMs, EventHandler<WaveInEventArgs> onData, Func<WaveInEvent, EventHandler<StoppedEventArgs>> onStopped)
    {
        try { return Open(WindowsDefault, bufferMs, onData, onStopped); }
        catch (Exception ex)
        {
            Program.LogError($"Micrófono predeterminado: {ex.Message}; se prueba el primero.");
            return Open(0, bufferMs, onData, onStopped);
        }
    }

    private static WaveInEvent Open(int device, int bufferMs, EventHandler<WaveInEventArgs> onData, Func<WaveInEvent, EventHandler<StoppedEventArgs>> onStopped)
    {
        var mic = new WaveInEvent
        {
            DeviceNumber = device,
            WaveFormat = new WaveFormat(SpeechAudio.Rate, 16, 1),
            BufferMilliseconds = bufferMs,
        };
        mic.DataAvailable += onData;
        mic.RecordingStopped += onStopped(mic);
        try { mic.StartRecording(); }
        catch { try { mic.Dispose(); } catch { } throw; }
        return mic;
    }
}
