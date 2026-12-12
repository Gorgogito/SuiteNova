# Nova Calc frente a Microsoft Excel, tercera ronda

**Estado: aprobado** (2026-12-11): las 8 fases en este orden y con este alcance. **Fase 1 hecha** (2026-12-11); la bitácora está en la sección 6.

## 1. Cómo se comparó

- **Nova Calc 0.0.19** en el navegador (Edge sin ventana): capturas de las 9 pestañas de la cinta, el menú contextual, el
  cuadro de fórmulas con autocompletado y pruebas de teclado y ratón sobre la cuadrícula.
- **Microsoft Excel 16.0 (compilación 20809)**, instalado en este equipo y **automatizable** (VBScript con `cscript`,
  instancia propia y archivos nuevos en la carpeta temporal). Se usó para dos cosas:
  1. **678 fórmulas** evaluadas en Excel y en el motor de Nova con los mismos datos, y comparadas una a una.
  2. Un libro creado en Excel con tabla, formatos condicionales, validaciones, nombres, matriz, combinada, agrupación,
     comentario, vínculo, minigráfico, gráfico combinado con tendencia, tabla dinámica, segmentación y hoja oculta,
     guardado como `.xlsx` y leído con el lector de Nova.
- **Límite de esta Excel:** no conoce las funciones más nuevas (`TEXTBEFORE`, `TAKE`, `HSTACK`, `MAP`, `LAMBDA`…): las
  devuelve como error. Esas funciones **no se pudieron contrastar** y no cuentan como diferencia.
- Lo que no se midió y se dice por conocimiento del producto está marcado como «sin medir».

## 2. Funciones: el motor está muy cerca

El motor tiene 494 nombres de los ~518 de Excel. De las 678 fórmulas, 79 salieron distintas; tras descartar lo que es de
la propia Excel (versión antigua, separadores y símbolo de moneda según el idioma, el último decimal de redondeo, fórmulas
que Excel rechaza al escribirlas), **los fallos reales del motor son estos**:

| Fallo | Excel | Nova |
|---|---|---|
| `(0.1+0.2)-0.3` | `0` | `5.55E-17` |
| `0.1+0.2=0.3` | `VERDADERO` | `FALSO` |
| `"é">"f"`, `"ñ"<"o"` (comparar texto con acentos) | respeta el idioma: `FALSO`, `VERDADERO` | orden por código: al revés |
| `MATCH("é",{"e","f"},1)` | 1 | 2 (mismo origen que el anterior) |
| `CEILING.MATH(-2.5,2,1)` y `FLOOR.MATH(-2.5,2,1)` (tercer argumento) | `-4` y `-2` | `#¡VALOR!` |
| `WEEKNUM(45000,21)` (sistema ISO) | 11 | 12 |
| `POWER(-8,1/3)` y `(-8)^(1/3)` (raíz impar) | `-2` | `#¡NUM!` |
| `UPPER("straße")` | `STRAßE` | `STRASSE` |
| `CHAR(128)` (Windows-1252) | `€` | carácter de control |
| `TYPE({1,2})` | 64 | 1 |
| `SMALL({1,2,3},1.9)` | 1 (trunca k) | 2 |
| `AND(TRUE,1,"x")` | `VERDADERO` | `#¡VALOR!` |
| `INT(8.9999999999999999)` (Excel corta el literal a 15 cifras) | 8 | 9 |
| `COUNT(1,"1",TRUE,"a",,D1)` | 4 | 3 |
| `AGGREGATE(4,6,A1:A8/(A1:A8<9))` (la forma matricial solo vale para 14 a 19) | `#¡VALOR!` | 6 |
| `RATE(10,-100,0)` | `#¡NUM!` | -2 |
| `MATCH(2,{3,2,1})` (búsqueda binaria sobre datos sin ordenar) | 2 | 3 |

