// =============================================================================
//  AiCursor.cs — El cursor de colores mientras la IA usa tu PC
// -----------------------------------------------------------------------------
//  El mouse que mueve la IA es el de verdad, y con la flecha de siempre no se
//  sabía quién lo llevaba. Aquí se cambian las flechas de Windows por la de Michi
//  y se devuelven las tuyas en cuanto el mouse vuelve a ser tuyo.
//
//  Las tuyas vuelven SIEMPRE: al soltarlo, al terminar, al cerrarse el ayudante
//  y, si se cayó a medias, al volver a arrancar (queda una marca en Temp).
//  Windows las vuelve a leer de tu configuración (SPI_SETCURSORS): no se guarda
//  ni se pierde nada.
//
//  Los dibujos van dentro del .exe (ai-cursor.bin, de scripts/cursor-ia.cjs):
//  varios tamaños, el cambio de blanca a colores y el apretón de cada clic.
// =============================================================================

using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.InteropServices;

namespace WinHelper;

internal static class AiCursor
{
    private const int Dip = 40;                // lado del dibujo, en puntos al 100 %
    private const int Hot = 4;                 // la punta de la flecha
    private const int Full = 3;                // cuadros: 0-2 cambia de color, 3 entera, 4-5 apretada
    private const uint SpiSetCursors = 0x0057;
    // normal, texto, mano y «trabajando»: que siga siendo la de Michi pase por donde pase
    private static readonly uint[] Shapes = { 32512, 32513, 32649, 32650 };

    private static readonly object Sync = new();
    private static readonly string Mark = Path.Combine(Path.GetTempPath(), "michi-cursor.txt");
    private static Dictionary<int, byte[][]>? _art;
    private static bool _shown;
    private static bool _leaving;              // se está despidiendo: si la IA sigue, vuelve sin esperar
    private static int _turn;                  // cada cambio deja sin efecto la animación anterior
    private static double _scale = 1;

    /// <summary>Al arrancar: si la última vez no dio tiempo a devolverlas, se devuelven ahora.</summary>
    internal static void Start()
    {
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Restore();
        try { if (File.Exists(Mark)) { Reload(); File.Delete(Mark); } }
        catch (Exception ex) { Program.LogError($"Cursor: {ex.Message}"); }
    }

    internal static void Show(double scale)
    {
        int turn;
        lock (Sync)
        {
            _scale = scale is >= 0.5 and <= 6 ? scale : 1;
            if (_shown && !_leaving) return;
            try { File.WriteAllText(Mark, "michi"); } catch { return; } // sin marca no se podría asegurar que vuelvan
            _shown = true;
            _leaving = false;
            turn = ++_turn;
        }
        _ = Play(turn, new[] { 0, 1, 2, Full }, 60);
    }

    /// <summary>El apretón de un clic.</summary>
    internal static void Press()
    {
        int turn;
        lock (Sync) { if (!_shown || _leaving) return; turn = ++_turn; }
        _ = Play(turn, new[] { 4, 5, 4, Full }, 42);
    }

    /// <summary>El mouse vuelve a ser tuyo: la flecha pierde el color y vuelve la de siempre.</summary>
    internal static void Hide()
    {
        int turn;
        lock (Sync) { if (!_shown || _leaving) return; _leaving = true; turn = ++_turn; }
        _ = Task.Run(async () =>
        {
            await Play(turn, new[] { 2, 1, 0 }, 45);
            lock (Sync) { if (turn == _turn) Restore(); }
        });
    }

    /// <summary>Sin animación, ya.</summary>
    internal static void Restore()
    {
        lock (Sync)
        {
            if (!_shown) return;
            _turn++;
            _shown = _leaving = false;
            Reload();
            try { File.Delete(Mark); } catch { }
        }
    }

    private static void Reload() => SystemParametersInfo(SpiSetCursors, 0, IntPtr.Zero, 0);

    private static async Task Play(int turn, int[] frames, int pause)
    {
        for (var i = 0; i < frames.Length; i++)
        {
            lock (Sync)
            {
                if (turn != _turn || !_shown) return;
                if (!Apply(frames[i])) return;
            }
            await Task.Delay(pause);
        }
    }

    private static bool Apply(int frame)
    {
        try
        {
            var art = _art ??= Load();
            var side = (int)Math.Round(Dip * _scale);
            var baked = art.Keys.Where(size => size >= side - 1).DefaultIfEmpty(art.Keys.Max()).Min();
            var image = art[baked][frame];
            // mientras cambia de color solo la flecha normal; las demás, cuando ya es la de Michi
            foreach (var shape in frame < Full ? Shapes.Take(1) : Shapes)
            {
                // Windows se queda con cada uno y lo destruye: hace falta uno nuevo por forma
                var cursor = CreateIconFromResourceEx(image, (uint)image.Length, false, 0x00030000, side, side, 0);
                if (cursor == IntPtr.Zero || !SetSystemCursor(cursor, shape)) throw new InvalidOperationException($"error {Marshal.GetLastWin32Error()}");
            }
            return true;
        }
        catch (Exception ex)
        {
            Program.LogError($"Cursor: no se pudo cambiar ({ex.Message})");
            Restore();
            return false;
        }
    }

    // El archivo: cuántos tamaños y cuadros y, por cada tamaño, su lado y sus cuadros (BGRA, de arriba abajo).
    // De cada uno se arma lo que Windows espera de un cursor: la punta, la cabecera, la imagen al revés y su máscara.
    private static Dictionary<int, byte[][]> Load()
    {
        using var packed = typeof(AiCursor).Assembly.GetManifestResourceStream("ai-cursor.bin") ?? throw new InvalidOperationException("falta ai-cursor.bin");
        using var data = new BinaryReader(new GZipStream(packed, CompressionMode.Decompress));
        int sizes = data.ReadInt32(), frames = data.ReadInt32();
        var art = new Dictionary<int, byte[][]>();
        for (var s = 0; s < sizes; s++)
        {
            var side = data.ReadInt32();
            art[side] = Enumerable.Range(0, frames).Select(_ => Pack(data.ReadBytes(side * side * 4), side)).ToArray();
        }
        return art;
    }

    private static byte[] Pack(byte[] pixels, int side)
    {
        if (pixels.Length != side * side * 4) throw new InvalidOperationException("ai-cursor.bin está incompleto");
        var maskRow = (side + 31) / 32 * 4;
        var hot = (short)Math.Round((double)Hot * side / Dip);
        using var memory = new MemoryStream();
        using var output = new BinaryWriter(memory);
        output.Write(hot); output.Write(hot);
        output.Write(40); output.Write(side); output.Write(side * 2); output.Write((short)1); output.Write((short)32);
        output.Write(0); output.Write(side * side * 4 + maskRow * side); output.Write(0L); output.Write(0L);
        for (var y = side - 1; y >= 0; y--) output.Write(pixels, y * side * 4, side * 4);
        output.Write(new byte[maskRow * side]);
        output.Flush();
        return memory.ToArray();
    }

    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr CreateIconFromResourceEx(byte[] bits, uint size, bool icon, uint version, int width, int height, uint flags);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetSystemCursor(IntPtr cursor, uint id);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SystemParametersInfo(uint action, uint param, IntPtr value, uint flags);
}
