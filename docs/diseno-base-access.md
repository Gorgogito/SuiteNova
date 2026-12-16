# Nova Base frente a Microsoft Access, ronda 2

**Estado: aprobado** (2026-12-14): las 8 fases en este orden. Fases 1 a 8 hechas: **Base frente a Access, ronda 2, terminada.**

## 1. Cómo se comparó

- **Base de muestra hecha con Access 16** (DAO por COM): 2 tablas con 8 tipos de campo, una relación en cascada y 5
  consultas (selección, totales con `HAVING`, parámetros con `TOP`, referencias cruzadas y actualización).
- **Lectura del `.accdb`** con `mdb-reader` 3.2.2 (MIT), en una carpeta temporal.
- **39 sentencias de SQL de Access** ejecutadas en el motor de Nova Base (vista SQL).
- El inventario de funciones sale del código y de `LIMITACIONES.md`, **sin medir** contra Access.
- No se probaron formularios, informes, macros ni módulos hechos en Access.

## 2. Lo que se midió

### Resultados equivocados sin aviso (lo más grave)

| Se escribe | Nova devuelve | Debería |
|---|---|---|
| `Cliente & ' S.A.'` | `0` (`&` es un operador de bits en SQLite) | el texto unido |
| `"a" & Cliente` | `0` | `aAna` |
| `Cliente Like 'A*'` | ningún registro | los que empiezan por A |
| `Format(Fecha,'yyyy-mm')` | `2026-02-10` | `2026-02` |
| `Date()` | el día en UTC (a las 22:00 en Perú, el de mañana) | el día local |
| `CREATE TABLE … COUNTER, MEMO, CURRENCY, YESNO` | se crea, con tipos que Nova no reconoce | autonumérico, texto largo, moneda, Sí/No |

### SQL de Access que da error (27 de 39)

`Nz`, `Now`, `Year`, `Month`, `DateAdd`, `DateDiff`, `DatePart`, `Left`, `Right`, `Mid`, `Len`, `UCase`, `Int`, `Val`,
`CStr`, `First`, `DLookup`, `Switch`, `IsNull`, `Mod` y `\`, `TOP`, `#fecha#`, `DISTINCTROW`, `PARAMETERS`,
`TRANSFORM`, `UPDATE … JOIN` y `DELETE *`. Solo 6 de las 39 dan el resultado correcto. El diseñador de consultas sí
traduce los criterios; esto afecta a la vista SQL y a las expresiones que se escriben a mano.

### Abrir archivos de Access: sí es posible leerlos

`LIMITACIONES.md` dice que no hay implementación libre fiable. **No es así para leer:** de la muestra salieron las
tablas, los tipos (incluidos moneda, memo, byte, simple y fecha con hora), el autonumérico, los datos con tildes, la
relación con su cascada (`MSysRelationships`) y las 5 consultas desglosadas en `MSysQueries`, de las que se puede
reconstruir el SQL. Sin probar: archivos cifrados, `.mdb` antiguos, datos adjuntos, campos multivalor, objetos OLE,
tablas vinculadas y bases grandes. La biblioteca **no escribe** `.accdb`.

## 3. Lo que Access tiene y Nova Base no (según el código, sin medir)

- **Migración:** abrir `.accdb`/`.mdb` (datos, relaciones, consultas, formularios, informes, macros y módulos); exportar
  a Access.
- **Hoja de datos:** selección de rangos, subhojas de datos, formato condicional.
- **Tablas y relaciones:** relaciones de varios campos (se conservan, no se crean), índices y propiedades al importar.
- **Formularios:** vista Presentación, formularios de navegación, modales y emergentes, botón de alternar, gráfico,
  entrada de datos.
- **Informes:** asistente, vistas Informe y Presentación, eventos, agrupar por periodos de fecha, subinformes anidados,
  exportar a PDF directamente.
- **Aplicación:** plantillas de base de datos, formulario de inicio, `AutoExec`, especificaciones de importación
  guardadas, menú del botón derecho fuera del panel de navegación y las columnas.
- **No se hará:** VBA real, multiusuario y seguridad por usuario, réplicas, SharePoint, ODBC y tablas vinculadas a
  servidores, `.accde`.

## 4. Plan propuesto (8 fases)

