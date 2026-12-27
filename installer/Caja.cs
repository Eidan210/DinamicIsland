using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;

namespace MichiSetup
{
    // La caja con orejas de gato: tres dimensiones de verdad, proyectadas a polígonos.
    internal static class Caja3D
    {
        public const double W = 250, H = 112, D = 176, Tapa = 30, Borde = 7;
        private const double Inclina = .36, Camara = 1150;
        private static readonly Tinta Piel = new Tinta(47, 48, 55);
        public static readonly Tinta[] Luz = { new Tinta(255, 154, 60), new Tinta(255, 94, 138), new Tinta(179, 107, 255), new Tinta(91, 140, 255), new Tinta(54, 209, 230) };

        public delegate Point Punto(double x, double y, double z);

        public sealed class Aspecto
        {
            public double Giro, Abre, Progreso, Brillo, Aplasta, Gris, Pulso;
            public bool Ligero;
            public Action<Lienzo, Punto> Dentro;
        }

        public static Punto Vista(double giro, double ox, double oy, double escala, double sx, double sy)
        {
            double cy = Math.Cos(giro), sy2 = Math.Sin(giro), cp = Math.Cos(Inclina), sp = Math.Sin(Inclina);
            return (x, y, z) =>
            {
                double x1 = x * cy + z * sy2, z1 = -x * sy2 + z * cy;
                double y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, s = Camara / (Camara - z2) * escala;
                return new Point(ox + x1 * s * sx, oy - y2 * s * sy);
            };
        }

        private static double Area(Point[] p)
        {
            double a = 0;
            for (int i = 0; i < p.Length; i++) { var q = p[(i + 1) % p.Length]; a += p[i].X * q.Y - q.X * p[i].Y; }
            return a;
        }

        private static void Poligono(Lienzo c, params Point[] p)
        {
            c.Empieza();
            c.Va(p[0].X, p[0].Y);
            for (int i = 1; i < p.Length; i++) c.Linea(p[i].X, p[i].Y);
            c.Cierra();
        }

        private static Point Centro(Point[] p)
        {
            double x = 0, y = 0;
            foreach (var q in p) { x += q.X; y += q.Y; }
            return new Point(x / p.Length, y / p.Length);
        }

        // una cara con las esquinas redondeadas
        private static void Redonda(Lienzo c, Point[] p, double crece, double radio)
        {
            var m = Centro(p);
            var n = p.Length;
            var e = new Point[n];
            for (int i = 0; i < n; i++)
            {
                double dx = p[i].X - m.X, dy = p[i].Y - m.Y, l = Largo(dx, dy);
                e[i] = new Point(p[i].X + dx / l * crece * 1.25, p[i].Y + dy / l * crece * 1.25);
            }
            c.Empieza();
            for (int i = 0; i < n; i++)
            {
                Point a = e[(i + n - 1) % n], q = e[i], b = e[(i + 1) % n];
                double la = Largo(a.X - q.X, a.Y - q.Y), lb = Largo(b.X - q.X, b.Y - q.Y), ra = Math.Min(radio, la / 2), rb = Math.Min(radio, lb / 2);
                double x0 = q.X + (a.X - q.X) / la * ra, y0 = q.Y + (a.Y - q.Y) / la * ra;
                if (i > 0) c.Linea(x0, y0); else c.Va(x0, y0);
                c.Curva(q.X, q.Y, q.X + (b.X - q.X) / lb * rb, q.Y + (b.Y - q.Y) / lb * rb);
            }
            c.Cierra();
        }

        private static double Largo(double x, double y) { var l = Mates.Largo(x, y); return l == 0 ? 1 : l; }

        private static void Cara(Lienzo c, Point[] p, Pintura relleno, bool filo)
        {
            Redonda(c, p, 3.5, 8);
            c.Rellena(relleno);
            if (!filo) return;
            var m = Centro(p);
            double mx = (p[0].X + p[1].X) / 2 - m.X, my = (p[0].Y + p[1].Y) / 2 - m.Y, l = Largo(mx, my), ex = mx / l * 1.6, ey = my / l * 1.6;
            c.Empieza();
            c.Va(p[0].X + 5 + ex, p[0].Y + ey);
            c.Linea(p[1].X - 5 + ex, p[1].Y + ey);
            c.Traza(Tinta.Luz(.20), 1.3);
        }

        private static Pintura Vertical(Point[] p, Tinta arriba, Tinta abajo)
        {
            double y0 = double.MaxValue, y1 = double.MinValue;
            foreach (var q in p) { y0 = Math.Min(y0, q.Y); y1 = Math.Max(y1, q.Y); }
            return Pintura.Recta(0, y0, 0, y1).Paso(0, arriba).Paso(1, abajo);
        }

        public static Pintura Luces(double x0, double x1, double alfa, double blanco)
        {
            var pintura = Pintura.Recta(x0, 0, x1, 0);
            for (int i = 0; i < Luz.Length; i++) pintura.Paso(i / (Luz.Length - 1.0), Luz[i].Mezcla(Tinta.Blanco, blanco).Con(alfa));
            return pintura;
        }

