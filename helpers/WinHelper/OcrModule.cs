// =============================================================================
//  OcrModule.cs — Smart OCR local sin conexión y selector multi-monitor
// -----------------------------------------------------------------------------
//  Captura una región rectangular seleccionada por el usuario sobre cualquier
//  monitor (con soporte Per-Monitor DPI V2), ejecuta OCR local offline usando
//  Windows.Media.Ocr.OcrEngine y devuelve el texto extraído por stdout JSON.
//
//  Órdenes por stdin:
//    ocr capture [json]   ej. ocr capture {"language":"auto"}
//    ocr cancel           cierra el selector si sigue abierto
//    ocr languages        emite la lista de paquetes de idioma OCR instalados
//
//  Eventos por stdout:
//    {"type":"ocr","event":"languages","languages":[{"tag":"es-MX","name":"..."}]}
//    {"type":"ocr","event":"overlay-open"}
//    {"type":"ocr","event":"cancelled"}
//    {"type":"ocr","event":"result","ok":true,"text":"...","language":"...","languageName":"...","empty":false,"hasVisualContent":true,"availableLanguages":[...]}
//    {"type":"ocr","event":"error","error":"ocr_no_language_pack|ocr_language_missing|...","message":"...","availableLanguages":[...]}
// =============================================================================

using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.Json;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

namespace WinHelper;

internal static class OcrModule
{
    private const string OverlayClassName = "NotchOcrOverlayClass";

    private const uint WmDestroy = 0x0002;
    private const uint WmPaint = 0x000F;
    private const uint WmEraseBkgnd = 0x0014;
    private const uint WmKeyDown = 0x0100;
    private const uint WmMouseMove = 0x0200;
    private const uint WmLButtonDown = 0x0201;
    private const uint WmLButtonUp = 0x0202;
    private const uint WmRButtonDown = 0x0204;
    private const uint WmCaptureChanged = 0x0215;
    private const uint WmTimer = 0x0113;
    private const int EscTimerId = 1;

    private const uint WsPopup = 0x80000000;
    private const uint WsVisible = 0x10000000;
    private const uint WsExTopMost = 0x00000008;
    private const uint WsExToolWindow = 0x00000080;

    private const int VkEscape = 0x1B;
    private const uint Srccopy = 0x00CC0020;
    private const uint CaptureBlt = 0x40000000;
    private const int Halftone = 4;
    private const int PsSolid = 0;
    private const int TransparentBk = 1;
    private const uint DtCenter = 0x0001;
    private const uint DtVCenter = 0x0004;
    private const uint DtSingleLine = 0x0020;
    private const uint DtNoClip = 0x0100;
    private const uint DtCalcRect = 0x0400;

    private static readonly IntPtr DpiContextPerMonitorV2 = new(-4);
    private static readonly IntPtr IdcCross = new(32515);

    private static readonly object StateLock = new();
    private static readonly WindowProc OverlayWndProcDelegate = OverlayWindowProcedure;
    private static readonly Dictionary<IntPtr, MonitorSurface> ActiveWindows = new();

    private static bool _classRegistered;
    private static volatile bool _capturing;
    private static volatile bool _cancelled;
    private static volatile uint _overlayThreadId;
    private static Thread? _captureThread;

    public static bool IsCapturing => _capturing;

    // Estado compartido en el hilo STA de captura
    private static bool _dragging;
    private static POINT _dragStart;
    private static POINT _dragCurrent;
    private static IntPtr _captureOwnerHwnd;
    // Lo último que se pintó de la selección (en coordenadas de pantalla): al mover el ratón solo se
    // repinta ese trozo y el nuevo, no los monitores enteros (con dos pantallas 4K el arrastre se trababa).
    private static RECT _lastDirty;
    private static bool _hasLastDirty;
    private static IntPtr _hintHwnd; // el monitor que enseña la pista (el del ratón)

    internal sealed record OcrLangInfo(string Tag, string Name);

    private sealed class MonitorSurface : IDisposable
    {
        public IntPtr Hwnd;
        public RECT Bounds;
        public int Width => Math.Max(1, Bounds.right - Bounds.left);
        public int Height => Math.Max(1, Bounds.bottom - Bounds.top);
        public IntPtr BrightDc;
        public IntPtr BrightBmp;
        public IntPtr OldBrightBmp;
        public IntPtr DimDc;
        public IntPtr DimBmp;
        public IntPtr OldDimBmp;
        public IntPtr BackDc;
        public IntPtr BackBmp;
        public IntPtr OldBackBmp;

        public void Dispose()
        {
            if (Hwnd != IntPtr.Zero)
            {
                try { DestroyWindow(Hwnd); } catch { }
                Hwnd = IntPtr.Zero;
            }
            ReleaseDcBitmap(BackDc, BackBmp, OldBackBmp);
            BackDc = BackBmp = OldBackBmp = IntPtr.Zero;
            ReleaseDcBitmap(DimDc, DimBmp, OldDimBmp);
            DimDc = DimBmp = OldDimBmp = IntPtr.Zero;
            ReleaseDcBitmap(BrightDc, BrightBmp, OldBrightBmp);
            BrightDc = BrightBmp = OldBrightBmp = IntPtr.Zero;
        }
    }

    public static void Start()
    {
        // En reposo no consume recursos; solo publicamos los idiomas OCR instalados.
        _ = Task.Run(() =>
        {
            try { EmitAvailableLanguages(); } catch { }
        });
    }

