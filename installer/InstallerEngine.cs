using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace MichiSetup
{
    internal enum InstallPhase { Prepare, Install, Configure, Finish }

    internal sealed class InstallProgress
    {
        public readonly InstallPhase Phase;
        public readonly double Value;
        public readonly string Label;

        public InstallProgress(InstallPhase phase, double value, string label)
        {
            Phase = phase;
            Value = value;
            Label = label;
        }
    }

    internal sealed class InstallResult
    {
        public readonly string Executable;
        public readonly bool? StartupEnabled;

        public InstallResult(string executable, bool? startupEnabled)
        {
            Executable = executable;
            StartupEnabled = startupEnabled;
        }
    }

    internal static class InstallerEngine
    {
        private static readonly byte[] Magic = Encoding.ASCII.GetBytes("MICHINST");
        private const int FooterSize = sizeof(long) + 32 + 8;

        public static Task<InstallResult> InstallAsync(IProgress<InstallProgress> progress, string arguments, bool? startWithWindows = null)
        {
            // con hilo propio: en un PC ocupado, los compartidos pueden tardar segundos en quedar libres
            return Task.Factory.StartNew(() => Install(progress, arguments, startWithWindows), CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        }

        private static InstallResult Install(IProgress<InstallProgress> progress, string arguments, bool? startWithWindows)
        {
            var directory = Path.Combine(Path.GetTempPath(), "michi-setup-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            try
            {
                var payload = Path.Combine(directory, "michi-engine.exe");
                var receipt = Path.Combine(directory, "installed.txt");
                progress.Report(new InstallProgress(InstallPhase.Prepare, .04, "Preparando archivos…"));
                ExtractPayload(payload, progress);
                progress.Report(new InstallProgress(InstallPhase.Install, .40, "Instalando componentes…"));
                var start = new ProcessStartInfo(payload, arguments)
                {
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                start.EnvironmentVariables["MICHI_SETUP_RECEIPT"] = receipt;
                using (var engine = Process.Start(start))
                {
                    Follow(engine, progress);
                    if (engine.ExitCode != 0)
                        throw new InvalidOperationException("El instalador de Windows devolvió el código " + engine.ExitCode + ".");
                }

                progress.Report(new InstallProgress(InstallPhase.Configure, .76, "Configurando la aplicación…"));
                if (!File.Exists(receipt))
                    throw new InvalidOperationException("Windows no confirmó la instalación. Si Michi está abierto, ciérralo antes de volver a intentar.");
                var installed = File.ReadAllText(receipt, Encoding.Unicode).Trim();
                if (!Path.IsPathRooted(installed) || !IsAppExecutable(Path.GetFileName(installed)) ||
                    !File.Exists(installed))
                    throw new InvalidOperationException("El ejecutable instalado no está disponible.");

                var startupEnabled = WindowsStartup.Apply(installed, startWithWindows);
                progress.Report(new InstallProgress(InstallPhase.Finish, 1, "Finalizando…"));
                return new InstallResult(installed, startupEnabled);
            }
            finally
            {
                TryDelete(Path.Combine(directory, "michi-engine.exe"));
                TryDelete(Path.Combine(directory, "installed.txt"));
                try { Directory.Delete(directory); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        // El motor de Windows no dice cuánto lleva, así que se mira cuánto ha escrito en el disco: primero saca el
        // paquete y lo abre (tamaños conocidos al compilar) y después lo copia a su sitio, que Windows no siempre
        // cuenta. Si deja de contar, el porcentaje sigue solo, cada vez más despacio, y nunca llega a este tope.
        private static void Follow(Process engine, IProgress<InstallProgress> progress)
        {
            double known = PackageSize.Packed + PackageSize.Installed, done = 0;
            var counting = false;
            while (!engine.WaitForExit(100))
            {
                var next = done + (.97 - done) * (counting ? .003 : .010);
                IoCounters io;
                if (known > 0 && GetProcessIoCounters(engine.Handle, out io) && io.WriteBytes > 0)
                {
                    counting = true;
                    var written = io.WriteBytes / known;
                    next = Math.Max(next, written <= 1 ? written * .6 : Math.Min(.97, .6 + (written - 1) * .37));
                }
                done = next;
                progress.Report(new InstallProgress(InstallPhase.Install, .40 + .36 * done, "Instalando componentes…"));
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IoCounters { public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes; }
        [DllImport("kernel32.dll")]
        private static extern bool GetProcessIoCounters(IntPtr process, out IoCounters counters);

        // La app se llama Michi.exe; las betas anteriores se instalaban como Notch.exe.
        private static bool IsAppExecutable(string name)
        {
            return String.Equals(name, "Michi.exe", StringComparison.OrdinalIgnoreCase) ||
                   String.Equals(name, "Notch.exe", StringComparison.OrdinalIgnoreCase);
        }

        private static void TryDelete(string path)
        {
            try { File.Delete(path); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private static void ExtractPayload(string destination, IProgress<InstallProgress> progress)
        {
            using (var source = File.OpenRead(Assembly.GetExecutingAssembly().Location))
            using (var reader = new BinaryReader(source))
            {
                if (source.Length <= FooterSize) throw InvalidPayload();
                source.Position = source.Length - FooterSize;
                var length = reader.ReadInt64();
                var expected = reader.ReadBytes(32);
                var marker = reader.ReadBytes(Magic.Length);
                if (length <= 0 || length >= source.Length - FooterSize || !Matches(marker, Magic))
                    throw InvalidPayload();
                source.Position = source.Length - FooterSize - length;

                using (var output = File.Create(destination))
                using (var hash = SHA256.Create())
                {
                    var buffer = new byte[1024 * 1024];
                    long remaining = length;
                    int previousPercent = 0;
                    while (remaining > 0)
                    {
                        var count = source.Read(buffer, 0, (int)Math.Min(buffer.Length, remaining));
                        if (count == 0) throw InvalidPayload();
                        output.Write(buffer, 0, count);
                        hash.TransformBlock(buffer, 0, count, buffer, 0);
                        remaining -= count;
                        int percent = (int)((length - remaining) * 100 / length);
                        if (percent < previousPercent + 5) continue;
                        previousPercent = percent;
                        progress.Report(new InstallProgress(InstallPhase.Prepare, .04 + .30 * percent / 100, "Preparando archivos…"));
                    }
                    hash.TransformFinalBlock(buffer, 0, 0);
                    if (!Matches(hash.Hash, expected)) throw InvalidPayload();
                }
            }
        }

        private static InvalidDataException InvalidPayload()
        {
            return new InvalidDataException("El instalador está incompleto o dañado. Descarga el archivo de nuevo.");
        }

        private static bool Matches(byte[] left, byte[] right)
        {
            if (left.Length != right.Length) return false;
            var mismatch = 0;
            for (int i = 0; i < left.Length; i++) mismatch |= left[i] ^ right[i];
            return mismatch == 0;
        }
    }
}