        public static Punto Dibuja(Lienzo c, double ox, double oy, double escala, Aspecto o)
        {
            var P = Vista(o.Giro, ox, oy, escala, 1 + o.Aplasta * .5, 1 - o.Aplasta);
            const double w = W / 2, d = D / 2, g = Borde;
            double a = o.Abre, ca = Math.Cos(a), sa = Math.Sin(a), luz = o.Brillo;
            Punto L = (x, u, v) => P(x, H + v * sa + u * ca, -d + v * ca - u * sa);
            var tapaAtras = a > 1.15;

            // las orejas de Michi en la tapa
            Action orejas = () =>
            {
                const double z0 = D * .56, z1 = D * .40, b = 27, alto = 40;
                for (int s = -1; s <= 1; s += 2)
                {
                    double m = s * 74, punta = m + s * 7;
                    var cima = L(punta, Tapa + alto, (z0 + z1) / 2);
                    var frente = new[] { cima, L(m + b, Tapa, z0), L(m - b, Tapa, z0) };
                    Oreja(c, new[] { cima, L(m - b, Tapa, z1), L(m + b, Tapa, z1) }, Piel.Sombra(.8));
                    Oreja(c, new[] { cima, L(m - b, Tapa, z0), L(m - b, Tapa, z1) }, Piel.Sombra(.86));
                    Oreja(c, new[] { cima, L(m + b, Tapa, z1), L(m + b, Tapa, z0) }, Piel.Sombra(.72));
                    Oreja(c, frente, Vertical(frente, Piel.Sombra(1.75), Piel.Sombra(1.25)));
                    if (Area(frente) <= 0) continue;
                    var q = Centro(frente);
                    for (int i = 0; i < 3; i++) frente[i] = new Point(Mates.Entre(frente[i].X, q.X, .46), Mates.Entre(frente[i].Y, q.Y + 2, .46));
                    Poligono(c, frente);
                    c.Rellena(Tinta.Hex(0xc98498));
                    c.Traza(Tinta.Hex(0xc98498), 4);
                }
            };
            Action tapa = () =>
            {
                var arriba = new[] { L(-w, Tapa, 0), L(w, Tapa, 0), L(w, Tapa, D), L(-w, Tapa, D) };
                var frente = new[] { L(-w, Tapa, D), L(w, Tapa, D), L(w, 0, D), L(-w, 0, D) };
                var izquierda = new[] { L(-w, Tapa, 0), L(-w, Tapa, D), L(-w, 0, D), L(-w, 0, 0) };
                var derecha = new[] { L(w, Tapa, D), L(w, Tapa, 0), L(w, 0, 0), L(w, 0, D) };
                var atras = new[] { L(w, Tapa, 0), L(-w, Tapa, 0), L(-w, 0, 0), L(w, 0, 0) };
                var canto = new[] { L(-w, 0, D), L(w, 0, D), L(w, 0, 0), L(-w, 0, 0) };
                var seVeArriba = Area(arriba) > 0;
                if (!seVeArriba) orejas(); // detrás de la tapa abierta
                if (Area(canto) > 0) // se ve por dentro
                {
                    Cara(c, canto, Piel.Sombra(.82), false);
                    var i = new[] { L(-w + g, 0, D - g), L(w - g, 0, D - g), L(w - g, 0, g), L(-w + g, 0, g) };
                    Poligono(c, i);
                    c.Rellena(Tinta.Hex(0x0c0c0f));
                    Poligono(c, L(-w + g, Tapa - 4, D - g), L(w - g, Tapa - 4, D - g), L(w - g, Tapa - 4, g), L(-w + g, Tapa - 4, g));
                    c.Rellena(Tinta.Hex(0x17171b));
                    if (luz > .01)
                    {
                        c.Guarda();
                        c.Alfa *= luz;
                        Poligono(c, i);
                        c.Rellena(Luces(i[0].X, i[1].X, .5, .25));
                        double y0 = double.MaxValue, y1 = double.MinValue;
                        foreach (var q in i) { y0 = Math.Min(y0, q.Y); y1 = Math.Max(y1, q.Y); }
                        c.Rellena(Pintura.Recta(0, y1, 0, y0).Paso(0, new Tinta(255, 240, 220, .75)).Paso(1, new Tinta(255, 220, 190, 0)));
                        c.Recupera();
                    }
                }
                if (Area(izquierda) > 0) Cara(c, izquierda, Piel.Sombra(.7), false);
                if (Area(derecha) > 0) Cara(c, derecha, Piel.Sombra(.62), false);
                if (Area(atras) > 0) Cara(c, atras, Piel.Sombra(.5), false);
                if (seVeArriba) { Cara(c, arriba, Vertical(arriba, Piel.Sombra(1.02), Piel.Sombra(1.62)), false); orejas(); }
                if (Area(frente) > 0) Cara(c, frente, Vertical(frente, Piel.Sombra(1.34), Piel.Sombra(.98)), true);
            };
            if (tapaAtras) tapa();

            if (a > .02) // el interior
            {
                Cara(c, new[] { P(-w, H, d), P(w, H, d), P(w, H, -d), P(-w, H, -d) }, Piel.Sombra(1.05), false);
                var i = new[] { P(-w + g, H, d - g), P(w - g, H, d - g), P(w - g, H, -d + g), P(-w + g, H, -d + g) };
                Poligono(c, i);
                c.Rellena(Tinta.Hex(0x060607));
                if (luz > .01)
                {
                    c.Guarda();
                    c.Alfa *= luz;
                    Poligono(c, i);
                    c.Rellena(Luces(i[0].X, i[1].X, .95, .35));
                    var m = P(0, H, 0);
                    c.Rellena(Pintura.Redonda(m.X, m.Y, 110 * escala).Paso(0, new Tinta(255, 250, 240, .95)).Paso(1, new Tinta(255, 240, 220, 0)));
                    c.Recupera();
                }
                if (o.Dentro != null)
                {
                    // solo se ve por el hueco: por abajo lo tapa el frente; por arriba, la tapa
                    Point A = i[0], B = i[1];
                    c.Guarda();
                    if (!tapaAtras) Poligono(c, A, B, L(w - g, 0, D - g), L(-w + g, 0, D - g));
                    else Poligono(c, A, B, new Point(B.X + 400, B.Y), new Point(B.X + 400, B.Y - 900), new Point(A.X - 400, A.Y - 900), new Point(A.X - 400, A.Y));
                    c.Recorta();
                    o.Dentro(c, P);
                    c.Recupera();
                }
            }

            // las paredes de fuera
            var ladoIzquierdo = new[] { P(-w, H, -d), P(-w, H, d), P(-w, 0, d), P(-w, 0, -d) };
            var ladoDerecho = new[] { P(w, H, d), P(w, H, -d), P(w, 0, -d), P(w, 0, d) };
            var cara = new[] { P(-w, H, d), P(w, H, d), P(w, 0, d), P(-w, 0, d) };
            bool hayIzquierdo = Area(ladoIzquierdo) > 0, hayDerecho = Area(ladoDerecho) > 0;
            if (hayIzquierdo) Cara(c, ladoIzquierdo, Vertical(ladoIzquierdo, Piel.Sombra(.68 * 1.04), Piel.Sombra(.68 * .62)), false);
            if (hayDerecho) Cara(c, ladoDerecho, Vertical(ladoDerecho, Piel.Sombra(.6 * 1.04), Piel.Sombra(.6 * .62)), false);
            Cara(c, cara, Vertical(cara, Piel.Sombra(1.04), Piel.Sombra(.62)), true);
            Redonda(c, cara, 3.5, 8); // un brillo suave que cruza el frente
            c.Rellena(Pintura.Recta(cara[0].X, cara[0].Y, cara[2].X, cara[2].Y).Paso(0, Tinta.Luz(.13)).Paso(.42, Tinta.Luz(.03)).Paso(.6, Tinta.Luz(0)).Paso(1, new Tinta(255, 170, 110, .10)));
            {
                // «Michi» impreso al frente
                const double y = H * .42;
                Point m = P(0, y, d), mx = P(1, y, d), my = P(0, y - 1, d);
                c.Guarda();
                c.Transforma(mx.X - m.X, mx.Y - m.Y, my.X - m.X, my.Y - m.Y, m.X, m.Y);
                c.Texto("Michi", 0, 9, Letra.Rotulo, 27, Tinta.Luz(.62), 0);
                c.Recupera();
            }
            if (!tapaAtras) tapa();
            Costura(c, P, hayIzquierdo, hayDerecho, escala, o);
            return P;
        }

        private static void Oreja(Lienzo c, Point[] p, Pintura relleno)
        {
            if (Area(p) <= 0) return;
            Poligono(c, p);
            c.Rellena(relleno);
            c.Traza(relleno, 6);
        }

