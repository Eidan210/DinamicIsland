using System.Text;
using System.Text.RegularExpressions;

namespace WinHelper;

internal sealed record CallUiText(string Name, bool Button = false, string Id = "");
internal sealed record DetectedCall(string Status, string Caller);

internal static class CallDetection
{
    public static bool IsCallControl(CallUiText element) => element.Button && (Matches(element.Name, @"\b(answer|accept|contestar|responder|aceptar|atender|decline|reject|rechazar|ignorar|descartar|dismiss|ignore|disconnect|desconectar)\b|join (the )?(voice |video )?call|unirse a (la )?llamada|end (the )?call|hang ?up|colgar|finalizar (la )?llamada|terminar (la )?llamada|leave (the )?call|salir de (la )?llamada") || Matches(element.Id, @"hang.?up|answer.?call|decline.?call"));
    private static string Plain(string value) => new(value.Normalize(NormalizationForm.FormD)
        .Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.NonSpacingMark)
        .Select(char.ToLowerInvariant).ToArray());
    private static bool Matches(string value, string pattern) => Regex.IsMatch(Plain(value), pattern, RegexOptions.CultureInvariant);

    public static DetectedCall? Detect(IReadOnlyList<CallUiText> elements, string title, string app)
    {
        var buttons = elements.Where(e => e.Button).Select(e => e.Name).ToArray();
        var text = string.Join("\n", elements.Where(e => !e.Button).Select(e => e.Name).Prepend(title));
        var answer = buttons.Any(b => Matches(b, @"\b(answer|accept|contestar|responder|aceptar|atender)\b") && !Matches(b, @"mensaje|message|chat|comment|comentario|invite|invitation|solicitud|amistad"));
        var reject = buttons.Any(b => Matches(b, @"\b(decline|reject|rechazar|ignorar|descartar|dismiss|ignore)\b"));
        var incoming = Matches(text, @"incoming (voice |video )?call|llamada (de (voz|video) )?entrante|te esta llamando|is calling( you)?|llamada de .+");
        var join = buttons.Any(b => Matches(b, @"join (the )?(voice |video )?call|unirse a (la )?llamada"));
        var hangup = buttons.Any(b => Matches(b, @"end (the )?call|hang ?up|colgar|finalizar (la )?llamada|terminar (la )?llamada|leave (the )?call|salir de (la )?llamada")) || elements.Any(e => e.Button && Matches(e.Id, @"hang.?up"));
        // Un historial o un mensaje que menciona una llamada no es una llamada entrante.
        var callContext = Matches(text, @"\bcall\b|\bllamada\b") || buttons.Any(b => Matches(b, @"\b(call|llamada|answer|contestar|atender)\b"));
        var ringing = answer && (incoming || reject && callContext) || join && reject && incoming;
        if (app == "Discord" && buttons.Any(b => Matches(b, @"^(disconnect|desconectar)(\b|$)"))) hangup = true;
        if (!ringing && !hangup) return null;

        var caller = elements.FirstOrDefault(e => !e.Button && Matches(e.Id, @"caller|contact.?name|display.?name"))?.Name ?? "";
        if (caller.Length == 0)
        {
            foreach (var line in elements.Where(e => !e.Button).Select(e => e.Name).Prepend(title))
            {
                var from = Regex.Match(line, @"(?:incoming (?:voice |video )?call from|llamada (?:entrante )?de)\s+(.+)", RegexOptions.IgnoreCase);
                var calling = Regex.Match(line, @"^(.+?)\s+(?:te est[aá] llamando|is calling(?: you)?)", RegexOptions.IgnoreCase);
                if (from.Success || calling.Success) { caller = (from.Success ? from : calling).Groups[1].Value;break; }
            }
        }
        if (caller.Length == 0 && elements.Count(e => !e.Button) < 16)
            caller = elements.FirstOrDefault(e => !e.Button && e.Name.Length is > 0 and <= 80 && Plain(e.Name) != Plain(app) &&
                !Matches(e.Name, @"call|llamada|whatsapp|teams|discord|zoom|skype|telegram|slack|enlace movil|phone link|cifrad|encrypt|microfono|camera|camara|audio|video|aceptar|rechazar|responder|contestar|atender|desconocido|unknown|notification|notificacion"))?.Name ?? "";
        caller = new string(caller.Where(c => !char.IsControl(c)).Take(100).ToArray()).Trim();
        return new DetectedCall(ringing ? "ringing" : "active", caller);
    }
}
