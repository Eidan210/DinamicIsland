using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace MichiSetup
{
    // Los sonidos del instalador, que se mezclan entre sí. Respetan el volumen de Windows, y si tienes
    // la combinación «Sin sonidos» no suenan. Sin tarjeta de sonido, no pasa nada.
    internal sealed class Sonidos : IDisposable
    {
        private const int Muestreo = 24000, Bloque = 480, Bloques = 4; // 20 ms por bloque
        private sealed class Voz { public short[] Datos; public int En; public double Izquierda, Derecha; }

        private readonly Dictionary<string, short[]> sonidos = new Dictionary<string, short[]>();
        private readonly Dictionary<string, DateTime> ultima = new Dictionary<string, DateTime>();
        private readonly List<Voz> voces = new List<Voz>();
        private readonly AutoResetEvent aviso = new AutoResetEvent(false);
        private readonly Random azar = new Random();
        private Thread hilo;
        private volatile bool fin;

        public Sonidos()
        {
            if (Silencio()) return;
            using (var lector = new BinaryReader(Recursos.Abre("sonidos.bin")))
            {
                lector.ReadBytes(4);
                var nombres = new string[lector.ReadInt32()];
                var largos = new int[nombres.Length];
                for (int i = 0; i < nombres.Length; i++) { nombres[i] = Encoding.ASCII.GetString(lector.ReadBytes(lector.ReadByte())); largos[i] = lector.ReadInt32(); }
                for (int i = 0; i < nombres.Length; i++)
                {
                    var datos = new short[largos[i] / 2];
                    Buffer.BlockCopy(lector.ReadBytes(largos[i]), 0, datos, 0, largos[i]);
                    sonidos[nombres[i]] = datos;
                }
            }
        }

        private static bool Silencio()
        {
            try
            {
                using (var esquema = Registry.CurrentUser.OpenSubKey(@"AppEvents\Schemes"))
                    return esquema != null && (esquema.GetValue(null) as string) == ".None";
            }
            catch (Exception) { return false; }
        }

        public void Toca(string nombre)
        {
            short[] datos;
            if (fin || !sonidos.TryGetValue(nombre, out datos)) return;
            // la caja a veces se mueve dos veces seguidas: un solo golpe
            DateTime antes;
            var ahora = DateTime.UtcNow;
            if ((nombre == "cierra" || nombre == "tapa" || nombre == "roce" || nombre == "golpecito") && ultima.TryGetValue(nombre, out antes) && (ahora - antes).TotalMilliseconds < 140) return;
            ultima[nombre] = ahora;
            var lado = (azar.NextDouble() - .5) * .24;
            lock (voces) voces.Add(new Voz { Datos = datos, Izquierda = 1 - lado, Derecha = 1 + lado });
            if (hilo == null)
            {
                hilo = new Thread(Suena) { IsBackground = true, Priority = ThreadPriority.AboveNormal, Name = "Sonidos de Michi" };
                hilo.Start();
            }
            aviso.Set();
        }

        // Mezcla el siguiente bloque. Devuelve false cuando ya no queda nada sonando.
        internal bool Mezcla(short[] salida)
        {
            lock (voces)
            {
                var hay = voces.Count > 0;
                for (int i = 0; i < salida.Length / 2; i++)
                {
                    double a = 0, b = 0;
                    foreach (var voz in voces)
                    {
                        if (voz.En >= voz.Datos.Length) continue;
                        var v = voz.Datos[voz.En++] / 32768.0;
                        a += v * voz.Izquierda;
                        b += v * voz.Derecha;
                    }
                    salida[i * 2] = Tapa(a);
                    salida[i * 2 + 1] = Tapa(b);
                }
                voces.RemoveAll(voz => voz.En >= voz.Datos.Length);
                return hay;
            }
        }

        private static short Tapa(double v) { return (short)(Math.Tanh(v * 1.15) / 1.15 * .8 * 32767); }

        private void Suena()
        {
            var formato = new Formato { Tipo = 1, Canales = 2, Muestras = Muestreo, BytesPorSegundo = Muestreo * 4, Alinea = 4, Bits = 16 };
            IntPtr salida;
            if (waveOutOpen(out salida, -1, ref formato, aviso.SafeWaitHandle.DangerousGetHandle(), IntPtr.Zero, 0x50000) != 0) return; // CALLBACK_EVENT
            var tamano = Marshal.SizeOf(typeof(Cabecera));
            var cabeceras = new IntPtr[Bloques];
            var bloque = new short[Bloque * 2];
            try
            {
                for (int i = 0; i < Bloques; i++)
                {
                    cabeceras[i] = Marshal.AllocHGlobal(tamano + Bloque * 4);
                    Marshal.StructureToPtr(new Cabecera { Datos = IntPtr.Add(cabeceras[i], tamano), Largo = Bloque * 4 }, cabeceras[i], false);
                    waveOutPrepareHeader(salida, cabeceras[i], tamano);
                }
                while (!fin)
                {
                    foreach (var cabecera in cabeceras)
                    {
                        var estado = (Cabecera)Marshal.PtrToStructure(cabecera, typeof(Cabecera));
                        if ((estado.Marcas & 0x10) != 0) continue; // todavía en la cola
                        if (!Mezcla(bloque)) break;
                        Marshal.Copy(bloque, 0, estado.Datos, bloque.Length);
                        if (waveOutWrite(salida, cabecera, tamano) != 0) return; // se desconectó la salida
                    }
                    aviso.WaitOne(200);
                }
            }
            finally
            {
                waveOutReset(salida);
                foreach (var cabecera in cabeceras)
                {
                    if (cabecera == IntPtr.Zero) continue;
                    waveOutUnprepareHeader(salida, cabecera, tamano);
                    Marshal.FreeHGlobal(cabecera);
                }
                waveOutClose(salida);
            }
        }

        public void Dispose()
        {
            fin = true;
            aviso.Set();
            if (hilo != null) hilo.Join(500);
        }

        [StructLayout(LayoutKind.Sequential, Pack = 2)]
        private struct Formato { public short Tipo, Canales; public int Muestras, BytesPorSegundo; public short Alinea, Bits, Extra; }
        [StructLayout(LayoutKind.Sequential)]
        private struct Cabecera { public IntPtr Datos; public int Largo, Grabado; public IntPtr Usuario; public int Marcas, Vueltas; public IntPtr Siguiente, Reservado; }
        [DllImport("winmm.dll")] private static extern int waveOutOpen(out IntPtr salida, int aparato, ref Formato formato, IntPtr aviso, IntPtr dato, int modo);
        [DllImport("winmm.dll")] private static extern int waveOutPrepareHeader(IntPtr salida, IntPtr cabecera, int tamano);
        [DllImport("winmm.dll")] private static extern int waveOutUnprepareHeader(IntPtr salida, IntPtr cabecera, int tamano);
        [DllImport("winmm.dll")] private static extern int waveOutWrite(IntPtr salida, IntPtr cabecera, int tamano);
        [DllImport("winmm.dll")] private static extern int waveOutReset(IntPtr salida);
        [DllImport("winmm.dll")] private static extern int waveOutClose(IntPtr salida);
    }
}
