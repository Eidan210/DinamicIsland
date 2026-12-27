using System;
using System.IO;

namespace MichiSetup
{
    // El relevo entre el instalador y la app: la isla del instalador espera en su sitio hasta que Michi
    // tiene la suya lista (.lista), le da paso (.ya) y se quita. Son dos archivos vacíos en la carpeta temporal;
    // del otro lado está main/relevo.js.
    internal sealed class Relevo : IDisposable
    {
        private readonly string ruta;
        public readonly string Argumento;

        public Relevo()
        {
            var clave = Guid.NewGuid().ToString("N");
            ruta = Path.Combine(Path.GetTempPath(), "michi-relevo-" + clave);
            Argumento = "--relevo=" + clave;
        }

        public bool Lista { get { return File.Exists(ruta + ".lista"); } }

        public void Ya()
        {
            try { File.WriteAllText(ruta + ".ya", ""); }
            catch (IOException) { } // Michi también se muestra sola si no le llega el paso
            catch (UnauthorizedAccessException) { }
        }

        public void Dispose()
        {
            foreach (var final in new[] { ".lista", ".ya" })
            {
                try { File.Delete(ruta + final); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }
}