        // La costura entre la caja y la tapa: por ahí corre la luz del progreso.
        private static void Costura(Lienzo c, Punto P, bool izquierda, bool derecha, double escala, Aspecto o)
        {
            const double w = W / 2, d = D / 2;
            var pts = new List<Point>();
            if (izquierda) pts.Add(P(-w, H, -d));
            pts.Add(P(-w, H, d));
            pts.Add(P(w, H, d));
            if (derecha) pts.Add(P(w, H, -d));
            double total = 0;
            for (int i = 1; i < pts.Count; i++) total += Mates.Largo(pts[i].X - pts[i - 1].X, pts[i].Y - pts[i - 1].Y);
            Func<double, Point> camino = f =>
            {
                c.Empieza();
                c.Va(pts[0].X, pts[0].Y);
                var resta = total * f;
                var e = pts[0];
                for (int i = 1; i < pts.Count && resta > 0; i++)
                {
                    var tramo = Mates.Largo(pts[i].X - pts[i - 1].X, pts[i].Y - pts[i - 1].Y);
                    var k = Math.Min(1, resta / tramo);
                    e = new Point(Mates.Entre(pts[i - 1].X, pts[i].X, k), Mates.Entre(pts[i - 1].Y, pts[i].Y, k));
                    c.Linea(e.X, e.Y);
                    resta -= tramo;
                }
                return e;
            };
            camino(1);
            c.Traza(Tinta.Negro.Con(.75), 3.4 * escala);
            if (o.Progreso <= .002) return;
            var ambar = o.Gris > .5;
            Func<double, Pintura> color = alfa => ambar ? new Tinta(255, 159, 10, alfa) : Luces(pts[0].X, pts[pts.Count - 1].X, alfa, 0);
            var punta = camino(o.Progreso);
            double[] ancho = { 34, 22, 13, 7 }, fuerza = { .05, .08, .15, .32 };
            for (int i = o.Ligero ? 2 : 0; i < 4; i++) c.Traza(color(fuerza[i] * (.8 + .2 * o.Pulso)), ancho[i] * escala);
            c.Traza(color(1), 3.4 * escala);
            if (o.Progreso >= .995 || ambar) return;
            c.Empieza();
            c.Circulo(punta.X, punta.Y, 15 * escala);
            c.Rellena(Pintura.Redonda(punta.X, punta.Y, 15 * escala).Paso(0, Tinta.Luz(1)).Paso(.2, Tinta.Luz(.7)).Paso(1, Tinta.Luz(0)));
        }
    }

    internal enum Paso { Nada, Gota, Bienvenida, Instalando, Listo, Error, Abriendo, Isla }

    // Un botón de la tarjeta: dónde está, en medidas de la tarjeta (860 × 560).
    internal struct Zona
    {
        public readonly string Id;
        public readonly Rect Sitio;
        public Zona(string id, double x, double y, double w, double h) { Id = id; Sitio = new Rect(x, y, w, h); }
    }

    // El instalador del borrador, paso por paso: qué se mueve (Avanza) y cómo se ve (Dibuja).
    // No sabe nada de ventanas ni de archivos; InstallerWindow le dice qué va pasando.
    internal sealed class Caja
    {
        public const double Ancho = 860, Alto = 560, Radio = 46;
        private static readonly string[] Leyendas = { "Tu música, siempre a la vista", "Un temporizador para concentrarte", "Pregúntale a la IA sin cambiar de ventana", "Escribe con la voz en cualquier app" };
        private static readonly double[] Radios = { 44, 32, 38, 30 };
        private static readonly double[] Dura = { 2.35, 2.35, 4, 2.35 };
        private static readonly double[] DesdeFase = { 0, .40, .76, .97 };
        private static readonly string[] Fases = { "Preparando archivos…", "Instalando componentes…", "Configurando la aplicación…", "Finalizando…" };
        private static readonly Tinta Gris = Tinta.Luz(.60), Tenue = Tinta.Luz(.42);

        private sealed class Muestra { public int I; public double T, Fin; public Muelle Y; }
        private sealed class Mota { public double X, Y, VX, VY, T, D, R; public Tinta C; }
        private sealed class GatoVuelo { public double X, Y, H, Giro, Aplasta; public bool Dentro; }

        // lo que la ventana pone
        public Action<string> Suena = nada => { };
        public Point? Puntero;          // en coordenadas de la pantalla
        public string Encima;           // el botón que tiene el puntero encima
        public string Foco;             // el botón elegido con el teclado
        public double Meta;             // hasta dónde va la instalación, de 0 a 1
        public string NotaArranque;     // si Windows no confirmó el inicio automático
        public bool Ligero;             // PC sin tarjeta gráfica: menos capas de luz
        public bool EsperaCuadros = false;      // al grabar cuadro a cuadro

        public readonly string Nombre, Version;
        public readonly IslaReposo Isla;
        private readonly bool quieto;   // Windows tiene las animaciones apagadas
        private readonly Muestras muestras = new Muestras();
        private readonly double cx, techo;
        private double cy;
        private readonly double talla;  // la tarjeta se achica si la pantalla es muy pequeña

        public Paso Estado { get; private set; }
        public double Ts { get; private set; }
        private Paso previo;
        private double t;
        private Muelle x, y, w, h, r, ang, sq, yaw, bx, by, be, luz, sw;
        private double caeY, caeV, p, gris, mira, proxima, ondaT;
        private bool enSuelo, enOnda, arranque;
        private double? lleno;
        private int turno, fase;
        private double faseT;
        private double? sobre, gato;
        private string error;
        private Muestra muestra;
        private Muelle iw, ih, ir;      // la isla de la muestra
        private bool abreIsla;
        private double destello;
        private readonly List<Mota> motas = new List<Mota>();
        private readonly Dictionary<string, double> encima = new Dictionary<string, double>(), apretado = new Dictionary<string, double>();

        // cx, cy: centro de la tarjeta; techo: dónde empieza la pantalla por arriba.
        public Caja(double cx, double cy, double techo, double talla, string nombre, string version, string reloj, bool arranque, bool quieto)
        {
            this.cx = cx; this.cy = cy; this.techo = techo; this.talla = talla; this.quieto = quieto;
            Nombre = nombre; Version = version;
            Isla = new IslaReposo(reloj);
            this.arranque = arranque;
            x = new Muelle(cx, 120, .86); y = new Muelle(cy, 120, .86);
            w = new Muelle(28, 170, .74); h = new Muelle(28, 160, .76); r = new Muelle(14, 200, 1);
            ang = new Muelle(0, 190, .5); sq = new Muelle(0, 420, .32); yaw = new Muelle(-.3, 26, .75);
            bx = new Muelle(0, 90, .8); by = new Muelle(0, 130, .9); be = new Muelle(1.08, 120, .85);
            luz = new Muelle(0, 90, 1); sw = new Muelle(arranque ? 1 : 0, 420, .62);
            iw = new Muelle(22, 230, .74); ih = new Muelle(22, 230 * .92, .74); ir = new Muelle(11, 230, 1);
            caeY = -520;
        }

        // cómo quedó de verdad «Iniciar con Windows»
        public bool Arranque { get { return arranque; } set { arranque = value; sw.Pon(value ? 1 : 0); } }
        public double Progreso { get { return p; } }
        public string Fase { get { return Fases[fase]; } }
        public Rect Tarjeta { get { return new Rect(x.X - w.X / 2, y.X - h.X / 2, Math.Max(0, w.X), Math.Max(0, h.X)); } }
        public double CentroY { get { return cy; } }
        public bool Quieta { get { return quieto; } }

        private void Ir(Paso siguiente) { previo = Estado; Estado = siguiente; Ts = 0; }

        // Doble clic: una gota negra sale de donde estaba el puntero.
        public void Nace(double desdeX, double desdeY)
        {
            if (quieto)
            {
                w.Pon(Ancho * talla); h.Pon(Alto * talla); r.Pon(Radio * talla); yaw.Pon(.16);
                caeY = 0; enSuelo = true;
                Ir(Paso.Bienvenida);
                return;
            }
            x.Pon(desdeX); y.Pon(desdeY); w.Pon(4); h.Pon(4); w.A = h.A = 34; r.Pon(17);
            Ir(Paso.Gota);
            Suena("gota");
        }

        public void Instala()
        {
            Ir(Paso.Instalando);
            p = Meta = gris = 0; fase = 0; faseT = t; error = null; turno = 0; muestra = null; proxima = .9; sobre = null; lleno = null;
            Suena("clic");
        }

