using System;
using System.IO;
using System.Security;
using Microsoft.Win32;

namespace MichiSetup
{
    internal static class WindowsStartup
    {
        // Matches the AppUserModelID used by Electron and the NSIS ${APP_ID}.
        public const string ValueName = "com.eidancuadros.notch";
        internal const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        internal const string ApprovalKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

        public static bool? ReadState(RegistryKey user = null)
        {
            try { return ReadEnabled(user ?? Registry.CurrentUser); }
            catch (SecurityException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (IOException) { return null; }
        }

        private static bool ReadEnabled(RegistryKey user)
        {
            using (var run = user.OpenSubKey(RunKey))
            {
                if (run == null || String.IsNullOrWhiteSpace(run.GetValue(ValueName) as string)) return false;
            }

            using (var approvals = user.OpenSubKey(ApprovalKey))
            {
                // Follow the same approval states as Electron's Windows login API.
                var approval = approvals == null ? null : approvals.GetValue(ValueName) as byte[];
                return approval == null || approval.Length == 0 || approval[0] == 0 || approval[0] == 2;
            }
        }

        public static bool? Apply(string executable, bool? choice, RegistryKey user = null)
        {
            user = user ?? Registry.CurrentUser;
            try
            {
                if (choice == false)
                {
                    using (var run = user.OpenSubKey(RunKey, true))
                    {
                        if (run != null) run.DeleteValue(ValueName, false);
                    }
                    return false;
                }

                var command = "\"" + executable + "\" --hidden";
                if (!choice.HasValue)
                {
                    // With no choice, update an existing command for a moved installation
                    // while keeping Windows' approval or disabled state intact.
                    using (var run = user.OpenSubKey(RunKey))
                    {
                        var previous = run == null ? null : run.GetValue(ValueName) as string;
                        if (String.IsNullOrWhiteSpace(previous)) return false;
                        if (String.Equals(previous, command, StringComparison.OrdinalIgnoreCase)) return ReadEnabled(user);
                    }
                }
                // The Windows Run key accepts command lines of at most 260 characters.
                if (command.Length > 260) return null;

                using (var approvals = choice == true ? user.OpenSubKey(ApprovalKey, true) : null)
                using (var run = choice == true ? user.CreateSubKey(RunKey) : user.OpenSubKey(RunKey, true))
                {
                    if (run == null) return choice == true ? (bool?)null : false;
                    var previous = run.GetValue(ValueName, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
                    if (!choice.HasValue && !(previous is string)) return false;
                    var changed = !String.Equals(previous as string, command, StringComparison.OrdinalIgnoreCase);
                    var previousKind = previous == null ? RegistryValueKind.String : run.GetValueKind(ValueName);
                    if (changed) run.SetValue(ValueName, command, RegistryValueKind.String);
                    try
                    {
                        // Explicit opt-in re-enables this app in Windows' startup list.
                        if (approvals != null) approvals.DeleteValue(ValueName, false);
                    }
                    catch
                    {
                        if (changed)
                        {
                            if (previous == null) run.DeleteValue(ValueName, false);
                            else run.SetValue(ValueName, previous, previousKind);
                        }
                        throw;
                    }
                }
                return ReadEnabled(user);
            }
            catch (SecurityException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (IOException) { return null; }
        }
    }
}