1. **SQL de Access.** Corregir los resultados equivocados y traducir a SQLite el SQL y las funciones medidas, en la
   vista SQL, las consultas guardadas y las expresiones.
2. **Abrir `.accdb` y `.mdb`.** Importar a una base de Nova: tablas, tipos, datos, claves, índices, relaciones y
   consultas (apoyadas en la fase 1), con informe de lo que no se pudo traer.
3. **Formularios, informes y macros de Access.** Solo en un equipo con Access instalado: se extraen como texto por
   automatización y se convierten a los diseñadores de Nova. **Es la fase de mayor riesgo y está sin medir**; empieza
   con una prueba de qué se puede convertir.
4. **Hoja de datos y tablas.** Selección de rangos, subhojas, formato condicional, relaciones de varios campos.
5. **Formularios.** Vista Presentación, navegación, modales y emergentes, controles que faltan.
6. **Informes.** Asistente, vistas Informe y Presentación, agrupar por periodos, eventos, PDF directo.
7. **Plantillas e inicio.** Plantillas (contactos, inventario, tareas, facturación…), formulario de inicio, `AutoExec`,
   importaciones guardadas.
8. **Cierre.** Menús del botón derecho, cinta y atajos contra Access, accesibilidad, rendimiento con 100 000 registros,
   exportar a `.accdb` (solo con Access instalado), documentación y versión.

Cada fase se cierra con pruebas, comparación con Access real, capturas revisadas y `docs/LIMITACIONES.md`, y se pide
permiso antes del commit. `LIMITACIONES.md` tiene además frases antiguas (dice que no hay moneda, hipervínculo ni datos
adjuntos, que ya existen): se corrigen en la fase 1.

## 5. Bitácora

### Fase 1 — SQL de Access (2026-12-14)

- **Traductor** (`base-core/src/access-sql.ts`) en el camino de todo lo que escribe la persona; el SQL que genera la
  propia aplicación (hoja de datos) no pasa por él. Las funciones son las de Nova Basic (`access-fns.ts`), también en
  las expresiones de formularios e informes, que ganan `Like` y `Mod`.
- **Comparado con Access 16** (mismos datos, 78 sentencias): 74 iguales; las otras 4, solo de representación.
- **Corregidos**, además de lo medido: `7/2` daba 3; `InStr`, `Replace` y las comparaciones distinguían mayúsculas;
  `Round(2.5)` daba 3 (Access, 2), **también en expresiones de informes**; `'a' + 'b'` daba 0; `= -1` en un Sí/No no
  encontraba nada; el valor predeterminado «hoy» era el día UTC.
- Pruebas: `access-sql.test.ts` y `scripts/e2e-base-access.mjs`. Lo que queda está en `LIMITACIONES.md`.

### Fase 2 — Abrir `.accdb` y `.mdb` (2026-12-15)

- **Módulo** `base-core/src/access-import.ts` (`importAccess`): lee con `mdb-reader` 3.2.2 y con un lector propio de la
  página de definición de cada tabla (índices, claves, hipervínculos: la biblioteca no los da) y de `LvProp` (propiedades
  de los campos). «Abrir» crea una base nueva sin guardar y muestra el informe (`dlg-access.tsx`).
- **Consultas:** Access guarda las partes (`MSysQueries`), no el texto: se reconstruye el SQL (`queryToSql`: selección,
  totales, parámetros, `TOP`, referencias cruzadas, unión, anexar, actualizar, eliminar, crear tabla, combinaciones en
  cadena). 31 de 33 iguales al texto de Access y 2 con diferencias sin efecto; 25 resultados idénticos ejecutándolas.
- **En la fase 1 faltaba:** una consulta guardada no se podía usar como tabla en otra (`FROM Activos`) y la celda vacía
  de una referencia cruzada con `Count` salía 0 (Access, vacía); ambas se arreglaron aquí.
- **En el navegador** `mdb-reader` necesita `Buffer` y dos paquetes que piden flujos de Node y `process`
  (`create-hash`, `browserify-aes`): se sustituyen, solo en Vite, por `src/shims/mdb-*.ts` sobre `@noble/hashes` y
  `@noble/ciphers`. Con contraseña probado en el navegador (Access 2010, cifrado) con la correcta y con una errónea.