Los dos primeros importan mucho: en Excel una resta que debería dar cero da cero, y en una hoja de cuentas Nova enseñaría
`5,55E-17`. Faltan además estas funciones: `AMORDEGRC`, `AMORLINC`, `ODDFPRICE`, `ODDFYIELD`, `ODDLPRICE`, `ODDLYIELD`,
`FORECAST.ETS` (y sus tres derivadas), `GROUPBY`, `PIVOTBY`, `IMAGE`, `WEBSERVICE`, `FILTERXML`, `BAHTTEXT`,
`ISOMITTED`. (`PY`, `COPILOT`, `STOCKHISTORY`, `RTD`, `CALL`, `REGISTER.ID`, `EUROCONVERT` dependen de servicios o de
complementos y no se harán.)

## 3. Fallos de uso, medidos en la aplicación

- **Escribir una fecha deja la celda en `#######`:** Excel ensancha la columna sola. Lo mismo con números largos.
- **Alt+Intro** mete el salto de línea pero no activa «Ajustar texto» (la celda muestra solo la primera línea).
- **Atajos que no hacen nada:** F4 (alternar referencia absoluta al editar), Ctrl+A (seleccionar todo), Ctrl+; y
  Ctrl+Mayús+: (fecha y hora), Ctrl+Intro (rellenar la selección), Ctrl+Alt+V (pegado especial).
- **Ctrl+Mayús+Intro** crea una fórmula dinámica en vez de una matricial heredada `{=…}`; al guardar y abrir en Excel
  cambia de naturaleza.
- **Pegar solo lee texto plano:** lo que se copia de Excel o de una página web llega sin formato.
- **Menú contextual de celda corto** (sin pegado especial, insertar celdas, filtrar, comentario, formato rápido, hipervínculo).
- Sin medir: arrastrar para mover celdas, comprobación de errores con el triángulo verde, referencias con colores al editar.

## 4. Lo que Excel tiene y Nova Calc no (por pestaña)

**Inicio.** Copiar formato · Estilos de celda · Dar formato como tabla · Pegado especial completo (operaciones, omitir
blancos, vincular) · Orientación del texto · Rellenar: series, justificar, entre hojas · Buscar y seleccionar: *Ir a
especial* · Insertar y eliminar celdas con desplazamiento · mini barra de formato.

**Insertar.** Gráficos recomendados y galería de tipos por familias · gráfico dinámico · tablas dinámicas recomendadas ·
escala de tiempo · símbolo · encabezado y pie · objeto incrustado.

**Fórmulas.** Auditoría (rastrear precedentes y dependientes, evaluar fórmula, comprobación de errores, ventana de
inspección) · bibliotecas de funciones por categoría · crear nombres desde la selección · opciones de cálculo
(manual, iterativo) · estilo R1C1 · **ayuda de argumentos al escribir** y referencias con colores · funciones del
apartado 2.

**Datos.** Texto en columnas · Relleno rápido · Consolidar · Análisis de hipótesis (Buscar objetivo, Administrador de
escenarios, Tabla de datos) · Previsión · **Esquema** (agrupar, desagrupar, subtotales; ni siquiera existe en el modelo
de datos: la agrupación de un `.xlsx` se pierde al abrir) · Filtro avanzado · Solver · importar desde texto o CSV con
asistente.

**Revisar y Vista.** Vista previa de saltos de página · Vista Diseño de página · Dividir · Nueva ventana y Organizar ·
Ver en paralelo · Vistas personalizadas · mostrar u ocultar barra de fórmulas, encabezados y regla · Zoom a la
selección · ocultar y mostrar hojas desde la pestaña · agrupar hojas · mover o copiar hojas a otro libro.

**Archivos.** Abrir `.xls`, `.xlsb`, `.ods`; abrir `.xlsm` sin ejecutar el VBA; tablas dinámicas de Excel (hoy se abren
como valores); segmentaciones de Excel (hoy se descartan con un aviso); asistente de importación de CSV.

## 5. Plan propuesto (8 fases)

Cada fase cierra con pruebas, e2e, comparación con Excel donde se pueda, capturas, `LIMITACIONES.md`, README y versión.

1. **Cálculo igual que Excel** (apartado 2): suma y resta con el «ajuste a cero» de Excel, comparación a 15 cifras,
   orden de texto con acentos, las funciones con diferencias y las funciones que faltan salvo las de servicios.
