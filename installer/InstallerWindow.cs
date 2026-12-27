using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;

namespace MichiSetup
{
    // La ventana del instalador: una hoja transparente donde Caja dibuja la tarjeta, y encima los botones
    // de verdad (sin dibujo propio), para que el ratón, el teclado y los lectores de pantalla funcionen como siempre.
    internal sealed class InstallerWindow : Window
    {
        private const double Aire = 84; // para la sombra, alrededor de la tarjeta

        private readonly Func<IProgress<InstallProgress>, bool?, Task<InstallResult>> install;
        private readonly string version;
        private readonly bool initialStartup;
        private readonly bool motion;
        private readonly Hoja hoja = new Hoja();
        private readonly Canvas mandos = new Canvas();
        private readonly Dictionary<string, Control> botones = new Dictionary<string, Control>();
        private readonly TextBlock anuncio = new TextBlock { Width = 1, Height = 1, Opacity = 0, IsHitTestVisible = false };
        private readonly Sonidos sonidos = new Sonidos();
        private Caja caja;
        private Window vuelo;           // la hoja que cubre el camino de la gota, o el de la isla si moviste la tarjeta
        private Hoja hojaVuelo;
        private int compartidos;        // cuadros que las dos hojas llevan dibujando a la vez
        private bool volando, subeAparte;
        private double escala = 1;
        private Size pantalla;
        private double techo;
        private bool? startupChoice;
        private InstallResult installed;
        private Relevo relevo;
        private DateTime llegada;
        private bool busy, saliendo, listoParaCerrar, enIsla;
        private TimeSpan? anterior;
        private double espera, medido;
        private int cuadros;
        private bool alterna;
        private Paso mostrado = Paso.Nada;
        private string leido;

