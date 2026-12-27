using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows;
using System.Windows.Media;

namespace MichiSetup
{
    // Un color con su transparencia (0 a 1).
    internal struct Tinta
    {
        public readonly double R, G, B, A;
        public Tinta(double r, double g, double b, double a) { R = r; G = g; B = b; A = a; }
        public Tinta(double r, double g, double b) : this(r, g, b, 1) { }
        public static readonly Tinta Blanco = new Tinta(255, 255, 255);
        public static readonly Tinta Negro = new Tinta(0, 0, 0);
        public static Tinta Luz(double a) { return new Tinta(255, 255, 255, a); }
        public static Tinta Hex(int rgb) { return new Tinta((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255); }
        public Tinta Con(double a) { return new Tinta(R, G, B, a); }
        public Tinta Sombra(double k) { return new Tinta(Tope(R * k), Tope(G * k), Tope(B * k), A); }
        public Tinta Mezcla(Tinta otra, double t) { return new Tinta(R + (otra.R - R) * t, G + (otra.G - G) * t, B + (otra.B - B) * t, A); }
        public Color Color(double alfa) { return System.Windows.Media.Color.FromArgb(Octeto(A * alfa * 255), Octeto(R), Octeto(G), Octeto(B)); }
        private static double Tope(double v) { return Math.Max(0, Math.Min(255, v)); }
        private static byte Octeto(double v) { return (byte)Math.Round(Math.Max(0, Math.Min(255, v))); }
    }

    // Con qué se rellena o se traza: un color, un degradado recto o uno redondo.
    internal sealed class Pintura
    {
        private readonly int tipo;
        private readonly Point a, b;
        private readonly double radio;
        private readonly List<KeyValuePair<double, Tinta>> pasos = new List<KeyValuePair<double, Tinta>>();

        private Pintura(int tipo, Point a, Point b, double radio) { this.tipo = tipo; this.a = a; this.b = b; this.radio = radio; }
        public static implicit operator Pintura(Tinta color) { return new Pintura(0, new Point(), new Point(), 0).Paso(0, color); }
        public static Pintura Recta(double x0, double y0, double x1, double y1) { return new Pintura(1, new Point(x0, y0), new Point(x1, y1), 0); }
        public static Pintura Redonda(double x, double y, double radio) { return new Pintura(2, new Point(x, y), new Point(), radio); }
        public Pintura Paso(double donde, Tinta color) { pasos.Add(new KeyValuePair<double, Tinta>(donde, color)); return this; }

        public Brush Brocha(double alfa)
        {
            Brush brocha;
            if (tipo == 0) brocha = new SolidColorBrush(pasos[0].Value.Color(alfa));
            else
            {
                var paradas = new GradientStopCollection(pasos.Count);
                foreach (var paso in pasos) paradas.Add(new GradientStop(paso.Value.Color(alfa), paso.Key));
                if (tipo == 1) brocha = new LinearGradientBrush(paradas, a, b) { MappingMode = BrushMappingMode.Absolute };
                else brocha = new RadialGradientBrush(paradas) { MappingMode = BrushMappingMode.Absolute, Center = a, GradientOrigin = a, RadiusX = radio, RadiusY = radio };
            }
            brocha.Freeze();
            return brocha;
        }
    }

    // Dibuja sobre WPF con las mismas órdenes que el lienzo del borrador (canvas 2D), para que quede igual:
    // estado que se guarda y se recupera, un trazado, relleno, trazo, recorte, transparencia y texto.
    internal sealed class Lienzo
    {
        private struct Orden { public char Tipo; public Point A, B, C; public double Radio; }
        private struct Estado { public Matrix Matriz; public double Alfa; public int Cortes; }

        private readonly DrawingContext dc;
        private readonly Stack<Estado> guardados = new Stack<Estado>();
        private readonly List<Orden> trazado = new List<Orden>();
        private Geometry hecho;
        private Matrix matriz = Matrix.Identity;
        private int cortes;
        public double Alfa = 1;
        public bool Hueco; // el segundo contorno del trazado se queda vacío

        public Lienzo(DrawingContext dc) { this.dc = dc; }

        public void Guarda() { guardados.Push(new Estado { Matriz = matriz, Alfa = Alfa, Cortes = cortes }); }
        public void Recupera()
        {
            var estado = guardados.Pop();
            matriz = estado.Matriz;
            Alfa = estado.Alfa;
            for (; cortes > estado.Cortes; cortes--) dc.Pop();
        }

        public void Mueve(double x, double y) { matriz.TranslatePrepend(x, y); }
        public void Escala(double x, double y) { matriz.ScalePrepend(x, y); }
        public void Gira(double radianes) { matriz.RotatePrepend(radianes * 180 / Math.PI); }
        public void Transforma(double a, double b, double c, double d, double e, double f) { matriz.Prepend(new Matrix(a, b, c, d, e, f)); }