2. **Uso diario** (apartado 3): ensanchar columna al escribir, Alt+Intro, los atajos, matricial heredada, pegar con
   formato desde Excel y la web, menú contextual completo y mini barra.
3. **Edición y estilos:** Pegado especial, Copiar formato, Estilos de celda, Formato como tabla, Ir a especial, insertar y
   eliminar celdas con desplazamiento, orientación, series de Rellenar.
4. **Fórmulas:** auditoría con flechas, evaluar fórmula, comprobación de errores, ventana de inspección, ayuda de
   argumentos, colores de referencias, cálculo manual e iterativo, R1C1, bibliotecas de funciones.
5. **Datos:** esquema (modelo, lectura y escritura `.xlsx`), subtotales, texto en columnas, Relleno rápido, consolidar,
   Buscar objetivo, escenarios, tabla de datos, previsión, filtro avanzado, importar texto.
6. **Vista y hojas:** saltos de página, diseño de página, dividir, nueva ventana, en paralelo, vistas personalizadas,
   ocultar y agrupar hojas, mover o copiar a otro libro.
7. **Gráficos y dinámicas:** galería de gráficos recomendados, gráfico dinámico, escala de tiempo, segmentaciones de
   Excel al abrir, campos calculados y mostrar valores como porcentaje (por medir antes en las dinámicas).
8. **Archivos de Excel:** lector de `.xls` y `.xlsb`, tablas dinámicas nativas, comprobar con Excel real lo que Nova
   escribe (gráficos, `chartex`, x14, protección, tendencias, formas: hasta hoy **nada de eso se ha abierto en Excel**),
   corregir lo que Excel rechace, versión e instaladores.

**No se hará, y se dirá en la aplicación:** Power Query y el modelo de datos, tipos de datos vinculados (Acciones,
Geografía), Copilot y `PY`, mapas 3D, ejecutar VBA real, conexiones ODBC. **Solver:** solo una versión propia
(programación lineal y no lineal sencilla), no el de Excel; se decide en la fase 5 si compensa.

## 6. Bitácora

### Fase 1: cálculo igual que Excel (hecha, 2026-12-11, sin commit)

- **Motor** (`packages/calc-engine`): `numeric.ts` (ajuste a cero y raíces impares), `snapRoot` en `evaluator.ts` (solo el último paso de la
  fórmula, y `SUMA`), comparación a 15 cifras y orden por idioma en `coerce.ts`, `ENTERO` a 15 cifras, literales de 15 cifras
  (`parser.ts`), `CEILING.MATH`/`FLOOR.MATH`, `NUM.DE.SEMANA` 21, `MAYUSC`/`MINUSC`, `CARACTER`/`CODIGO` en Windows-1252,
  `TIPO` 64, `K.ESIMO.MAYOR`/`MENOR`, `Y`/`O` con texto. Funciones nuevas en `financial2.ts` (amortización francesa y
  cupones irregulares) y `extra.ts` (`TEXTOBAHT`, `XMLFILTRO`); nombres en español comprobados con `FormulaLocal` de Excel.
- **Aplicación:** `Ordenar` usa el mismo orden de texto que Excel (sin números dentro del texto); documentación de las funciones
  nuevas en `functionDocs.ts`.
- **Cómo se midió:** unas 1.280 fórmulas en Excel y en el motor (baterías en el scratchpad); las diferencias que sobraban y las
  que quedan están en `docs/LIMITACIONES.md`, apartado «Cálculo frente a Excel».
- **Hallazgo de la medición:** Excel ajusta a cero solo el último paso de la fórmula (`0,1+0,2-0,3+0` conserva 5,55E-17); el
  ENTERO trabaja a 15 cifras; `K.ESIMO.MAYOR(k)` equivale a `MENOR(n-k+1)` con la fracción cortada.
- **Pruebas:** `excel-parity.test.ts` (17, con valores medidos en Excel); calc-engine 285, xlsx-io 98, apps/suite 745, todo en verde;
  e2e-calc completo en verde.