- **Pruebas:** `access-import.test.ts` (reconstrucción de consultas con filas reales; con `ACCESS_SAMPLES=<carpeta>` abre
  los archivos hechos por Access: `rica.accdb`, `jet4.mdb`, `pwd.accdb`, `adj.accdb`) y `scripts/e2e-base-open-access.mjs`
  (`--sample`). Los archivos de muestra no están en el repositorio.
- **Sin probar:** Access 97 (este Access no crea Jet 3), campos de varios valores, bases de cientos de MB, tablas
  vinculadas.

### Fase 3 — Formularios, informes, macros y módulos de Access (2026-12-15)

- **Prueba de viabilidad primero:** con Access 16 se crearon por automatización un formulario (controles de todos los tipos,
  código detrás, subformulario), un informe con dos grupos, un módulo y una macro moderna, y se exportaron con
  `SaveAsText`. Lo que se aprendió del texto real: es un árbol `Begin Tipo … End` con propiedades `Nombre =valor`; las
  cadenas llevan `\"` y `\015\012` y se parten en líneas de continuación; lo que un control no dice lo toma de la plantilla
  del formulario (el primer bloque `Begin`); el control de pestañas es `Tab`; las cabeceras de grupo van del más externo al
  más interno y los pies al revés; Access no escribe `DefaultView` cuando es el del formato (continuo); un rectángulo suele
  ser transparente (`BackStyle =0`) aunque tenga `BackColor`; las macros modernas van en XML dentro de `Comment ="_AXL:…"`;
  el texto de los módulos sale en ANSI y no en UTF-16.
- **Extracción** (`apps/suite/src-tauri/src/access.rs` + `access_extract.ps1`): comandos `access_installed` y
  `access_extract`. Copia el archivo a una carpeta temporal, abre la copia con `Access.Application` oculto y con
  `AutomationSecurity = 3` (no ejecuta macros, `AutoExec` ni código), exporta formularios, informes, macros y módulos y
  borra la copia. La contraseña va por variable de entorno, no en la línea de comandos. Se comprueba antes con DAO (con
  una errónea, Access abriría su cuadro y esperaría). Límite de 4 minutos; si se pasa, se detiene lo que se inició.
- **Conversión** (`base-core/src/access-text.ts`, `access-objects.ts`): lector del texto, conversor de formularios (a
  `FormLayout`), de informes (a `ReportLayout` con bandas y grupos), de módulos (con comprobación con `parseModule`) y de
  macros (XML moderno y clásicas). Los procedimientos de evento del código detrás se renombran con el prefijo del módulo
  para que no choquen entre formularios.
- **Interfaz:** botón «Traer formularios, informes, macros y módulos» en el informe de apertura (solo si hay Access y el
  archivo se abrió desde el disco); resultado con avisos por objeto; el contenido activo queda deshabilitado hasta
  «Habilitar contenido».
- **Pruebas:** `access-objects.test.ts` (14: 12 con texto escrito a mano y 2 con los objetos reales de Access vía
  `ACCESS_SAMPLES=<carpeta con objetos.json y objetos2.json>`), `cargo test access::` (con `NOVA_ACCESS_TEST_DB`, y
  `NOVA_ACCESS_TEST_PWD` si tiene contraseña) y `scripts/e2e-base-access-objects.mjs` (`--sample`; el comando de Tauri se
  simula en el navegador). Revisadas las capturas del formulario, el formulario rico, el informe y la macro.
- **Sin comparar píxel a píxel con Access** (se compara con el texto que escribe Access). Sin probar: archivos de Access
  97, bases enormes, formularios con imágenes incrustadas (no se importan).

### Fase 4 — Hoja de datos y tablas (2026-12-15)

- **Qué se midió con Access 16** (DAO y `Access.Application`, `scratchpad/f4/cmpA.ps1` y `cmp.ps1`): una relación de dos campos
  rechaza el registro cuyo par no existe (incluso si uno de los dos valores sí existe) y lo hace con cascada al borrar; **se niega a
  crearse sobre registros que ya la incumplen**; exige un índice único sobre los campos de la principal **en el mismo orden**; y
  **rechaza** una clave a medias (`2025, vacío`) que SQLite acepta. `FormatConditions.Add` acepta los 14 operadores de «El
  valor del campo es» y hasta 49 reglas de expresión por control. La propiedad `SubdatasheetName` no existe hasta que se cambia
  (por omisión `[Auto]`).
