# Nova Plan frente a Microsoft Project, segunda ronda

**Estado: aprobado** (2026-11-29): las 8 fases en este orden, sin lectura de `.mpp`. **Las 8 fases están hechas** (2026-11-30, versión 0.0.18); la bitácora está en la sección 6.

## 1. Cómo se comparó

- **Nova Plan 0.0.17** en el navegador (Edge sin ventana): la prueba `scripts/e2e-plan.mjs` (42 de 42) y pruebas
  exploratorias de lo que se hace a diario en Project (teclado, portapapeles, escritura de datos, guardado, vistas e
  impresión), además de la lectura del código.
- **Microsoft Project:** está instalado en este equipo (LTSC 2024 Preview), pero **ha expirado**: al abrirlo muestra el
  aviso y rechaza la automatización. No se ha tocado ese aviso, así que **nada de esta ronda está comprobado con Project**.
  Lo que se dice de él sale de la documentación de Microsoft
  ([vistas](https://support.microsoft.com/en-us/project/choose-the-right-view-of-your-project-schedule),
  [diagrama de Gantt](https://support.microsoft.com/en-us/project/work-with-the-gantt-chart-view),
  [formato de las barras](https://support.microsoft.com/en-us/project/format-the-bar-chart-of-a-gantt-chart-view)) y del
  conocimiento del producto.
- **Contexto:** Project Online se retiró el 30 de septiembre de 2026
  ([aviso de Microsoft](https://techcommunity.microsoft.com/blog/plannerblog/microsoft-project-online-is-retiring-what-you-need-to-know/4450558));
  Project de escritorio sigue. La comparación es con el de escritorio.

## 2. Fallos encontrados

| Fallo | Cómo se comprobó |
|---|---|
| **«FC» se guarda como fin a fin y «CF» como fin a comienzo** (en español son fin-comienzo y comienzo-fin): `1FC+2d` queda `1FF+2d` | En Edge y en el código (`parsePredecessors`) |
| **Un retraso en porcentaje escrito en la tabla se convierte en minutos** (`2FS+50%` → 50 min) | En Edge y en el código |
| **El Gantt se imprime cortado:** de 60 tareas y 13 meses salen unas 20 filas y 4 meses; la tabla va aparte, no al lado | PDF generado |
| **Ctrl+Z mientras se escribe en una celda deshace el proyecto** y deja el editor abierto | En Edge |
| **Ctrl+S mientras se escribe guarda sin lo escrito** | En Edge |
| Cerrar mientras se escribe, en un proyecto ya guardado, no preguntaría | Según el código, sin probar |
| La barra de estado sigue diciendo «Guardado» después de cambiar el proyecto | En Edge |
| Tab al terminar de editar salta fuera de la tabla (al control de zoom) | En Edge |

Los vínculos que alguien haya escrito como «FC» o «CF» **quedaron guardados con otro tipo**; la corrección no puede
distinguirlos de los que se querían así.

## 3. Lo que falta frente a Project

| Área | Falta |
|---|---|
| Escribir datos | Fila en blanco para seguir escribiendo, teclas Insert y Supr, **copiar, cortar y pegar** (también desde Excel; hoy no hay ninguno), rellenar hacia abajo, menú contextual, crear el recurso al escribirlo, duraciones estimadas (`4?`), fechas como `9/3` o `lun 9/3` |
| Tabla | Arrastrar filas, cambiar el ancho de las columnas, mover el divisor entre tabla y gráfico, insertar columnas desde la cabecera, buscar y reemplazar, ortografía |
| Gantt | Estilos y colores de barras, qué texto lleva cada barra, estilos de texto, líneas de cuadrícula, escala de tiempo de varios niveles configurable y zoom continuo, Gantt de seguimiento (hoy la línea base es una raya), líneas de progreso, dibujos y notas sobre el gráfico |
| Vistas | Escala de tiempo (resumen para presentar), Calendario, Organizador de equipo, vista dividida con formulario, inspector de tarea (por qué empieza cuando empieza) |
| Programación | Tareas periódicas e inactivas, programar desde la fecha de fin, actualizar el proyecto y reprogramar lo no hecho, varias tarifas y horas extra, contornos de trabajo, disponibilidad del recurso por fechas |
| Imprimir e informes | Configurar página, escala, encabezados, pies y leyenda, vista previa, informes propios, exportar a Excel, copiar el Gantt como imagen, traer tareas desde Excel o CSV |
| Intercambio | `.mpp` (no se lee); XML de Project **nunca abierto en Project** |
| Plantillas | Proyectos de partida |

Lo que Nova Plan ya hace y se mantiene: minutos y calendarios, los cuatro vínculos, restricciones y fechas límite,
tipos de tarea, nivelación, líneas base, valor ganado, campos con fórmulas, filtros y grupos, red, hojas y gráficos de
recursos, informes, subproyectos, macros y XML de Project.

**Fuera de alcance:** Project Server, Planner y Teams, trabajo simultáneo de varias personas, el modelo de objetos
completo de VBA y Power BI.

## 4. Plan en 8 fases

Cada fase termina con pruebas, e2e con capturas, `LIMITACIONES.md` y `PROGRESO.md`.

1. **Fallos y cimientos.** Los ocho fallos. Los vínculos se aceptan en español (FC, CC, FF, CF) y en inglés (FS, SS,
   FF, SF), que no se pisan, y se muestran según el idioma. Impresión del Gantt completa, repartida en hojas.
2. **Escribir datos como en Project.** Fila en blanco, Insert, Supr, Tab e Intro; copiar, cortar y pegar tareas y
   celdas, con Excel; rellenar; menú contextual; recursos al vuelo; duraciones estimadas y más formas de fecha.
3. **Tabla.** Arrastrar filas, anchos, divisor, insertar columnas, buscar y reemplazar (`find-core`), ortografía
   (`spell-core`).
4. **Gantt.** Estilos de barras y de texto, texto en las barras, cuadrícula, escala de tiempo y zoom, Gantt de
   seguimiento y líneas de progreso.
5. **Vistas nuevas.** Escala de tiempo, Calendario, Organizador de equipo, vista dividida e inspector de tarea.
6. **Programación.** Tareas periódicas e inactivas, programar desde el fin, actualizar y reprogramar, tarifas y horas
   extra, contornos y disponibilidad.
7. **Imprimir, informes e intercambio.** Configurar página con encabezados y leyenda, copiar como imagen, Excel de ida y
   de vuelta (`xlsx-io`), informes propios y XML validado contra el esquema oficial de Microsoft (y con Project si hay
   una versión que funcione).
8. **Plantillas y cierre.** Proyectos de partida, revisión final, versión 0.0.18 e instaladores.

Opcional, aparte: **leer `.mpp`** (solo lectura). Es un formato sin documentación; hacen falta archivos reales hechos con
Project y no se puede copiar código de bibliotecas GPL o LGPL. Sin muestras variadas, no es fiable.

## 5. Decisiones (2026-11-29)

1. **Aprobadas las 8 fases** en este orden.
2. El usuario **instaló Project con licencia** en este equipo (pendiente de reiniciar y de comprobar que responde a la
   automatización). La comparación de la sección 1 se hizo antes, sin él.
3. **La lectura de `.mpp` queda fuera.**

## 6. Bitácora

### Fase 1 (hecha, 2026-11-29): fallos y cimientos
Los ocho fallos de la sección 2, corregidos:

- **Vínculos:** FC, CC, FF y CF (o FS, SS, FF y SF) se aceptan siempre y se muestran en el idioma del programa. En
  Project en español, `1FC+2d` es fin a comienzo (comprobado por automatización).
- **Retraso en porcentaje:** la tabla y el formulario comparten ahora `setPredecessors`, que conserva el vínculo entero.
- **Impresión del Gantt** (`plan/print.ts`): hojas A4 apaisadas, tabla al lado, marcas de tiempo y nombre en cada hoja.
- **Ctrl+Z, Ctrl+Y y Ctrl+Supr** son del cuadro de texto mientras se escribe (`yieldsToTyping` en `core-ui`).
- **Guardar, imprimir y las demás órdenes** recogen antes lo que se está escribiendo; cerrar pregunta.
- **«Guardado»** solo se muestra mientras la pantalla es lo que fue al archivo; un cambio hecho mientras se escribía el
  archivo queda pendiente.
- **Tab y Mayús+Tab** terminan la celda y siguen dentro de la tabla.

De paso: dejar una celda como estaba ya no cambia el proyecto (una fecha no se convierte en restricción), salir de una
casilla de la hoja de recursos sin tocarla no marca cambios, y el teclado se queda en el programa al imprimir.

Pruebas: 4 nuevas en `plan-core`, 1 en `core-ui`, 7 en la aplicación y `scripts/e2e-plan-fixes.mjs` (9), con las
capturas de las hojas revisadas. No probado en la aplicación de escritorio.

**Project en este equipo** (16.0.17528, con licencia): responde a la automatización con VBScript.

### Fase 2 (hecha, 2026-11-29): escribir datos como en Project
Antes se miró en Project (por automatización) cómo nacen las tareas, qué duraciones y fechas acepta y qué hace con un
recurso desconocido.

- **Tabla:** fila en blanco al final, selección de celdas (ratón y teclado) y de tareas enteras, Insert, Supr, F2,
  Intro y Tab, menú contextual (tabla y barras, también Mayús+F10).
- **Portapapeles** (`plan-core/transfer.ts`, `plan/paste.ts`): celdas como texto con tabuladores y tareas enteras con
  sus recursos y calendarios; cortar y pegar mueve conservando vínculos y líneas base. Rellenar hacia abajo.
- **Datos:** recursos creados al escribirlos, duraciones estimadas (`?`), abreviaturas de Project en español y fechas
  como `9/3`, `lun 9/3`, `9 mar`, `hoy` (`plan-core/dates.ts`).
- **Cambios de comportamiento:** Intro termina la celda y baja (antes, sin editar, abría la celda: ahora F2); un nombre
  de recurso desconocido ya no se rechaza; las tareas nuevas son «1d?»; el aviso de proyecto vacío se sustituye por la
  fila en blanco.

Fallos anteriores encontrados y corregidos al probar:

- **Alt+Mayús+flechas** (sangrar y mover) nunca funcionó, tampoco en Forms (mover pregunta) ni en Notes (mover
  párrafo): `core-ui` no reconocía `Up`, `Down`, `Left` y `Right`.
- La grabadora de macros no escribía los campos de las tareas añadidas de golpe, y ponía los recursos nuevos después
  de las tareas que los usaban.
- **XML hacia Project:** sin `ProjectExternallyEdited`, Project dejaba en 0 la duración de las tareas sin sucesora; el
  retraso en porcentaje iba multiplicado por 10 (y se leía dividido por 10). Comprobado en los dos sentidos.

Pruebas: 17 nuevas en `plan-core`, 1 en `core-ui`, 18 en la aplicación y `scripts/e2e-plan-entry.mjs` (15), con las
capturas revisadas. No probado en la aplicación de escritorio.

### Fase 3 (hecha, 2026-11-29): la tabla
- **Disposición** (`Project.layout`): columnas, anchos y divisor van en el archivo, fuera del historial de deshacer.
- **Divisor** y desplazamiento a lo ancho de la tabla (recorte, no un segundo contenedor con barras, para que la
  cabecera siga fija); los números no se mueven y la celda del teclado se mantiene a la vista.
- **Columnas:** ancho por el borde y ajuste al contenido, menú de la cabecera (insertar, ocultar, mover, ancho) y
  orden arrastrando.
- **Arrastrar tareas** por su número (`moveTasks` en `plan-core`), con Esc para cancelar.
- **Buscar y reemplazar** con el panel común (`plan/find-host.ts`) y **ortografía** (`plan/spelling.ts`). El cuadro de
  ortografía de Diagram pasó a ser común (`spell/PlacesSpellDialog.tsx`) y lo usan los dos.

Pruebas: 6 nuevas en `plan-core`, 12 en la aplicación y `scripts/e2e-plan-table.mjs` (12), con las capturas revisadas;
`e2e-diagram-text.mjs` (11) sigue pasando. No probado en la aplicación de escritorio. La apariencia de la tabla
no se ha comparado en Project.

### Fase 4 (hecha, 2026-11-29): el Gantt
- **Pestaña Formato:** negrita, cursiva y formato de las tareas elegidas (se deshace y viaja con la tarea); estilos
  de barra y texto en las barras; estilos de texto; cuadrícula; escala de tiempo; Gantt de seguimiento; línea de
  progreso; holgura; zoom.
- **Dónde se guarda:** el aspecto del diagrama, con la disposición de la tabla (`layout.gantt`, sin deshacer); el
  formato de una tarea, en la tarea (`Task.format`).
- `plan-core/gantt.ts`: ajustes, lectura segura del archivo y geometría del avance en tiempo laborable;
  `plan/timescale.ts`: niveles configurables; `plan/bars.tsx`: dibujo de las barras.
- **Cambios de comportamiento:** el avance se dibuja en tiempo laborable; el diagrama llena siempre el ancho visible
  (si no, el zoom no podía mantener el punto bajo el ratón); los nombres de los meses siguen el idioma del programa.

Pruebas: 6 nuevas en `plan-core`, 16 en la aplicación y `scripts/e2e-plan-chart.mjs` (13), con las capturas
revisadas. El aspecto **no se ha comparado con Project**. No probado en la aplicación de escritorio.

### Fase 5 (hecha, 2026-11-29): vistas nuevas
- **Calendario** (`CalendarView.tsx`): mes con las tareas como barras; arrastrar o flechas las mueven por días.
- **Línea de tiempo** (`Timeline.tsx`): barras, llamadas e hitos elegidos tarea a tarea (`Task.timeline`); copiar y
  guardar como PNG.
- **Organizador de equipo** (`TeamPlanner.tsx`): una fila por persona y las sin asignar; arrastrar reasigna o mueve.
- **Vista dividida** (`TaskDetails.tsx`): formulario de la tarea activa bajo cualquier vista salvo Informes.
- **Inspector de tarea** (`Inspector.tsx`, `plan-core/inspect.ts`): qué decide el comienzo, problemas y acciones que
  los resuelven. `Schedule.taskCalendars` da el calendario con el que se ha programado cada tarea.
- `plan/layout.ts`: carriles, semanas del mes y barras por semana, sin interfaz.

Corregido al probar: los grupos nuevos, puestos delante, plegaban «Escala de tiempo», «Datos» y «Mostrar» de la pestaña
Vista; ahora van detrás de los de siempre.

Pruebas: 9 nuevas en `plan-core`, 10 en la aplicación y `scripts/e2e-plan-views.mjs` (14), con las capturas revisadas.
Las vistas **no se han comparado con Project**. No probado en la aplicación de escritorio.

**Sin explicar:** con aquella primera cinta, `e2e-plan.mjs` cerró tres veces la página de Edge sin ventana («Page
crashed»), en puntos distintos. No se encontró la causa (memoria normal, sin errores en el registro del navegador y no
se repitió en las pasadas instrumentadas). Con la cinta definitiva pasó entero las cinco veces seguidas que se ejecutó.

### Fase 6 (hecha, 2026-11-29): programación
Antes de escribir código se preguntó a Project (16.0.17528, por automatización) cómo programa cada cosa; las fechas,
duraciones y costos que dio son los que esperan las pruebas.

- **Reglas tomadas de Project:** quien sigue a una inactiva se engancha a las predecesoras de esta, con el retraso de
  aquel vínculo y desde el fin o el comienzo del que colgaba; no se desactiva lo que tiene avance; horas extra =
  la duración sale de las horas normales; contornos = porcentaje por décimas de la tarea (la duración se alarga por su
  media, salvo en duración fija); fuera de los periodos de disponibilidad no hay unidades; desde el fin, las tareas van
  tarde y las «lo antes posible» desde el comienzo calculado, y una fecha escrita pone «no después del».
- `plan-core`: `spread.ts` (reparto por días, tarifas y disponibilidad; el costo se calcula día a día), `progress.ts`
  (actualizar y reprogramar), `recurring.ts`, y el programador con inactivas y programación hacia atrás.
- **Interfaz:** órdenes en Tarea, Recurso y Proyecto; cuadros «Tarea periódica», «Actualizar proyecto» e «Información
  del recurso»; horas extra, contorno y tabla de costos en la información de la tarea; «Programar desde» en la del
  proyecto.

**Fallos anteriores corregidos al comparar con Project:**

- El XML llevaba los importes sin multiplicar por 100 (Project leía 100 veces menos, y al revés).
- Un recurso de costo creado en la hoja de recursos no sumaba nada.
- Un recurso de costo o de material no llegaba a Project con su importe o cantidad.
- Una tarea dividida sin avance hecha en Project se importaba sin la división, y la de Nova llegaba sin ella.
- El uso de recursos marcaba en rojo a quien tenía más del 100 % de unidades sin estar sobreasignado.
- Escribir en la columna Recursos o mover una tarea en el organizador borraba cómo trabajaba cada recurso.

**Con Project:** se importaron sus XML (mismas fechas, trabajo y costos; 6 s de diferencia en un contorno) y se
abrieron en él los de Nova. Para que coincidiera hubo que escribir los elementos en su orden, las horas extra
restantes aparte, el trabajo por días en contornos y divisiones, y las tareas divididas sin recursos como una
asignación «sin asignar». Diferencias que quedan: en `LIMITACIONES.md`.

Pruebas: 33 nuevas en `plan-core`, 10 en la aplicación y `scripts/e2e-plan-programming.mjs` (13), con las capturas
revisadas. Los cuadros **no se han comparado** con los de Project. No probado en la aplicación de escritorio.

### Fase 7 (hecha, 2026-11-30): imprimir, informes e intercambio

- **Configurar página** (`page.ts`, guardada en el proyecto): papel, márgenes, escala o «tantas hojas», encabezado y
  pie con campos, leyenda y vista previa. La impresión por hojas sale de esa configuración.
- **Copiar como imagen:** la tabla y el Gantt en un solo dibujo (SVG a PNG), con filas, fechas y leyenda a elegir.
- **Excel** (`excel.ts`, con `xlsx-io`): tareas, recursos y asignaciones. Al volver se aplican **solo las celdas
  cambiadas**, comparando con una hoja oculta que guarda lo que salió; cada una entra como si se escribiera en la tabla,
  así las fechas que solo viajaron no ponen restricciones. También importa CSV y libros ajenos, eligiendo columnas.
- **Informes propios** (`customReports.ts`): cifras, textos, tablas y gráficos en el orden que se quiera; se exportan
  a Excel, CSV y HTML.
- **XML:** contra el esquema publicado por Microsoft (2007) no validaba. Se corrigió: faltaba `CurrencyCode`, había
  elementos fuera de orden (encabezado, excepciones de calendario, resumen del proyecto, atributos extendidos y líneas
  base) y las tasas de materiales usaban un formato no admitido. El esquema es antiguo: los elementos nuevos que escribe
  Project se apartan antes de validar (`scripts/validate-mspdi.ps1`), y aun un XML del propio Project con línea base
  no lo cumple.

**Fallos encontrados en las capturas y corregidos:** la leyenda anunciaba «Hoy» sin estar en el diagrama; la vista
previa de un informe salía gris; un libro de otra copia del proyecto se daba entero por nuevo; la importación contaba
como cambiado lo que no cambiaba.

**Comprobado con Excel** (16.0.20726, por automatización): abre el libro sin reparar, y lo que guarda (sin cambios,
editado y como CSV en UTF-8 y en la codificación de Windows) se importa como se esperaba. **Con Project no:** Office se
actualizó y su automatización dejó de arrancar, así que los XML con estos cambios no se han abierto en él.

Pruebas: 11 nuevas en `plan-core`, las de `excel.test.ts` y `print.test.ts` en la aplicación y
`scripts/e2e-plan-exchange.mjs` (16), con las capturas revisadas. No probado en la aplicación de escritorio ni con una
impresora.

### Fase 8 (hecha, 2026-11-30): plantillas y cierre

- **Proyectos de partida** (`templates.ts`): en blanco, plan sencillo, vivienda, software (con reunión semanal), evento
  (programado desde su fecha), campaña y traslado. Se eligen en el ofrecimiento de una ventana nueva o en Archivo, con
  nombre y fecha; si la ventana ya tiene algo, se abren en otra.
- **Usar un proyecto como partida:** el plan de un archivo, llevado a otra fecha y sin lo que le pasó.
- **Revisión final**, fallos corregidos:
  - En inglés, «Duración» y «Fin» salían como «Time» y «End» (anterior a la ronda). Ahora cada programa puede tener sus
    palabras (`setMessageScope` en `core-ui`); fuera de Plan no cambia nada.
  - Los cuadros de calendarios, campos personalizados, filtros y agrupaciones se dibujaban con el estilo de las barras
    del calendario (nombre de clase repetido desde la fase 5).
  - La tabla y su divisor no mostraban bien el foco del teclado.
  - «1 hojas» y una pestaña que saltaba de línea en Configurar página (visto en la aplicación compilada).
  - `e2e-thesaurus.mjs` y `e2e-app-close.mjs` buscaban un botón quitado en la fase 2.
- **Versión 0.0.18** e instaladores en `instaladores/` (no ejecutados).

Pruebas: 743 en la aplicación y 180 en `plan-core`; los nueve guiones de Plan en Edge (148 comprobaciones), los
generales de la aplicación y los de la aplicación compilada (Plan 7, ventana 18, Diagram 6, Forms 10), con capturas
revisadas. **Sin comprobar con Project** (su automatización sigue sin arrancar) ni con una impresora.

### Comprobación con Project tras el cierre (2026-11-30)

Con Project abierto una vez a mano, su automatización volvió a responder (16.0.20726).

- **Fallo encontrado y corregido:** el XML marcaba como proyecto insertado cualquier subproyecto; al abrirlo, Project
  pedía el archivo `.novaplan` y se quedaba esperando. Ahora solo se marca un `.mpp`.
- **Fase 7:** de los archivos escritos antes y después de sus cambios, Project lee lo mismo.
- **Plantillas:** las seis dan en Project las mismas fechas, duraciones, trabajo, costos y asignaciones.
- **Corregido después:** una tarea con calendario propio podía empezar más tarde en Project, que le exigía además los
  calendarios de sus recursos. Ahora lleva `IgnoreResourceCalendar` (salvo con la opción de esperar a los recursos);
  comprobado en Project y contra el esquema. Los instaladores 0.0.18 se regeneraron.
- **Diferencias que quedan** (anteriores a la fase 7), aisladas quitando una característica cada vez: importe de recurso
  de costo (ya conocido), calendarios de recursos (también con la opción, en una tarea), contorno sobre calendario
  propio, y avance en un proyecto programado desde el fin.

No comprobado: campos personalizados extendidos, informes ni cuadros de Project.