- **No hecho en la fase:** `FORECAST.ETS`, `GROUPBY`, `PIVOTBY`, `ISOMITTED`, `IMAGE`, `WEBSERVICE` (motivos en LIMITACIONES);
  primer periodo largo de `PRECIO.PER.IRREGULAR.1`.

### Fase 2 — Uso diario (hecha, sin commit)

- `doc.ts`: `widenForEntry` (ensancha la columna sin ancho propio), `commitEdit` con `{array, fill}`, `fillSelectionFrom`, `enterNow`/`nowText`, `isLegacyArray`, `isOwnClip`, `clipHtml`, `paste(…, html)` y `mergeRectPatches`.
- Motor: `FormulaInfo.cse` y `CellSnap.cse` se conservan al renombrar, formatear, mover y deshacer; `Workbook.setArrayInput`. xlsx-io: lectura y escritura de `t="array"` sin `cm` como heredada.
- UI: `CellEditor` (F4, Ctrl+;, Ctrl+Mayús+:, Ctrl+Intro, Ctrl+Mayús+Intro), `GridView` (Ctrl+A, Ctrl+;, pegado y copia con HTML), `FormulaBar` (llaves), `CalcApp` (menú de celda y fila de formato rápido).
- Módulos nuevos: `refcycle.ts` y `htmlclip.ts`, con pruebas; `daily.test.ts` (8), `array-cse.test.ts` en xlsx-io y `scripts/e2e-calc-daily.mjs` (9 comprobaciones en el navegador, con capturas).
- Verificado: `apps/suite` 761 pruebas en verde, tipos limpios, e2e de Calc, objetos, comentarios y protección en verde. Captura real del menú y del ensanchado revisadas. Hallazgo: Ctrl+; dejaba `#######`; corregido.
- Pendiente de comprobar con Excel real: pegar desde Excel de verdad (la prueba usa el HTML que Excel escribe, no el portapapeles del sistema).

### Fase 2, mejoras posteriores (sin commit)

- General según el ancho: `generalFit` en `format.ts` (regla medida en Excel con anchos de 4 a 16 caracteres; 26 casos en `format.test.ts`); `doc.display` la aplica y `widenForEntry` ya no ensancha por resultados de fórmula (Excel tampoco).
- Pegar y copiar HTML con bordes (`cssBorder`). Anchos de columna: no se copian, como en Excel.
- Matricial heredada: llaves y fórmula del rango en cada celda hija; editar una parte avisa y no abre el editor.
- Comprobado en la interfaz real: `=1/3` → 0,333333; `=123456789*10` → 1,23E+09; la celda hija muestra `{=A1:A2*2}` y avisa al editarla. Pruebas: apps/suite 764, calc-engine 311, e2e de Calc y de uso diario en verde.

### Fase 3 — Edición y estilos (hecha, sin commit)

- Pegado especial: `PasteOptions` y `pasteCell`/`pasteExtras` en `doc.ts`; diálogo en `dlg-edit.tsx`; Ctrl+Alt+V.
- Copiar formato: `painter` en el documento, gancho en `mouseup` de `GridView`.
- Insertar y eliminar celdas: `adjustForCellShift` (calc-engine, `formula.ts`) y `CalcDoc.shiftCells`; las referencias y los rangos se ajustaron igual que Excel en las cuatro mediciones hechas (insertar abajo y a la derecha, eliminar arriba).
- Ir a especial: `gotospecial.ts` con 14 tipos.
- Orientación: `Style.rotation` (-90 a 90, 255 apilado), dibujo en `render.ts`, impresión en `print.ts`, xlsx `textRotation`.
- Series: `seriesAfter`/`seriesCountFor` en `series.ts`; hacia arriba, a la izquierda y justificar en `doc.ts`. Medido en Excel: mes desde 31-ene (29-feb, 31-mar, 30-abr), año desde 29-feb (28-feb), laborables, geométrica con límite 100 (hasta 64) y lineal -3 con límite 0.
- Estilos de celda: `cellstyles.ts` (36 estilos); Dar formato como tabla reutiliza el diálogo de crear tabla.
- Cinta: Copiar formato en Portapapeles; Orientación (icono) en Alineación; Dar formato como tabla y Estilos de celda en Estilos; Series, Hacia arriba, A la izquierda y Justificar en Rellenar; Ir a especial en Buscar.
- Verificado: apps/suite 794 pruebas, calc-engine 311, xlsx-io 100; tipos limpios; e2e de Calc, uso diario, edición (7 comprobaciones nuevas con capturas), objetos, comentarios y protección en verde.

