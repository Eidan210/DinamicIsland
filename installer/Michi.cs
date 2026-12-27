using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace MichiSetup
{
    internal static class Mates
    {
        public static double Tope(double x, double a, double b) { return Math.Max(a, Math.Min(b, x)); }
        public static double Entre(double a, double b, double t) { return a + (b - a) * t; }
        public static double Suave(double t) { t = Tope(t, 0, 1); return t * t * (3 - 2 * t); }
        public static double Frena(double t) { return 1 - Math.Pow(1 - Tope(t, 0, 1), 3); }
        public static double Resto(double x, double m) { return x - m * Math.Floor(x / m); }
        public static double Largo(double x, double y) { return Math.Sqrt(x * x + y * y); }

        // Píldora de esquinas continuas: el mismo trazado que la isla (squirclePath en michi-isla.js).
        public static void Esquinas(Lienzo c, double x, double y, double w, double h, double r, bool sigue = false)
        {
            const double S = .6;
            r = Math.Min(r, Math.Min(w / 2, h / 2));
            double maximo = Math.Min(w, h) / 2, s = S, p = (1 + s) * r;
            if (p > maximo) { s = Math.Max(0, maximo / r - 1); p = Math.Min(p, maximo); }
            double arco = 90 * (1 - s), largo = Math.Sin(arco / 2 * Math.PI / 180) * r * Math.Sqrt(2), alfa = (90 - arco) / 2;
            double cc = r * Math.Tan(alfa / 2 * Math.PI / 180) * Math.Cos(45 * s * Math.PI / 180), d = cc * Math.Tan(45 * s * Math.PI / 180);
            double b = (p - largo - cc - d) / 3, a = 2 * b, giro = alfa * Math.PI / 180, q = Math.PI / 2;
            if (!sigue) c.Empieza();
            c.Va(x + p, y); c.Linea(x + w - p, y);
            c.Curva(x + w - p + a, y, x + w - p + a + b, y, x + w - p + a + b + cc, y + d);
            Arco(c, x + w - r, y + r, r, -q + giro, -giro);
            c.Curva(x + w, y + p - a - b, x + w, y + p - a, x + w, y + p);
            c.Linea(x + w, y + h - p);
            c.Curva(x + w, y + h - p + a, x + w, y + h - p + a + b, x + w - d, y + h - p + a + b + cc);
            Arco(c, x + w - r, y + h - r, r, giro, q - giro);
            c.Curva(x + w - p + a + b, y + h, x + w - p + a, y + h, x + w - p, y + h);
            c.Linea(x + p, y + h);
            c.Curva(x + p - a, y + h, x + p - a - b, y + h, x + p - a - b - cc, y + h - d);
            Arco(c, x + r, y + h - r, r, q + giro, 2 * q - giro);
            c.Curva(x, y + h - p + a + b, x, y + h - p + a, x, y + h - p);
            c.Linea(x, y + p);
            c.Curva(x, y + p - a, x, y + p - a - b, x + d, y + p - a - b - cc);
            Arco(c, x + r, y + r, r, 2 * q + giro, 3 * q - giro);
            c.Curva(x + p - a - b, y, x + p - a, y, x + p, y);
            c.Cierra();
        }

        private static void Arco(Lienzo c, double x, double y, double r, double desde, double hasta)
        {
            for (int i = 0; i <= 10; i++)
            {
                var a = desde + (hasta - desde) * i / 10;
                c.Linea(x + Math.Cos(a) * r, y + Math.Sin(a) * r);
            }
        }

        // Sombra suave de una píldora, en anillos finos: sin efectos de WPF, que frenan una ventana transparente.
        public static void Sombra(Lienzo c, double x, double y, double w, double h, double r, double desenfoque, double baja, double fuerza)
        {
            double sigma = desenfoque / 2, paso = Math.Max(1.5, sigma / 8);
            fuerza *= Campana(w / (2.8284 * sigma)) * Campana(h / (2.8284 * sigma));
            double puesto = 0, afuera = sigma * 2.3;
            for (double d = afuera; d > -baja - paso; d -= paso)
            {
                var toca = fuerza * .5 * (1 - Campana((d - paso / 2) / (1.4142 * sigma)));
                var capa = 1 - (1 - toca) / (1 - puesto);
                puesto = toca;
                if (capa <= 0 || w + 2 * d < 2 || h + 2 * d < 2) continue;
                Esquinas(c, x - d, y - d + baja, w + 2 * d, h + 2 * d, Math.Max(1, r + d * .9));
                if (w > 8 && h > 8) // lo que tapa la propia píldora no se pinta
                {
                    Esquinas(c, x + 2, y + 2, w - 4, h - 4, Math.Max(1, r - 2), true);
                    c.Hueco = true;
                }
                c.Rellena(Tinta.Negro.Con(capa));
            }
        }

        // función de error (Abramowitz y Stegun 7.1.26)
        private static double Campana(double x)
        {
            var signo = x < 0 ? -1 : 1;
            x = Math.Abs(x);
            var t = 1 / (1 + .3275911 * x);
            return signo * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.Exp(-x * x));
        }

        public static void Elipse(Lienzo c, double x, double y, double rx, double ry, Pintura pintura)
        {
            if (rx < 1 || ry < 1) return;
            c.Guarda();
            c.Mueve(x, y);
            c.Escala(1, ry / rx);
            c.Empieza();
            c.Circulo(0, 0, rx);
            c.Rellena(pintura);
            c.Recupera();
        }
    }

    // Masa y resorte, con los mismos subpasos que el borrador.
    internal sealed class Muelle
    {
        public double X, V, A, K, Z;
        public Muelle(double x, double k, double z) { X = A = x; K = k; Z = z; }
        public void Paso(double dt)
        {
            int n = Math.Max(1, (int)Math.Ceiling(dt / .004));
            double h = dt / n, c = 2 * Math.Sqrt(K) * Z;
            for (int i = 0; i < n; i++) { V += (-K * (X - A) - c * V) * h; X += V * h; }
        }
        public void Pon(double x) { X = A = x; V = 0; }
    }

    // El gatito de Michi, en píxeles (michi.txt sale de renderer/vendor/michi-gatito.js).
    internal static class Gatito
    {
        private struct Tramo { public char Color; public int X, Largo, Y; public bool Ojo; }
        private sealed class Pose { public readonly List<Tramo> Tramos = new List<Tramo>(); public int X0 = 99, Y0 = 99, W, H, Ojos = -1; }

        private static readonly Dictionary<string, Pose> poses = Lee();
        private static readonly Dictionary<char, Tinta> colores = new Dictionary<char, Tinta>
        {
            { 'O', Tinta.Hex(0x3a2c28) }, { 'B', Tinta.Hex(0xf6f2ec) }, { 'S', Tinta.Hex(0xec9248) }, { 'F', Tinta.Hex(0xcec4b8) }, { 'L', Tinta.Hex(0xffffff) },
            { 'P', Tinta.Hex(0xf2a0b6) }, { 'N', Tinta.Hex(0xec7092) }, { 'K', Tinta.Hex(0x3a2c28) }, { 'E', Tinta.Hex(0x2a1f1c) }
        };

        private static Dictionary<string, Pose> Lee()
        {
            var todas = new Dictionary<string, Pose>();
            using (var lector = new StreamReader(Recursos.Abre("michi.txt")))
            {
                string nombre;
                while (!String.IsNullOrEmpty(nombre = lector.ReadLine()))
                {
                    var pose = new Pose();
                    int x1 = -1, y1 = -1;
                    for (int y = 0; y < 20; y++)
                    {
                        var fila = lector.ReadLine();
                        var conOjo = fila.IndexOf('E') >= 0;
                        if (conOjo) pose.Ojos = y;
                        for (int x = 0; x < fila.Length;)
                        {
                            var letra = fila[x];
                            var fin = x + 1;
                            while (fin < fila.Length && fila[fin] == letra) fin++;
                            if (letra != '.' && letra != 'Z') // las Z de dormir se dibujan aparte
                            {
                                pose.Tramos.Add(new Tramo { Color = letra, X = x, Largo = fin - x, Y = y, Ojo = conOjo && (letra == 'E' || letra == 'L') });
                                pose.X0 = Math.Min(pose.X0, x); x1 = Math.Max(x1, fin - 1);
                                pose.Y0 = Math.Min(pose.Y0, y); y1 = Math.Max(y1, y);
                            }
                            x = fin;
                        }
                    }
                    pose.W = x1 - pose.X0 + 1;
                    pose.H = y1 - pose.Y0 + 1;
                    todas[nombre] = pose;
                }
            }
            return todas;
        }

        private static bool Parpadea(double t)
        {
            var p = Mates.Resto(t, 3.7);
            return p < .11 || ((int)Math.Floor(t / 3.7) % 3 == 0 && p > .24 && p < .34);
        }

        // parpado: null = parpadea solo. mira: de -1 (izquierda) a 1. respira: 0 = quieto.
        public static void Dibuja(Lienzo c, string nombre, double cx, double cy, double alto, double t, double mira = 0, bool? parpado = null, double respira = 1, double aplasta = 0, double ladea = 0, bool espejo = false)
        {
            var pose = poses[nombre];
            double px = alto / pose.H, ox = cx - pose.W * px / 2, oy = cy - alto / 2, semilla = cx * .0137 % 5;
            var dormido = nombre == "durmiendo";
            var cerrado = parpado.HasValue ? parpado.Value : !dormido && Parpadea(t + semilla);
            if (nombre.StartsWith("caminando", StringComparison.Ordinal)) respira = 0;
            var aire = respira * Math.Sin((t + semilla) * (dormido ? 1.7 : 2.4)) * (dormido ? .04 : .022);
            c.Guarda();
            c.Mueve(cx, oy + alto);
            if (ladea != 0) c.Gira(ladea);
            c.Escala((espejo ? -1 : 1) * (1 - aire * .5 + aplasta * .5), 1 + aire - aplasta);
            c.Mueve(-cx, -(oy + alto));
            foreach (var tramo in pose.Tramos)
            {
                double x = ox + (tramo.X - pose.X0) * px, y = oy + (tramo.Y - pose.Y0) * px, w = tramo.Largo * px;
                var tapado = tramo.Ojo && (cerrado || mira != 0);
                c.Rectangulo(x - .25, y - .25, w + .5, px + .5, colores[tapado ? 'B' : tramo.Color]);
                if (tramo.Ojo && !cerrado && mira != 0) c.Rectangulo(x + mira * .4 * px, y, w, px, colores[tramo.Color]);
                if (tramo.Ojo && cerrado && tramo.Y == pose.Ojos && tramo.Color == 'E') c.Rectangulo(x - px * .15, y + px * .1, w + px * .3, px * .42, colores['E']);
            }
            c.Recupera();
        }
    }

    // La isla cerrada, tal como queda en la app: la hora a la izquierda y Michi a la derecha.
    internal sealed class IslaReposo
    {
        public const double Alto = 36;
        private const double Orilla = 18.5;
        public readonly double Ancho;
        public double T;
        private readonly string reloj;
        private readonly double horaX;

        public IslaReposo(string reloj)
        {
            this.reloj = reloj;
            var corte = reloj.LastIndexOf(':') + 1;
            var medida = reloj.Substring(0, corte) + new string('8', reloj.Length - corte);
            Ancho = Math.Ceiling(Math.Round(Orilla + Letra.Fuerte.Ancho(medida, 15) + 21 + 17.5 + 17.2 + Orilla));
            horaX = Orilla - .7 - Letra.Fuerte.Mide(reloj, 15).Margen;
        }

        public double GatoX { get { return Ancho - Orilla - 17.2; } }

        public void Fondo(Lienzo c)
        {
            Mates.Sombra(c, -Ancho / 2, 0, Ancho, Alto, 18, 24, 6, .38);
            Mates.Esquinas(c, -Ancho / 2, 0, Ancho, Alto, 18);
            c.Rellena(Tinta.Negro);
        }

        public void Contenido(Lienzo c)
        {
            c.Texto(reloj, -Ancho / 2 + horaX, Alto / 2 + .5 + 15 * .3006, Letra.Fuerte, 15, Tinta.Blanco, -1);
            Reposa(c, -Ancho / 2 + GatoX, Alto / 2 + 1, 22);
        }

        // Michi se lava la patita, se estira y se duerme (la vuelta de la app, empezando por lavarse).
        private void Reposa(Lienzo c, double cx, double cy, double h)
        {
            var p = Mates.Resto(T, 24);
            if (p >= 9 && p < 9.5) { Gatito.Dibuja(c, "acostado", cx, cy + 1, h * .92, T, 0, null, 0, -.12 * Math.Sin((p - 9) / .5 * Math.PI)); return; }
            var q = p - 9.5;
            if (q >= 0 && q < 10.5)
            {
                var lame = q > .8 && q < 6 && (int)Math.Floor(q * 2.6) % 2 == 0;
                Gatito.Dibuja(c, lame ? "saludando" : "sentado", cx, cy - 1 + (lame ? .4 : 0), h * 1.04, T, 0, lame, 1, 0, lame ? -.06 : 0);
                if (q > 6 && q < 7.6) Chispas(c, cx, cy - h * .45, h * .55, (q - 6) / 1.6);
                return;
            }
            if (q >= 10.5 && p < 21.5) { Gatito.Dibuja(c, "acostado", cx, cy + 1, h * .92, T, 0, null, 1, .08 * Math.Sin((p - 20) / 1.5 * Math.PI)); return; }
            Gatito.Dibuja(c, "durmiendo", cx, cy, h, T);
            for (int i = 0; i < 3; i++)
            {
                double f = Mates.Resto(T * .32 + i / 3.0, 1), s = h * .55, alto = s * (.45 + f * .45);
                c.Guarda();
                c.Alfa *= Math.Sin(f * Math.PI) * .85;
                c.Texto("z", cx + h * .35 + f * s * .9 + Math.Sin(f * 6 + i) * s * .12, cy - h * .2 - f * s * 1.3 + alto * .3006, Letra.Titulo, alto, Tinta.Hex(0xC8D2E6), 0);
                c.Recupera();
            }
        }

        private static void Chispas(Lienzo c, double cx, double cy, double s, double k)
        {
            for (int i = 0; i < 8; i++)
            {
                double a = i / 8.0 * Math.PI * 2 + .3, r = s * (.4 + Mates.Frena(k) * .8);
                c.Empieza();
                c.Circulo(cx + Math.Cos(a) * r, cy + Math.Sin(a) * r * .8, s * .06 * (1 - k * .5));
                c.Rellena(Tinta.Hex(0xFFD3B0).Con(1 - k));
            }
        }
    }

    // Las cuatro islas que salen de la caja: cuadros ya hechos con el dibujo de la app (scripts/instalador-arte.cjs).
    // Cada cuadro guarda solo lo que cambia respecto al anterior, y se suma aquí mismo, al pintar: sin otros hilos ni
    // abrir imágenes, para que la isla nunca salga vacía, ni con el PC ocupado.
    internal sealed class Muestras
    {
        public struct Medida { public int W, H, Ancho, Alto, Cuadros; public long Inicio; }
        public readonly Medida[] Medidas;
        private byte[] puntos, cambio = new byte[0];
        private Stream cuadros;
        private int muestra = -1, va;
        private BitmapSource imagen;

        public Muestras()
        {
            using (var lector = new BinaryReader(Recursos.Abre("muestras.bin")))
            {
                lector.ReadInt32(); // MUE2
                Medidas = new Medida[lector.ReadInt32()];
                var largos = new int[Medidas.Length];
                for (int i = 0; i < Medidas.Length; i++)
                {
                    Medidas[i] = new Medida { W = lector.ReadInt32(), H = lector.ReadInt32(), Ancho = lector.ReadInt32(), Alto = lector.ReadInt32(), Cuadros = lector.ReadInt32() };
                    largos[i] = lector.ReadInt32();
                }
                var en = lector.BaseStream.Position;
                for (int i = 0; i < Medidas.Length; i++) { Medidas[i].Inicio = en; en += largos[i]; }
            }
        }

        // El cuadro de ese instante. Si el PC se atrasó, se suman de una vez los que faltan.
        public ImageSource Cuadro(int cual, double t)
        {
            var m = Medidas[cual];
            var pide = Math.Max(1, Math.Min(m.Cuadros, (int)Math.Round(t * 30)));
            if (cual != muestra || pide < va) Empieza(cual);
            if (va == pide) return imagen;
            while (va < pide) Suma(m.Ancho);
            imagen = BitmapSource.Create(m.Ancho, m.Alto, 96, 96, PixelFormats.Bgr32, null, puntos, m.Ancho * 4);
            imagen.Freeze();
            return imagen;
        }

        private void Empieza(int cual)
        {
            if (cuadros != null) cuadros.Dispose();
            var datos = Recursos.Abre("muestras.bin");
            datos.Position = Medidas[cual].Inicio;
            cuadros = new DeflateStream(datos, CompressionMode.Decompress);
            puntos = new byte[Medidas[cual].Ancho * Medidas[cual].Alto * 4];
            muestra = cual;
            va = 0;
        }

        private void Suma(int ancho)
        {
            Lee(16);
            int x = BitConverter.ToInt32(cambio, 0), y = BitConverter.ToInt32(cambio, 4), w = BitConverter.ToInt32(cambio, 8), h = BitConverter.ToInt32(cambio, 12);
            Lee(w * h * 3);
            var de = 0;
            for (int color = 0; color < 3; color++)
                for (int fila = y; fila < y + h; fila++)
                {
                    var en = (fila * ancho + x) * 4 + color;
                    for (int i = 0; i < w; i++, en += 4) puntos[en] += cambio[de++];
                }
            va++;
        }

        private void Lee(int cuantos)
        {
            if (cambio.Length < cuantos) cambio = new byte[cuantos];
            for (int hay = 0, son; hay < cuantos; hay += son)
                if ((son = cuadros.Read(cambio, hay, cuantos - hay)) == 0) throw new EndOfStreamException();
        }
    }

    internal static class Recursos
    {
        public static Stream Abre(string nombre) { return typeof(Recursos).Assembly.GetManifestResourceStream("MichiSetup." + nombre); }
    }
}