        public void Falla(string mensaje)
        {
            error = mensaje;
            CierraMuestra();
            Ir(Paso.Error);
            Suena("error");
            if (quieto) { sobre = 1; gris = 1; }
        }

        public void Abre()
        {
            Ir(Paso.Abriendo);
            by.A = 118; be.A = 1; by.K = 160; sq.V += 2.6;
            Suena("clic");
        }

        // Si moviste la tarjeta, todo sigue desde donde la dejaste.
        public void Corre(double dx, double dy) { x.X += dx; x.A += dx; y.X += dy; y.A += dy; cy += dy; corrida += dx; }
        private double corrida;

        public void CambiaArranque(bool si)
        {
            arranque = si;
            sw.A = si ? 1 : 0;
            if (quieto) sw.Pon(sw.A);
            Suena("interruptor");
        }

        public void Aprieta(string id) { apretado[id] = 1; }

        public IEnumerable<Zona> Zonas()
        {
            const double m = Ancho / 2;
            if (Estado == Paso.Bienvenida && (Ts > 1.2 || quieto))
            {
                yield return new Zona("arranque", m - 118, 426, 236, 36);
                yield return new Zona("instalar", m - 96, 474, 192, 46);
            }
            if (Estado == Paso.Listo)
            {
                yield return new Zona("abrir", m - 96, 458, 192, 46);
                yield return new Zona("luego", m - 50, 510, 100, 30);
            }
            if (Estado == Paso.Error) yield return new Zona("otra", m - 100, 474, 200, 46);
            if (Estado == Paso.Bienvenida || Estado == Paso.Listo || Estado == Paso.Error) yield return new Zona("cerrar", Ancho - 60, 20, 40, 40);
        }

        // De la tarjeta a la pantalla.
        public Rect EnPantalla(Rect sitio)
        {
            return new Rect(x.X + (sitio.X - Ancho / 2) * talla, y.X + (sitio.Y - Alto / 2) * talla, sitio.Width * talla, sitio.Height * talla);
        }

        // ---------- lo que se mueve ----------
        public void Avanza(double dt)
        {
            t += dt; Ts += dt;
            double ts = Ts, antes = ts - dt;
            Func<double, bool> en = a => antes < a && ts >= a;
            var e = Estado;
            if (quieto) { AvanzaQuieto(dt); return; }
            if (e == Paso.Gota)
            {
                if (en(.16)) { x.A = cx + corrida; y.A = cy; y.V = -900; }
                if (en(.62)) { w.A = Ancho * talla; h.A = Alto * talla; r.A = Radio * talla; Suena("abre"); }
                if (en(.80)) Ir(Paso.Bienvenida);
            }
            // la caja cae y se asienta
            if (e != Paso.Nada && e != Paso.Gota && !enSuelo)
            {
                caeV += 3600 * dt; caeY += caeV * dt;
                if (caeY >= 0)
                {
                    caeY = 0;
                    sq.V += Math.Min(5.2, caeV * .0034);
                    Suena(caeV > 600 ? "golpe" : "golpecito");
                    yaw.A = .2;
                    if (caeV > 600) caeV *= -.2; else { caeV = 0; enSuelo = true; }
                }
            }
            if (e == Paso.Bienvenida && ts > 1.05)
            {
                // de vez en cuando alguien se asoma
                double c = Mates.Resto(ts - 1.05, 4.2), ca = c - dt;
                if (ca < .28 && c >= .28) { sq.V += 1.5; Suena("roce"); }
                if (ca < .62 && c >= .62) { sq.V -= 1.2; ang.A = .42; Suena("tapa"); }
                if (ca < 2.35 && c >= 2.35) { ang.A = 0; ang.V = -3.2; }
                mira = c < 1.25 ? -1 : c < 1.75 ? 1 : 0;
            }
            if (e == Paso.Instalando)
            {
                bx.A = 0; by.A = 100; be.A = .76;
                p += Math.Min((Meta - p) * Math.Min(1, dt * 7), .5 * dt); // si Windows acaba de golpe, el número corre pero no salta
                if (Meta >= 1 && p > .996) p = 1;
                if (muestra == null && ts > proxima && p < .93)
                {
                    muestra = new Muestra { I = turno++ % Leyendas.Length };
                    muestras.Olvida();
                    ang.A = .62; sq.V -= 1.4;
                }
                if (p >= 1 && muestra == null)
                {
                    if (!lleno.HasValue) lleno = ts;
                    if (ts > lleno.Value + .45) { lleno = null; ang.A = 0; Ir(Paso.Listo); Suena("listo"); sq.V += 2.2; }
                }
                else lleno = null;
                if (p > .94 && muestra != null && muestra.Fin == 0 && muestra.T > 1.5) CierraMuestra();
            }
            AvanzaMuestra(dt);
            if (e == Paso.Listo)
            {
                by.A = 34; be.A = 1.08;
                double c = Mates.Resto(ts, 1.7), ca = c - dt;
                if (ts > .7)
                {
                    if (ca < .5 && c >= .5) { sq.V += 1.3; yaw.V += .7; Suena("roce"); }
                    if (ca < .66 && c >= .66) { ang.V += 1.7; yaw.V -= 1.2; }
                }
            }
            if (e == Paso.Error)
            {
                by.A = 6; be.A = 1; gris = Math.Min(1, gris + dt * 4);
                if (en(.35)) { ang.A = .75; Suena("tapa"); }
                if (en(.55)) sobre = 0;
                if (en(.95)) { ang.A = 0; ang.V = -5; }
                if (sobre.HasValue) sobre += dt;
            }
            if (e == Paso.Abriendo) AvanzaApertura(dt, en);
            if (e == Paso.Isla) { Isla.T += dt; if (enOnda) ondaT += dt; }
            // la caja mira un poco hacia el puntero
            if (Puntero.HasValue && enSuelo && (e == Paso.Bienvenida || e == Paso.Instalando || e == Paso.Listo || e == Paso.Error))
                yaw.A = Mates.Tope((Puntero.Value.X - cx - corrida) / 1400, -.26, .26) + .16 + .05 * Math.Sin(t * .7);
            if (e != Paso.Abriendo) luz.A = muestra != null ? .55 : ang.A > .1 ? .30 : 0;
            foreach (var m in new[] { x, y, w, h, r, ang, sq, yaw, bx, by, be, luz, sw }) m.Paso(dt);
            if (ang.X < 0) { ang.X = 0; if (ang.V < -1.2) { sq.V += .9; Suena("cierra"); } ang.V *= -.25; }
            Botones(dt);
            foreach (var m in motas) { m.T += dt; m.VY += 260 * dt; m.VX *= 1 - 1.2 * dt; m.X += m.VX * dt; m.Y += m.VY * dt; }
            motas.RemoveAll(m => m.T >= m.D);
        }

        private void Botones(double dt)
        {
            foreach (var zona in Zonas())
            {
                double v;
                encima.TryGetValue(zona.Id, out v);
                encima[zona.Id] = quieto ? (Encima == zona.Id ? 1 : 0) : Mates.Tope(v + (Encima == zona.Id ? dt * 8 : -dt * 6), 0, 1);
            }
            foreach (var id in new List<string>(apretado.Keys)) apretado[id] = quieto ? 0 : Math.Max(0, apretado[id] - dt * 5);
        }

