using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Shell;

namespace MichiSetup
{
    internal sealed class InstallerWindow : Window
    {
        private const double StepHeight = 38;
        private const double MeterWidth = 432;
        // La barra de progreso es una isla de Michi: una píldora negra con una
        // pista fina de colores y Michi caminando sobre la punta.
        private const double IslandWidth = 432;
        private const double IslandHeight = 64;
        private const double TrackLeft = 26;
        private const double TrackWidth = 300;
        private const double TrackHeight = 6;
        private const double KittenWidth = 38;
        private const double KittenHeight = 35;
        private const double ArtCenter = 88;
        private const double RingRadius = 70;
        private const double RingThickness = 2.5;
        private const double RingLength = 2 * Math.PI * RingRadius / RingThickness;
        private static readonly Brush Paper = ColorBrush("#0A0A0B");
        private static readonly Brush Panel = ColorBrush("#141518");
        private static readonly Brush Edge = ColorBrush("#2A2B30");
        private static readonly Brush Ink = ColorBrush("#F5F6F8");
        private static readonly Brush Dim = ColorBrush("#A3A6AF");
        private static readonly Brush Mint = ColorBrush("#F5F6F8");
        private static readonly Brush Dark = ColorBrush("#0B0C0E");

        private readonly ImageSource logo;
        private readonly Grid viewport = new Grid { ClipToBounds = true };
        private readonly Border[] stepBadges = new Border[3];
        private readonly TextBlock[] stepLabels = new TextBlock[3];
        private readonly TranslateTransform stepPosition = new TranslateTransform();
        private readonly RotateTransform orbitRotation = new RotateTransform(-33, ArtCenter, ArtCenter);
        private readonly Func<IProgress<InstallProgress>, bool?, Task<InstallResult>> install;
        private readonly bool initialStartup;
        private readonly bool motion;
        private readonly Button dismiss;
        private FrameworkElement scene;
        private System.Windows.Shapes.Path progressRing;
        private RectangleGeometry progressClip;
        private TranslateTransform sweep;
        private TextBlock progressStatus;
        private TextBlock progressValue;
        private Image kitten;
        private TranslateTransform kittenShift;
        private TranslateTransform kittenHop;
        private readonly ImageSource[] walkFrames;
        private readonly ImageSource sitFrame;
        private bool? startupChoice;
        private InstallResult installed;
        private bool busy;
        private bool workingMotion;
        private int activeStep = -1;
        private double reportedProgress;
        private InstallPhase? shownPhase;
        private DateTime shownSince;
        private readonly System.Collections.Generic.Queue<InstallProgress> pending = new System.Collections.Generic.Queue<InstallProgress>();
        private Task progressPump = Task.FromResult(0);

        public InstallerWindow(ImageSource logo, string version, bool initialStartup,
            Func<IProgress<InstallProgress>, bool?, Task<InstallResult>> install, bool? animate = null)
        {
            motion = animate ?? SystemParameters.ClientAreaAnimation;
            this.logo = logo;
            walkFrames = new[] { LoadFrame("MichiSetup.Walk1"), LoadFrame("MichiSetup.Walk2"), LoadFrame("MichiSetup.Walk3"), LoadFrame("MichiSetup.Walk4") };
            sitFrame = LoadFrame("MichiSetup.Sit");
            this.initialStartup = initialStartup;
            this.install = install;
            Title = "Instalador de " + Program.ProductName;
            Icon = logo;
            Width = Math.Min(844, SystemParameters.WorkArea.Width - 16);
            Height = Math.Min(530, SystemParameters.WorkArea.Height - 16);
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            Background = Paper;
            FontFamily = new FontFamily("Segoe UI Variable Text, Segoe UI");
            UseLayoutRounding = true;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);
            WindowChrome.SetWindowChrome(this, new WindowChrome
            {
                CaptionHeight = 0, CornerRadius = new CornerRadius(16),
                GlassFrameThickness = new Thickness(0), ResizeBorderThickness = new Thickness(0)
            });