### Fase 4 — Fórmulas (hecha, sin commit)

- Motor: `Workbook.calc` (`CalcOptions`: modo, iteración, F1C1), modo manual con `stale`/`written`, iteración sobre los ciclos y las celdas que se refieren a sí mismas, `circularRefs`, `needsCalculation`; `evaluateAst`; módulos `evalsteps.ts` y `r1c1.ts`; `PrintOptions.origin`.
- Excel medido: iteración (contador a 100, convergencia de dos celdas, tope de 10 iteraciones con `C1*2+1` → 1023, cambio máximo 1000 → una sola iteración), manual (la celda nueva se calcula, las demás esperan), ciclo sin iterar → 0, `Range.Errors` (reglas 1, 3, 4, 5 y 6) y `FormulaR1C1` en ambos sentidos.
- xlsx: `calcPr calcMode iterate iterateCount iterateDelta refMode` (lectura y escritura).
- Interfaz: `audit.ts` (flechas), `errcheck.ts` (reglas), `dlg-formulas.tsx` (opciones, evaluar, comprobación, inspección), `commands-formulas.ts`, `FunctionLibrary.tsx`, `argshelp.ts`, `refcolors.ts`; el editor pinta los colores con un espejo bajo el textarea transparente.
- Verificado: apps/suite 808 pruebas, calc-engine 321, xlsx-io 102; tipos limpios; e2e de Calc, uso diario, edición, fórmulas (10 comprobaciones con capturas), objetos, comentarios y protección en verde.

### Fase 4 — cierre de diferencias (sin commit)

- Flechas: `arrowSegs` y `followArrow` (doble clic), nombres definidos y `tref` en `precedentsOf`. Evaluar: `evalStepInto`. Cálculo: `recalcSheet`. F1C1: cuadro de nombres y `goTo`. Bibliotecas: todas las funciones del registro.
- Errores: `ErrorTag.tsx` (etiqueta), `CheckOptionsDialog`, `Sheet.audit` con `audit-io.ts` (`cellWatches`, `ignoredErrors`). Excel 16 abre el archivo de prueba y aplica modo manual, iteración, F1C1, 2 inspecciones y 2 errores omitidos.
- Verificado: apps/suite 809 pruebas, calc-engine 322, xlsx-io 103; e2e de Calc, uso diario, edición, fórmulas (14 comprobaciones), objetos, comentarios y protección en verde.

### Fase 5 — Datos (hecha, sin commit)

- Texto en columnas e Importar texto: `textsplit.ts` (motor puro, 5 pruebas contra `Range.TextToColumns`), `dlg-split.tsx`, `CalcDoc.writeGrid`.
- Esquema: `calc-engine/src/outline.ts` (`Sheet.outline`, agrupar, niveles, grupos), margen dibujado en `render.ts` (`outlineItems`/`outlineHit`, `Layout.gutterW/gutterH`), xlsx en `reader.ts`/`writer.ts`. Excel 16 lee niveles, resumen arriba y columna a la derecha.
- Subtotal: `subtotal.ts` (plan de filas) + `CalcDoc.applySubtotals/removeSubtotals`; medido con `Range.Subtotal` (etiquetas, niveles 3/2/1, fórmulas, resumen arriba). `Host.isSubtotal`: SUBTOTAL ignora subtotales anidados (antes se contaban dos veces).
- Filtro avanzado: `advfilter.ts` + `matchingRecords` (compartido con las funciones D*); `Sheet.advanced`, medido con `Range.AdvancedFilter`.
- Relleno rápido, Buscar objetivo, Consolidar y previsión lineal: `whatif.ts` (puro, con pruebas; Excel medido para Flash Fill y GoalSeek).
- Tabla de datos y escenarios: `datatable.ts`, `Workbook.refreshDataTables` (gancho en `CalcDoc.run`), `whatif-io.ts` (`f t="dataTable"` y `scenarios`); Excel 16 abre el archivo con `=TABLA(A1,A2)`, el escenario y los valores.
- Interfaz: `dlg-outline.tsx`, `dlg-whatif.tsx`, `commands-data.ts`, `messages-data.ts`; cinta Datos: Esquema, Previsión (Análisis de hipótesis, Hoja de previsión), Texto en columnas, Relleno rápido, Consolidar, Importar texto, Filtro avanzado.
- Verificado: apps/suite 830 pruebas, calc-engine 337, xlsx-io 105; tipos limpios; e2e de Calc, uso diario, edición, fórmulas, objetos, comentarios, protección y `e2e-calc-data.mjs` (13 comprobaciones con capturas).