        // Con las animaciones de Windows apagadas: las mismas pantallas, sin nada que se mueva solo.
        private void AvanzaQuieto(double dt)
        {
            if (Estado == Paso.Instalando)
            {
                by.Pon(100); be.Pon(.76);
                p = Meta;
                if (p >= 1) Ir(Paso.Listo);
            }
            if (Estado == Paso.Listo) { by.Pon(34); be.Pon(1.08); }
            if (Estado == Paso.Error) { by.Pon(6); be.Pon(1); }
            Botones(dt);
        }

        private void CierraMuestra()
        {
            if (muestra == null || muestra.Fin != 0) return;
            muestra.Fin = .0001;
            Pinta(22, 22, 11);
        }

        // la isla de la muestra cambia de tamaño con los muelles de la app: al abrir rebota, al cerrar no
        private void Pinta(double ancho, double alto, double radio)
        {
            abreIsla = ancho * alto > iw.A * ih.A;
            destello = 0;
            iw.A = ancho; ih.A = alto; ir.A = radio;
            iw.K = ir.K = abreIsla ? 230 : 300; ih.K = iw.K * .92;
            iw.Z = ih.Z = abreIsla ? .74 : 1;
        }

        private void AvanzaMuestra(double dt)
        {
            var m = muestra;
            if (m == null) return;
            var antes = m.T;
            m.T += dt;
            Func<double, bool> en = a => antes < a && m.T >= a;
            iw.Paso(dt); ih.Paso(dt); ir.Paso(dt);
            destello += dt;
            if (en(.10))
            {
                iw.Pon(22); ih.Pon(22); ir.Pon(11);
                m.Y = new Muelle(0, 120, .72) { A = 1 };
                Suena("muestra" + m.I);
            }
            if (en(.34)) Pinta(muestras.Medidas[m.I].W, muestras.Medidas[m.I].H, Radios[m.I]);
            if (en(.62)) ang.A = 0;
            if (m.Fin == 0 && m.T > Dura[m.I]) CierraMuestra();
            if (m.Fin > 0)
            {
                var f = m.Fin;
                m.Fin += dt;
                if (f < .16 && m.Fin >= .16 && m.Y != null) { m.Y.A = 0; m.Y.K = 150; m.Y.Z = 1; ang.A = .5; }
                if (m.Fin > .52)
                {
                    muestra = null;
                    proxima = Ts + .02;
                    if (Estado != Paso.Error) ang.A = 0;
                    sq.V += 1.6;
                    Suena("adentro");
                }
            }
            if (m.Y != null) m.Y.Paso(dt);
        }

        // Abrir la caja: Michi salta, la tarjeta se encoge hasta ser la isla, lo atrapa y sube a su sitio.
        private void AvanzaApertura(double dt, Func<double, bool> en)
        {
            if (en(.16))
            {
                ang.K = 120; ang.Z = .42; ang.A = 1.98; luz.A = 1; luz.K = 160; sq.V -= 3.4;
                Suena("unboxing");
                for (int i = 0; i < 46; i++)
                {
                    double a = Azar(i), b = Azar(i + 77), c = Azar(i + 155);
                    motas.Add(new Mota { X = (a - .5) * 190, VX = (a - .5) * 420, VY = -260 - b * 460, T = -c * .25, D = .9 + b * .8, R = 1.6 + c * 2.4, C = Caja3D.Luz[i % 5] });
                }
            }
            if (en(.34)) gato = 0;
            if (gato.HasValue) gato += dt;
            if (en(.92)) // la tarjeta se vuelve isla
            {
                w.K = 150; w.Z = .82; h.K = 170; h.Z = .84; r.K = 150;
                w.A = Isla.Ancho * 1.5; h.A = 54; r.A = 27; y.K = 150; y.Z = .85; y.A = cy + 40;
                Suena("encoge");
            }
            if (en(1.56)) { h.V -= 420; w.V += 700; y.V += 420; Suena("atrapa"); Isla.T = 9.56; enOnda = true; ondaT = 0; }
            if (enOnda) ondaT += dt;
            if (en(2.02))
            {
                x.K = 62; x.Z = .78; x.A = cx; y.K = 62; y.Z = .78; y.A = techo + 40;
                w.K = h.K = 60; w.Z = h.Z = .9; w.A = Isla.Ancho; h.A = IslaReposo.Alto; r.A = 18;
                Suena("sube");
            }
            if (Ts > 1.56) Isla.T += dt;
            if (en(2.72)) { Suena("llega"); ondaT = 0; }
            if (en(3.15)) Ir(Paso.Isla);
        }

        private static double Azar(int i) { var v = Math.Sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.Floor(v); }

        // ---------- lo que se ve ----------
        public void Dibuja(Lienzo c)
        {
            var e = Estado;
            if (e == Paso.Nada) return;
            if (e == Paso.Isla)
            {
                c.Guarda();
                c.Mueve(cx, techo + 22);
                Isla.Fondo(c);
                Isla.Contenido(c);
                c.Recupera();
                return;
            }
            double W = w.X, H = h.X, X = x.X - W / 2, Y = y.X - H / 2, R = Math.Min(r.X, Math.Min(W / 2, H / 2));
            if (W < 1 || H < 1) return;
            c.Guarda();
            // la gota se estira al volar
            var estira = e == Paso.Gota ? Mates.Tope(Mates.Largo(x.V, y.V) / 3800, 0, .34) : 0;
            if (estira > .01)
            {
                var hacia = Math.Atan2(y.V, x.V);
                c.Mueve(x.X, y.X); c.Gira(hacia); c.Escala(1 + estira, 1 - estira * .7); c.Gira(-hacia); c.Mueve(-x.X, -y.X);
            }
            Mates.Sombra(c, X, Y, W, H, R, 46, 16, .42);
            Mates.Esquinas(c, X, Y, W, H, R);
            c.Rellena(Tinta.Negro);
            // una onda fina al abrirse o al atrapar a Michi (la misma de la isla)
            double? onda = e == Paso.Bienvenida && Ts < .6 && !quieto ? (Ts + .1) / .7 : enOnda && ondaT < .6 ? ondaT / .6 : (double?)null;
            if (onda.HasValue)
            {
                var g = 14 * Mates.Frena(onda.Value);
                Mates.Esquinas(c, X - g, Y - g, W + 2 * g, H + 2 * g, R + g);
                c.Traza(Tinta.Luz(.4 * (1 - onda.Value) * (1 - onda.Value)), 1.6);
            }
            var vista = e == Paso.Gota ? 0 : e == Paso.Abriendo ? 1 - Mates.Suave((Ts - .94) / .2) : 1;
            if (vista > .002)
            {
                c.Guarda();
                Mates.Esquinas(c, X, Y, W, H, R);
                c.Recorta();
                var s = e == Paso.Abriendo ? Math.Max(.2, Math.Min(talla, W / Ancho)) : talla;
                c.Mueve(x.X, y.X); c.Escala(s, s); c.Mueve(-Ancho / 2, -Alto / 2);
                c.Alfa *= vista;
                Escena(c);
                c.Recupera();
            }
            c.Recupera();
            if (e == Paso.Abriendo) FueraDeLaCaja(c);
        }

        private Point Boca() { return new Point(Ancho / 2 + bx.X, 268 + by.X + Math.Min(0, caeY)); }