            var frame = new Grid { Width = 844, Height = 530, Background = Paper };
            frame.RowDefinitions.Add(new RowDefinition { Height = new GridLength(64) });
            frame.RowDefinitions.Add(new RowDefinition());
            var main = new Grid { Margin = new Thickness(16, 0, 16, 16) };
            main.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(270) });
            main.ColumnDefinitions.Add(new ColumnDefinition());
            main.Children.Add(CreateRail(version));
            Grid.SetColumn(viewport, 1);
            main.Children.Add(viewport);
            Grid.SetRow(main, 1);
            frame.Children.Add(main);

            var header = new DockPanel { Margin = new Thickness(23, 0, 17, 0), Background = Brushes.Transparent };
            header.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            dismiss = ActionButton("×", false, 38, 34);
            dismiss.Margin = new Thickness(0);
            dismiss.VerticalAlignment = VerticalAlignment.Center;
            AutomationProperties.SetName(dismiss, "Cerrar instalador");
            dismiss.Click += (s, e) => Close();
            DockPanel.SetDock(dismiss, Dock.Right);
            header.Children.Add(dismiss);

            var brand = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            brand.Children.Add(Logo(28));
            brand.Children.Add(Label(Program.ProductName, 19, Ink, FontWeights.SemiBold, new Thickness(11, 0, 0, 0)));
            header.Children.Add(brand);
            frame.Children.Add(header);
            Content = new Viewbox { Stretch = Stretch.Uniform, Child = frame };
            Loaded += (s, e) => { ShowWelcome(); EnterVisual(heroMark, .78, 0, 440); };
            Activated += (s, e) => UpdateWorkingMotion();
            Deactivated += (s, e) => UpdateWorkingMotion();
            IsVisibleChanged += (s, e) => UpdateWorkingMotion();
            PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape && !busy) { e.Handled = true; Close(); } };
        }

        private FrameworkElement heroMark;

        protected override void OnClosing(CancelEventArgs e)
        {
            e.Cancel = busy;
            base.OnClosing(e);
        }

        private Border CreateRail(string version)
        {
            var rail = new Grid();
            var light = new RadialGradientBrush
            {
                Center = new Point(.48, .30), GradientOrigin = new Point(.48, .30), RadiusX = .82, RadiusY = .60
            };
            light.GradientStops.Add(new GradientStop(ColorFrom("#1D1E22"), 0));
            light.GradientStops.Add(new GradientStop(ColorFrom("#141518"), .75));
            light.GradientStops.Add(new GradientStop(ColorFrom("#0E0F11"), 1));
            var stack = new StackPanel { Margin = new Thickness(25, 23, 25, 22) };
            stack.Children.Add(Label("MICHI PARA WINDOWS", 11, Dim, FontWeights.SemiBold));
            stack.Children.Add(CreateArtwork());

            var labels = new[] { "Bienvenida", "Instalación", "Finalización" };
            var steps = new Grid { Height = StepHeight * labels.Length };
            steps.Children.Add(new Border
            {
                Height = 34, VerticalAlignment = VerticalAlignment.Top, CornerRadius = new CornerRadius(10),
                Background = ColorBrush("#1E1F23"), BorderBrush = ColorBrush("#33353A"), BorderThickness = new Thickness(1),
                RenderTransform = stepPosition, IsHitTestVisible = false
            });
            var rows = new StackPanel();
            for (int index = 0; index < labels.Length; index++)
            {
                var row = new StackPanel { Orientation = Orientation.Horizontal, Height = StepHeight, Margin = new Thickness(7, 0, 0, 0) };
                stepBadges[index] = new Border
                {
                    Width = 25, Height = 25, Margin = new Thickness(0, 0, 0, 4), VerticalAlignment = VerticalAlignment.Center,
                    CornerRadius = new CornerRadius(8), Background = Panel,
                    BorderBrush = Edge, BorderThickness = new Thickness(1),
                    Child = Label((index + 1).ToString(), 12, Dim, FontWeights.SemiBold)
                };
                ((TextBlock)stepBadges[index].Child).HorizontalAlignment = HorizontalAlignment.Center;
                stepLabels[index] = Label(labels[index], 14, Dim, FontWeights.Medium, new Thickness(10, 0, 0, 4));
                row.Children.Add(stepBadges[index]);
                row.Children.Add(stepLabels[index]);
                rows.Children.Add(row);
            }
            steps.Children.Add(rows);
            stack.Children.Add(steps);
            rail.Children.Add(stack);
            var buildLabel = Label("Versión " + version, 12, Dim, FontWeights.Normal, new Thickness(25, 0, 0, 22));
            buildLabel.VerticalAlignment = VerticalAlignment.Bottom;
            rail.Children.Add(buildLabel);
            return new Border
            {
                CornerRadius = new CornerRadius(20), BorderBrush = Edge, BorderThickness = new Thickness(1), Child = rail,
                Margin = new Thickness(0, 0, 1, 0), Background = light
            };
        }

        private Grid CreateArtwork()
        {
            var art = new Grid { Height = 193, IsHitTestVisible = false };
            var track = new Canvas
            {
                Width = ArtCenter * 2, Height = ArtCenter * 2,
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
            };
            var halo = new RadialGradientBrush(ColorFrom("#1FFFFFFF"), Colors.Transparent);
            var glow = new Ellipse { Width = 168, Height = 168, Fill = halo };
            Canvas.SetLeft(glow, 4);
            Canvas.SetTop(glow, 4);
            track.Children.Add(glow);
            var outline = new Ellipse
            {
                Width = 160, Height = 160, Stroke = ColorBrush("#303237"), StrokeThickness = 1,
                StrokeDashArray = new DoubleCollection { 1.2, 4.8 }
            };
            Canvas.SetLeft(outline, ArtCenter - 80);
            Canvas.SetTop(outline, ArtCenter - 80);
            track.Children.Add(outline);

            var top = new Point(ArtCenter, ArtCenter - RingRadius);
            var bottom = new Point(ArtCenter, ArtCenter + RingRadius);
            var radius = new Size(RingRadius, RingRadius);
            var figure = new PathFigure { StartPoint = top, IsFilled = false };
            figure.Segments.Add(new ArcSegment(bottom, radius, 0, false, SweepDirection.Clockwise, true));
            figure.Segments.Add(new ArcSegment(top, radius, 0, false, SweepDirection.Clockwise, true));
            var circle = new PathGeometry(new[] { figure });
            circle.Freeze();
            track.Children.Add(new System.Windows.Shapes.Path { Data = circle, Stroke = ColorBrush("#2C2E33"), StrokeThickness = 1 });
            progressRing = new System.Windows.Shapes.Path
            {
                Data = circle, Stroke = new LinearGradientBrush(ColorFrom("#FFFFFF"), ColorFrom("#9A9DA6"), 45),
                StrokeThickness = RingThickness, StrokeDashArray = new DoubleCollection { RingLength, RingLength },
                StrokeDashCap = PenLineCap.Flat, StrokeDashOffset = RingLength
            };
            track.Children.Add(progressRing);

            var orbit = new Canvas { Width = ArtCenter * 2, Height = ArtCenter * 2, RenderTransform = orbitRotation };
            var signal = new Ellipse { Width = 8, Height = 8, Fill = ColorBrush("#FFFFFF"), Stroke = ColorBrush("#6E717A"), StrokeThickness = 1 };
            Canvas.SetLeft(signal, ArtCenter - 4);
            Canvas.SetTop(signal, ArtCenter - RingRadius - 4);
            orbit.Children.Add(signal);
            var echo = new Ellipse { Width = 4, Height = 4, Fill = ColorBrush("#8E919A") };
            Canvas.SetLeft(echo, ArtCenter - 2);
            Canvas.SetTop(echo, ArtCenter + RingRadius - 2);
            orbit.Children.Add(echo);
            track.Children.Add(orbit);
            art.Children.Add(track);
            heroMark = Logo(100);
            art.Children.Add(heroMark);
            return art;
        }

        private void SetStep(int selected)
        {
            var initialPosition = stepPosition.Y;
            stepPosition.BeginAnimation(TranslateTransform.YProperty, null);
            stepPosition.Y = selected * StepHeight;
            if (motion && activeStep >= 0 && activeStep != selected)
            {
                stepPosition.BeginAnimation(TranslateTransform.YProperty, Spring(initialPosition, stepPosition.Y, 360));
                EnterVisual(stepBadges[selected], .81, 2, 355);
            }
            activeStep = selected;
            for (int index = 0; index < stepBadges.Length; index++)
            {
                var badge = stepBadges[index];
                var label = (TextBlock)badge.Child;
                label.Text = index < selected ? "✓" : (index + 1).ToString();
                badge.Background = index == selected ? Mint : Panel;
                badge.BorderBrush = index <= selected ? Mint : Edge;
                label.Foreground = index == selected ? Dark : (index < selected ? Mint : Dim);
                stepLabels[index].Foreground = index == selected ? Ink : Dim;
            }
        }

        private void ShowWelcome()
        {
            var stack = ContentStack();
            stack.Children.Add(Label("Tu isla en Windows 11", 14, Dim, FontWeights.SemiBold));
            stack.Children.Add(Heading("Bienvenido a " + Program.ProductName));
#if PREMIUM
            stack.Children.Add(Paragraph("Abre acciones y notas con la paleta. Convierte conversaciones en borradores con Qwen3 local."));
#else
            stack.Children.Add(Paragraph("Controla tu música, organiza sesiones de Focus y consulta tus agentes de IA desde la parte superior del escritorio."));
#endif
            stack.Children.Add(CreateStartupOption());
            var start = ActionButton("Instalar " + Program.ProductName + "   →", true);
            start.IsDefault = true;
            start.Click += async (s, e) => await BeginInstall();
            stack.Children.Add(start);
            stack.Children.Add(FinePrint("Se instalará para tu usuario de Windows."));
            SetStep(0);
            ShowScene(stack, start);
        }

        private CheckBox CreateStartupOption()
        {
            return CreateToggleCard("Iniciar con Windows", "Abre " + Program.ProductName + " al iniciar sesión.",
                "M 8 1 L 8 7 M 4 4 C 0 6 0 11 3 14 C 5.5 17 10.5 17 13 14 C 16 11 16 6 12 4",
                startupChoice ?? initialStartup, enabled => startupChoice = enabled);
        }

        // Tarjeta con interruptor (icono, título, descripción): la misma pieza en la bienvenida y al terminar.
        private CheckBox CreateToggleCard(string label, string description, string iconData, bool initial, Action<bool> changed)
        {
            var surface = new SolidColorBrush();
            var outline = new SolidColorBrush();
            var iconSurface = new SolidColorBrush();
            var trackSurface = new SolidColorBrush();
            var knobSurface = new SolidColorBrush();
            var knobPosition = new TranslateTransform();

            var content = new Grid();
            content.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            content.ColumnDefinitions.Add(new ColumnDefinition());
            content.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var icon = new Border
            {
                Width = 38, Height = 38, CornerRadius = new CornerRadius(12), Background = iconSurface,
                VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0),
                Child = new System.Windows.Shapes.Path
                {
                    Data = Geometry.Parse(iconData),
                    Stroke = Mint, StrokeThickness = 1.65, StrokeStartLineCap = PenLineCap.Round,
                    StrokeEndLineCap = PenLineCap.Round, HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
            };
            content.Children.Add(icon);
            var copy = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            copy.Children.Add(Label(label, 15, Ink, FontWeights.SemiBold));
            copy.Children.Add(Label(description, 12.5, Dim, FontWeights.Normal, new Thickness(0, 2, 0, 0)));
            Grid.SetColumn(copy, 1);
            content.Children.Add(copy);

            var toggle = new Grid { Width = 46, Height = 24, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(9, 0, 0, 0) };
            toggle.Children.Add(new Border { CornerRadius = new CornerRadius(12), Background = trackSurface, BorderBrush = Edge, BorderThickness = new Thickness(1) });
            toggle.Children.Add(new Ellipse
            {
                Width = 16, Height = 16, Fill = knobSurface, HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(4, 0, 0, 0), RenderTransform = knobPosition
            });
            Grid.SetColumn(toggle, 2);
            content.Children.Add(toggle);

            var frame = new FrameworkElementFactory(typeof(Border));
            frame.SetValue(Border.CornerRadiusProperty, new CornerRadius(14));
            frame.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            frame.SetBinding(Border.BackgroundProperty, FromControl("Background"));
            frame.SetBinding(Border.BorderBrushProperty, FromControl("BorderBrush"));
            frame.SetBinding(Border.PaddingProperty, FromControl("Padding"));
            frame.AppendChild(new FrameworkElementFactory(typeof(ContentPresenter)));
            var template = new ControlTemplate(typeof(CheckBox)) { VisualTree = frame };
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Control.BorderBrushProperty, ColorBrush("#55575E")));
            template.Triggers.Add(hover);
            var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focus.Setters.Add(new Setter(Control.BorderBrushProperty, Mint));
            template.Triggers.Add(focus);

            var option = new CheckBox
            {
                Template = template, Content = content, Width = MeterWidth, Height = 68,
                HorizontalAlignment = HorizontalAlignment.Left, Padding = new Thickness(12, 0, 13, 0),
                Margin = new Thickness(0, 0, 0, 19), Background = surface, BorderBrush = outline,
                Cursor = Cursors.Hand, IsChecked = initial
            };
            AutomationProperties.SetName(option, label);
            AutomationProperties.SetHelpText(option, description);

            Action<bool, bool> paint = (enabled, animate) =>
            {
                Tone(surface, enabled ? "#1A1B1F" : "#141518", animate);
                Tone(outline, enabled ? "#45474D" : "#2A2B30", animate);
                Tone(iconSurface, enabled ? "#2A2B30" : "#1E1F23", animate);
                Tone(trackSurface, enabled ? "#30D158" : "#3A3B40", animate);
                Tone(knobSurface, enabled ? "#FFFFFF" : "#E8E9EC", animate);
                var knobFrom = knobPosition.X;
                var target = enabled ? 22 : 0;
                knobPosition.BeginAnimation(TranslateTransform.XProperty, null);
                knobPosition.X = target;
                if (animate) knobPosition.BeginAnimation(TranslateTransform.XProperty, Spring(knobFrom, target, 285));
            };
            paint(option.IsChecked == true, false);
            RoutedEventHandler update = (s, e) =>
            {
                var enabled = option.IsChecked == true;
                changed(enabled);
                paint(enabled, motion);
            };
            option.Checked += update;
            option.Unchecked += update;
            return option;
        }

        private static void Tone(SolidColorBrush brush, string hex, bool animate)
        {
            var initial = brush.Color;
            var target = ColorFrom(hex);
            brush.BeginAnimation(SolidColorBrush.ColorProperty, null);
            brush.Color = target;
            if (animate) brush.BeginAnimation(SolidColorBrush.ColorProperty, new ColorAnimation(initial, target, DurationMs(200))
                { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
        }

        private async Task BeginInstall()
        {
            if (busy) return;
            busy = true;
            dismiss.IsEnabled = false;
            shownPhase = null;
            reportedProgress = 0;
            pending.Clear();
            ShowInstallation();
            Exception failure = null;
            try
            {
                installed = await install(new ImmediateProgress(EnqueueProgress), startupChoice);
            }
            catch (Exception error)
            {
                failure = error;
                pending.Clear();
            }
            await progressPump;
            if (failure == null && shownPhase == InstallPhase.Finish && motion)
            {
                var hold = TimeSpan.FromMilliseconds(275) - (DateTime.UtcNow - shownSince);
                if (hold > TimeSpan.Zero) await Task.Delay(hold);
            }
            busy = false;
            UpdateWorkingMotion();
            dismiss.IsEnabled = true;
            if (failure == null) ShowFinish();
            else ShowFailure(failure);
        }

        private void ShowInstallation()
        {
            var stack = ContentStack();
            stack.Children.Add(Label("Instalación en curso", 14, Dim, FontWeights.SemiBold));
            var title = Heading("Instalando " + Program.ProductName);
            title.Focusable = true;
            stack.Children.Add(title);
            progressStatus = Label("Preparando archivos…", 16, Dim, FontWeights.Normal, new Thickness(0, 0, 0, 14));
            AutomationProperties.SetLiveSetting(progressStatus, AutomationLiveSetting.Polite);
            stack.Children.Add(progressStatus);
            stack.Children.Add(CreateProgressIsland());
            stack.Children.Add(FinePrint("Mantén esta ventana abierta hasta que termine."));
            SetStep(1);
            ShowScene(stack, title);
            SetRingProgress(reportedProgress);
            UpdateWorkingMotion();
        }

        // La isla de progreso: pista de colores, Michi en la punta y el porcentaje a la derecha.
        private Border CreateProgressIsland()
        {
            var inside = new Grid { ClipToBounds = true };
            var trackTop = IslandHeight / 2 + 6;
            var track = new Grid
            {
                Width = TrackWidth, Height = TrackHeight, HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(TrackLeft, trackTop, 0, 0)
            };
            track.Children.Add(new Border { CornerRadius = new CornerRadius(TrackHeight / 2), Background = ColorBrush("#26272C") });
            progressClip = new RectangleGeometry(MeterBounds(reportedProgress), TrackHeight / 2, TrackHeight / 2);
            var glow = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 0) };
            glow.GradientStops.Add(new GradientStop(ColorFrom("#FF9A3C"), 0));
            glow.GradientStops.Add(new GradientStop(ColorFrom("#FF5E8A"), .25));
            glow.GradientStops.Add(new GradientStop(ColorFrom("#B36BFF"), .5));
            glow.GradientStops.Add(new GradientStop(ColorFrom("#5B8CFF"), .75));
            glow.GradientStops.Add(new GradientStop(ColorFrom("#36D1E6"), 1));
            glow.Freeze();
            var fill = new Grid { Clip = progressClip, Background = glow };
            sweep = new TranslateTransform(-80, 0);
            fill.Children.Add(new Border
            {
                Width = 78, HorizontalAlignment = HorizontalAlignment.Left, RenderTransform = sweep,
                Background = new LinearGradientBrush(new GradientStopCollection
                {
                    new GradientStop(Colors.Transparent, 0), new GradientStop(ColorFrom("#AAFFFFFF"), .50), new GradientStop(Colors.Transparent, 1)
                }, new Point(0, 0), new Point(1, 0))
            });
            track.Children.Add(fill);
            inside.Children.Add(track);

            kittenShift = new TranslateTransform(TrackWidth * reportedProgress, 0);
            kittenHop = new TranslateTransform();
            kitten = new Image
            {
                Source = walkFrames[0], Width = KittenWidth, Height = KittenHeight, Stretch = Stretch.Uniform,
                HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top,
                Margin = new Thickness(TrackLeft - KittenWidth / 2, trackTop - KittenHeight + 3, 0, 0),
                RenderTransform = new TransformGroup { Children = new TransformCollection { kittenShift, kittenHop } },
                IsHitTestVisible = false
            };
            RenderOptions.SetBitmapScalingMode(kitten, BitmapScalingMode.NearestNeighbor);
            AutomationProperties.SetName(kitten, "Michi");
            inside.Children.Add(kitten);

            progressValue = Label("0 %", 17, Ink, FontWeights.SemiBold, new Thickness(0, 0, 22, 0));
            progressValue.HorizontalAlignment = HorizontalAlignment.Right;
            Typography.SetNumeralAlignment(progressValue, FontNumeralAlignment.Tabular);
            inside.Children.Add(progressValue);

            return new Border
            {
                Width = IslandWidth, Height = IslandHeight, HorizontalAlignment = HorizontalAlignment.Left,
                CornerRadius = new CornerRadius(IslandHeight / 2), Background = Brushes.Black,
                BorderBrush = ColorBrush("#1FFFFFFF"), BorderThickness = new Thickness(1), Child = inside,
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 24, ShadowDepth = 8, Direction = 270, Opacity = .45, Color = Colors.Black }
            };
        }

        private void UpdateWorkingMotion()
        {
            var play = motion && busy && IsActive && IsVisible;
            if (sweep == null || workingMotion == play) return;
            workingMotion = play;
            if (play)
            {
                orbitRotation.BeginAnimation(RotateTransform.AngleProperty, Loop(-33, 327, 2350));
                sweep.BeginAnimation(TranslateTransform.XProperty, Loop(-80, TrackWidth + 1, 1360));
                if (kitten != null && reportedProgress < 1) kitten.BeginAnimation(Image.SourceProperty, Walk());
            }
            else
            {
                orbitRotation.BeginAnimation(RotateTransform.AngleProperty, null);
                sweep.BeginAnimation(TranslateTransform.XProperty, null);
                if (kitten != null) kitten.BeginAnimation(Image.SourceProperty, null);
            }
        }

        private void EnqueueProgress(InstallProgress progress)
        {
            if (progress.Phase == shownPhase && pending.Count == 0)
            {
                SetProgress(progress);
                return;
            }
            pending.Enqueue(progress);
            if (progressPump.IsCompleted) progressPump = PresentProgress();
        }

        private async Task PresentProgress()
        {
            while (pending.Count > 0)
            {
                if (shownPhase.HasValue && pending.Peek().Phase != shownPhase && motion)
                {
                    var hold = TimeSpan.FromMilliseconds(180) - (DateTime.UtcNow - shownSince);
                    if (hold > TimeSpan.Zero) await Task.Delay(hold);
                }
                if (pending.Count > 0) SetProgress(pending.Dequeue());
            }
        }

        private void SetProgress(InstallProgress progress)
        {
            if (shownPhase != progress.Phase)
            {
                shownPhase = progress.Phase;
                shownSince = DateTime.UtcNow;
                progressStatus.Text = progress.Label;
                EnterVisual(progressStatus, .99, 3, 235);
                var peer = UIElementAutomationPeerFrom(progressStatus);
                if (peer != null) peer.RaiseAutomationEvent(System.Windows.Automation.Peers.AutomationEvents.LiveRegionChanged);
            }
            var target = Math.Min(1, Math.Max(progress.Value, reportedProgress));
            if (target == reportedProgress) return;
            reportedProgress = target;
            progressValue.Text = Math.Round(target * 100).ToString("0") + " %";

            var initial = progressClip.Rect;
            var bounds = MeterBounds(target);
            progressClip.BeginAnimation(RectangleGeometry.RectProperty, null);
            progressClip.Rect = bounds;
            if (motion) progressClip.BeginAnimation(RectangleGeometry.RectProperty,
                new RectAnimation(initial, bounds, DurationMs(320)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
            MoveKitten(target);
            SetRingProgress(target);
        }

        private static Rect MeterBounds(double progress) { return new Rect(0, 0, TrackWidth * progress, TrackHeight); }

        // Michi sigue la punta de la pista; al llegar al 100 % se sienta y da un saltito.
        private void MoveKitten(double progress)
        {
            if (kittenShift == null) return;
            var from = kittenShift.X;
            var to = TrackWidth * progress;
            kittenShift.BeginAnimation(TranslateTransform.XProperty, null);
            kittenShift.X = to;
            if (motion) kittenShift.BeginAnimation(TranslateTransform.XProperty,
                new DoubleAnimation(from, to, DurationMs(320)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
            if (progress < 1) return;
            kitten.BeginAnimation(Image.SourceProperty, null);
            if (sitFrame != null) kitten.Source = sitFrame;
            if (!motion) return;
            var hop = new DoubleAnimationUsingKeyFrames { FillBehavior = FillBehavior.Stop };
            hop.KeyFrames.Add(new DiscreteDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.Zero)));
            hop.KeyFrames.Add(new EasingDoubleKeyFrame(-9, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(170)), EaseOut()));
            hop.KeyFrames.Add(new EasingDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(380)), new BounceEase { Bounces = 1, Bounciness = 3, EasingMode = EasingMode.EaseOut }));
            kittenHop.BeginAnimation(TranslateTransform.YProperty, hop);
        }

        // Los cuatro pasos de Michi caminando, en bucle mientras instala.
        private ObjectAnimationUsingKeyFrames Walk()
        {
            var steps = new ObjectAnimationUsingKeyFrames { Duration = DurationMs(480), RepeatBehavior = RepeatBehavior.Forever };
            for (int index = 0; index < walkFrames.Length; index++)
            {
                if (walkFrames[index] == null) return null;
                steps.KeyFrames.Add(new DiscreteObjectKeyFrame(walkFrames[index], KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(index * 120))));
            }
            return steps;
        }

        private static ImageSource LoadFrame(string resource)
        {
            using (var stream = typeof(InstallerWindow).Assembly.GetManifestResourceStream(resource))
            {
                if (stream == null) return null;
                var image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                return image;
            }
        }

        private void SetRingProgress(double value)
        {
            var initial = progressRing.StrokeDashOffset;
            var offset = RingLength * (1 - value);
            progressRing.BeginAnimation(Shape.StrokeDashOffsetProperty, null);
            progressRing.StrokeDashOffset = offset;
            if (motion && initial != offset) progressRing.BeginAnimation(Shape.StrokeDashOffsetProperty,
                new DoubleAnimation(initial, offset, DurationMs(350)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
        }

        private void ShowFinish()
        {
            SetRingProgress(1);
            var stack = ContentStack();
            var mark = new Grid { Width = 56, Height = 56, HorizontalAlignment = HorizontalAlignment.Left, IsHitTestVisible = false };
            var pulseScale = new ScaleTransform(1, 1);
            var pulse = new Border
            {
                CornerRadius = new CornerRadius(17), BorderThickness = new Thickness(1), BorderBrush = Mint,
                Opacity = 0, RenderTransform = pulseScale, RenderTransformOrigin = new Point(.5, .5)
            };
            mark.Children.Add(pulse);
            var trace = new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse("M 0 7 L 6 13 L 20 0"), Stroke = Mint, StrokeThickness = 3,
                StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
            };
            var check = new Border
            {
                CornerRadius = new CornerRadius(17),
                Background = ColorBrush("#1A1B1F"), BorderBrush = ColorBrush("#3A3C42"), BorderThickness = new Thickness(1),
                Child = trace
            };
            mark.Children.Add(check);
            stack.Children.Add(mark);
            stack.Children.Add(Heading(Program.ProductName + " está listo"));
            stack.Children.Add(Paragraph("Gracias por instalar " + Program.ProductName + ". También puedes abrirlo desde el menú Inicio de Windows."));
            var startupNote = installed.StartupEnabled == null
                ? "Windows no pudo confirmar el inicio automático. Puedes cambiarlo desde el icono de " + Program.ProductName + " junto al reloj."
                : installed.StartupEnabled.Value ? "Inicio con Windows activado." : "Inicio con Windows desactivado.";
            stack.Children.Add(Label(startupNote, 13, installed.StartupEnabled == null ? ColorBrush("#FFC2AA") : Dim,
                FontWeights.Medium, new Thickness(0, 0, 0, 16)));
            // Antes era una casilla estándar de Windows que no casaba con el tema oscuro: ahora es la misma tarjeta que "Iniciar con Windows".
            var launch = CreateToggleCard("Abrir " + Program.ProductName, "Se abre al pulsar Finalizar.",
                "M 4 2 L 14 8.5 L 4 15 Z", true, enabled => { });
            stack.Children.Add(launch);
            var done = ActionButton("Finalizar", true);
            done.IsDefault = true;
            done.Click += (s, e) =>
            {
                if (launch.IsChecked == true)
                {
                    try { Process.Start(new ProcessStartInfo(installed.Executable) { UseShellExecute = true, WorkingDirectory = System.IO.Path.GetDirectoryName(installed.Executable) }); }
                    catch (Exception error) { MessageBox.Show(this, error.Message, "No se pudo abrir " + Program.ProductName, MessageBoxButton.OK, MessageBoxImage.Warning); }
                }
                Close();
            };
            stack.Children.Add(done);
            SetStep(2);
            ShowScene(stack, done);
            if (motion)
            {
                EnterVisual(check, .66, 3, 430);
                trace.StrokeDashArray = new DoubleCollection { 11, 11 };
                trace.StrokeDashCap = PenLineCap.Round;
                trace.BeginAnimation(Shape.StrokeDashOffsetProperty, Stagger(11, 0, 90, 270));
                pulseScale.BeginAnimation(ScaleTransform.ScaleXProperty,
                    new DoubleAnimation(1, 1.54, DurationMs(510)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
                pulseScale.BeginAnimation(ScaleTransform.ScaleYProperty,
                    new DoubleAnimation(1, 1.54, DurationMs(510)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
                pulse.BeginAnimation(OpacityProperty, new DoubleAnimation(.65, 0, DurationMs(490))
                    { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
            }
        }

        private void ShowFailure(Exception error)
        {
            var stack = ContentStack();
            stack.Children.Add(Label("Instalación interrumpida", 14, ColorBrush("#FFC2AA"), FontWeights.SemiBold));
            stack.Children.Add(Heading("No se instaló " + Program.ProductName));
            stack.Children.Add(Paragraph("Algo interrumpió la instalación. Tus archivos no se tocaron."));
            stack.Children.Add(Label(error.Message, 13, Dim, FontWeights.Normal, new Thickness(0, -12, 0, 22)));
            var resume = ActionButton("Volver a intentar", true);
            resume.IsDefault = true;
            resume.Click += async (s, e) => await BeginInstall();
            stack.Children.Add(resume);
            ShowScene(stack, resume);
        }

        private void ShowScene(StackPanel next, UIElement focus)
        {
            var previous = scene;
            scene = next;
            viewport.Children.Add(next);
            if (previous != null)
            {
                previous.IsHitTestVisible = false;
                previous.IsEnabled = false;
                if (!motion) viewport.Children.Remove(previous);
                else
                {
                    var departure = new DoubleAnimation(previous.Opacity, 0, DurationMs(155)) { EasingFunction = EaseOut() };
                    departure.Completed += (s, e) => viewport.Children.Remove(previous);
                    previous.BeginAnimation(OpacityProperty, departure);
                    var slide = previous.RenderTransform as TranslateTransform;
                    if (slide != null) slide.BeginAnimation(TranslateTransform.XProperty,
                        new DoubleAnimation(slide.X, -16, DurationMs(155)) { EasingFunction = EaseOut() });
                }
            }
            if (motion)
            {
                var slide = new TranslateTransform();
                next.RenderTransform = slide;
                slide.BeginAnimation(TranslateTransform.XProperty, Spring(19, 0, 350));
                for (var index = 0; index < next.Children.Count; index++)
                {
                    var section = next.Children[index];
                    var rise = new TranslateTransform();
                    var current = section.RenderTransform;
                    section.RenderTransform = current == Transform.Identity ? (Transform)rise
                        : new TransformGroup { Children = new TransformCollection { current, rise } };
                    var delay = Math.Min(index, 4) * 32;
                    section.BeginAnimation(OpacityProperty, Stagger(0, 1, delay, 240));
                    rise.BeginAnimation(TranslateTransform.YProperty, Stagger(7, 0, delay, 295));
                }
            }
            focus.Focus();
        }

        private void EnterVisual(FrameworkElement element, double initialScale, double initialY, double duration)
        {
            if (!motion) return;
            var scale = new ScaleTransform(1, 1);
            var translate = new TranslateTransform();
            element.RenderTransform = new TransformGroup { Children = new TransformCollection { scale, translate } };
            element.RenderTransformOrigin = new Point(.5, .5);
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, Spring(initialScale, 1, duration));
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, Spring(initialScale, 1, duration));
            translate.BeginAnimation(TranslateTransform.YProperty, Spring(initialY, 0, duration));
            element.BeginAnimation(OpacityProperty, new DoubleAnimation(.12, 1, DurationMs(duration * .65))
            {
                EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop
            });
        }

        private Button ActionButton(string text, bool primary, double width = 175, double height = 46)
        {
            var foreground = primary ? Dark : Ink;
            var background = primary ? Mint : Panel;
            var border = new FrameworkElementFactory(typeof(Border));
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(11));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetBinding(Border.BackgroundProperty, FromControl("Background"));
            border.SetBinding(Border.BorderBrushProperty, FromControl("BorderBrush"));
            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(presenter);
            var template = new ControlTemplate(typeof(Button)) { VisualTree = border };
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Control.BackgroundProperty, primary ? ColorBrush("#FFFFFF") : ColorBrush("#232428")));
            template.Triggers.Add(hover);
            var pressed = new Trigger { Property = Button.IsPressedProperty, Value = true };
            pressed.Setters.Add(new Setter(Control.BackgroundProperty, primary ? ColorBrush("#D6D7DC") : ColorBrush("#1B1C20")));
            template.Triggers.Add(pressed);
            var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focus.Setters.Add(new Setter(Control.BorderBrushProperty, ColorBrush("#60A5FA")));
            template.Triggers.Add(focus);
            var disabled = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
            disabled.Setters.Add(new Setter(OpacityProperty, .48));
            template.Triggers.Add(disabled);
            var scale = new ScaleTransform(1, 1);
            var button = new Button
            {
                Template = template, Content = text, Width = width, Height = height,
                Foreground = foreground, Background = background, BorderBrush = primary ? Mint : Edge,
                FontWeight = FontWeights.SemiBold, FontSize = 14, Cursor = Cursors.Hand,
                HorizontalAlignment = HorizontalAlignment.Left, RenderTransform = scale, RenderTransformOrigin = new Point(.5, .5)
            };
            button.MouseEnter += (s, e) => { if (button.IsEnabled) MoveButton(scale, 1.025, 235); };
            button.PreviewMouseLeftButtonDown += (s, e) => MoveButton(scale, .955, 130);
            button.PreviewMouseLeftButtonUp += (s, e) => MoveButton(scale, button.IsMouseOver ? 1.025 : 1, 250);
            button.MouseLeave += (s, e) => MoveButton(scale, 1, 210);
            button.LostMouseCapture += (s, e) => MoveButton(scale, button.IsMouseOver ? 1.025 : 1, 240);
            return button;
        }

        private void MoveButton(ScaleTransform scale, double target, double duration)
        {
            if (!motion || (double)scale.GetAnimationBaseValue(ScaleTransform.ScaleXProperty) == target) return;
            double start = scale.ScaleX;
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            scale.ScaleX = scale.ScaleY = target;
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, Spring(start, target, duration));
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, Spring(start, target, duration));
        }

        private Image Logo(double size)
        {
            return new Image { Source = logo, Width = size, Height = size, VerticalAlignment = VerticalAlignment.Center };
        }

        private static System.Windows.Automation.Peers.AutomationPeer UIElementAutomationPeerFrom(UIElement element)
        {
            return System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(element);
        }

        private static Binding FromControl(string property) { return new Binding(property) { RelativeSource = RelativeSource.TemplatedParent }; }
        private static StackPanel ContentStack() { return new StackPanel { Margin = new Thickness(44, 0, 20, 0), VerticalAlignment = VerticalAlignment.Center }; }
        private static TextBlock Heading(string text) { return Label(text, 43, Ink, FontWeights.SemiBold, new Thickness(0, 8, 0, 10)); }
        private static TextBlock Paragraph(string text) { return Label(text, 16, Dim, FontWeights.Normal, new Thickness(0, 0, 0, 24)); }
        private static TextBlock FinePrint(string text) { return Label(text, 12, Dim, FontWeights.Normal, new Thickness(0, 12, 0, 0)); }
        private static TextBlock Label(string text, double size, Brush color, FontWeight weight, Thickness margin = default(Thickness))
        {
            return new TextBlock
            {
                Text = text, FontSize = size, FontWeight = weight, Foreground = color, Margin = margin,
                TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center
            };
        }

        private static Color ColorFrom(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }
        private static Brush ColorBrush(string hex) { var brush = new SolidColorBrush(ColorFrom(hex)); brush.Freeze(); return brush; }
        private static Duration DurationMs(double ms) { return new Duration(TimeSpan.FromMilliseconds(ms)); }
        private static CubicEase EaseOut() { return new CubicEase { EasingMode = EasingMode.EaseOut }; }
        private static DoubleAnimation Loop(double from, double to, double duration)
        {
            return new DoubleAnimation(from, to, DurationMs(duration)) { RepeatBehavior = RepeatBehavior.Forever };
        }

        private static DoubleAnimationUsingKeyFrames Stagger(double from, double to, double delay, double duration)
        {
            var movement = new DoubleAnimationUsingKeyFrames { FillBehavior = FillBehavior.Stop };
            movement.KeyFrames.Add(new DiscreteDoubleKeyFrame(from, KeyTime.FromTimeSpan(TimeSpan.Zero)));
            if (delay > 0) movement.KeyFrames.Add(new DiscreteDoubleKeyFrame(from, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(delay))));
            movement.KeyFrames.Add(new EasingDoubleKeyFrame(to, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(delay + duration)), EaseOut()));
            return movement;
        }

        private static DoubleAnimation Spring(double from, double to, double ms)
        {
            return new DoubleAnimation(from, to, DurationMs(ms))
            {
                EasingFunction = new SetupSpring { EasingMode = EasingMode.EaseIn }, FillBehavior = FillBehavior.Stop
            };
        }

        private sealed class SetupSpring : EasingFunctionBase
        {
            protected override Freezable CreateInstanceCore() { return new SetupSpring(); }
            protected override double EaseInCore(double t)
            {
                if (t >= 1) return 1;
                return 1 - Math.Exp(-8.4 * t) * (Math.Cos(7.1 * t) + (8.4 / 7.1) * Math.Sin(7.1 * t));
            }
        }

        private sealed class ImmediateProgress : IProgress<InstallProgress>
        {
            private readonly Action<InstallProgress> update;
            private readonly System.Windows.Threading.Dispatcher dispatcher = System.Windows.Threading.Dispatcher.CurrentDispatcher;
            public ImmediateProgress(Action<InstallProgress> update) { this.update = update; }
            public void Report(InstallProgress value) { dispatcher.Invoke(() => update(value)); }
        }
    }
}
