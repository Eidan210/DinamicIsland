using System;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.Versioning;
using System.Threading;
using System.Windows;
using System.Windows.Media.Imaging;

[assembly: AssemblyTitle("Instalador de " + MichiSetup.Program.ProductName)]
[assembly: AssemblyProduct(MichiSetup.Program.ProductName)]
[assembly: TargetFramework(".NETFramework,Version=v4.8")]

namespace MichiSetup
{
    internal static class Program
    {
#if PREMIUM
        internal const string ProductName = "Michi Premium";
#else
        internal const string ProductName = "Michi";
#endif

        [STAThread]
        public static int Main(string[] args)
        {
            var silent = Array.Exists(args, arg => String.Equals(arg, "/S", StringComparison.OrdinalIgnoreCase));
            using (var mutex = new Mutex(false, @"Local\MichiSetup"))
            {
                try { if (!mutex.WaitOne(0)) return 5; }
                catch (AbandonedMutexException) { }
                if (silent)
                {
                    try
                    {
                        InstallerEngine.InstallAsync(new Progress<InstallProgress>(), String.Join(" ", args)).GetAwaiter().GetResult();
                        return 0;
                    }
                    catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
                }

                var app = new Application();
                var version = typeof(Program).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>();
                var window = new InstallerWindow(ReadLogo(), version == null ? String.Empty : version.InformationalVersion,
                    WindowsStartup.ReadState() == true, async (progress, startWithWindows) =>
                    {
                        EnsureAppClosed();
                        return await InstallerEngine.InstallAsync(progress, "/S", startWithWindows);
                    });
                return app.Run(window);
            }
        }

        internal static BitmapSource ReadLogo()
        {
            using (var stream = typeof(Program).Assembly.GetManifestResourceStream("MichiSetup.Logo"))
            {
                var image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                return image;
            }
        }

        private static void EnsureAppClosed()
        {
            int session;
            using (var self = Process.GetCurrentProcess()) session = self.SessionId;
            var running = false;
            foreach (var name in new[] { "Michi", "Notch" })
            {
                foreach (var process in Process.GetProcessesByName(name))
                {
                    using (process)
                    {
                        try { if (process.SessionId == session && !process.HasExited) running = true; }
                        catch (InvalidOperationException) { }
                    }
                }
            }
            if (running)
                throw new InvalidOperationException("Cierra Michi desde su icono junto al reloj y vuelve a intentar.");
        }
    }
}