- **Motor** (`base-core/src/sheet-extras.ts`): reglas de formato condicional (`SheetRule`, `valueHolds`, `ruleHolds`,
  `cellLook`, `checkRule`, `describeRule`), bloques de celdas (`CellRange`, `rangeToText`) y subhojas (`subLinks`, `pickSub`).
  `db.setRelation` acepta **varios campos** (restricción de tabla), comprueba que los campos de la principal sean su clave o un
  índice único (`db.isKeyOf`) y cuenta los registros huérfanos antes de reconstruir la tabla (`db.orphanCount`).
- **Interfaz:** `GridView` dibuja bloques (ratón, Mayús, teclado, Ctrl+A, Ctrl+Espacio), estilos por celda y filas con subhoja
  (alturas variables con la virtualización); `Datasheet.tsx` conecta copiar, pegar, vaciar y Ctrl+' con el bloque; `SubSheet.tsx`
  es la subhoja editable; `dlg-sheet2.tsx` tiene los cuadros de formato condicional y de subhoja; la ventana de relaciones
  admite parejas de campos y dibuja una línea por pareja. Los botones nuevos caben en los grupos Registros y Formato de texto de la
  cinta (un grupo nuevo hacía que el grupo Objetos se plegara a 1280 px: lo detectó `e2e-base`).
- **Pruebas:** `sheet-extras.test.ts` (18) y `scripts/e2e-base-sheet.mjs` (16: bloque con el ratón, Mayús+clic y flechas,
  Ctrl+Espacio y Ctrl+A, menú de la columna, copiar al portapapeles, pegar un valor sobre un bloque, Suprimir sin tocar la clave,
  Ctrl+', formato condicional con el orden de las reglas y una regla ilegible, subhoja con edición y registro nuevo, expandir y
  contraer todo, elegir ninguna subhoja, relación de dos campos creada, dibujada y aplicada, y un par que no es clave).
  Capturas revisadas: bloque, cuadro de formato condicional, hoja con el formato, subhoja abierta, subhojas de todos los
  registros y ventana de relaciones.
- **Sin hacer:** subhojas anidadas, barras de datos y escalas de color, tipo de combinación guardado en la relación, y comparar
  el aspecto con una captura de Access (solo se comparó el comportamiento).

### Fase 5 — Formularios (2026-12-15)

- **Comparado con Access 16 real:** propiedades `PopUp`, `Modal`, `DataEntry`, `CloseButton`, `ControlBox`, `AutoCenter`, `BorderStyle` y los controles 122 (alternar), 133 (gráfico moderno) y 129 (navegación); el 160 (gráfico clásico) ya no se crea.
- **Qué se hizo:** `FormLayout` gana `popup`, `modal`, `dataEntry` y `closeButton`; controles `toggle`, `chart` y `navigation`; acción de botón `close`; `DoCmd.OpenForm` con `acDialog` y el paso OpenForm con ventana «dialog». `ctl.openForm(name, {design, dialog})` y `Tab.float` dejan los formularios emergentes y modales en una ventana sobre el área de trabajo (`FloatForm.tsx`, sin pestaña); la Vista Presentación está en `FormDesigner.tsx`; `FormRun.tsx` dibuja el botón de alternar, el gráfico (`chartRows` + el `chartSvg` de los informes) y el control de navegación (que incrusta otro `FormRun`, con tope de tres niveles). Formularios sin tabla para la navegación. Error corregido: la capa «no hay registros» tapaba los botones de desplazamiento.
- **Pruebas:** `form-windows.test.ts` (4) y `scripts/e2e-base-forms3.mjs` (12: ventana emergente sin pestaña y usable, cierre con botón propio y con el de la ventana, modal sin botón de cerrar, macro en modo diálogo, diseño en pestaña, botón de alternar, gráfico por registro, Vista Presentación con edición, propiedades de ventana y aviso de formulario imposible de cerrar, entrada de datos, formulario de navegación y creación desde la cinta). Capturas revisadas: emergente, modal, gráfico, Vista Presentación, entrada de datos y navegación.
- **Sin hacer:** arrastrar y redimensionar las ventanas, anclaje de controles, diseños de pila y tabla, series múltiples en el gráfico, y comparar el aspecto con una captura de Access (solo se comparó qué propiedades y controles existen).