        public void Empieza() { trazado.Clear(); hecho = null; Hueco = false; }
        public void Va(double x, double y) { Pon('M', new Point(x, y), new Point(), new Point(), 0); }
        public void Linea(double x, double y) { Pon('L', new Point(x, y), new Point(), new Point(), 0); }
        public void Curva(double x1, double y1, double x2, double y2, double x, double y) { Pon('C', new Point(x1, y1), new Point(x2, y2), new Point(x, y), 0); }
        public void Curva(double x1, double y1, double x, double y) { Pon('Q', new Point(x1, y1), new Point(x, y), new Point(), 0); }
        public void Cierra() { Pon('Z', new Point(), new Point(), new Point(), 0); }
        public void Circulo(double x, double y, double radio)
        {
            Va(x + radio, y);
            Pon('A', new Point(x - radio, y), new Point(), new Point(), radio);
            Pon('A', new Point(x + radio, y), new Point(), new Point(), radio);
            Cierra();
        }
        public void Pildora(double x, double y, double w, double h, double r)
        {
            r = Math.Min(r, Math.Min(w / 2, h / 2));
            Empieza();
            Va(x + r, y); Linea(x + w - r, y); Pon('A', new Point(x + w, y + r), new Point(), new Point(), r);
            Linea(x + w, y + h - r); Pon('A', new Point(x + w - r, y + h), new Point(), new Point(), r);
            Linea(x + r, y + h); Pon('A', new Point(x, y + h - r), new Point(), new Point(), r);
            Linea(x, y + r); Pon('A', new Point(x + r, y), new Point(), new Point(), r);
            Cierra();
        }
        private void Pon(char tipo, Point a, Point b, Point c, double radio)
        {
            trazado.Add(new Orden { Tipo = tipo, A = a, B = b, C = c, Radio = radio });
            hecho = null;
        }

        private Geometry Trazado()
        {
            if (hecho != null) return hecho;
            var geometria = new StreamGeometry { FillRule = Hueco ? FillRule.EvenOdd : FillRule.Nonzero };
            using (var g = geometria.Open())
            {
                for (int i = 0; i < trazado.Count; i++)
                {
                    var o = trazado[i];
                    if (o.Tipo == 'M')
                    {
                        var cerrado = false;
                        for (int j = i + 1; j < trazado.Count && trazado[j].Tipo != 'M'; j++) if (trazado[j].Tipo == 'Z') cerrado = true;
                        g.BeginFigure(o.A, true, cerrado);
                    }
                    else if (o.Tipo == 'L') g.LineTo(o.A, true, true);
                    else if (o.Tipo == 'C') g.BezierTo(o.A, o.B, o.C, true, true);
                    else if (o.Tipo == 'Q') g.QuadraticBezierTo(o.A, o.B, true, true);
                    else if (o.Tipo == 'A') g.ArcTo(o.A, new Size(o.Radio, o.Radio), 0, false, SweepDirection.Clockwise, true, true);
                }
            }
            geometria.Freeze();
            return hecho = geometria;
        }

        public void Rellena(Pintura pintura)
        {
            if (Alfa <= .001 || trazado.Count == 0) return;
            Aplica();
            dc.DrawGeometry(pintura.Brocha(Alfa), null, Trazado());
            dc.Pop();
        }

        public void Traza(Pintura pintura, double grosor)
        {
            if (Alfa <= .001 || trazado.Count == 0) return;
            var pluma = new Pen(pintura.Brocha(Alfa), grosor) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round };
            pluma.Freeze();
            Aplica();
            dc.DrawGeometry(null, pluma, Trazado());
            dc.Pop();
        }

        public void Rectangulo(double x, double y, double w, double h, Pintura pintura)
        {
            if (Alfa <= .001 || w <= 0 || h <= 0) return;
            Aplica();
            dc.DrawRectangle(pintura.Brocha(Alfa), null, new Rect(x, y, w, h));
            dc.Pop();
        }

        public void Recorta()
        {
            var zona = Trazado().Clone();
            zona.Transform = new MatrixTransform(matriz);
            zona.Freeze();
            dc.PushClip(zona);
            cortes++;
        }

        public void Imagen(ImageSource imagen, double x, double y, double w, double h)
        {
            if (Alfa <= .001 || imagen == null) return;
            Aplica();
            if (Alfa < .999) dc.PushOpacity(Alfa);
            dc.DrawImage(imagen, new Rect(x, y, w, h));
            if (Alfa < .999) dc.Pop();
            dc.Pop();
        }

