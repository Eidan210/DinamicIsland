# Gaming y MODO BESTIA PRO

Abre **Gaming** desde la séptima pestaña o con **Ctrl + Alt + 7**. El panel muestra uso de CPU y GPU, RAM, VRAM, temperatura, consumo y límite de potencia reportado por la GPU. El historial se construye con muestras reales; no representa FPS. La detección utiliza los nombres de procesos de `games_config.json`.

La mascota conserva su dibujo y sus ojos, con auriculares, mando y monitor. Tócala para pasar entre mando, arcade y victoria. Comparte el reloj de animación de la isla y se detiene al ocultarla, pausarla o reducir movimiento.

Cuando el script confirma una sesión activa, la tarjeta Bestia, sus controles, el historial y las luces del equipo del gato pasan de violeta a rojo. Al terminar, recuperan el violeta.

## Invitación al abrir un juego

Notch utiliza el seguimiento de ventanas de WinHelper para reconocer un juego de `games_config.json` al entrar en primer plano. Solo entonces consulta su proceso y hora de inicio, sin activar la telemetría de GPU ni solicitar privilegios.

La isla muestra **Activar Bestia** y **Ahora no**. La invitación dura 30 segundos (el aro de Michi se va gastando); aceptar inicia tu perfil 1 → 3 y solicita UAC. Después del sí, el mismo aviso espera el permiso de Windows y dice si Bestia quedó activo o por qué no, y se va solo a los 3 segundos. Rechazar, dejarla vencer o cambiar a otra aplicación cierra el aviso. No se repite para esa ejecución del juego. Si lo cierras y vuelves a abrir, puede ofrecerlo de nuevo. Los cambios en la lista se detectan sin reiniciar Notch.

El aviso respeta la pausa de la isla y puede mostrarse sobre pantalla completa sin tomar el foco ni abrir el panel. Dictado, llamadas, decisiones de IA y alertas importantes conservan prioridad. Los lanzadores cuyo nombre termina en `Launcher` no generan invitaciones.

## Activar y terminar

Notch busca `MODO_BESTIA_PRO.bat` y su `MODO_BESTIA_PRO.ps1` junto a `games_config.json` en la carpeta `hp config+ (1)` del Escritorio. El botón **i → Cambiar script** permite localizar el BAT si se mueve. La integración admite la versión **11.3** inspeccionada.

**Activar Bestia** solicita permisos mediante UAC de Windows y carga las funciones del PS1. La selección predeterminada equivale a **opción 1 del menú → tecla 3 dentro del monitor**:

- Alto FPS CPU + Anti-Picos: P-cores a 3500 MHz, E-cores a 2700 MHz y EPP 50.
- Desbloqueo de GPU con objetivo de 50 W, sujeto al hardware y al controlador. El consumo y límite medidos se muestran por separado.
- Servicios, prioridades, EcoQoS, preferencias de GPU, ratón y atajos según la configuración del script.

Puede cerrar las aplicaciones configuradas al comenzar. Esas aplicaciones no se reabren al terminar. Los detalles del panel explican este comportamiento antes de activar.

**Terminar sesión** pide al script restaurar el estado guardado. Al cerrar Notch, el trabajador también solicita la restauración. Si Notch se interrumpe, el trabajador comprueba el proceso y su señal de vida; conserva además el mecanismo RunOnce del script. Si la restauración falla parcialmente, se conserva el estado de recuperación y aparece **Recuperar ajustes**. La sesión comparte el mutex del script original para evitar sesiones simultáneas.

Abrir la pestaña solo inicia lectura de telemetría sin permisos de administrador. Al salir de ella, esa lectura se detiene. Una sesión Bestia activa conserva su monitor hasta terminar. Ni el BAT ni el PS1 originales se modifican; el perfil 3 se selecciona en memoria.

## Verificación

`test/gaming.test.js` cubre el controlador, cancelación UAC, señales de parada, recuperación y datos ausentes. `test/gaming-bridge.test.js` ejecuta el adaptador con funciones simuladas que escriben únicamente en una carpeta temporal; no aplica ajustes a Windows. La revisión de Electron está en `out/gaming-review/`.

Las pruebas de desarrollo no activan el perfil real ni reinician servicios/controladores del equipo. La integración de elevación y la aplicación efectiva de los límites requieren una activación explícita desde el panel.

Referencias de las interfaces de lectura y acceso: [NVIDIA SMI](https://docs.nvidia.com/deploy/nvidia-smi/index.html) y [URI de Configuración de Windows](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-settings).