### Fase 6 — Informes (2026-12-15)

- **Comparado con Access 16 real:** `GroupOn` 2 a 8 con `GroupInterval`, `ForceNewPage`, eventos del informe y de sus secciones, y los números de semana (`Format(fecha,"ww")`, 8 fechas iguales).
- **Qué se hizo:** `report-period.ts` (claves y rótulos de periodo), `GroupDef.period/interval`, `Band.forceNewPage`, `RenderOptions.continuous` (vista Informe), `ReportLayout.events`; `report-wizard.ts` (`buildReportLayout`) y `dlg-rwiz.tsx`; `LayoutReport` en `Views.tsx` con las vistas Informe y preliminar, filtro de pantalla, eventos y «Exportar a PDF» (`report-pdf.ts`); en `ReportDesigner.tsx`, periodo e intervalo, salto de página, eventos y Vista Presentación. Textos en inglés en `messages-reports3.ts`. Ajuste de CSS: la clase `.bs-row` (posición absoluta, de la hoja de datos) rompía las casillas del panel de grupos.
- **Pruebas:** `report-period.test.ts` (12), `report-wizard.test.ts` (4) y `scripts/e2e-base-reports2.mjs` (9: asistente, vista Informe frente a preliminar, filtro, periodo e intervalo en el diseño, salto de página, Vista Presentación, eventos con cancelación, copia para PDF con el PDF del navegador de pruebas y aviso fuera de Windows).
- **Sin hacer:** eventos `OnPage`/`OnError` y de sección, subinformes anidados, filtro por selección en la vista Informe, ejecutar `print_to_pdf` en la aplicación de Windows, y comparar el aspecto con una captura de Access.

### Fase 7 — Plantillas e inicio (2026-12-15)

- **Comparado con Access 16 real:** propiedades de inicio (`StartupForm`, `AppTitle`, `StartupShowDBWindow`) y macro `AutoExec`; el orden de arranque no se pudo medir por automatización (ver LIMITACIONES).
- **Qué se hizo:** `templates.ts` (4 plantillas y `applyTemplate`/`templateConflicts`), `startup.ts` (opciones y `AutoExec`), `import-spec.ts` (importaciones guardadas) y `importRows(..., {append})`; en la aplicación `dlg-app.tsx` (plantillas, inicio, importaciones guardadas), `import-run.ts`, `ctl.runStartup()`/`navVisible`/`autoExecPending`, y los comandos `base.template`, `base.startup`, `base.import.saved` y F11.
- **Pruebas:** `templates.test.ts` (9), `import-spec.test.ts` (5) y `scripts/e2e-base-app.mjs` (9: plantilla y formulario de inicio, F11, informe y consulta de la plantilla, conflicto de nombres, opciones guardadas y aviso de formulario perdido, AutoExec con y sin contenido habilitado, fallo de AutoExec, inicio desactivado, importación guardada anexando y ejecutada de nuevo, y su borrado).
- **Sin hacer:** ver LIMITACIONES («Plantillas, inicio y importaciones guardadas»).

### Fase 8 — Cierre (2026-12-15)

- **Comparado con Access 16 real:** el archivo `.accdb` que crea la exportación (tipos, claves, índices, relaciones, valores e identificadores de Autonumeración, leídos con DAO). Los atajos se compararon con la lista documentada por Microsoft, no con Access en ejecución.
- **Qué se hizo:** menús del botón derecho (hoja de datos, pestañas, controles de formularios e informes) con `CellMenu` y `PopMenu` en `dlg-sheet.tsx`; atajos nuevos (Ctrl++, Ctrl+−, Mayús+F9, Ctrl+;, Ctrl+Tab/F6) y eliminar sin selección; pestañas accesibles con teclado; `access-export.ts` (`buildAccessExport`), `access_export.ps1` y el comando `access_export` de Tauri, y `dlg-access-export.tsx`; versión 0.0.22.
- **Pruebas:** `access-export.test.ts` (4), la prueba de Rust `exports_when_a_spec_is_given` contra Access real, y `scripts/e2e-base-menus.mjs` (6), `e2e-base-a11y.mjs` (9) y `e2e-base-perf.mjs` (14 pasos con 100 000 registros).
- **Sin hacer:** ver LIMITACIONES («Cierre de Base…»).