        private void Escena(Lienzo c)
        {
            var e = Estado;
            double brillo = luz.X, esc = be.X;
            Point boca = Boca();
            double ox = boca.X, oy = boca.Y, k = quieto ? 1 : Mates.Suave(e == Paso.Bienvenida ? Ts / .7 : 1);
            // foco cálido, como el de la bienvenida de Michi
            c.Rectangulo(0, 0, Ancho, Alto, Pintura.Redonda(Ancho / 2, oy - 60, 400)
                .Paso(0, new Tinta(Mates.Entre(108, 70, gris), 66, Mates.Entre(44, 72, gris), .80 * k)).Paso(.45, new Tinta(60, 38, 32, .50 * k)).Paso(1, new Tinta(0, 0, 0, 0)));
            // el piso: charco de luz y sombra; se achica mientras la caja viene cayendo
            var cerca = Mates.Tope(1 + caeY / 520, 0, 1);
            Mates.Elipse(c, ox, oy + 2, 300, 46, Pintura.Redonda(0, 0, 300).Paso(0, new Tinta(255, 214, 180, .13 * k)).Paso(1, new Tinta(255, 214, 180, 0)));
            var pie = 205 * esc * (.55 + .45 * cerca);
            Mates.Elipse(c, ox, oy + 4 - Math.Min(0, caeY), pie, 34 * esc, Pintura.Redonda(0, 0, pie).Paso(0, Tinta.Negro.Con(.85 * cerca)).Paso(.55, Tinta.Negro.Con(.6 * cerca)).Paso(1, Tinta.Negro.Con(0)));
            if (p > .01 && gris < .5)
            {
                c.Guarda();
                c.Alfa *= .5 + .5 * p;
                for (int i = 0; i < 5; i++)
                {
                    var on = Mates.Tope(p * 5 - i, 0, 1);
                    if (on > 0) Mates.Elipse(c, ox + (i - 2) * 62 * esc, oy + 14, 120 * esc, 26 * esc, Pintura.Redonda(0, 0, 120 * esc).Paso(0, Caja3D.Luz[i].Con(.30 * on)).Paso(1, Caja3D.Luz[i].Con(0)));
                }
                c.Recupera();
            }

            var P0 = Caja3D.Vista(yaw.X, ox, oy, esc, 1, 1)(0, Caja3D.H, Caja3D.D / 2);
            Action<Lienzo, Caja3D.Punto> dentro;
            if (gato.HasValue || (sobre.HasValue && sobre.Value > .05)) dentro = gato.HasValue && gato.Value < .14 ? (q, P1) => GatoSalta(q, true) : (Action<Lienzo, Caja3D.Punto>)null;
            else dentro = (q, P1) =>
            {
                // Michi, dentro, casi a oscuras
                var c42 = Mates.Resto(Ts - 1.05, 4.2);
                Gatito.Dibuja(q, "sentado", P0.X - 6 * esc, P0.Y - 6 * esc, 86 * esc, t, mira, e == Paso.Bienvenida ? c42 > 1.36 && c42 < 1.45 : (bool?)null, 0);
                q.Rectangulo(P0.X - 200, P0.Y - 200, 400, 260, new Tinta(5, 4, 8, .34 - .30 * Mates.Tope(brillo * 2.2, 0, 1)));
            };
            var P = Caja3D.Dibuja(c, ox, oy, esc, new Caja3D.Aspecto
            {
                Giro = yaw.X, Abre = Math.Max(0, ang.X), Progreso = e == Paso.Bienvenida ? 0 : p, Brillo = brillo, Aplasta = Mates.Tope(sq.X, -.2, .2),
                Gris = gris, Pulso = Math.Sin(t * 3), Ligero = Ligero, Dentro = dentro
            });
            if (e == Paso.Abriendo && brillo > .01) Cono(c, P, brillo);
            if (sobre.HasValue)
            {
                // Michi triste, echado sobre la tapa
                double q = Mates.Tope(sobre.Value / .52, 0, 1), despues = sobre.Value - .52;
                Point cima = P(0, Caja3D.H + Caja3D.Tapa, 0), desde = P(0, Caja3D.H, Caja3D.D / 2);
                double gx = Mates.Entre(desde.X, cima.X, q) + 4, gy = Mates.Entre(desde.Y - 10, cima.Y - 24 * esc, q) - Math.Sin(q * Math.PI) * 92;
                Gatito.Dibuja(c, q < 1 ? "saludando" : "acostado", gx, gy, (q < 1 ? 84 : 62) * esc, t, 0, null, 1, q >= 1 ? .16 * Math.Exp(-despues * 7) * Math.Cos(despues * 18) : 0);
            }
            if (muestra != null && muestra.Y != null) DibujaMuestra(c, P);
            Letras(c);
            // la ✕
            var kc = quieto ? (e == Paso.Instalando ? 0 : 1) : e == Paso.Instalando || e == Paso.Abriendo ? 1 - Mates.Suave(Ts / .2) : Mates.Suave((Ts - .2) / .3);
            if (kc <= 0) return;
            c.Guarda();
            c.Alfa *= kc;
            c.Empieza();
            c.Circulo(Ancho - 40, 40, 14);
            c.Rellena(Tinta.Luz(.08 + .1 * Sobre("cerrar")));
            Anillo(c, "cerrar", Ancho - 40, 40, 28, 28);
            c.Empieza();
            c.Va(Ancho - 44.4, 35.6); c.Linea(Ancho - 35.6, 44.4);
            c.Va(Ancho - 35.6, 35.6); c.Linea(Ancho - 44.4, 44.4);
            c.Traza(Tinta.Luz(.62), 1.7);
            c.Recupera();
        }

        private void DibujaMuestra(Lienzo c, Caja3D.Punto P)
        {
            var m = muestra;
            double q = m.Y.X, alto = ih.X, ancho = iw.X, radio = Math.Min(ir.X, Math.Min(ancho / 2, alto / 2));
            Point b = P(0, Caja3D.H + 10, Caja3D.D / 2);
            c.Guarda();
            c.Alfa *= Mates.Tope(q * 3.2, 0, 1);
            c.Mueve(Mates.Entre(b.X, Ancho / 2, Mates.Tope(q, 0, 1)), Mates.Entre(b.Y - alto / 2, 104 - alto / 2, q));
            // un aro de luz lo separa del fondo mientras sale
            var aro = ancho * .75 + 40;
            Mates.Elipse(c, 0, alto / 2, aro, alto * .8 + 40, Pintura.Redonda(0, 0, aro).Paso(0, new Tinta(255, 190, 140, .20)).Paso(1, new Tinta(255, 190, 140, 0)));
            Mates.Esquinas(c, -ancho / 2, 0, ancho, alto, radio);
            c.Rellena(Tinta.Negro);
            if (abreIsla && destello < .7)
            {
                double k = destello / .7, g = 5 * Mates.Frena(k);
                Mates.Esquinas(c, -ancho / 2 - g, -g, ancho + 2 * g, alto + 2 * g, radio + g);
                c.Traza(Tinta.Luz(.32 * (1 - k) * (1 - k)), 1.4);
            }
            if (m.T > .34)
            {
                var medida = muestras.Medidas[m.I];
                c.Guarda();
                Mates.Esquinas(c, -ancho / 2, 0, ancho, alto, radio);
                c.Recorta();
                c.Imagen(muestras.Cuadro(m.I, m.T, EsperaCuadros), -medida.W / 2.0, 0, medida.W, medida.H);
                c.Recupera();
            }
            Mates.Esquinas(c, -ancho / 2, 0, ancho, alto, radio);
            c.Traza(Tinta.Luz(.16), 1);
            var vivo = Mates.Tope(1 - (m.T - .5) / .9, 0, 1);
            if (vivo > .01) c.Traza(Caja3D.Luces(-ancho / 2, ancho / 2, .95 * vivo, .1), 2);
            c.Recupera();
            var kt = m.Fin > 0 ? 1 - Mates.Suave(m.Fin / .16) : Mates.Suave((m.T - .72) / .3);
            Escribe(c, Leyendas[m.I], Ancho / 2, 212 + (1 - kt) * 7, Letra.Fuerte, 18, Tinta.Blanco, 0, kt);
        }

