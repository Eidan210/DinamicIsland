// =============================================================================
//  MemoryModule.cs — Modo reposo: Michi suelta la RAM que no está usando
// -----------------------------------------------------------------------------
//  Cuando la isla lleva 30 s sin usarse, Electron manda los procesos de Michi
//  y este helper los "recorta" con EmptyWorkingSet: Windows saca de la RAM las
//  páginas que no se tocan. No se pierde nada: si vuelven a hacer falta se
//  recuperan al instante (están en la memoria en espera), así que al usar la
//  isla otra vez todo responde igual.
//
//  Órdenes:
//    trim-memory 1234,5678,…      (los PID de los procesos de Michi)
//    efficiency-on 1234,5678,…    modo eficiencia de Windows (como el botón del
//                                 Administrador de tareas: EcoQoS + prioridad baja)
//    efficiency-off 1234,5678,…   vuelve a lo normal en cuanto usas la isla
// =============================================================================

using System.Diagnostics;
using System.Runtime.InteropServices;

namespace WinHelper;

internal static class MemoryModule
{
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const uint PROCESS_SET_QUOTA = 0x0100;

    public static bool TryRunCommand(string command, string? argument)
    {
        if (command != "trim-memory" && command != "efficiency-on" && command != "efficiency-off") return false;
        var self = Environment.ProcessId;
        foreach (var part in (argument ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!int.TryParse(part, out var pid) || pid <= 0 || pid == self) continue;
            if (command == "trim-memory") Trim(pid);
            else Efficiency(pid, command == "efficiency-on");
        }
        if (command != "trim-memory") return true;
        // el propio helper también se compacta
        VoiceModule.ForceWorkingSetCleanup();
        return true;
    }

    private static void Trim(int pid)
    {
        try
        {
            // solo procesos de Michi (mismo ejecutable que lanzó al helper): nunca toca otros programas
            using var proc = Process.GetProcessById(pid);
            var parent = Process.GetCurrentProcess().Parent();
            if (parent != null && !string.Equals(proc.ProcessName, parent.ProcessName, StringComparison.OrdinalIgnoreCase)) return;
            var handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, false, pid);
            if (handle == IntPtr.Zero) return;
            try { EmptyWorkingSet(handle); }
            finally { CloseHandle(handle); }
        }
        catch { }
    }

    // Modo eficiencia (Windows 11): EcoQoS + prioridad «inactiva», lo mismo que hace el botón
    // «Modo de eficiencia» del Administrador de tareas (allí sale la hojita). Al salir del reposo
    // vuelve a la prioridad normal y sin EcoQoS.
    private static void Efficiency(int pid, bool on)
    {
        try
        {
            using var proc = Process.GetProcessById(pid);
            var parent = Process.GetCurrentProcess().Parent();
            if (parent != null && !string.Equals(proc.ProcessName, parent.ProcessName, StringComparison.OrdinalIgnoreCase)) return;
            var handle = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (handle == IntPtr.Zero) return;
            try
            {
                var state = new PROCESS_POWER_THROTTLING_STATE
                {
                    Version = 1,
                    ControlMask = PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
                    StateMask = on ? PROCESS_POWER_THROTTLING_EXECUTION_SPEED : 0,
                };
                SetProcessInformation(handle, ProcessPowerThrottling, ref state, Marshal.SizeOf(state));
                SetPriorityClass(handle, on ? IDLE_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS);
            }
            finally { CloseHandle(handle); }
        }
        catch { }
    }

    private const uint PROCESS_SET_INFORMATION = 0x0200;
    private const int ProcessPowerThrottling = 4;
    private const uint PROCESS_POWER_THROTTLING_EXECUTION_SPEED = 0x1;
    private const uint IDLE_PRIORITY_CLASS = 0x40;
    private const uint NORMAL_PRIORITY_CLASS = 0x20;

    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_POWER_THROTTLING_STATE
    {
        public uint Version;
        public uint ControlMask;
        public uint StateMask;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetProcessInformation(IntPtr hProcess, int processInformationClass, ref PROCESS_POWER_THROTTLING_STATE processInformation, int processInformationSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetPriorityClass(IntPtr hProcess, uint priorityClass);

    internal static Process? Parent(this Process process)
    {
        try
        {
            var info = new PROCESS_BASIC_INFORMATION();
            if (NtQueryInformationProcess(process.Handle, 0, ref info, Marshal.SizeOf(info), out _) != 0) return null;
            return Process.GetProcessById(info.InheritedFromUniqueProcessId.ToInt32());
        }
        catch { return null; }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_BASIC_INFORMATION
    {
        public IntPtr Reserved1;
        public IntPtr PebBaseAddress;
        public IntPtr Reserved2_0;
        public IntPtr Reserved2_1;
        public IntPtr UniqueProcessId;
        public IntPtr InheritedFromUniqueProcessId;
    }

    [DllImport("ntdll.dll")]
    private static extern int NtQueryInformationProcess(IntPtr processHandle, int processInformationClass, ref PROCESS_BASIC_INFORMATION processInformation, int processInformationLength, out int returnLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inheritHandle, int processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("psapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EmptyWorkingSet(IntPtr hProcess);
}