        public InstallerWindow(ImageSource logo, string version, bool initialStartup,
            Func<IProgress<InstallProgress>, bool?, Task<InstallResult>> install, bool? animate = null)
        {
            motion = animate ?? SystemParameters.ClientAreaAnimation;
            this.version = version;
            this.initialStartup = initialStartup;
            this.install = install;
            Title = "Instalador de " + Program.ProductName;
            Icon = logo;
            Transparente(this);
            ResizeMode = ResizeMode.CanMinimize;
            var todo = new Grid();
            todo.Children.Add(hoja);
            todo.Children.Add(mandos);
            todo.Children.Add(anuncio);
            Content = todo;
            AutomationProperties.SetLiveSetting(anuncio, AutomationLiveSetting.Polite);
            Boton("arranque", "Iniciar con Windows", new CheckBox { IsChecked = initialStartup });
            Boton("instalar", "Instalar", new Button { IsDefault = true });
            Boton("abrir", "Abrir " + Program.ProductName, new Button { IsDefault = true });
            Boton("otra", "Volver a intentar", new Button { IsDefault = true });
            Boton("luego", "Ahora no", new Button());
            Boton("cerrar", "Cerrar instalador", new Button());
            hoja.MouseLeftButtonDown += (s, e) => Arrastra(e);
            PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape && !busy) { e.Handled = true; Sale(); } };
            // la ventana ya está puesta: se ensaya todo una vez a escondidas y después sale la gota, para que no tropiece
            Loaded += (s, e) => Dispatcher.BeginInvoke(new Action(() => { if (motion) Ensaya(); Nace(); }), DispatcherPriority.Background);
        }

        private static void Transparente(Window ventana)
        {
            ventana.WindowStyle = WindowStyle.None;
            ventana.AllowsTransparency = true;
            ventana.Background = Brushes.Transparent;
            ventana.WindowStartupLocation = WindowStartupLocation.Manual;
            ventana.Left = ventana.Top = 0;
            ventana.Width = ventana.Height = 1;
        }

        // ---------- la pantalla ----------
        protected override void OnSourceInitialized(EventArgs e)
        {
            base.OnSourceInitialized(e);
            // La isla vive en la pantalla principal, así que el instalador también. Todo se mide en sus puntos.
            var fuente = PresentationSource.FromVisual(this);
            if (fuente != null && fuente.CompositionTarget != null) escala = fuente.CompositionTarget.TransformToDevice.M11;
            var monitor = new Monitor { Tamano = Marshal.SizeOf(typeof(Monitor)) };
            double abajo;
            if (GetMonitorInfo(MonitorFromPoint(new Pixel(), 1), ref monitor)) // 1: la principal
            {
                pantalla = new Size(monitor.Todo.Derecha / escala, monitor.Todo.Abajo / escala);
                techo = monitor.Libre.Arriba / escala;
                abajo = monitor.Libre.Abajo / escala;
            }
            else
            {
                pantalla = new Size(SystemParameters.PrimaryScreenWidth, SystemParameters.PrimaryScreenHeight);
                techo = SystemParameters.WorkArea.Top;
                abajo = SystemParameters.WorkArea.Bottom;
            }
            var talla = Math.Min(1, Math.Min((pantalla.Width - 24) / Caja.Ancho, (abajo - techo - 16) / Caja.Alto));
            // en el centro de la pantalla; si la barra de tareas la taparía, un poco más arriba
            var medio = Caja.Alto * talla / 2;
            var cy = Math.Max(techo + medio + 8, Math.Min(pantalla.Height / 2, abajo - medio - 8));
            caja = new Caja(pantalla.Width / 2, cy, techo, talla, Program.ProductName, version, DateTime.Now.ToString("H:mm"), initialStartup, !motion)
            {
                Suena = sonidos.Toca,
                Ligero = RenderCapability.Tier >> 16 == 0
            };
            Cubre(this, new Rect(new Point(pantalla.Width / 2 - Caja.Ancho * talla / 2 - Aire, techo), new Point(pantalla.Width / 2 + Caja.Ancho * talla / 2 + Aire, cy + medio + Aire)));
            hoja.Origen = new Point(Left, Top);
        }

        private void Cubre(Window ventana, Rect zona)
        {
            zona.Intersect(new Rect(pantalla));
            // en píxeles enteros, para que el dibujo quede nítido al 125 % y al 150 %
            double x0 = Math.Floor(zona.Left * escala), y0 = Math.Floor(zona.Top * escala);
            ventana.Left = x0 / escala;
            ventana.Top = y0 / escala;
            ventana.Width = Math.Ceiling(zona.Right * escala - x0) / escala;
            ventana.Height = Math.Ceiling(zona.Bottom * escala - y0) / escala;
        }

        private Point Raton()
        {
            Pixel p;
            return GetCursorPos(out p) ? new Point(p.X / escala, p.Y / escala) : new Point(pantalla.Width / 2, pantalla.Height / 2);
        }

        // Recorre el instalador entero sin pintarlo: carga las letras y deja el código compilado.
        private void Ensaya()
        {
            var ensayo = new Caja(480, 300, 0, 1, Program.ProductName, version, "8:88", false, false);
            var prueba = new Hoja();
            Action<double> pasa = segundos => { for (var i = 0; i < segundos * 60; i++) { ensayo.Avanza(1 / 60.0); if (i % 12 == 0) prueba.Pinta(ensayo.Dibuja); } };
            ensayo.Nace(480, 300);
            pasa(2.2);
            ensayo.Instala();
            ensayo.Meta = .5;
            pasa(1.8);
            ensayo.Meta = 1;
            pasa(4.4);
            ensayo.Abre();
            pasa(3.4);
        }

        private void Nace()
        {
            var desde = Raton();
            // con el ratón en otra pantalla, la gota sale por el borde más cercano de la principal
            desde = new Point(Math.Max(20, Math.Min(pantalla.Width - 20, desde.X)), Math.Max(20, Math.Min(pantalla.Height - 20, desde.Y)));
            var aqui = new Rect(Left, Top, Width, Height);
            aqui.Inflate(-60, -60);
            if (motion && !aqui.Contains(desde))
            {
                var camino = new Rect(desde, new Point(pantalla.Width / 2, caja.CentroY));
                camino.Inflate(90, 170); // sube un poco antes de caer en el centro
                AbreVuelo(camino);
            }
            caja.Nace(desde.X, desde.Y);
            Activate();
            CompositionTarget.Rendering += Cuadro;
            Closed += (s, e) =>
            {
                CompositionTarget.Rendering -= Cuadro;
                if (relevo != null) relevo.Dispose();
                sonidos.Dispose();
            };
            Pinta();
        }

        private void AbreVuelo(Rect zona)
        {
            volando = true;
            compartidos = 0;
            if (vuelo == null)
            {
                hojaVuelo = new Hoja();
                vuelo = new Window { Owner = this, ShowInTaskbar = false, ShowActivated = false, Focusable = false, IsHitTestVisible = false, Title = Title, Content = hojaVuelo };
                Transparente(vuelo);
                vuelo.ResizeMode = ResizeMode.NoResize;
            }
            Cubre(vuelo, zona);
            hojaVuelo.Origen = new Point(vuelo.Left, vuelo.Top);
            vuelo.Show();
        }

        // ---------- cada cuadro ----------
        private void Cuadro(object sender, EventArgs e)
        {
            var hora = ((RenderingEventArgs)e).RenderingTime;
            if (anterior.HasValue && hora == anterior.Value) return; // WPF a veces avisa dos veces
            var dt = anterior.HasValue ? (hora - anterior.Value).TotalSeconds : 1 / 60.0;
            anterior = hora;
            if (WindowState == WindowState.Minimized) { Avanza(dt); return; }
            if (!motion)
            {
                Avanza(dt);
                espera += dt;
                if (espera < .06) return; // nada se mueve solo: basta con estar al día
                espera = 0;
            }
            else
            {
                Mide(dt);
                Avanza(dt);
                alterna = !alterna;
                if (caja.Ligero && alterna && dt < .028) return; // PC justito: la mitad de cuadros, parejos
            }
            Pinta();
        }

        // Si la bienvenida va lenta en este PC, se quitan capas de luz antes de que se note.
        private void Mide(double dt)
        {
            if (caja.Ligero || caja.Estado != Paso.Bienvenida || caja.Ts < .8 || dt > .25) return;
            medido += dt;
            if (++cuadros < 60) return;
            if (medido / cuadros > .027) caja.Ligero = true;
            medido = 0;
            cuadros = 0;
        }

        private void Avanza(double dt)
        {
            dt = Math.Min(dt, .1);
            caja.Puntero = caja.Estado == Paso.Gota ? (Point?)null : Raton();
            caja.Encima = null;
            caja.Foco = null;
            var conTeclas = InputManager.Current.MostRecentInputDevice is KeyboardDevice;
            foreach (var par in botones)
            {
                if (!par.Value.IsVisible) continue;
                if (par.Value.IsMouseOver) caja.Encima = par.Key;
                if (conTeclas && par.Value.IsKeyboardFocused) caja.Foco = par.Key;
            }
            var pasos = Math.Max(1, (int)Math.Ceiling(dt * 60 - .01));
            for (int i = 0; i < pasos; i++) caja.Avanza(dt / pasos);
            Acomoda();
            if (caja.Estado == Paso.Isla) EsperaMichi();
        }

        private void Pinta()
        {
            var aqui = true;
            if (volando)
            {
                // al pasar de una hoja a otra, las dos dibujan lo mismo unos cuadros, para que no se vea el cambio
                if (subeAparte) aqui = ++compartidos <= 8;
                else if (compartidos == 0 && caja.Estado == Paso.Gota && caja.Ts < .48) aqui = false; // la gota va de camino
                else volando = ++compartidos <= 4;
                hojaVuelo.Pinta(volando ? caja.Dibuja : (Action<Lienzo>)(nada => { }));
            }
            if (aqui) hoja.Pinta(caja.Dibuja); else hoja.Pinta(nada => { });
        }

        // Pone cada botón de verdad encima del suyo dibujado.
        private void Acomoda()
        {
            var visibles = new HashSet<string>();
            if (!saliendo)
            {
                foreach (var zona in caja.Zonas())
                {
                    visibles.Add(zona.Id);
                    var boton = botones[zona.Id];
                    var sitio = caja.EnPantalla(zona.Sitio);
                    Coloca(boton, sitio.X - hoja.Origen.X, sitio.Y - hoja.Origen.Y, sitio.Width, sitio.Height);
                    if (boton.Visibility != Visibility.Visible) boton.Visibility = Visibility.Visible;
                }
            }
            foreach (var par in botones) if (!visibles.Contains(par.Key) && par.Value.Visibility == Visibility.Visible) par.Value.Visibility = Visibility.Collapsed;
            if (mostrado != caja.Estado && visibles.Count > 0)
            {
                mostrado = caja.Estado;
                var principal = mostrado == Paso.Bienvenida ? "instalar" : mostrado == Paso.Listo ? "abrir" : "otra";
                if (visibles.Contains(principal)) botones[principal].Focus();
                Anuncia(mostrado == Paso.Bienvenida ? "Aquí dentro hay alguien. Es " + Program.ProductName + ", tu isla dinámica para Windows."
                    : mostrado == Paso.Listo ? Program.ProductName + " ya está en tu PC." : null);
            }
            if (caja.Estado == Paso.Instalando) { mostrado = Paso.Instalando; Anuncia(caja.Fase); }
        }

        private static void Coloca(Control boton, double x, double y, double w, double h)
        {
            if (Math.Abs(Canvas.GetLeft(boton) - x) < .1 && Math.Abs(Canvas.GetTop(boton) - y) < .1 && boton.Width == w) return;
            Canvas.SetLeft(boton, x);
            Canvas.SetTop(boton, y);
            boton.Width = w;
            boton.Height = h;
        }

        // Para los lectores de pantalla.
        private void Anuncia(string texto)
        {
            if (texto == null || texto == leido) return;
            leido = anuncio.Text = texto;
            var par = UIElementAutomationPeer.CreatePeerForElement(anuncio);
            if (par != null) par.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        }

        // ---------- los botones ----------
        private void Boton(string id, string nombre, System.Windows.Controls.Primitives.ButtonBase boton)
        {
            var fondo = new FrameworkElementFactory(typeof(Border));
            fondo.SetValue(Border.BackgroundProperty, new SolidColorBrush(Color.FromArgb(1, 0, 0, 0))); // invisible, pero recibe el ratón
            boton.Template = new ControlTemplate(boton.GetType()) { VisualTree = fondo };
            boton.FocusVisualStyle = null; // el borde de foco lo dibuja Caja
            boton.Cursor = Cursors.Hand;
            boton.Visibility = Visibility.Collapsed;
            AutomationProperties.SetName(boton, nombre);
            boton.Click += (s, e) => Pulsa(id);
            Canvas.SetLeft(boton, 0);
            Canvas.SetTop(boton, 0);
            mandos.Children.Add(boton);
            botones[id] = boton;
        }

        private async void Pulsa(string id)
        {
            if (saliendo) return;
            caja.Aprieta(id);
            if (id == "arranque")
            {
                startupChoice = ((CheckBox)botones[id]).IsChecked == true;
                caja.CambiaArranque(startupChoice.Value);
            }
            else if (id == "instalar" || id == "otra") await BeginInstall();
            else if (id == "abrir") Abre();
            else Sale();
        }

        private void Arrastra(MouseButtonEventArgs e)
        {
            var donde = e.GetPosition(hoja);
            var enTarjeta = caja.Tarjeta.Contains(new Point(donde.X + hoja.Origen.X, donde.Y + hoja.Origen.Y));
            if (saliendo || !enTarjeta || caja.Estado == Paso.Gota || caja.Estado == Paso.Abriendo || caja.Estado == Paso.Isla || e.ButtonState != MouseButtonState.Pressed) return;
            double x = Left, y = Top;
            DragMove();
            if (Left == x && Top == y) return;
            caja.Corre(Left - x, Top - y);
            hoja.Origen = new Point(Left, Top);
        }

        // ---------- instalar ----------
        private async Task BeginInstall()
        {
            if (busy) return;
            busy = true;
            caja.Instala();
            Exception failure = null;
            try { installed = await install(new ImmediateProgress(progress => caja.Meta = Math.Max(caja.Meta, Math.Min(progress.Value, .99))), startupChoice); }
            catch (Exception error) { failure = error; }
            busy = false;
            if (failure != null)
            {
                mostrado = Paso.Nada;
                caja.Falla(failure.Message);
                Anuncia("No se pudo terminar la instalación. Tus archivos no se tocaron. " + failure.Message);
                return;
            }
            caja.NotaArranque = installed.StartupEnabled.HasValue ? null
                : "Windows no pudo confirmar el inicio automático. Puedes cambiarlo desde el icono de " + Program.ProductName + " junto al reloj.";
            if (installed.StartupEnabled.HasValue) caja.Arranque = installed.StartupEnabled.Value;
            caja.Meta = 1;
        }

        // ---------- abrir Michi ----------
        private void Abre()
        {
            if (caja.Estado != Paso.Listo) return;
            relevo = motion ? new Relevo() : null;
            try
            {
                AllowSetForegroundWindow(-1); // Michi abre su bienvenida y necesita el teclado
                using (Process.Start(new ProcessStartInfo(installed.Executable)
                {
                    UseShellExecute = true, WorkingDirectory = System.IO.Path.GetDirectoryName(installed.Executable), Arguments = relevo == null ? "" : relevo.Argumento
                })) { }
            }
            catch (Exception failure)
            {
                MessageBox.Show(this, failure.Message, "No se pudo abrir " + Program.ProductName, MessageBoxButton.OK, MessageBoxImage.Warning);
                Sale();
                return;
            }
            if (!motion) { Sale(); return; }
            // si moviste la tarjeta, la isla necesita otra hoja para llegar a su sitio
            var aqui = new Rect(Left, Top, Width, Height);
            var destino = new Rect(pantalla.Width / 2 - 260, techo, 520, 120);
            if (!aqui.Contains(destino))
            {
                aqui.Union(destino);
                subeAparte = true;
                AbreVuelo(aqui);
            }
            Topmost = true; // la isla queda por encima de todo, como en la app
            caja.Abre();
        }

        private void EsperaMichi()
        {
            if (!enIsla) { enIsla = true; llegada = DateTime.UtcNow; }
            if (saliendo) return;
            var lista = relevo.Lista;
            if (!lista && DateTime.UtcNow - llegada < TimeSpan.FromSeconds(25)) return;
            relevo.Ya();
            Sale(lista ? 260 : 0, lista ? 220 : 180);
        }

        // ---------- irse ----------
        private void Sale(double pausa = 0, double dura = 160)
        {
            if (saliendo || busy) return;
            saliendo = true;
            Acomoda();
            if (!motion) { listoParaCerrar = true; Close(); return; }
            var apaga = new DoubleAnimation(1, 0, TimeSpan.FromMilliseconds(dura)) { BeginTime = TimeSpan.FromMilliseconds(pausa) };
            apaga.Completed += (s, e) => { listoParaCerrar = true; Close(); };
            if (vuelo != null) vuelo.BeginAnimation(OpacityProperty, apaga);
            BeginAnimation(OpacityProperty, apaga);
        }

        protected override void OnClosing(CancelEventArgs e)
        {
            e.Cancel = busy;
            if (!busy && !listoParaCerrar && caja != null && caja.Estado != Paso.Nada && !saliendo && motion) { e.Cancel = true; Sale(); }
            base.OnClosing(e);
        }

        // La hoja donde se dibuja: su esquina está en Origen, medida en la pantalla.
        private sealed class Hoja : FrameworkElement
        {
            private readonly DrawingVisual dibujo = new DrawingVisual();
            public Point Origen;
            public Hoja() { AddVisualChild(dibujo); }
            protected override int VisualChildrenCount { get { return 1; } }
            protected override Visual GetVisualChild(int index) { return dibujo; }
            public void Pinta(Action<Lienzo> pinta)
            {
                using (var dc = dibujo.RenderOpen())
                {
                    var lienzo = new Lienzo(dc);
                    lienzo.Mueve(-Origen.X, -Origen.Y);
                    pinta(lienzo);
                }
            }
        }

        private sealed class ImmediateProgress : IProgress<InstallProgress>
        {
            private readonly Action<InstallProgress> update;
            private readonly Dispatcher dispatcher = Dispatcher.CurrentDispatcher;
            public ImmediateProgress(Action<InstallProgress> update) { this.update = update; }
            public void Report(InstallProgress value) { dispatcher.BeginInvoke(new Action(() => update(value))); }
        }

        [StructLayout(LayoutKind.Sequential)] private struct Pixel { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] private struct Lados { public int Izquierda, Arriba, Derecha, Abajo; }
        [StructLayout(LayoutKind.Sequential)] private struct Monitor { public int Tamano; public Lados Todo, Libre; public int Marcas; }
        [DllImport("user32.dll")] private static extern bool GetCursorPos(out Pixel punto);
        [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(Pixel punto, int modo);
        [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr cual, ref Monitor datos);
        [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int proceso);
    }
}