### Fase 6 — Vista y hojas (hecha, sin commit)

- `Sheet.state`/`showHeadings` (xlsx `state`, `showRowColHeaders`); `CalcDoc`: `hideSheet/unhideSheet/moveCopySheet`, `viewMode`, vistas personalizadas, `duplicateSheet` ampliado.
- Dibujo: `drawPageBreakPreview` en `render.ts` (usa `layoutPrint`), `Layout` sin encabezados.
- Interfaz: `dlg-view.tsx`, `commands-view.ts`, `messages-view.ts`, menú de pestañas; cinta Vista: Vistas del libro, Hojas, Ampliar, Mostrar.
- Verificado: apps/suite 831 pruebas, calc-engine 337, xlsx-io 106; e2e de Calc y `e2e-calc-view.mjs` (7 comprobaciones con capturas).
- Cierre de «lo que faltaba»: Dividir (`Sheet.split`, `Layout.paneW/baseX`, paneles con desplazamiento propio, barras arrastrables, xlsx `<pane state="split">` comprobado en Excel 16), Agrupar hojas (`CalcDoc.group`, `Workbook.mirrorPatch`), Diseño de página (`PageLayoutView`, solo lectura), vistas personalizadas en el archivo (`customWorkbookViews`/`customSheetViews` + parte propia). Sigue sin hacerse En paralelo (ver LIMITACIONES).

### Fase 7 — Gráficos y dinámicas (hecha, sin commit)

- Motor: `pivotcalc.ts` (campos calculados), `pivot.ts` (mostrar valores como a lo largo de un campo, `dateRanges`), `timeline.ts` y `Workbook.timelinePeriods/setTimelineRange/pivotDateFields`, `ChartDef.pivotId` y `pivotChartRefs` (gráfico dinámico que se rehace en `renderPivot`).
- Interfaz: `dlg-recommend.tsx` y `chart-recommend.ts`, `dlg-timeline.tsx`, `TimelineView` en `ObjectLayer`, `PivotCalcFieldDialog` y valores extendidos en `dlg-pivot.tsx`, cinta de tabla dinámica (Cálculos, Gráfico dinámico, escala de tiempo).
- Archivo: segmentaciones de tablas de Excel se leen (`importTableSlicers` en el lector); lo propio (campos calculados, escalas de tiempo, gráficos dinámicos) va en la parte propia.
- Medición con Excel 16 (VBScript): los 14 cálculos de «Mostrar valores como» con filas Región > Producto y columna Año; `pivot-show.test.ts` reproduce las cifras.
- Verificado: pruebas calc-engine 349, xlsx-io 109, apps/suite 835; `e2e-calc-pivot2.mjs`.

### Fase 8 — Archivos de Excel (hecha, sin commit)

- Lectores nuevos en `packages/xlsx-io`: `ods.ts`, `xlsb.ts`, `xls.ts` (+ `cfb.ts`, contenedor OLE, y `sink.ts`, destino común), `open.ts` (`readWorkbook`, reconoce el formato por el contenido). `CalcApp` abre con `readWorkbook` y los filtros de Abrir los listan.
- Tablas dinámicas: `pivot-io.ts` (leer definiciones nativas y su caché) y `pivot-write.ts` (escribir caché, registros y tabla con `refreshOnLoad`); segmentaciones de dinámicas en `reader.ts`.
- Comprobado con Excel 16 (VBScript): 37 tipos de gráfico escritos por Nova se abren sin error; libros en `.xls`/`.xlsb`/`.ods`/`.xlsm` generados por Excel se leen igual que el `.xlsx`; dinámicas escritas por Nova se abren como dinámicas (hallazgo: con varios campos de valores y sin columnas hay que dejar `-2` en `colFields`; con `-2` en filas Excel exige `dataOnRows`).
- Verificado: pruebas calc-engine 349, xlsx-io 121; `e2e-calc-files.mjs`.

