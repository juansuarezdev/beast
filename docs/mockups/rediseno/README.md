# Mock de rediseño visual

Mock estático, con datos inventados. No toca el código de la app.

## Ver

Abrir `index.html`: muestra todas las pantallas. `index.html?s=sesion-descanso` muestra una
sola a 393×852 (`&y=470` la desplaza).

Capturas PNG (`01`–`08`, más `04b`): `sh capturar.sh` (usa el Chromium headless de Playwright). Hay que
regenerarlas después de cambiar `index.html`.

| Id | Pantalla |
|---|---|
| `inicio` | Entreno del día: semana, pestañas, cabecera, cifras y ejercicios |
| `inicio-completado` | El mismo día terminado y la siguiente sesión |
| `inicio-peso` | Peso corporal |
| `inicio-objetivos` | Objetivos y racha |
| `sesion` | Calentamiento, top set y back-off, serie actual y pendientes |
| `sesion-descanso` | Temporizador de descanso |
| `sesion-listo` | Descanso terminado |
| `sesion-final` | Ejercicios completados, drop set y terminar |

Rutinas, historial en detalle y selector de entreno quedan fuera.

## Decisiones

- **Rojo solo como acento:** día activo, número de ejercicio, bordes de la serie actual, barra
  de descanso y etiquetas del día. Los botones principales van en blanco hueso.
- **Bordes rojos solo en la serie actual**, no en todas: con una mano y a media serie se ve
  de un vistazo qué toca. Completada: fondo plano y check verde. Pendiente: texto gris.
- **Verde solo para completado.** Las flechas ▲/▼ de comparación van en gris.
- **Columnas kg, reps, RIR**, en el orden que ya usa Beast (la referencia pone reps primero).
- **Pestañas Entreno / Peso / Objetivos:** sacan del scroll del entreno el resto de lo que hoy
  hay en Inicio. Entreno cierra con el check-in diario, Peso solo lleva el peso corporal y
  Objetivos lleva objetivos y racha. Beast no tiene «Comida», así que no se inventa.
- **Descanso en grande y abajo**, con la siguiente serie y su carga; al terminar, el botón
  principal marca la serie.
- **Barra de progreso** con un tramo por serie efectiva (el calentamiento no cuenta).
- **Se mantiene** la barra inferior actual (Inicio, Plan, Empezar, Estadísticas, Ejercicios).
- **Simplificado respecto a la app:** el selector de vista (tarjetas, lista, compacta) no
  aparece y los steppers de peso y reps se ven como campos. Al implementarlo, el selector
  puede ir en un menú y los steppers abrirse al tocar el campo.
- **Idioma:** textos en español; la app ya los traduce con `t()`.

## Tipografía y color

DIN Condensed (títulos) y Avenir Next (texto), incluidas en iOS y macOS: el HTML no descarga
nada, pero fuera de Apple se verá con la fuente de reserva. Para producción, una alternativa
libre y más parecida a la referencia es Barlow Condensed + Barlow.

Los colores están como variables CSS al principio de `index.html`.

## Pendiente de comprobar

- Vista en un iPhone real (las capturas salen del Chromium de escritorio).
- Contraste WCAG AA: los colores se eligieron para cumplirlo, pero no se ha medido.
- Áreas táctiles de 44 pt: el número de serie (que abre el menú de la serie) mide 36 pt de
  ancho.