        // la luz que sale de la caja abierta: capas de polígonos muy transparentes
        private void Cono(Lienzo c, Caja3D.Punto P, double brillo)
        {
            Point a = P(-Caja3D.W / 2 + Caja3D.Borde, Caja3D.H, 0), b = P(Caja3D.W / 2 - Caja3D.Borde, Caja3D.H, 0);
            const double alto = 330;
            for (int i = 0; i < 6; i++)
            {
                double f = i / 5.0, abre = 26 + 150 * f;
                c.Empieza();
                c.Va(a.X + 20 * (1 - f), a.Y); c.Linea(b.X - 20 * (1 - f), b.Y); c.Linea(b.X + abre, b.Y - alto); c.Linea(a.X - abre, a.Y - alto);
                c.Cierra();
                var color = Caja3D.Luz[i % 5].Mezcla(new Tinta(255, 236, 214), .62);
                c.Rellena(Pintura.Recta(0, a.Y, 0, a.Y - alto).Paso(0, color.Con(.17 * brillo)).Paso(.5, color.Con(.06 * brillo)).Paso(1, color.Con(0)));
            }
            var m = P(0, Caja3D.H, 0);
            Mates.Elipse(c, m.X, m.Y - 10, 250, 120, Pintura.Redonda(0, 0, 250).Paso(0, new Tinta(255, 240, 222, .5 * brillo)).Paso(.4, new Tinta(255, 210, 170, .2 * brillo)).Paso(1, new Tinta(255, 200, 160, 0)));
        }

        // de dónde a dónde va Michi al salir, en la pantalla: sube, flota un instante y cae en la isla
        private GatoVuelo Vuelo()
        {
            const double T1 = .46, T2 = .62, T3 = 1.22;
            var boca = Boca();
            double q = gato.Value, cima = 196 * talla, crece = w.X / Isla.Ancho;
            double x0 = cx + corrida + (boca.X - Ancho / 2) * talla, y0 = cy + (boca.Y - Alto / 2 - 104 * be.X) * talla;
            var v = new GatoVuelo { X = x0, H = 96 * talla, Dentro = q >= T3 };
            if (q < T1) { var k = 1 - (1 - q / T1) * (1 - q / T1); v.Y = y0 + 46 * talla - (46 * talla + cima) * k; v.Aplasta = -.12 * (1 - k); }
            else if (q < T2) v.Y = y0 - cima - 4 * Math.Sin((q - T1) / (T2 - T1) * Math.PI);
            else
            {
                var k = Mates.Tope((q - T2) / (T3 - T2), 0, 1);
                v.Y = Mates.Entre(y0 - cima, y.X + 1, k * k);
                v.X = Mates.Entre(x0, x.X + (Isla.GatoX - Isla.Ancho / 2) * crece, Mates.Suave(k));
                v.H = Mates.Entre(96 * talla, 22 * crece, Mates.Suave((k - .25) / .75));
                v.Giro = -2 * Math.PI * Mates.Suave(k / .8);
            }
            return v;
        }

        private void GatoSalta(Lienzo c, bool enCaja)
        {
            var v = Vuelo();
            if (v.Dentro) return;
            c.Guarda();
            if (enCaja) { c.Mueve(Ancho / 2, Alto / 2); c.Escala(1 / talla, 1 / talla); c.Mueve(-cx - corrida, -cy); }
            c.Mueve(v.X, v.Y);
            c.Gira(v.Giro);
            Gatito.Dibuja(c, "saludando", 0, 0, v.H, t, 0, false, 0, v.Aplasta);
            c.Recupera();
        }

        private void FueraDeLaCaja(Lienzo c)
        {
            var boca = Boca();
            double x0 = cx + corrida + (boca.X - Ancho / 2) * talla, y0 = cy + (boca.Y - Alto / 2 - 112 * be.X) * talla;
            if (Ts > 1.52)
            {
                c.Guarda();
                c.Mueve(x.X, y.X - h.X / 2);
                c.Escala(w.X / Isla.Ancho, h.X / IslaReposo.Alto);
                Mates.Esquinas(c, -Isla.Ancho / 2, 0, Isla.Ancho, IslaReposo.Alto, 18);
                c.Recorta();
                if (gato.HasValue && !Vuelo().Dentro) // Michi todavía viene cayendo: solo la hora
                {
                    c.Empieza();
                    c.Va(-Isla.Ancho / 2, 0); c.Linea(Isla.Ancho * .05, 0); c.Linea(Isla.Ancho * .05, IslaReposo.Alto); c.Linea(-Isla.Ancho / 2, IslaReposo.Alto);
                    c.Cierra();
                    c.Recorta();
                    c.Alfa *= Mates.Suave((Ts - 1.5) / .3);
                }
                Isla.Contenido(c);
                c.Recupera();
            }
            if (gato.HasValue && gato.Value >= .14) GatoSalta(c, false);
            foreach (var m in motas)
            {
                if (m.T < 0) continue;
                var k = m.T / m.D;
                c.Empieza();
                c.Circulo(x0 + m.X * talla, y0 + m.Y * talla, m.R * (1 - .4 * k));
                c.Rellena(m.C.Con(.95 * (1 - k * k)));
            }
        }

        // ---------- letras y botones ----------
        private delegate double Entrada(double espera, out double baja);

        private void Letras(Lienzo c)
        {
            var ts = quieto ? 9 : Ts;
            Entrada sube = (double espera, out double baja) => { var k = Mates.Suave((ts - espera) / .34); baja = (1 - k) * 12; return k; };
            var sale = 1 - Mates.Suave(ts / .18);
            Entrada va = (double espera, out double baja) => { baja = 0; return sale; };
            if (ts < .18 && previo != Estado) Pantalla(c, previo, va, false);
            Pantalla(c, Estado, sube, true);
        }