### Fase 8 — cierre de «Lo que no hice» (sin commit)

- Lectores binarios con **fórmulas** (`ptg.ts`, `ftab.ts`: 339 funciones sacadas de Excel 16) y **estilos** (`binstyle.ts`, `sink.ts` común); `.ods` con estilos y formatos de número (`odsstyle.ts`).
- Escritores: `.ods` (`ods-writer.ts`), `.xls` (`xls-writer.ts`, `cfb-write.ts`, `ptg-write.ts`, `binstyle-write.ts`), con comandos «Exportar como…» en Archivo. Comprobados abriendo los archivos en Excel 16 (estilos, fórmulas, valores) y con pruebas de ida y vuelta.
- Lección: en `.xls` los operandos de operadores deben ser tokens de clase valor (0x44/0x45); la clase referencia (0x24/0x25) solo en argumentos directos de funciones.
- Quedan: `.xlsb` al guardar, gráficos/imágenes/formato condicional en los binarios, contraseña de `.xls`, VBA de `.xlsm`, campos calculados/agrupación/escala de tiempo/segmentaciones nativas de dinámicas.
- Después: guardado `.xlsb` (`xlsb-writer.ts`, comparado registro a registro con un `.xlsb` de Excel: colores del sistema 64/65, estilo `BrtStyle` = 48, bit 0x1000 = celda bloqueada), importación de gráficos y formas de `.xlsb` (`loadDrawing` de `reader.ts`, registro `BrtDrawing` 550) y conservación del `vbaProject.bin` al exportar como `.xlsm`.
- Dinámicas: campos calculados (`cacheField formula`, `databaseField=0`), agrupación de fechas (campo extra con `fieldGroup base`/`rangePr groupBy`, el campo origen con `fieldGroup par`) y de números (`rangePr startNum… groupInterval`, `autoStart=0`), y segmentaciones nativas (`slicerCache`, `slicer`, `x14:slicerCaches`, `x14:slicerList`, `pivotCacheId` en la caché). Importación de campos calculados y agrupaciones. Excel dibuja la tabla de forma asíncrona tras abrir (leer 4 s después en las pruebas por VBScript). Probado con Excel 16.
### Fase 8 — validaciones y formato condicional en .xls/.xlsb (tanda 4)

- `binvalid.ts` (traduce una validación binaria: tipo, operador, listas literales con separador, mensajes), registro 0x01BE en `.xls` y 64 en `.xlsb`. `binfmt.ts`: formatos diferenciales (DXF de `styles.bin`, bloque DXFN de `.xls`) y reglas (`toCondFormat`); registros 461-464/465/467/469-471/564 de `.xlsb` y 0x01B0/0x01B1 de `.xls`.
- Hallazgos: en `.xlsb` 463 = inicio de regla y 464 = fin (462 cierra el bloque); (tipo, plantilla): valor (1,0), fórmula (2,1), texto (2,8 con parámetro 0-3), vacíos 9/10, errores 11/12, únicos 7, duplicados 27, promedio 25/26/29/30 (parámetro = desviaciones), fechas 15-24, primeros (5,5), escala (3,2), barra (4,3), iconos (6,4). Las fórmulas pueden llevar ceros sobrantes tras los tokens. En `.xls` el DXFN trae bloques de fuente (118 bytes), bordes (8) y relleno (4) según las banderas 0x04/0x10/0x20 del byte alto.
- Verificado: xlsx-io 148 pruebas (comparan cv*.xls/.xlsb de Excel 16 con su .xlsx; se omiten si faltan los archivos).