        // alinea: -1 a la izquierda, 0 al centro, 1 a la derecha. La «y» es la línea donde se apoyan las letras.
        public void Texto(string texto, double x, double y, Letra letra, double tamano, Tinta color, int alinea)
        {
            if (Alfa <= .001 || String.IsNullOrEmpty(texto)) return;
            var renglon = letra.Mide(texto, tamano);
            x -= alinea < 0 ? 0 : alinea == 0 ? renglon.Ancho / 2 : renglon.Ancho;
            var brocha = ((Pintura)color).Brocha(Alfa);
            matriz.TranslatePrepend(x, y);
            Aplica();
            matriz.TranslatePrepend(-x, -y);
            dc.DrawGeometry(brocha, null, renglon.Forma);
            dc.Pop();
        }

        private void Aplica()
        {
            var cambio = new MatrixTransform(matriz);
            cambio.Freeze();
            dc.PushTransform(cambio);
        }
    }

    internal sealed class Renglon
    {
        public Geometry Forma;
        public double Ancho;
        public double Margen; // lo que hay entre el inicio y la primera letra
    }

    // Inter en los pesos del borrador, dentro del propio instalador; lo que no tenga lo pone Windows.
    internal sealed class Letra
    {
        public static readonly Letra Titulo = new Letra("Michi Titulo", .022); // los títulos, un poco más juntos
        public static readonly Letra Rotulo = new Letra("Michi Cifra", .022);
        public static readonly Letra Cifra = new Letra("Michi Cifra");
        public static readonly Letra Fuerte = new Letra("Michi Fuerte");
        public static readonly Letra Medio = new Letra("Michi Medio");
        public static readonly Letra Texto = new Letra("Michi Texto");
        public static readonly Letra Signo = new Letra("Michi Signo");

        private const double Molde = 400; // se calcan en grande y se achican: en pequeño Windows las deforma para que cuadren con los píxeles
        private readonly Typeface tipo;
        private readonly Dictionary<string, Renglon> medidos = new Dictionary<string, Renglon>();

        private readonly double junta;

        private Letra(string familia, double junta = 0)
        {
            this.junta = junta;
            tipo = new Typeface(new FontFamily(new Uri("pack://application:,,,/"), "./recursos/#" + familia + ", Segoe UI"),
                FontStyles.Normal, FontWeights.Normal, FontStretches.Normal);
        }

        public double Ancho(string texto, double tamano) { return Mide(texto, tamano).Ancho; }

        public Renglon Mide(string texto, double tamano)
        {
            var clave = tamano.ToString("0.##", CultureInfo.InvariantCulture) + "|" + texto;
            Renglon renglon;
            if (medidos.TryGetValue(clave, out renglon)) return renglon;
            if (medidos.Count > 300) medidos.Clear();
            renglon = new Renglon();
            var aire = tamano >= 24 ? Math.Round(-tamano * junta, 2) : 0;
#pragma warning disable 618 // el constructor sin píxeles por punto sirve en todas las versiones
            var medida = new FormattedText(texto, CultureInfo.GetCultureInfo("es"), FlowDirection.LeftToRight, tipo, tamano, Brushes.White);
#pragma warning restore 618
            var dibujo = new DrawingGroup();
            using (var dc = dibujo.Open()) dc.DrawText(medida, new Point(0, 0));
            var corridas = new List<GlyphRun>();
            Junta(dibujo, corridas);
            // Las letras se guardan como trazos: así se mueven sin saltar de píxel en píxel y quedan donde dice el dibujo.
            var forma = new GeometryGroup { FillRule = FillRule.Nonzero };
            foreach (var corrida in corridas)
            {
                if (forma.Children.Count == 0) renglon.Margen = corrida.GlyphTypeface.LeftSideBearings[corrida.GlyphIndices[0]] * tamano;
                for (int i = 0; i < corrida.GlyphIndices.Count; i++)
                {
                    var trazo = corrida.GlyphTypeface.GetGlyphOutline(corrida.GlyphIndices[i], Molde, Molde);
                    var salto = corrida.GlyphOffsets == null ? new Point() : corrida.GlyphOffsets[i];
                    if (!trazo.IsEmpty())
                    {
                        trazo = trazo.Clone();
                        trazo.Transform = new MatrixTransform(tamano / Molde, 0, 0, tamano / Molde, renglon.Ancho + salto.X, -salto.Y);
                        forma.Children.Add(trazo);
                    }
                    renglon.Ancho += corrida.AdvanceWidths[i] + aire;
                }
            }
            forma.Freeze();
            renglon.Forma = forma;
            medidos[clave] = renglon;
            return renglon;
        }

        private static void Junta(DrawingGroup grupo, List<GlyphRun> corridas)
        {
            foreach (var parte in grupo.Children)
            {
                var otro = parte as DrawingGroup;
                if (otro != null) { Junta(otro, corridas); continue; }
                var letras = parte as GlyphRunDrawing;
                if (letras != null && letras.GlyphRun != null && letras.GlyphRun.GlyphIndices.Count > 0) corridas.Add(letras.GlyphRun);
            }
        }
    }
}