        private void Pantalla(Lienzo c, Paso cual, Entrada f, bool actual)
        {
            const double m = Ancho / 2;
            double d;
            double k;
            if (cual == Paso.Bienvenida)
            {
                k = f(.55, out d); Escribe(c, "Aquí dentro hay alguien", m, 366 + d, Letra.Titulo, 32, Tinta.Blanco, 0, k);
                k = f(.63, out d); Escribe(c, "Es " + Nombre + ", tu isla dinámica para Windows.", m, 397 + d, Letra.Texto, 15.5, Gris, 0, k);
                k = f(.72, out d); Interruptor(c, m, 444 + d, k);
                k = f(.80, out d); Boton(c, "instalar", "Instalar", m, 497 + d, 192, 46, k);
                k = f(.95, out d); Escribe(c, "Se instala solo para tu usuario de Windows · Versión " + Version, m, 543, Letra.Texto, 11.5, Tenue, 0, k);
            }
            else if (cual == Paso.Instalando)
            {
                k = f(.18, out d);
                c.Guarda();
                c.Alfa *= k;
                var n = Math.Round(p * 100, MidpointRounding.AwayFromZero).ToString("0");
                double casilla = 0, x0;
                for (var i = 0; i < 10; i++) casilla = Math.Max(casilla, Letra.Cifra.Ancho(i.ToString(), 40));
                x0 = m - (casilla * n.Length + 30) / 2;
                // cada cifra en una casilla igual de ancha, para que el número no baile
                foreach (var cifra in n) { c.Texto(cifra.ToString(), x0 + casilla / 2, 454 + d - 14 + 40 * .3006, Letra.Cifra, 40, Tinta.Blanco, 0); x0 += casilla; }
                c.Texto("%", x0 + 7, 454 + d, Letra.Signo, 24, Gris, -1);
                c.Recupera();
                if (actual)
                {
                    var i = 0;
                    while (i < Fases.Length - 1 && p >= DesdeFase[i + 1]) i++;
                    if (fase != i) { fase = i; faseT = t; }
                }
                var kf = quieto ? 1 : Mates.Suave((t - faseT) / .25);
                k = f(.26, out d); Escribe(c, Fases[fase], m, 484 + d + (1 - kf) * 5, Letra.Medio, 15, Gris, 0, k * kf);
                k = f(.40, out d); Escribe(c, "Puedes seguir usando tu PC mientras tanto.", m, 530, Letra.Texto, 12, Tenue, 0, k);
            }
            else if (cual == Paso.Listo)
            {
                k = f(.10, out d); Escribe(c, Nombre + " ya está en tu PC", m, 404 + d, Letra.Titulo, 32, Tinta.Blanco, 0, k);
                k = f(.18, out d);
                if (NotaArranque == null) Escribe(c, arranque ? "Se abrirá al encender el PC. También está en el menú Inicio." : "No se abrirá al encender el PC. Está en el menú Inicio.", m, 434 + d, Letra.Texto, 14.5, Gris, 0, k);
                else Parrafo(c, NotaArranque, m, 428 + d, 13, new Tinta(255, 194, 170), k);
                k = f(.28, out d); Boton(c, "abrir", "Abrir " + Nombre, m, 481 + d, 192, 46, k);
                k = f(.40, out d); Escribe(c, "Ahora no", m, 530, Letra.Fuerte, 14, Tinta.Luz(.5 + .4 * Sobre("luego")), 0, k);
                Anillo(c, "luego", m, 525, 88, 28);
            }
            else if (cual == Paso.Error)
            {
                k = f(.75, out d); Escribe(c, "No se pudo terminar la instalación", m, 372 + d, Letra.Titulo, 29, Tinta.Blanco, 0, k);
                k = f(.83, out d); Escribe(c, "Tus archivos no se tocaron.", m, 402 + d, Letra.Medio, 15.5, Tinta.Luz(.78), 0, k);
                k = f(.90, out d); Parrafo(c, error, m, 427 + d, 13.5, Gris, k);
                k = f(1, out d); Boton(c, "otra", "Volver a intentar", m, 497 + d, 200, 46, k);
            }
        }

        private static void Escribe(Lienzo c, string texto, double x, double y, Letra letra, double tamano, Tinta color, int alinea, double k)
        {
            if (k <= .001) return;
            c.Guarda();
            c.Alfa *= k;
            c.Texto(texto, x, y, letra, tamano, color, alinea);
            c.Recupera();
        }

        private void Parrafo(Lienzo c, string texto, double x, double y, double tamano, Tinta color, double k)
        {
            var renglones = Parte(texto ?? "", 560, tamano);
            for (int i = 0; i < renglones.Count && i < 3; i++) Escribe(c, renglones[i], x, y + i * 19 - (renglones.Count > 2 ? 6 : 0), Letra.Texto, tamano, color, 0, k);
        }

        // Si cabe en dos renglones, los deja parejos y prefiere cortar en un punto.
        internal static List<string> Parte(string texto, double ancho, double tamano)
        {
            var palabras = texto.Split(new[] { ' ', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            var renglones = new List<string>();
            var renglon = "";
            foreach (var palabra in palabras)
            {
                var junto = renglon.Length > 0 ? renglon + " " + palabra : palabra;
                if (renglon.Length > 0 && Letra.Texto.Ancho(junto, tamano) > ancho) { renglones.Add(renglon); renglon = palabra; }
                else renglon = junto;
            }
            if (renglon.Length > 0) renglones.Add(renglon);
            if (renglones.Count != 2) return renglones;
            var mejor = double.MaxValue;
            for (int i = 1; i < palabras.Length; i++)
            {
                string a = String.Join(" ", palabras, 0, i), b = String.Join(" ", palabras, i, palabras.Length - i);
                double wa = Letra.Texto.Ancho(a, tamano), wb = Letra.Texto.Ancho(b, tamano), d = Math.Abs(wa - wb) - (a.EndsWith(".") || a.EndsWith(",") ? 90 : 0);
                if (d >= mejor || Math.Max(wa, wb) > ancho) continue;
                mejor = d;
                renglones[0] = a;
                renglones[1] = b;
            }
            return renglones;
        }

        private double Sobre(string id) { double v; return encima.TryGetValue(id, out v) ? v : 0; }

        // el borde azul del botón elegido con el teclado
        private void Anillo(Lienzo c, string id, double x, double y, double ancho, double alto)
        {
            if (Foco != id) return;
            c.Pildora(x - ancho / 2 - 4, y - alto / 2 - 4, ancho + 8, alto + 8, alto);
            c.Traza(Tinta.Hex(0x60A5FA), 2);
        }

        private void Boton(Lienzo c, string id, string texto, double x, double y, double ancho, double alto, double k)
        {
            if (k <= 0) return;
            double toque;
            apretado.TryGetValue(id, out toque);
            var e = 1 + .03 * Mates.Suave(Sobre(id)) - .06 * Math.Sin(Mates.Tope(toque, 0, 1) * Math.PI);
            c.Guarda();
            c.Alfa *= k;
            c.Mueve(x, y);
            c.Escala(e, e);
            Anillo(c, id, 0, 0, ancho, alto);
            c.Pildora(-ancho / 2, -alto / 2, ancho, alto, alto / 2);
            c.Rellena(Tinta.Blanco);
            c.Texto(texto, 0, 5.4, Letra.Fuerte, 15.5, Tinta.Negro, 0);
            c.Recupera();
        }

        private void Interruptor(Lienzo c, double x, double y, double k)
        {
            if (k <= 0) return;
            const string texto = "Iniciar con Windows";
            double s = Mates.Tope(sw.X, -.1, 1.1), on = Mates.Tope(s, 0, 1), total = Letra.Medio.Ancho(texto, 14.5) + 14 + 42, x0 = total / 2 - 42;
            c.Guarda();
            c.Alfa *= k;
            c.Mueve(x, y);
            Anillo(c, "arranque", 0, 0, total + 20, 32);
            c.Texto(texto, -total / 2, 5, Letra.Medio, 14.5, Tinta.Luz(.8 + .2 * Sobre("arranque")), -1);
            c.Pildora(x0, -12, 42, 24, 12);
            c.Rellena(new Tinta(Mates.Entre(58, 48, on), Mates.Entre(59, 209, on), Mates.Entre(64, 88, on)));
            c.Empieza();
            c.Circulo(x0 + 12 + 18 * s, 0, 10);
            c.Rellena(Tinta.Blanco);
            c.Recupera();
        }
    }
}
