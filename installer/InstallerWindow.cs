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
        private static readonly Brush Paper = ColorBrush("#0A0A0B");
        private static readonly Brush Panel = ColorBrush("#141518");
        private static readonly Brush Edge = ColorBrush("#2A2B30");
        private static readonly Brush Ink = ColorBrush("#F5F6F8");
        private static readonly Brush Dim = ColorBrush("#A3A6AF");
        private static readonly Brush Mint = ColorBrush("#F5F6F8");
        private static readonly Brush Dark = ColorBrush("#0B0C0E");

        private readonly ImageSource logo;
        private readonly Grid viewport = new Grid { ClipToBounds = true };
        private readonly Func<IProgress<InstallProgress>, bool?, Task<InstallResult>> install;
        private readonly bool initialStartup;
        private readonly bool motion;
        private readonly Button dismiss;
        private FrameworkElement scene;
        private RectangleGeometry progressClip;
        private TranslateTransform sweep;
        private TextBlock progressStatus;
        private TextBlock progressValue;
        private Image kitten;
        private TranslateTransform kittenShift;
        private TranslateTransform kittenHop;
        private readonly ImageSource[] walkFrames;
        private readonly ImageSource sitFrame;
        private readonly ImageSource waveFrame;
        private readonly ImageSource lieFrame;
        private readonly string versionText;
        private Border topIsland;
        private Grid stage;
        private Border progressIsland;
        private int islandMorph;
        private bool? startupChoice;
        private InstallResult installed;
        private bool busy;
        private bool workingMotion;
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
            waveFrame = LoadFrame("MichiSetup.Wave");
            lieFrame = LoadFrame("MichiSetup.Lie");
            versionText = version;
            this.initialStartup = initialStartup;
            this.install = install;
            Title = "Instalador de " + Program.ProductName;
            Icon = logo;
            Width = Math.Min(820, SystemParameters.WorkArea.Width - 16);
            Height = Math.Min(540, SystemParameters.WorkArea.Height - 16);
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

            // Una sola columna centrada. Arriba vive la isla de Michi, como en Windows después
            // de instalar; mientras instala, la isla es la barra de progreso.
            var light = new RadialGradientBrush { Center = new Point(.5, .16), GradientOrigin = new Point(.5, .16), RadiusX = .62, RadiusY = .58 };
            light.GradientStops.Add(new GradientStop(ColorFrom("#1B2238"), 0));
            light.GradientStops.Add(new GradientStop(ColorFrom("#0B0C10"), 1));
            light.Freeze();
            var frame = new Grid { Width = 820, Height = 540, Background = light, ClipToBounds = true };
            viewport.Margin = new Thickness(0, 70, 0, 0);
            frame.Children.Add(viewport);

            topIsland = new Border
            {
                Width = 200, Height = 36, CornerRadius = new CornerRadius(18), Background = Brushes.Black,
                BorderBrush = ColorBrush("#1FFFFFFF"), BorderThickness = new Thickness(1),
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Top,
                Margin = new Thickness(0, 22, 0, 0), IsHitTestVisible = false,
                Child = KittenImage(sitFrame, 27, 25)
            };
            frame.Children.Add(topIsland);
            stage = frame;
            // Las esquinas siguen siendo de píldora mientras la isla cambia de tamaño
            topIsland.SizeChanged += (s, e) => topIsland.CornerRadius = new CornerRadius(topIsland.ActualHeight / 2);

            var header = new Grid { Height = 64, VerticalAlignment = VerticalAlignment.Top, Background = Brushes.Transparent };
            header.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            dismiss = ActionButton("×", false, 38, 34);
            dismiss.Margin = new Thickness(0, 0, 16, 0);
            dismiss.HorizontalAlignment = HorizontalAlignment.Right;
            dismiss.VerticalAlignment = VerticalAlignment.Center;
            AutomationProperties.SetName(dismiss, "Cerrar instalador");
            dismiss.Click += (s, e) => Close();
            header.Children.Add(dismiss);
            frame.Children.Add(header);
            Content = new Viewbox { Stretch = Stretch.Uniform, Child = frame };
            Loaded += (s, e) => { ShowWelcome(); if (heroMark != null) EnterVisual(heroMark, .78, 0, 440); };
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

        private void ShowWelcome()
        {
            var stack = ContentStack();
            var hero = new Grid { Width = 260, Height = 150, HorizontalAlignment = HorizontalAlignment.Center, IsHitTestVisible = false };
            hero.Children.Add(new Ellipse { Width = 230, Height = 150, Fill = new RadialGradientBrush(ColorFrom("#3AFF9A3C"), Colors.Transparent) });
            var michi = KittenImage(waveFrame ?? sitFrame, 128, 118);
            michi.VerticalAlignment = VerticalAlignment.Bottom;
            michi.Margin = new Thickness(0, 0, 0, 6);
            hero.Children.Add(michi);
            heroMark = hero;
            stack.Children.Add(hero);
            stack.Children.Add(Heading("Te damos la bienvenida a " + Program.ProductName));
#if PREMIUM
            stack.Children.Add(Paragraph("Tu isla dinámica para Windows, con IA en tu PC, notas y la paleta Ctrl + K."));
#else
            stack.Children.Add(Paragraph("Tu isla dinámica para Windows"));
#endif
            var option = CreateStartupOption();
            stack.Children.Add(option);
            var start = ActionButton("Instalar", true, 220, 46);
            start.HorizontalAlignment = HorizontalAlignment.Center;
            start.IsDefault = true;
            start.Click += async (s, e) => await BeginInstall();
            stack.Children.Add(start);
            stack.Children.Add(FinePrint("Se instala solo para tu usuario de Windows. Versión " + versionText));
            ShowIsland(true);
            ShowScene(stack, start);
            WaveHello(michi);
        }

        // Michi saluda y se sienta, una y otra vez, mientras esperas en la bienvenida.
        private void WaveHello(Image michi)
        {
            if (!motion || waveFrame == null || sitFrame == null) return;
            var greeting = new ObjectAnimationUsingKeyFrames { Duration = DurationMs(3200), RepeatBehavior = RepeatBehavior.Forever };
            greeting.KeyFrames.Add(new DiscreteObjectKeyFrame(waveFrame, KeyTime.FromTimeSpan(TimeSpan.Zero)));
            greeting.KeyFrames.Add(new DiscreteObjectKeyFrame(sitFrame, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(1600))));
            michi.BeginAnimation(Image.SourceProperty, greeting);
            var hop = new TranslateTransform();
            michi.RenderTransform = hop;
            var jump = new DoubleAnimationUsingKeyFrames { Duration = DurationMs(3200), RepeatBehavior = RepeatBehavior.Forever };
            jump.KeyFrames.Add(new DiscreteDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.Zero)));
            jump.KeyFrames.Add(new EasingDoubleKeyFrame(-12, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(260)), EaseOut()));
            jump.KeyFrames.Add(new EasingDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(600)), new BounceEase { Bounces = 1, Bounciness = 3, EasingMode = EasingMode.EaseOut }));
            jump.KeyFrames.Add(new DiscreteDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(3200))));
            hop.BeginAnimation(TranslateTransform.YProperty, jump);
        }

        // La isla de arriba se esconde mientras instala, porque entonces la isla es la barra.
        private void ShowIsland(bool visible)
        {
            if (topIsland == null) return;
            var target = visible ? 1.0 : 0.0;
            topIsland.BeginAnimation(OpacityProperty, null);
            var from = topIsland.Opacity;
            topIsland.Opacity = target;
            if (motion && from != target) topIsland.BeginAnimation(OpacityProperty,
                new DoubleAnimation(from, target, DurationMs(220)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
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
                Template = template, Content = content, Width = 380, Height = 68,
                HorizontalAlignment = HorizontalAlignment.Center, Padding = new Thickness(12, 0, 13, 0),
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
            var title = Heading("Instalando " + Program.ProductName);
            title.Focusable = true;
            stack.Children.Add(title);
            progressStatus = Label("Preparando archivos…", 15, Dim, FontWeights.Normal, new Thickness(0, 0, 0, 26));
            progressStatus.HorizontalAlignment = HorizontalAlignment.Center;
            progressStatus.TextAlignment = TextAlignment.Center;
            AutomationProperties.SetLiveSetting(progressStatus, AutomationLiveSetting.Polite);
            stack.Children.Add(progressStatus);
            progressIsland = CreateProgressIsland();
            // un marco para la isla: la escena anima el marco y la isla aparece cuando llega la de arriba
            var holder = new Grid { HorizontalAlignment = HorizontalAlignment.Center };
            holder.Children.Add(progressIsland);
            stack.Children.Add(holder);
            stack.Children.Add(FinePrint("Puedes seguir usando tu PC mientras tanto."));
            if (motion) progressIsland.Opacity = 0;
            else ShowIsland(false);
            ShowScene(stack, title);
            UpdateWorkingMotion();
            if (motion) GrowIslandIntoProgress();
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
                Width = IslandWidth, Height = IslandHeight, HorizontalAlignment = HorizontalAlignment.Center,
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
                sweep.BeginAnimation(TranslateTransform.XProperty, Loop(-80, TrackWidth + 1, 1360));
                if (kitten != null && reportedProgress < 1) kitten.BeginAnimation(Image.SourceProperty, Walk());
            }
            else
            {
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

        private void ShowFinish()
        {
            var stack = ContentStack();
            // Un check verde que se dibuja y unos puntos de colores que salen de él.
            var mark = new Grid { Width = 140, Height = 110, HorizontalAlignment = HorizontalAlignment.Center, IsHitTestVisible = false };
            var burst = new Canvas { Width = 140, Height = 110 };
            var colors = new[] { "#FF9A3C", "#FF5E8A", "#B36BFF", "#5B8CFF", "#36D1E6" };
            var sparks = new System.Collections.Generic.List<Ellipse>();
            for (int index = 0; index < 10; index++)
            {
                var spark = new Ellipse { Width = 6, Height = 6, Fill = ColorBrush(colors[index % colors.Length]), Opacity = 0 };
                Canvas.SetLeft(spark, 67);
                Canvas.SetTop(spark, 52);
                burst.Children.Add(spark);
                sparks.Add(spark);
            }
            mark.Children.Add(burst);
            var circleScale = new ScaleTransform(1, 1);
            var circle = new Grid { Width = 68, Height = 68, RenderTransform = circleScale, RenderTransformOrigin = new Point(.5, .5) };
            circle.Children.Add(new Ellipse { Fill = ColorBrush("#30D158") });
            var trace = new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse("M 0 11 L 10 21 L 30 0"), Stroke = Brushes.White, StrokeThickness = 5,
                StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
            };
            circle.Children.Add(trace);
            mark.Children.Add(circle);
            stack.Children.Add(mark);
            stack.Children.Add(Heading(Program.ProductName + " está listo"));
            stack.Children.Add(Paragraph("Lo encuentras arriba, en el centro de tu pantalla. También está en el menú Inicio."));
            var startupNote = installed.StartupEnabled == null
                ? "Windows no pudo confirmar el inicio automático. Puedes cambiarlo desde el icono de " + Program.ProductName + " junto al reloj."
                : installed.StartupEnabled.Value ? "Se abrirá al encender el PC." : "No se abrirá al encender el PC.";
            var note = Label(startupNote, 13, installed.StartupEnabled == null ? ColorBrush("#FFC2AA") : Dim, FontWeights.Medium, new Thickness(0, -8, 0, 22));
            note.HorizontalAlignment = HorizontalAlignment.Center;
            note.TextAlignment = TextAlignment.Center;
            stack.Children.Add(note);
            var open = ActionButton("Abrir " + Program.ProductName, true, 220, 46);
            open.HorizontalAlignment = HorizontalAlignment.Center;
            open.IsDefault = true;
            open.Click += (s, e) =>
            {
                try { Process.Start(new ProcessStartInfo(installed.Executable) { UseShellExecute = true, WorkingDirectory = System.IO.Path.GetDirectoryName(installed.Executable) }); }
                catch (Exception failure) { MessageBox.Show(this, failure.Message, "No se pudo abrir " + Program.ProductName, MessageBoxButton.OK, MessageBoxImage.Warning); }
                Close();
            };
            stack.Children.Add(open);
            var later = ActionButton("Ahora no", false, 220, 40);
            later.HorizontalAlignment = HorizontalAlignment.Center;
            later.Margin = new Thickness(0, 10, 0, 0);
            later.Click += (s, e) => Close();
            stack.Children.Add(later);
            if (!ShrinkIslandFromProgress()) RestoreTopIsland();
            ShowScene(stack, open);
            if (!motion) return;
            circleScale.BeginAnimation(ScaleTransform.ScaleXProperty, Spring(.6, 1, 430));
            circleScale.BeginAnimation(ScaleTransform.ScaleYProperty, Spring(.6, 1, 430));
            trace.StrokeDashArray = new DoubleCollection { 9, 9 };
            trace.StrokeDashCap = PenLineCap.Round;
            trace.BeginAnimation(Shape.StrokeDashOffsetProperty, Stagger(9, 0, 150, 330));
            for (int index = 0; index < sparks.Count; index++)
            {
                var angle = index / (double)sparks.Count * Math.PI * 2;
                var shift = new TranslateTransform();
                sparks[index].RenderTransform = shift;
                shift.BeginAnimation(TranslateTransform.XProperty, Stagger(Math.Cos(angle) * 36, Math.Cos(angle) * 66, 200, 800));
                shift.BeginAnimation(TranslateTransform.YProperty, Stagger(Math.Sin(angle) * 36, Math.Sin(angle) * 54, 200, 800));
                sparks[index].BeginAnimation(OpacityProperty, Stagger(1, 0, 200, 800));
            }
        }

        // Como en el borrador: al pulsar Instalar, la isla de arriba baja y se agranda hasta ser la barra
        // de progreso; al terminar, vuelve a subir a su lugar con su tamaño de siempre.
        private void GrowIslandIntoProgress()
        {
            if (topIsland == null || stage == null || progressIsland == null) return;
            var run = ++islandMorph;
            ResetTopIsland();
            topIsland.Opacity = 1;
            FadeIslandKitten(0, 140);
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (run != islandMorph) return;
                var top = IslandTopIn(progressIsland, 7);
                if (double.IsNaN(top)) { progressIsland.Opacity = 1; ShowIsland(false); return; }
                topIsland.Effect = IslandShadow();
                MorphTopIsland(200, IslandWidth, 36, IslandHeight, 22, top, 560);
                var arrival = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(470) };
                arrival.Tick += (s, e) =>
                {
                    arrival.Stop();
                    if (run != islandMorph) return;
                    // ya llegó: la barra aparece justo encima y la isla de arriba se apaga sin que se note
                    progressIsland.BeginAnimation(OpacityProperty, null);
                    progressIsland.Opacity = 1;
                    progressIsland.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, DurationMs(150)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
                    var fade = new DoubleAnimation(1, 0, DurationMs(170)) { BeginTime = TimeSpan.FromMilliseconds(60), FillBehavior = FillBehavior.Stop };
                    topIsland.Opacity = 0;
                    fade.Completed += (s2, e2) => { if (run == islandMorph) ResetTopIsland(); };
                    topIsland.BeginAnimation(OpacityProperty, fade);
                };
                arrival.Start();
            }), System.Windows.Threading.DispatcherPriority.Loaded);
        }

        private bool ShrinkIslandFromProgress()
        {
            if (!motion || topIsland == null || stage == null || progressIsland == null || progressIsland.Opacity < 0.5) return false;
            var top = IslandTopIn(progressIsland, 0);
            if (double.IsNaN(top)) return false;
            var run = ++islandMorph;
            topIsland.BeginAnimation(OpacityProperty, null);
            topIsland.Opacity = 1;
            topIsland.Effect = IslandShadow();
            SetChildOpacity(0);
            MorphTopIsland(IslandWidth, 200, IslandHeight, 36, top, 22, 600);
            var home = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(420) };
            home.Tick += (s, e) =>
            {
                home.Stop();
                if (run != islandMorph) return;
                topIsland.Effect = null;
                FadeIslandKitten(1, 220);
            };
            home.Start();
            return true;
        }

        // borde de arriba de la isla de progreso dentro de la ventana (menos el pequeño salto de entrada)
        private double IslandTopIn(FrameworkElement element, double rise)
        {
            try
            {
                if (!element.IsLoaded || element.ActualHeight <= 0) stage.UpdateLayout();
                var point = element.TranslatePoint(new Point(0, 0), stage);
                return point.Y - rise;
            }
            catch (InvalidOperationException) { return double.NaN; }
        }

        private void MorphTopIsland(double fromWidth, double toWidth, double fromHeight, double toHeight, double fromTop, double toTop, double ms)
        {
            topIsland.Width = toWidth;
            topIsland.Height = toHeight;
            topIsland.Margin = new Thickness(0, toTop, 0, 0);
            topIsland.BeginAnimation(WidthProperty, Spring(fromWidth, toWidth, ms));
            topIsland.BeginAnimation(HeightProperty, Spring(fromHeight, toHeight, ms));
            topIsland.BeginAnimation(MarginProperty, new ThicknessAnimation(new Thickness(0, fromTop, 0, 0), new Thickness(0, toTop, 0, 0), DurationMs(ms * .9))
            {
                EasingFunction = new SetupSpring { EasingMode = EasingMode.EaseIn }, FillBehavior = FillBehavior.Stop
            });
        }

        // vuelve a mostrar la isla de arriba en su lugar, cortando cualquier cambio de tamaño a medias
        private void RestoreTopIsland()
        {
            islandMorph++;
            if (topIsland != null) ResetTopIsland();
            ShowIsland(true);
        }

        private void ResetTopIsland()
        {
            topIsland.BeginAnimation(WidthProperty, null);
            topIsland.BeginAnimation(HeightProperty, null);
            topIsland.BeginAnimation(MarginProperty, null);
            topIsland.BeginAnimation(OpacityProperty, null);
            topIsland.Width = 200;
            topIsland.Height = 36;
            topIsland.Margin = new Thickness(0, 22, 0, 0);
            topIsland.Effect = null;
            topIsland.Opacity = 0;
            SetChildOpacity(1);
        }

        private void FadeIslandKitten(double to, double ms)
        {
            var child = topIsland.Child as UIElement;
            if (child == null) return;
            var from = child.Opacity;
            child.BeginAnimation(OpacityProperty, null);
            child.Opacity = to;
            child.BeginAnimation(OpacityProperty, new DoubleAnimation(from, to, DurationMs(ms)) { EasingFunction = EaseOut(), FillBehavior = FillBehavior.Stop });
        }

        private void SetChildOpacity(double value)
        {
            var child = topIsland.Child as UIElement;
            if (child == null) return;
            child.BeginAnimation(OpacityProperty, null);
            child.Opacity = value;
        }

        private static System.Windows.Media.Effects.DropShadowEffect IslandShadow()
        {
            return new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 24, ShadowDepth = 8, Direction = 270, Opacity = .45, Color = Colors.Black };
        }

        private void ShowFailure(Exception error)
        {
            var stack = ContentStack();
            var michi = KittenImage(lieFrame ?? sitFrame, 96, 88);
            michi.HorizontalAlignment = HorizontalAlignment.Center;
            stack.Children.Add(michi);
            stack.Children.Add(Heading("No se pudo terminar la instalación"));
            stack.Children.Add(Paragraph("Algo interrumpió la instalación. Tus archivos no se tocaron."));
            var detail = Label(error.Message, 13, Dim, FontWeights.Normal, new Thickness(0, -10, 0, 22));
            detail.HorizontalAlignment = HorizontalAlignment.Center;
            detail.TextAlignment = TextAlignment.Center;
            stack.Children.Add(detail);
            var resume = ActionButton("Volver a intentar", true, 220, 46);
            resume.HorizontalAlignment = HorizontalAlignment.Center;
            resume.IsDefault = true;
            resume.Click += async (s, e) => await BeginInstall();
            stack.Children.Add(resume);
            RestoreTopIsland();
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
        private static StackPanel ContentStack()
        {
            return new StackPanel
            {
                Margin = new Thickness(40, 0, 40, 26), MaxWidth = 560,
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
            };
        }
        private static TextBlock Heading(string text) { return Centered(Label(text, 28, Ink, FontWeights.Bold, new Thickness(0, 6, 0, 8))); }
        private static TextBlock Paragraph(string text) { return Centered(Label(text, 15, Dim, FontWeights.Normal, new Thickness(0, 0, 0, 22))); }
        private static TextBlock FinePrint(string text) { return Centered(Label(text, 12, Dim, FontWeights.Normal, new Thickness(0, 14, 0, 0))); }
        private static TextBlock Centered(TextBlock text)
        {
            text.HorizontalAlignment = HorizontalAlignment.Center;
            text.TextAlignment = TextAlignment.Center;
            return text;
        }

        private static Image KittenImage(ImageSource source, double width, double height)
        {
            var image = new Image { Source = source, Width = width, Height = height, Stretch = Stretch.Uniform, IsHitTestVisible = false };
            RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.NearestNeighbor);
            return image;
        }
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