    public static void Stop()
    {
        CancelCapture();
    }

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "ocr") return false;
        var subParts = argument?.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        var sub = subParts != null && subParts.Length > 0 ? subParts[0].ToLowerInvariant() : "";
        var subArg = subParts != null && subParts.Length > 1 ? subParts[1] : null;

        switch (sub)
        {
            case "capture":
            case "start":
                StartCapture(ParseLanguageOption(subArg));
                return true;
            case "cancel":
                CancelCapture();
                return true;
            case "languages":
            case "status":
                EmitAvailableLanguages();
                return true;
            case "selftest":
                _ = Task.Run(() => RunSelfTest(subArg));
                return true;
            default:
                Program.LogError("Uso: ocr capture [{\"language\":\"auto\"}] | ocr cancel | ocr languages");
                return true;
        }
    }

    private static string ParseLanguageOption(string? jsonOrTag)
    {
        if (string.IsNullOrWhiteSpace(jsonOrTag)) return "auto";
        var trimmed = jsonOrTag.Trim();
        if (trimmed.StartsWith('{'))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.TryGetProperty("language", out var langProp) &&
                    langProp.ValueKind == JsonValueKind.String)
                {
                    var val = langProp.GetString()?.Trim();
                    return string.IsNullOrWhiteSpace(val) ? "auto" : val;
                }
            }
            catch { }
            return "auto";
        }
        return trimmed;
    }

    private static List<OcrLangInfo> GetAvailableLanguages()
    {
        var list = new List<OcrLangInfo>();
        try
        {
            foreach (var lang in OcrEngine.AvailableRecognizerLanguages)
            {
                list.Add(new OcrLangInfo(lang.LanguageTag, lang.DisplayName));
            }
        }
        catch (Exception ex)
        {
            Program.LogError("No se pudieron consultar los idiomas OCR: " + ex.Message);
        }
        return list;
    }

    private static void EmitAvailableLanguages()
    {
        var langs = GetAvailableLanguages();
        Program.Send(new
        {
            type = "ocr",
            @event = "languages",
            languages = langs.Select(l => new { tag = l.Tag, name = l.Name }).ToArray()
        });
    }

    private static void RunSelfTest(string? jsonOrText)
    {
        try
        {
            string sampleText = "Iced coffee latte 18K";
            string requestedLanguage = "auto";
            if (!string.IsNullOrWhiteSpace(jsonOrText))
            {
                var trimmed = jsonOrText.Trim();
                if (trimmed.StartsWith('{'))
                {
                    using var doc = JsonDocument.Parse(trimmed);
                    if (doc.RootElement.TryGetProperty("text", out var tProp) && tProp.ValueKind == JsonValueKind.String)
                    {
                        sampleText = tProp.GetString() ?? sampleText;
                    }
                    if (doc.RootElement.TryGetProperty("language", out var lProp) && lProp.ValueKind == JsonValueKind.String)
                    {
                        requestedLanguage = lProp.GetString() ?? "auto";
                    }
                }
                else
                {
                    sampleText = trimmed;
                }
            }

            var available = GetAvailableLanguages();
            if (!TryResolveEngine(requestedLanguage, available, out var engine, out var usedLang, out var fallbackUsed, out var missingError) || engine is null)
            {
                Program.Send(new
                {
                    type = "ocr",
                    @event = "error",
                    error = available.Count == 0 ? "ocr_no_language_pack" : "ocr_language_missing",
                    requestedLanguage,
                    message = missingError,
                    availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
                });
                return;
            }

            const int w = 520;
            const int h = 110;
            var screenDc = GetDC(IntPtr.Zero);
            var dibDc = CreateCompatibleDC(screenDc);
            var bmi = new BITMAPINFO
            {
                bmiHeader = new BITMAPINFOHEADER
                {
                    biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                    biWidth = w,
                    biHeight = -h,
                    biPlanes = 1,
                    biBitCount = 32,
                    biCompression = 0,
                }
            };
            var dibBmp = CreateDIBSection(dibDc, ref bmi, 0, out var bitsPtr, IntPtr.Zero, 0);
            var oldBmp = SelectObject(dibDc, dibBmp);
            byte[] pixelBytes;
            try
            {
                var bgBrush = CreateSolidBrush(0x00FFFFFF);
                var rc = new RECT { left = 0, top = 0, right = w, bottom = h };
                FillRect(dibDc, ref rc, bgBrush);
                DeleteObject(bgBrush);

                var font = CreateFontW(-28, 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI");
                var oldFont = SelectObject(dibDc, font);
                SetBkMode(dibDc, TransparentBk);
                SetTextColor(dibDc, 0x00000000);
                DrawTextW(dibDc, sampleText, sampleText.Length, ref rc, DtCenter | DtVCenter | DtSingleLine | DtNoClip);
                SelectObject(dibDc, oldFont);
                DeleteObject(font);

                pixelBytes = new byte[w * h * 4];
                Marshal.Copy(bitsPtr, pixelBytes, 0, pixelBytes.Length);
            }
            finally
            {
                ReleaseDcBitmap(dibDc, dibBmp, oldBmp);
                ReleaseDC(IntPtr.Zero, screenDc);
            }

            bool hasVisualContent = PreparePixelsAndCheckContent(pixelBytes);
            using var softwareBitmap = SoftwareBitmap.CreateCopyFromBuffer(
                pixelBytes.AsBuffer(),
                BitmapPixelFormat.Bgra8,
                w,
                h,
                BitmapAlphaMode.Premultiplied);
            var ocrResult = engine.RecognizeAsync(softwareBitmap).AsTask().GetAwaiter().GetResult();
            var finalText = (ocrResult?.Text ?? "").Trim();

            Program.Send(new
            {
                type = "ocr",
                @event = "result",
                ok = true,
                text = finalText,
                empty = string.IsNullOrEmpty(finalText),
                language = usedLang.Tag,
                languageName = usedLang.Name,
                fallbackLanguageUsed = fallbackUsed,
                hasVisualContent,
                width = w,
                height = h,
                availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
            });
        }
        catch (Exception ex)
        {
            Program.Send(new
            {
                type = "ocr",
                @event = "error",
                error = "ocr_failed",
                message = ex.Message,
            });
        }
    }

    private static void StartCapture(string requestedLanguage)
    {
        Thread? previousThread = null;
        lock (StateLock)
        {
            if (_capturing)
            {
                CancelCaptureInternal();
                previousThread = _captureThread;
            }
        }

        if (previousThread != null && previousThread.IsAlive)
        {
            // si aún está leyendo la captura anterior, se espera un poco más (antes eran 400 ms y la
            // nueva petición se perdía sin aviso: había que pulsar el atajo dos veces)
            try { previousThread.Join(2500); } catch { }
        }

        lock (StateLock)
        {
            if (_capturing)
            {
                Program.Send(new { type = "ocr", @event = "busy" });
                return;
            }
            _capturing = true;
            _cancelled = false;
        }

        _captureThread = new Thread(() => RunCaptureFlow(requestedLanguage))
        {
            Name = "NotchOcrSelector",
            IsBackground = true,
        };
        _captureThread.SetApartmentState(ApartmentState.STA);
        _captureThread.Start();
    }

    private static void CancelCapture()
    {
        lock (StateLock)
        {
            if (!_capturing) return;
            CancelCaptureInternal();
        }
    }

    private static void CancelCaptureInternal()
    {
        _cancelled = true;
        var tid = _overlayThreadId;
        if (tid != 0)
        {
            // WmKeyDown con VK_ESCAPE o PostThreadMessage cierra el bucle limpio en el hilo STA
            PostThreadMessageW(tid, 0x0012 /* WM_QUIT */, IntPtr.Zero, IntPtr.Zero);
        }
    }

    private static void RunCaptureFlow(string requestedLanguage)
    {
        var prevDpi = SetThreadDpiAwarenessContext(DpiContextPerMonitorV2);
        var surfaces = new List<MonitorSurface>();
        try
        {
            _overlayThreadId = GetCurrentThreadId();
            var available = GetAvailableLanguages();

            // Si no hay ningún paquete OCR en absoluto, avisar sin bloqueo silencioso
            if (available.Count == 0)
            {
                Program.Send(new
                {
                    type = "ocr",
                    @event = "error",
                    error = "ocr_no_language_pack",
                    message = "No hay paquetes de idioma OCR instalados en Windows. Instala un idioma con reconocimiento de texto en Configuración → Hora e idioma → Idioma y región.",
                    availableLanguages = Array.Empty<object>(),
                });
                return;
            }

            // Si pidió un idioma concreto y falta su paquete en Windows, avisar claramente
            if (!TryResolveEngine(requestedLanguage, available, out var preCheckEngine, out var preCheckLang, out var fallbackUsed, out var missingError))
            {
                Program.Send(new
                {
                    type = "ocr",
                    @event = "error",
                    error = "ocr_language_missing",
                    requestedLanguage,
                    message = missingError,
                    availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
                });
                return;
            }
            _ = preCheckEngine;

            // 1. Capturar la pantalla congelada por monitor ANTES de abrir la superposición
            var monitors = EnumerateMonitors();
            if (monitors.Count == 0)
            {
                Program.Send(new
                {
                    type = "ocr",
                    @event = "error",
                    error = "no_monitors",
                    message = "No se detectaron pantallas disponibles para capturar.",
                    availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
                });
                return;
            }

            var screenDc = GetDC(IntPtr.Zero);
            if (screenDc == IntPtr.Zero)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }

            try
            {
                foreach (var bounds in monitors)
                {
                    var surf = CreateMonitorSurface(screenDc, bounds);
                    surfaces.Add(surf);
                }
            }
            finally
            {
                ReleaseDC(IntPtr.Zero, screenDc);
            }

            if (_cancelled)
            {
                Program.Send(new { type = "ocr", @event = "cancelled" });
                return;
            }

            // 2. Registrar clase y mostrar ventanas overlay sin parpadeo sobre cada monitor
            EnsureOverlayClass();
            _dragging = false;
            _dragStart = default;
            _dragCurrent = default;
            _captureOwnerHwnd = IntPtr.Zero;

            ActiveWindows.Clear();
            GetPhysicalCursorPos(out var cursorPt);
            IntPtr focusHwnd = IntPtr.Zero;

            foreach (var surf in surfaces)
            {
                var hwnd = CreateWindowExW(
                    WsExTopMost | WsExToolWindow,
                    OverlayClassName,
                    "Michi · Copiar texto",
                    WsPopup | WsVisible,
                    surf.Bounds.left,
                    surf.Bounds.top,
                    surf.Width,
                    surf.Height,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    GetModuleHandleW(null),
                    IntPtr.Zero
                );

                if (hwnd == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
                surf.Hwnd = hwnd;
                ActiveWindows[hwnd] = surf;

                if (cursorPt.x >= surf.Bounds.left && cursorPt.x < surf.Bounds.right &&
                    cursorPt.y >= surf.Bounds.top && cursorPt.y < surf.Bounds.bottom)
                {
                    focusHwnd = hwnd;
                }
            }

            if (focusHwnd == IntPtr.Zero && surfaces.Count > 0) focusHwnd = surfaces[0].Hwnd;
            if (focusHwnd != IntPtr.Zero)
            {
                SetForegroundWindow(focusHwnd);
                SetFocus(focusHwnd);
                // El ayudante corre de fondo y Windows a menudo no le deja tomar el teclado: entonces
                // Esc no llegaba y no había forma de cancelar con el teclado. Se mira la tecla cada 40 ms.
                SetTimer(focusHwnd, (IntPtr)EscTimerId, 40, IntPtr.Zero);
            }
            _hintHwnd = focusHwnd;
            _hasLastDirty = false;

            if (_cancelled)
            {
                DestroyOverlayWindows(surfaces);
                Program.Send(new { type = "ocr", @event = "cancelled" });
                return;
            }

            Program.Send(new { type = "ocr", @event = "overlay-open" });

            // 3. Bucle de mensajes nativo del selector
            while (!_cancelled && GetMessageW(out var msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessageW(ref msg);
            }

            // 4. Evaluar selección
            if (_cancelled || !TryComputeSelectionRect(out var selRect))
            {
                // Destruimos ventanas antes de reportar cancelación
                DestroyOverlayWindows(surfaces);
                Program.Send(new { type = "ocr", @event = "cancelled" });
                return;
            }

            // Cerrar las ventanas overlay al instante tras soltar el ratón
            DestroyOverlayWindows(surfaces);

            // 5. Recortar la región seleccionada (incluso si cruza varios monitores) y ejecutar OCR
            var ocrPayload = RecognizeSelectionSync(surfaces, selRect, requestedLanguage, available);
            Program.Send(ocrPayload);
            // la captura ampliada y sus versiones pesan varios MB: se sueltan al terminar
            VoiceModule.ForceWorkingSetCleanup();
        }
        catch (Exception ex)
        {
            Program.LogError("Error en OcrModule: " + ex.Message);
            Program.Send(new
            {
                type = "ocr",
                @event = "error",
                error = "ocr_failed",
                message = "No se pudo completar la captura OCR: " + ex.Message,
                availableLanguages = GetAvailableLanguages().Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
            });
        }
        finally
        {
            ActiveWindows.Clear();
            foreach (var s in surfaces) s.Dispose();
            if (prevDpi != IntPtr.Zero) SetThreadDpiAwarenessContext(prevDpi);
            lock (StateLock)
            {
                _overlayThreadId = 0;
                _capturing = false;
                _cancelled = false;
            }
            FullscreenModule.RefreshState();
        }
    }

    private static void DestroyOverlayWindows(List<MonitorSurface> surfaces)
    {
        try { ReleaseCapture(); } catch { }
        foreach (var s in surfaces)
        {
            if (s.Hwnd != IntPtr.Zero)
            {
                ActiveWindows.Remove(s.Hwnd);
                try { DestroyWindow(s.Hwnd); } catch { }
                s.Hwnd = IntPtr.Zero;
            }
        }
    }

    private static object RecognizeSelectionSync(
        List<MonitorSurface> surfaces,
        RECT selRect,
        string requestedLanguage,
        List<OcrLangInfo> available)
    {
        if (!TryResolveEngine(requestedLanguage, available, out var engine, out var usedLang, out var fallbackUsed, out var missingError) || engine is null)
        {
            return new
            {
                type = "ocr",
                @event = "error",
                error = available.Count == 0 ? "ocr_no_language_pack" : "ocr_language_missing",
                requestedLanguage,
                message = missingError,
                availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
            };
        }

        int rawW = selRect.right - selRect.left;
        int rawH = selRect.bottom - selRect.top;
        if (rawW <= 0 || rawH <= 0)
        {
            return new { type = "ocr", @event = "cancelled" };
        }

        int maxDim = (int)Math.Min(2600, OcrEngine.MaxImageDimension);
        int targetW = rawW;
        int targetH = rawH;

        // El OCR de Windows lee mucho mejor letras de ~30-40 px: el texto de una interfaz
        // (12-16 px) se amplía 2-3 veces. Las zonas muy grandes se dejan como están.
        double area = (double)rawW * rawH;
        double wanted = area < 250_000 ? 3.0 : area < 700_000 ? 2.0 : area < 1_400_000 ? 1.5 : 1.0;
        double up = Math.Min(wanted, Math.Min((double)maxDim / rawW, (double)maxDim / rawH));
        if (up > 1.05 && rawW <= maxDim && rawH <= maxDim)
        {
            targetW = Math.Max(1, (int)Math.Round(rawW * up));
            targetH = Math.Max(1, (int)Math.Round(rawH * up));
        }
        else if (rawW > maxDim || rawH > maxDim)
        {
            double down = Math.Min((double)maxDim / rawW, (double)maxDim / rawH);
            targetW = Math.Max(1, (int)Math.Round(rawW * down));
            targetH = Math.Max(1, (int)Math.Round(rawH * down));
        }

        byte[] pixelBytes;
        var screenDc = GetDC(IntPtr.Zero);
        if (screenDc == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());

        IntPtr rawDc = IntPtr.Zero;
        IntPtr rawBmp = IntPtr.Zero;
        IntPtr oldRawBmp = IntPtr.Zero;
        IntPtr dibDc = IntPtr.Zero;
        IntPtr dibBmp = IntPtr.Zero;
        IntPtr oldDibBmp = IntPtr.Zero;

        try
        {
            rawDc = CreateCompatibleDC(screenDc);
            rawBmp = CreateCompatibleBitmap(screenDc, rawW, rawH);
            oldRawBmp = SelectObject(rawDc, rawBmp);

            // Relleno base negro por si la selección toca un hueco virtual entre monitores
            var fillRect = new RECT { left = 0, top = 0, right = rawW, bottom = rawH };
            var blackBrush = CreateSolidBrush(0x00000000);
            try { FillRect(rawDc, ref fillRect, blackBrush); }
            finally { DeleteObject(blackBrush); }

            // Componer desde las capturas congeladas de los monitores que intersectan
            foreach (var surf in surfaces)
            {
                int ix1 = Math.Max(selRect.left, surf.Bounds.left);
                int iy1 = Math.Max(selRect.top, surf.Bounds.top);
                int ix2 = Math.Min(selRect.right, surf.Bounds.right);
                int iy2 = Math.Min(selRect.bottom, surf.Bounds.bottom);
                if (ix2 <= ix1 || iy2 <= iy1) continue;

                BitBlt(
                    rawDc,
                    ix1 - selRect.left,
                    iy1 - selRect.top,
                    ix2 - ix1,
                    iy2 - iy1,
                    surf.BrightDc,
                    ix1 - surf.Bounds.left,
                    iy1 - surf.Bounds.top,
                    Srccopy
                );
            }

            // Convertir a DIB BGRA32 top-down escalado al tamaño óptimo para OcrEngine
            dibDc = CreateCompatibleDC(screenDc);
            var bmi = new BITMAPINFO
            {
                bmiHeader = new BITMAPINFOHEADER
                {
                    biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                    biWidth = targetW,
                    biHeight = -targetH, // top-down
                    biPlanes = 1,
                    biBitCount = 32,
                    biCompression = 0, // BI_RGB
                }
            };
            dibBmp = CreateDIBSection(dibDc, ref bmi, 0, out var bitsPtr, IntPtr.Zero, 0);
            if (dibBmp == IntPtr.Zero || bitsPtr == IntPtr.Zero)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            oldDibBmp = SelectObject(dibDc, dibBmp);

            if (targetW == rawW && targetH == rawH)
            {
                BitBlt(dibDc, 0, 0, targetW, targetH, rawDc, 0, 0, Srccopy);
            }
            else
            {
                SetStretchBltMode(dibDc, Halftone);
                SetBrushOrgEx(dibDc, 0, 0, IntPtr.Zero);
                StretchBlt(dibDc, 0, 0, targetW, targetH, rawDc, 0, 0, rawW, rawH, Srccopy);
            }

            int byteCount = targetW * targetH * 4;
            pixelBytes = new byte[byteCount];
            Marshal.Copy(bitsPtr, pixelBytes, 0, byteCount);
        }
        finally
        {
            ReleaseDcBitmap(dibDc, dibBmp, oldDibBmp);
            ReleaseDcBitmap(rawDc, rawBmp, oldRawBmp);
            ReleaseDC(IntPtr.Zero, screenDc);
        }

        // Asegurar canal alfa opaco (0xFF) y medir si la región tiene contraste/contenido visual
        bool hasVisualContent = PreparePixelsAndCheckContent(pixelBytes);
        // Un margen del color del fondo alrededor: si la zona se ajusta justo al texto, Windows se come
        // las letras pegadas al borde (la primera o la última palabra salían cortadas o no salían).
        (pixelBytes, targetW, targetH) = PadWithBackground(pixelBytes, targetW, targetH, Math.Clamp(Math.Min(targetW, targetH) / 6, 8, 24));

        // Se prueban varias versiones de la imagen (original, gris con contraste y en
        // blanco y negro, siempre con letra oscura sobre fondo claro) y, en modo
        // automático, también el inglés. Gana la lectura que se parece más a texto real.
        var engines = new List<(OcrEngine Engine, OcrLangInfo Lang)> { (engine!, usedLang) };
        if (string.IsNullOrWhiteSpace(requestedLanguage) || string.Equals(requestedLanguage.Trim(), "auto", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var extraTag in new[] { "en-US", "en", "es-ES", "es" })
            {
                if (engines.Count >= 2) break;
                var extra = available.FirstOrDefault(l => string.Equals(l.Tag, extraTag, StringComparison.OrdinalIgnoreCase))
                    ?? available.FirstOrDefault(l => l.Tag.StartsWith(extraTag.Split('-')[0] + "-", StringComparison.OrdinalIgnoreCase));
                if (extra == null || engines.Any(e => SameBaseLanguage(e.Lang.Tag, extra.Tag))) continue;
                try
                {
                    var other = OcrEngine.TryCreateFromLanguage(new Language(extra.Tag));
                    if (other != null) engines.Add((other, new OcrLangInfo(other.RecognizerLanguage.LanguageTag, other.RecognizerLanguage.DisplayName)));
                }
                catch { }
            }
        }

        var variants = BuildOcrVariants(pixelBytes);
        string finalText = "";
        double bestScore = double.NegativeInfinity;
        foreach (var variant in variants)
        {
            foreach (var candidate in engines)
            {
                string text;
                try { text = RecognizeText(candidate.Engine, variant, targetW, targetH); }
                catch { continue; }
                double score = ScoreOcrText(text);
                if (score > bestScore + 0.01)
                {
                    bestScore = score;
                    finalText = text;
                    usedLang = candidate.Lang;
                }
            }
        }

        return new
        {
            type = "ocr",
            @event = "result",
            ok = true,
            text = finalText,
            empty = string.IsNullOrEmpty(finalText),
            language = usedLang.Tag,
            languageName = usedLang.Name,
            fallbackLanguageUsed = fallbackUsed,
            hasVisualContent,
            width = rawW,
            height = rawH,
            availableLanguages = available.Select(l => new { tag = l.Tag, name = l.Name }).ToArray(),
        };
    }

    /// <summary>Añade un borde de pad píxeles del color medio del contorno de la imagen.</summary>
    internal static (byte[] Pixels, int Width, int Height) PadWithBackground(byte[] bgra, int width, int height, int pad)
    {
        if (pad <= 0 || width <= 0 || height <= 0 || bgra.Length < width * height * 4) return (bgra, width, height);
        long sb = 0, sg = 0, sr = 0, n = 0;
        void Add(int x, int y) { int i = (y * width + x) * 4; sb += bgra[i]; sg += bgra[i + 1]; sr += bgra[i + 2]; n++; }
        for (int x = 0; x < width; x++) { Add(x, 0); Add(x, height - 1); }
        for (int y = 1; y < height - 1; y++) { Add(0, y); Add(width - 1, y); }
        byte b = (byte)(sb / n), g = (byte)(sg / n), r = (byte)(sr / n);
        int nw = width + pad * 2, nh = height + pad * 2;
        if (nw > OcrEngine.MaxImageDimension || nh > OcrEngine.MaxImageDimension) return (bgra, width, height);
        var outPx = new byte[nw * nh * 4];
        for (int i = 0; i < outPx.Length; i += 4) { outPx[i] = b; outPx[i + 1] = g; outPx[i + 2] = r; outPx[i + 3] = 255; }
        for (int y = 0; y < height; y++) Buffer.BlockCopy(bgra, y * width * 4, outPx, ((y + pad) * nw + pad) * 4, width * 4);
        return (outPx, nw, nh);
    }

    private static bool SameBaseLanguage(string a, string b)
    {
        string Base(string t) => (t ?? "").Split('-')[0].ToLowerInvariant();
        return Base(a) == Base(b);
    }

    private static string RecognizeText(OcrEngine engine, byte[] bgra, int width, int height)
    {
        using var bitmap = SoftwareBitmap.CreateCopyFromBuffer(
            bgra.AsBuffer(),
            BitmapPixelFormat.Bgra8,
            width,
            height,
            BitmapAlphaMode.Premultiplied);
        var result = engine.RecognizeAsync(bitmap).AsTask().GetAwaiter().GetResult();
        var lines = new List<string>();
        if (result?.Lines != null)
        {
            foreach (var line in result.Lines)
            {
                var lineText = line.Text?.TrimEnd();
                if (!string.IsNullOrWhiteSpace(lineText)) lines.Add(lineText);
            }
        }
        var text = string.Join("\n", lines).Trim();
        if (string.IsNullOrEmpty(text) && !string.IsNullOrWhiteSpace(result?.Text)) text = result!.Text.Trim();
        return text;
    }

    /// <summary>
    /// Versiones de la captura para el OCR: la original, una en gris con el contraste
    /// estirado y otra en blanco y negro (umbral de Otsu). Las dos últimas siempre con
    /// letra oscura sobre fondo claro, que es lo que mejor lee Windows (texto claro sobre
    /// fondo oscuro, letras de colores o sombras de los juegos fallan mucho).
    /// </summary>
    internal static List<byte[]> BuildOcrVariants(byte[] bgra)
    {
        var list = new List<byte[]> { bgra };
        int n = bgra.Length / 4;
        if (n == 0) return list;

        var lum = new byte[n];
        var hist = new int[256];
        for (int p = 0, i = 0; p < n; p++, i += 4)
        {
            int l = (bgra[i] * 29 + bgra[i + 1] * 150 + bgra[i + 2] * 77) >> 8;
            lum[p] = (byte)l;
            hist[l]++;
        }

        // Percentiles 1 % y 99 % para estirar el contraste
        int lo = 0, hi = 255, acc = 0, cut = Math.Max(1, n / 100);
        for (int v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cut) { lo = v; break; } }
        acc = 0;
        for (int v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= cut) { hi = v; break; } }
        if (hi - lo < 16) return list;

        // El color que más se repite es el fondo: si es oscuro, se invierte
        int median = 0; acc = 0;
        for (int v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n / 2) { median = v; break; } }
        bool invert = median < 128;

        var gray = new byte[bgra.Length];
        var stretched = new byte[n];
        double k = 255.0 / (hi - lo);
        for (int p = 0, i = 0; p < n; p++, i += 4)
        {
            int v = (int)Math.Round((lum[p] - lo) * k);
            v = v < 0 ? 0 : v > 255 ? 255 : v;
            if (invert) v = 255 - v;
            stretched[p] = (byte)v;
            gray[i] = gray[i + 1] = gray[i + 2] = (byte)v;
            gray[i + 3] = 255;
        }
        list.Add(gray);

        // Umbral de Otsu sobre la versión estirada
        var h2 = new int[256];
        foreach (var v in stretched) h2[v]++;
        double sum = 0;
        for (int v = 0; v < 256; v++) sum += v * (double)h2[v];
        double sumB = 0, best = -1;
        int wB = 0, threshold = 128;
        for (int v = 0; v < 256; v++)
        {
            wB += h2[v];
            if (wB == 0) continue;
            int wF = n - wB;
            if (wF == 0) break;
            sumB += v * (double)h2[v];
            double mB = sumB / wB, mF = (sum - sumB) / wF;
            double between = (double)wB * wF * (mB - mF) * (mB - mF);
            if (between > best) { best = between; threshold = v; }
        }
        var bw = new byte[bgra.Length];
        for (int p = 0, i = 0; p < n; p++, i += 4)
        {
            byte v = stretched[p] > threshold ? (byte)255 : (byte)0;
            bw[i] = bw[i + 1] = bw[i + 2] = v;
            bw[i + 3] = 255;
        }
        list.Add(bw);
        return list;
    }

    /// <summary>
    /// Qué tanto se parece una lectura a texto real: premia palabras normales y castiga
    /// símbolos sueltos, mayúsculas en medio de una palabra y letras pegadas a símbolos.
    /// </summary>
    internal static double ScoreOcrText(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return 0;
        double score = 0;
        foreach (var raw in text.Split(new[] { ' ', '\n', '\t', '\r' }, StringSplitOptions.RemoveEmptyEntries))
        {
            var word = raw.Trim('.', ',', ';', ':', '!', '?', '¡', '¿', '"', '\'', '(', ')', '[', ']', '«', '»', '“', '”', '…');
            if (word.Length == 0) { score -= 0.5; continue; }
            int letters = 0, digits = 0, odd = 0, caseFlips = 0;
            bool prevLower = false;
            foreach (var c in word)
            {
                if (char.IsLetter(c))
                {
                    letters++;
                    if (char.IsUpper(c) && prevLower) caseFlips++;
                    prevLower = char.IsLower(c);
                }
                else if (char.IsDigit(c)) { digits++; prevLower = false; }
                else if ("-'’/%&@#+=_.,:$€".IndexOf(c) >= 0) { prevLower = false; }
                else { odd++; prevLower = false; }
            }
            int good = letters + digits;
            if (good == 0) { score -= 1 + odd; continue; }
            double w = good - 4.0 * odd - 3.0 * caseFlips;
            if (odd == 0 && caseFlips == 0 && good >= 2) w += 1; // palabra limpia
            if (letters > 0 && digits > 0 && letters + digits > 3) w -= 1;
            if (good == 1 && word.Length == 1 && !char.IsDigit(word[0]) && "aeoyAEOYI".IndexOf(word[0]) < 0) w -= 1;
            score += w;
        }
        return score;
    }

    private static bool PreparePixelsAndCheckContent(byte[] bgra)
    {
        if (bgra.Length < 4) return false;
        byte minLum = 255;
        byte maxLum = 0;

        for (int i = 0; i < bgra.Length; i += 4)
        {
            bgra[i + 3] = 255;
            if ((i & 12) == 0) // muestreo ligero 1 de cada 4 píxeles
            {
                int lum = (bgra[i] + bgra[i + 1] * 2 + bgra[i + 2]) >> 2;
                if (lum < minLum) minLum = (byte)lum;
                if (lum > maxLum) maxLum = (byte)lum;
            }
        }
        return (maxLum - minLum) >= 24;
    }

    internal static bool TryResolveEngine(
        string requestedLanguage,
        List<OcrLangInfo> available,
        out OcrEngine? engine,
        out OcrLangInfo usedLanguage,
        out bool fallbackUsed,
        out string errorMessage)
    {
        engine = null;
        usedLanguage = new OcrLangInfo("", "");
        fallbackUsed = false;
        errorMessage = "";

        if (available.Count == 0)
        {
            errorMessage = "No hay paquetes de idioma OCR instalados en Windows.";
            return false;
        }

        var req = (requestedLanguage ?? "auto").Trim();
        if (string.IsNullOrEmpty(req) || string.Equals(req, "auto", StringComparison.OrdinalIgnoreCase))
        {
            engine = OcrEngine.TryCreateFromUserProfileLanguages();
            if (engine != null)
            {
                usedLanguage = new OcrLangInfo(engine.RecognizerLanguage.LanguageTag, engine.RecognizerLanguage.DisplayName);
                return true;
            }

            // Ninguno de los idiomas de perfil tiene paquete OCR, pero hay otro paquete instalado
            var first = available[0];
            try
            {
                var lang = new Language(first.Tag);
                engine = OcrEngine.TryCreateFromLanguage(lang);
                if (engine != null)
                {
                    usedLanguage = new OcrLangInfo(engine.RecognizerLanguage.LanguageTag, engine.RecognizerLanguage.DisplayName);
                    fallbackUsed = true;
                    return true;
                }
            }
            catch { }

            errorMessage = "Ninguno de tus idiomas de perfil de Windows tiene paquete OCR instalado.";
            return false;
        }

        // Buscar coincidencia exacta o por prefijo base (p. ej. "es" -> "es-MX")
        var matched = available.FirstOrDefault(l => string.Equals(l.Tag, req, StringComparison.OrdinalIgnoreCase))
            ?? available.FirstOrDefault(l => l.Tag.StartsWith(req + "-", StringComparison.OrdinalIgnoreCase))
            ?? available.FirstOrDefault(l => req.StartsWith(l.Tag.Split('-')[0] + "-", StringComparison.OrdinalIgnoreCase));

        if (matched != null)
        {
            try
            {
                var lang = new Language(matched.Tag);
                if (OcrEngine.IsLanguageSupported(lang))
                {
                    engine = OcrEngine.TryCreateFromLanguage(lang);
                    if (engine != null)
                    {
                        usedLanguage = new OcrLangInfo(engine.RecognizerLanguage.LanguageTag, engine.RecognizerLanguage.DisplayName);
                        return true;
                    }
                }
            }
            catch { }
        }

        var installedNames = string.Join(", ", available.Select(l => $"{l.Name} ({l.Tag})"));
        errorMessage = $"Falta el paquete de idioma OCR en Windows para «{req}». Instalados: {installedNames}.";
        return false;
    }

    // -------------------------------------------------------------------------
    // Monitores, superficies congeladas y pintura double-buffered
    // -------------------------------------------------------------------------

    private static List<RECT> EnumerateMonitors()
    {
        var list = new List<RECT>();
        MonitorEnumProc cb = (IntPtr hMon, IntPtr hdc, ref RECT lprc, IntPtr data) =>
        {
            var mi = new MONITORINFO { cbSize = (uint)Marshal.SizeOf<MONITORINFO>() };
            if (GetMonitorInfoW(hMon, ref mi))
            {
                list.Add(mi.rcMonitor);
            }
            return true;
        };
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, cb, IntPtr.Zero);
        GC.KeepAlive(cb);
        return list;
    }

    private static MonitorSurface CreateMonitorSurface(IntPtr screenDc, RECT bounds)
    {
        var surf = new MonitorSurface { Bounds = bounds };
        int w = surf.Width;
        int h = surf.Height;

        surf.BrightDc = CreateCompatibleDC(screenDc);
        surf.BrightBmp = CreateCompatibleBitmap(screenDc, w, h);
        surf.OldBrightBmp = SelectObject(surf.BrightDc, surf.BrightBmp);
        BitBlt(surf.BrightDc, 0, 0, w, h, screenDc, bounds.left, bounds.top, Srccopy | CaptureBlt);

        surf.DimDc = CreateCompatibleDC(screenDc);
        surf.DimBmp = CreateCompatibleBitmap(screenDc, w, h);
        surf.OldDimBmp = SelectObject(surf.DimDc, surf.DimBmp);
        BitBlt(surf.DimDc, 0, 0, w, h, surf.BrightDc, 0, 0, Srccopy);

        // Atenuar DimDc superponiendo negro al ~45% con AlphaBlend (1x1 DIB negro)
        var blackDc = CreateCompatibleDC(screenDc);
        var bmi = new BITMAPINFO
        {
            bmiHeader = new BITMAPINFOHEADER
            {
                biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                biWidth = 1,
                biHeight = -1,
                biPlanes = 1,
                biBitCount = 32,
                biCompression = 0,
            }
        };
        var blackBmp = CreateDIBSection(blackDc, ref bmi, 0, out var blackPtr, IntPtr.Zero, 0);
        if (blackBmp != IntPtr.Zero)
        {
            var oldBlack = SelectObject(blackDc, blackBmp);
            if (blackPtr != IntPtr.Zero) Marshal.WriteInt32(blackPtr, unchecked((int)0xFF000000));
            var blend = new BLENDFUNCTION
            {
                BlendOp = 0, // AC_SRC_OVER
                BlendFlags = 0,
                SourceConstantAlpha = 128, // ~50 %: la zona elegida resalta más
                AlphaFormat = 0,
            };
            AlphaBlend(surf.DimDc, 0, 0, w, h, blackDc, 0, 0, 1, 1, blend);
            SelectObject(blackDc, oldBlack);
            DeleteObject(blackBmp);
        }
        DeleteDC(blackDc);

        surf.BackDc = CreateCompatibleDC(screenDc);
        surf.BackBmp = CreateCompatibleBitmap(screenDc, w, h);
        surf.OldBackBmp = SelectObject(surf.BackDc, surf.BackBmp);
        return surf;
    }

    private static void EnsureOverlayClass()
    {
        if (_classRegistered) return;
        var wndClass = new WNDCLASSEX
        {
            cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
            lpfnWndProc = OverlayWndProcDelegate,
            hInstance = GetModuleHandleW(null),
            hCursor = LoadCursorW(IntPtr.Zero, IdcCross),
            lpszClassName = OverlayClassName,
        };
        var atom = RegisterClassExW(ref wndClass);
        if (atom == 0 && Marshal.GetLastWin32Error() != 1410)
        {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        _classRegistered = true;
    }

    private static IntPtr OverlayWindowProcedure(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        switch (msg)
        {
            case WmEraseBkgnd:
                return new IntPtr(1);

            case WmKeyDown:
                if ((int)wParam == VkEscape)
                {
                    _cancelled = true;
                    _dragging = false;
                    PostQuitMessage(0);
                    return IntPtr.Zero;
                }
                break;

            case WmRButtonDown:
                _cancelled = true;
                _dragging = false;
                PostQuitMessage(0);
                return IntPtr.Zero;

            case WmTimer:
                if ((int)wParam == EscTimerId && (GetAsyncKeyState(VkEscape) & 0x8000) != 0)
                {
                    _cancelled = true;
                    _dragging = false;
                    PostQuitMessage(0);
                }
                return IntPtr.Zero;

            case WmLButtonDown:
                if (GetPhysicalCursorPos(out var startPt))
                {
                    _dragging = true;
                    _dragStart = startPt;
                    _dragCurrent = startPt;
                    _captureOwnerHwnd = hwnd;
                    SetCapture(hwnd);
                    InvalidateAllOverlays();
                }
                return IntPtr.Zero;

            case WmMouseMove:
                if (_dragging && GetPhysicalCursorPos(out var curPt))
                {
                    _dragCurrent = curPt;
                    InvalidateSelection();
                }
                else if (!_dragging && hwnd != _hintHwnd)
                {
                    // la pista se va con el ratón al monitor donde está
                    var old = _hintHwnd;
                    _hintHwnd = hwnd;
                    if (old != IntPtr.Zero) InvalidateRect(old, IntPtr.Zero, false);
                    InvalidateRect(hwnd, IntPtr.Zero, false);
                }
                return IntPtr.Zero;

            case WmLButtonUp:
                if (_dragging)
                {
                    if (GetPhysicalCursorPos(out var endPt)) _dragCurrent = endPt;
                    _dragging = false;
                    ReleaseCapture();
                    if (TryComputeSelectionRect(out _))
                    {
                        PostQuitMessage(0);
                    }
                    else
                    {
                        // un clic sin arrastrar (o una zona diminuta) ya no cierra el selector: sigue abierto
                        _hasLastDirty = false;
                        InvalidateAllOverlays();
                    }
                }
                return IntPtr.Zero;

            case WmCaptureChanged:
                if (_dragging && lParam != _captureOwnerHwnd)
                {
                    _cancelled = true;
                    _dragging = false;
                    PostQuitMessage(0);
                }
                return IntPtr.Zero;

            case WmPaint:
                if (ActiveWindows.TryGetValue(hwnd, out var surf))
                {
                    PaintSurface(hwnd, surf);
                    return IntPtr.Zero;
                }
                break;

            case WmDestroy:
                ActiveWindows.Remove(hwnd);
                break;
        }

        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    private static void InvalidateAllOverlays()
    {
        foreach (var hwnd in ActiveWindows.Keys)
        {
            InvalidateRect(hwnd, IntPtr.Zero, false);
        }
    }

    /// <summary>Repinta solo lo que cambia: la selección anterior y la nueva, con el borde y la etiqueta.</summary>
    private static void InvalidateSelection()
    {
        int x1 = Math.Min(_dragStart.x, _dragCurrent.x), y1 = Math.Min(_dragStart.y, _dragCurrent.y);
        int x2 = Math.Max(_dragStart.x, _dragCurrent.x), y2 = Math.Max(_dragStart.y, _dragCurrent.y);
        // margen para las esquinas, el borde y la etiqueta del tamaño (en píxeles reales, hasta 200 %)
        const int Margin = 90;
        var now = new RECT { left = x1 - Margin, top = y1 - Margin, right = x2 + Margin, bottom = y2 + Margin };
        var dirty = now;
        if (_hasLastDirty)
        {
            dirty.left = Math.Min(dirty.left, _lastDirty.left);
            dirty.top = Math.Min(dirty.top, _lastDirty.top);
            dirty.right = Math.Max(dirty.right, _lastDirty.right);
            dirty.bottom = Math.Max(dirty.bottom, _lastDirty.bottom);
        }
        _lastDirty = now;
        _hasLastDirty = true;
        foreach (var pair in ActiveWindows)
        {
            var b = pair.Value.Bounds;
            var local = new RECT
            {
                left = Math.Max(0, dirty.left - b.left),
                top = Math.Max(0, dirty.top - b.top),
                right = Math.Min(pair.Value.Width, dirty.right - b.left),
                bottom = Math.Min(pair.Value.Height, dirty.bottom - b.top),
            };
            if (local.right > local.left && local.bottom > local.top) InvalidateRect(pair.Key, ref local, false);
        }
    }

    private static bool TryComputeSelectionRect(out RECT rect)
    {
        int x1 = Math.Min(_dragStart.x, _dragCurrent.x);
        int y1 = Math.Min(_dragStart.y, _dragCurrent.y);
        int x2 = Math.Max(_dragStart.x, _dragCurrent.x);
        int y2 = Math.Max(_dragStart.y, _dragCurrent.y);
        rect = new RECT { left = x1, top = y1, right = x2, bottom = y2 };
        return (x2 - x1) >= 6 && (y2 - y1) >= 6;
    }

    private static void PaintSurface(IntPtr hwnd, MonitorSurface surf)
    {
        var ps = new PAINTSTRUCT();
        var hdc = BeginPaint(hwnd, ref ps);
        try
        {
            int w = surf.Width;
            int h = surf.Height;
            var dc = surf.BackDc;
            // Medidas en píxeles lógicos × la escala de esa pantalla (125 %, 150 %…): antes todo se
            // dibujaba en píxeles reales y en pantallas con zoom el borde y los textos se veían diminutos.
            double sc = Math.Max(1.0, GetDpiForWindow(hwnd) / 96.0);
            int S(double v) => Math.Max(1, (int)Math.Round(v * sc));

            // Solo el trozo que cambió (al arrastrar no se repinta el monitor entero)
            var pr = ps.rcPaint;
            if (pr.right <= pr.left || pr.bottom <= pr.top) pr = new RECT { left = 0, top = 0, right = w, bottom = h };
            int pw = pr.right - pr.left, ph = pr.bottom - pr.top;

            // 1. Fondo atenuado
            BitBlt(dc, pr.left, pr.top, pw, ph, surf.DimDc, pr.left, pr.top, Srccopy);

            // 2. La zona elegida se ve con su brillo normal, con un borde blanco, esquinas marcadas y su tamaño
            if (_dragging)
            {
                int x1 = Math.Min(_dragStart.x, _dragCurrent.x);
                int y1 = Math.Min(_dragStart.y, _dragCurrent.y);
                int x2 = Math.Max(_dragStart.x, _dragCurrent.x);
                int y2 = Math.Max(_dragStart.y, _dragCurrent.y);

                int lx1 = x1 - surf.Bounds.left, ly1 = y1 - surf.Bounds.top;
                int lx2 = x2 - surf.Bounds.left, ly2 = y2 - surf.Bounds.top;
                int cx1 = Math.Max(0, lx1), cy1 = Math.Max(0, ly1), cx2 = Math.Min(w, lx2), cy2 = Math.Min(h, ly2);

                if (cx2 > cx1 && cy2 > cy1)
                {
                    BitBlt(dc, cx1, cy1, cx2 - cx1, cy2 - cy1, surf.BrightDc, cx1, cy1, Srccopy);

                    // un hilo oscuro por fuera y el borde blanco: se ve igual sobre fondos claros, oscuros o azules
                    int bw = S(1.5);
                    FrameRect(dc, lx1 - bw - 1, ly1 - bw - 1, lx2 + bw + 1, ly2 + bw + 1, 1, 0x00000000);
                    FrameRect(dc, lx1 - bw, ly1 - bw, lx2 + bw, ly2 + bw, bw, 0x00FFFFFF);

                    // esquinas en L, más gruesas, como al hacer una captura en el iPhone
                    int selW0 = x2 - x1, selH0 = y2 - y1;
                    int arm = Math.Min(S(18), Math.Min(selW0, selH0) / 2 + bw);
                    int th = S(4);
                    if (arm > th)
                    {
                        int ox1 = lx1 - bw - th + bw, oy1 = ly1 - bw - th + bw, ox2 = lx2 + bw + th - bw, oy2 = ly2 + bw + th - bw;
                        FillBox(dc, ox1 - 1, oy1 - 1, ox1 + arm + 1, oy1 + th + 1, 0x00000000);
                        FillBox(dc, ox1 - 1, oy1 - 1, ox1 + th + 1, oy1 + arm + 1, 0x00000000);
                        FillBox(dc, ox2 - arm - 1, oy1 - 1, ox2 + 1, oy1 + th + 1, 0x00000000);
                        FillBox(dc, ox2 - th - 1, oy1 - 1, ox2 + 1, oy1 + arm + 1, 0x00000000);
                        FillBox(dc, ox1 - 1, oy2 - th - 1, ox1 + arm + 1, oy2 + 1, 0x00000000);
                        FillBox(dc, ox1 - 1, oy2 - arm - 1, ox1 + th + 1, oy2 + 1, 0x00000000);
                        FillBox(dc, ox2 - arm - 1, oy2 - th - 1, ox2 + 1, oy2 + 1, 0x00000000);
                        FillBox(dc, ox2 - th - 1, oy2 - arm - 1, ox2 + 1, oy2 + 1, 0x00000000);
                        FillBox(dc, ox1, oy1, ox1 + arm, oy1 + th, 0x00FFFFFF);
                        FillBox(dc, ox1, oy1, ox1 + th, oy1 + arm, 0x00FFFFFF);
                        FillBox(dc, ox2 - arm, oy1, ox2, oy1 + th, 0x00FFFFFF);
                        FillBox(dc, ox2 - th, oy1, ox2, oy1 + arm, 0x00FFFFFF);
                        FillBox(dc, ox1, oy2 - th, ox1 + arm, oy2, 0x00FFFFFF);
                        FillBox(dc, ox1, oy2 - arm, ox1 + th, oy2, 0x00FFFFFF);
                        FillBox(dc, ox2 - arm, oy2 - th, ox2, oy2, 0x00FFFFFF);
                        FillBox(dc, ox2 - th, oy2 - arm, ox2, oy2, 0x00FFFFFF);
                    }

                    // tamaño de la zona, en una pastilla oscura debajo a la derecha (o arriba si no cabe)
                    int selW = x2 - x1;
                    int selH = y2 - y1;
                    if (selW >= 24 && selH >= 14 && w > 0)
                    {
                        var label = $"{selW} × {selH}";
                        int pillH = S(24);
                        int pillW = S(14) + MeasureLabel(dc, label, S(12.5));
                        int px = Math.Clamp(lx2 - pillW, S(8), Math.Max(S(8), w - pillW - S(8)));
                        int py = ly2 + S(10) + pillH <= h - S(8) ? ly2 + S(10) : Math.Max(S(8), ly1 - pillH - S(10));
                        DrawBadge(dc, px, py, pillW, pillH, label, S(12.5), S(12));
                    }
                }
            }
            else if (hwnd == _hintHwnd)
            {
                // la pista, arriba y en el centro del monitor del ratón
                const string hint = "Arrastra sobre el texto que quieres copiar  ·  Esc para cancelar";
                int pillH = S(34);
                int pillW = S(36) + MeasureLabel(dc, hint, S(13.5));
                int px = Math.Max(S(12), (w - pillW) / 2);
                int py = S(22);
                DrawBadge(dc, px, py, pillW, pillH, hint, S(13.5), S(17));
            }

            BitBlt(hdc, pr.left, pr.top, pw, ph, dc, pr.left, pr.top, Srccopy);
        }
        finally
        {
            EndPaint(hwnd, ref ps);
        }
    }

    private static void FillBox(IntPtr dc, int x1, int y1, int x2, int y2, uint color)
    {
        if (x2 <= x1 || y2 <= y1) return;
        var rc = new RECT { left = x1, top = y1, right = x2, bottom = y2 };
        var brush = CreateSolidBrush(color);
        FillRect(dc, ref rc, brush);
        DeleteObject(brush);
    }

    /// <summary>Marco de grosor t por dentro del rectángulo (x1,y1)-(x2,y2).</summary>
    private static void FrameRect(IntPtr dc, int x1, int y1, int x2, int y2, int t, uint color)
    {
        FillBox(dc, x1, y1, x2, y1 + t, color);
        FillBox(dc, x1, y2 - t, x2, y2, color);
        FillBox(dc, x1, y1 + t, x1 + t, y2 - t, color);
        FillBox(dc, x2 - t, y1 + t, x2, y2 - t, color);
    }

    private static IntPtr LabelFont(int px) => CreateFontW(-px, 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI");

    private static int MeasureLabel(IntPtr dc, string text, int fontPx)
    {
        var font = LabelFont(fontPx);
        var old = SelectObject(dc, font);
        var rc = new RECT();
        DrawTextW(dc, text, text.Length, ref rc, DtCalcRect | DtSingleLine);
        SelectObject(dc, old);
        DeleteObject(font);
        return rc.right - rc.left;
    }

    private static void DrawBadge(IntPtr dc, int x, int y, int width, int height, string text, int fontPx, int radius)
    {
        var bgBrush = CreateSolidBrush(0x001E1C1C); // #1C1C1E, el gris oscuro de Michi
        var borderPen = CreatePen(PsSolid, 1, 0x00403A3A);
        var oldBrush = SelectObject(dc, bgBrush);
        var oldPen = SelectObject(dc, borderPen);
        RoundRect(dc, x, y, x + width, y + height, radius * 2, radius * 2);
        SelectObject(dc, oldPen);
        SelectObject(dc, oldBrush);
        DeleteObject(borderPen);
        DeleteObject(bgBrush);

        var font = LabelFont(fontPx);
        var oldFont = SelectObject(dc, font);
        SetBkMode(dc, TransparentBk);
        SetTextColor(dc, 0x00FFFFFF);
        var rc = new RECT { left = x, top = y, right = x + width, bottom = y + height };
        DrawTextW(dc, text, text.Length, ref rc, DtCenter | DtVCenter | DtSingleLine | DtNoClip);
        SelectObject(dc, oldFont);
        DeleteObject(font);
    }

    private static void ReleaseDcBitmap(IntPtr dc, IntPtr bmp, IntPtr oldBmp)
    {
        if (dc != IntPtr.Zero && oldBmp != IntPtr.Zero) SelectObject(dc, oldBmp);
        if (bmp != IntPtr.Zero) DeleteObject(bmp);
        if (dc != IntPtr.Zero) DeleteDC(dc);
    }

    // -------------------------------------------------------------------------
    // Win32 P/Invoke
    // -------------------------------------------------------------------------

    private delegate IntPtr WindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int x, y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int left, top, right, bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO
    {
        public uint cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PAINTSTRUCT
    {
        public IntPtr hdc;
        [MarshalAs(UnmanagedType.Bool)] public bool fErase;
        public RECT rcPaint;
        [MarshalAs(UnmanagedType.Bool)] public bool fRestore;
        [MarshalAs(UnmanagedType.Bool)] public bool fIncUpdate;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] rgbReserved;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WNDCLASSEX
    {
        public uint cbSize;
        public uint style;
        public WindowProc lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        public string? lpszMenuName;
        public string lpszClassName;
        public IntPtr hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public POINT pt;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFO
    {
        public BITMAPINFOHEADER bmiHeader;
        public uint bmiColors;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BLENDFUNCTION
    {
        public byte BlendOp;
        public byte BlendFlags;
        public byte SourceConstantAlpha;
        public byte AlphaFormat;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern IntPtr SetTimer(IntPtr hWnd, IntPtr nIDEvent, uint uElapse, IntPtr lpTimerFunc);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll", EntryPoint = "InvalidateRect")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool InvalidateRect(IntPtr hWnd, ref RECT lpRect, [MarshalAs(UnmanagedType.Bool)] bool bErase);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfoW(IntPtr hMonitor, ref MONITORINFO lpmi);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern ushort RegisterClassExW(ref WNDCLASSEX lpwcx);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateWindowExW(
        uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle,
        int x, int y, int nWidth, int nHeight,
        IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr DefWindowProcW(IntPtr hWnd, uint uMsg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern sbyte GetMessageW(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool TranslateMessage(ref MSG lpMsg);

    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessageW(ref MSG lpMsg);

    [DllImport("user32.dll")]
    private static extern void PostQuitMessage(int nExitCode);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostThreadMessageW(uint idThread, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr LoadCursorW(IntPtr hInstance, IntPtr lpCursorName);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr SetFocus(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr SetCapture(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetPhysicalCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool InvalidateRect(IntPtr hWnd, IntPtr lpRect, [MarshalAs(UnmanagedType.Bool)] bool bErase);

    [DllImport("user32.dll")]
    private static extern IntPtr BeginPaint(IntPtr hWnd, ref PAINTSTRUCT lpPaint);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EndPaint(IntPtr hWnd, ref PAINTSTRUCT lpPaint);

    [DllImport("user32.dll")]
    private static extern int FillRect(IntPtr hDC, ref RECT lprc, IntPtr hbr);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int DrawTextW(IntPtr hdc, string lpchText, int cchText, ref RECT lprc, uint format);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int cx, int cy);

    [DllImport("gdi32.dll")]
    private static extern IntPtr SelectObject(IntPtr hdc, IntPtr h);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteObject(IntPtr ho);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool BitBlt(IntPtr hdc, int x, int y, int cx, int cy, IntPtr hdcSrc, int x1, int y1, uint rop);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool StretchBlt(IntPtr hdcDest, int xDest, int yDest, int wDest, int hDest, IntPtr hdcSrc, int xSrc, int ySrc, int wSrc, int hSrc, uint rop);

    [DllImport("gdi32.dll")]
    private static extern int SetStretchBltMode(IntPtr hdc, int mode);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetBrushOrgEx(IntPtr hdc, int x, int y, IntPtr lppt);

    [DllImport("gdi32.dll", SetLastError = true)]
    private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFO pbmi, uint usage, out IntPtr ppvBits, IntPtr hSection, uint offset);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateSolidBrush(uint color);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreatePen(int iStyle, int cWidth, uint color);

    [DllImport("gdi32.dll")]
    private static extern IntPtr GetStockObject(int i);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool Rectangle(IntPtr hdc, int left, int top, int right, int bottom);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool RoundRect(IntPtr hdc, int left, int top, int right, int bottom, int width, int height);

    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateFontW(int cHeight, int cWidth, int cEscapement, int cOrientation, int cWeight, uint bItalic, uint bUnderline, uint bStrikeOut, uint iCharSet, uint iOutPrecision, uint iClipPrecision, uint iQuality, uint iPitchAndFamily, string pszFaceName);

    [DllImport("gdi32.dll")]
    private static extern int SetBkMode(IntPtr hdc, int mode);

    [DllImport("gdi32.dll")]
    private static extern uint SetTextColor(IntPtr hdc, uint color);

    [DllImport("msimg32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AlphaBlend(IntPtr hdcDest, int xoriginDest, int yoriginDest, int wDest, int hDest, IntPtr hdcSrc, int xoriginSrc, int yoriginSrc, int wSrc, int hSrc, BLENDFUNCTION ftn);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandleW(string? lpModuleName);
}
