# SuiteNova

Suite ofimática libre (MPL-2.0), sin suscripciones. Referencia funcional y visual: Microsoft Office 2024; código, marca y recursos propios.

## Estado: Fase 11 – Nova Notes con lienzo libre (beta) · Forms · Diagram · Plan · Mail · Base · Slides · Writer · Calc (beta)

| Módulo | Estado |
|---|---|
| Núcleo de UI (`packages/core-ui`) | Cinta, pestañas contextuales, colapso de grupos, KeyTips (Alt), "Buscar comandos" (Alt+Q), Backstage, barra de estado con zoom, los temas de Office (Multicolor, Gris oscuro, Negro, Blanco y el del sistema; contraste alto de Windows automático), barra de título propia, i18n es/en |
| Motor de cálculo (`packages/calc-engine`) | Análisis de fórmulas, recálculo incremental con grafo de dependencias, 205 nombres de función, matrices dinámicas con derrame, formatos de número/fecha, localización es/en, deshacer, gráficos como modelo |
| XLSX (`packages/xlsx-io`) | Lectura y escritura de libros `.xlsx` (valores, fórmulas, estilos, hojas, combinaciones, paneles inmovilizados, nombres, matrices dinámicas, gráficos, autofiltro, formato condicional) |
| **Nova Calc** (`apps/suite/src/calc`) | Rejilla en canvas, edición con barra de fórmulas, autocompletado de funciones, apuntar celdas con el ratón, copiar/cortar/pegar, autorrelleno, ordenar, **autofiltro**, **formato condicional** (valores, texto, duplicados, top/bottom, promedio, fórmula, escalas de color, barras de datos, iconos), quitar duplicados, buscar/reemplazar, nombres, hojas, gráficos, importación y exportación CSV |
| Documentos (`packages/writer-core`) | Esquema ProseMirror del documento (secciones, columnas, notas, campos, ecuaciones, formas, controles de contenido…) y lectura/escritura de `.docx`/`.dotx` (con comentarios, cambios controlados, notas, tabla de contenido, citas, protección), `.rtf` y `.odt`, lectura de `.doc`, cifrado con contraseña (OOXML ágil + contenedor CFB), firma digital propia, combinación de correspondencia |
| **Nova Writer** (`apps/suite/src/writer`) | Páginas reales con secciones, columnas, regla, vistas (impresión, web, esquema, borrador) y encabezado/pie editables sobre la página; comentarios y control de cambios; notas al pie y finales, tabla de contenido, índice, citas y referencias cruzadas; ecuaciones, formas y cuadros de texto; marcas de agua; controles de contenido y formularios; sobres, etiquetas y combinación de correspondencia; plantillas; revisión ortográfica propia (español e inglés); firma digital y contraseña de apertura; macros en Nova Basic con el modelo de objetos de Word; abre `.docx`, `.dotx`, `.doc`, `.rtf`, `.odt`, TXT y HTML y guarda `.docx`, `.dotx`, `.rtf`, `.odt`, TXT y HTML; imprimir o guardar como PDF Ronda 3 frente a Word 16 (8 fases): fidelidad y paginación de los .docx, objetos flotantes, listas, texto y párrafo, campos y bloques, vistas y revisión, y atajos (con los de Word en español a elección); el .doc abre también imágenes, encabezados y pies. |
| Presentaciones (`packages/slides-core`) | Modelo de presentación y lectura/escritura de `.pptx` (diseños y patrón, temas, formas libres, tablas con estilos, imágenes con recorte, NovaArt, SmartArt, transiciones y animaciones, guías), `.odp` (con pérdidas avisadas) y texto de `.ppt` |
| Formas (`packages/shapes-core`) | Catálogo común de 187 formas DrawingML en 9 categorías (líneas, rectángulos, básicas, flechas, ecuación, diagrama de flujo, estrellas, llamadas y botones de acción), nombres en español, dibujo SVG y compatibilidad con nombres de versiones anteriores; la galería de la cinta es la misma en Slides, Calc y Writer |
| **Nova Slides** (`apps/suite/src/slides`) | Editor de presentaciones: formas y puntos de edición, tablas, imágenes y ecuaciones, patrón y diseños editables, temas, vistas Normal, Esquema, Clasificador, Notas y Lectura, presentación con vista de moderador, ensayo, comentarios, ortografía; abrir `.pptx`, `.ppsx`, `.potx`, `.odp` y `.ppt`; exportar `.pptx`, `.ppsx`, `.potx`, `.odp`, imágenes PNG/JPEG, vídeo MP4 e imprimir a PDF; dibujar con tinta |
| Hub | Lanza cada módulo en su ventana; lista de recientes |
| Motor de datos (`packages/base-core`) | SQLite (sql.js, WebAssembly): tablas con tipos y restricciones, rediseño de tablas conservando datos, índices, vistas y disparadores, relaciones, deshacer, compilador de consultas (totales, parámetros, referencias cruzadas, unión, acción), expresiones, paginación y dibujo de informes, e **intérprete de Nova Basic** y de macros; todo guardado dentro del propio archivo `.sqlite` |
| **Nova Base** (`apps/suite/src/base`) | Panel de objetos, hoja de datos virtualizada con edición en celda y validación de tipos, **deshacer/rehacer de datos y estructura**, diseño de tablas (claves, autonumérico, relaciones con acciones en cascada) que **conserva vistas, disparadores e índices al rediseñar**, **ventana de relaciones**, consultas (SQL y diseñador con totales, parámetros, referencias cruzadas, unión y consultas de acción), **diseñador de formularios** (controles libres, listas desplegables, subformularios, campos calculados, eventos), **diseñador de informes** (secciones, grupos, gráficos, subinformes, etiquetas, numeración de páginas), **macros y módulos en Nova Basic** (subconjunto de VBA) con ventana inmediato y barra de seguridad, importar CSV y Excel, exportar CSV |
| Libretas (`packages/notes-core`) | Modelo de libreta con **páginas de lienzo libre** (cuadros de texto, imágenes y grabaciones en cualquier punto, tinta y formas), subpáginas, grupos de secciones, papelera, plantillas, reglas de página, historial de versiones con diferencias, 28 etiquetas y propias, tablas con fórmulas (motor de Nova Calc), **cifrado AES-256-GCM** de páginas y secciones (incluidas sus imágenes y grabaciones), combinación de libretas compartidas, búsqueda sin acentos (también el texto leído de las imágenes), exportación a Markdown, archivo `.novanotes` v2 con validación y migración de la v1 |
| **Nova Notes** (`apps/suite/src/notes`) | **Lienzo libre como OneNote** (clic en cualquier punto para escribir; cuadros de texto, imágenes, audio y vídeo que se mueven y redimensionan), **tinta y dibujo** (lápiz, marcador, formas, tinta a forma, borrador, selección), **grabación de audio y vídeo**, **OCR** con Tesseract incluido y **búsqueda dentro de las imágenes**, **páginas y secciones con contraseña**, libretas compartidas (combinación por páginas sobre una carpeta sincronizada), historial de versiones, papelera, subpáginas, grupos de secciones, plantillas, reglas y color de página, vínculos entre páginas, **enviar por correo** (`.eml`), tablas con fórmulas, ecuaciones LaTeX, 28 etiquetas y propias, importar de Word/texto/HTML, exportar a Markdown, página web y Word. **Segunda ronda hacia OneNote:** mover/copiar páginas y secciones, ordenar, nota rápida, sin leer y recientes, archivos adjuntos, impresión de PDF (pdf.js), recorte de pantalla, insertar espacio, lazo libre, borrador de punto, regla, reproducir tinta, tinta a texto (experimental), ortografía, buscar y reemplazar, lector inmersivo con voz, accesibilidad, imprimir/PDF |
| Correo (`packages/mail-core`) | Lectura y escritura de mensajes RFC 5322/MIME (cabeceras codificadas, charsets, multipart, adjuntos, imágenes `cid:`), `.mbox`, iCalendar (eventos, tareas, recordatorios, repeticiones, zonas horarias), vCard 2.1/3.0/4.0 y CSV de contactos, y el almacén de datos (`.novamail`) |
| **Nova Mail** (`apps/suite/src/mail`) | Correo (carpetas que se renombran, mueven y marcan como favoritas, lista virtualizada con orden, filtros, grupos por fecha, conversaciones, selección múltiple, menús, arrastrar y deshacer, imprimir, `winmail.dat`, **categorías de color, seguimiento con fecha, reglas, pasos rápidos, carpetas de búsqueda y remitentes bloqueados**, **correo al instante, avisos (también de Windows), Bandeja de salida, enviar más tarde y deshacer envío**, búsqueda por campos sin acentos, panel de lectura seguro con contenido remoto bloqueado, responder/reenviar, escritura en el panel de lectura **con formato** (listas, tablas, imágenes), firmas por cuenta, plantillas e importancia, respuestas que conservan el original, borrador automático y sugerencias de destinatarios, adjuntos que se arrastran o pegan), calendario (día, semana laboral, semana, mes y agenda; **varios calendarios con color, arrastrar y estirar, cambiar una sola repetición, invitaciones por correo** e imprimir; repeticiones y recordatorios), contactos (**grupos, foto, duplicados y alta desde un mensaje**) y tareas (**periódicas y con aviso**); importar/exportar `.eml`, `.mbox`, `.ics`, `.vcf`, `.csv`. **Cuentas en la aplicación de escritorio: IMAP, POP3, JMAP y Exchange (EWS)**, con contraseña u **OAuth 2.0** (Google, Microsoft u otro proveedor); **todas las carpetas con sus subcarpetas**, sincronización automática, y eliminar/archivar/mover/marcar **también en el servidor** (con cambios pendientes si no hay conexión) y copia en Enviados. **Abre archivos de Outlook (`.msg`, `.pst`, `.ost`)** |
| Planificación (`packages/plan-core`) | Calendario laboral (días y horas, excepciones), planificador por camino crítico (vínculos FC/CC/FF/CF con retraso y adelanto, restricciones, resúmenes, hitos), costes, recursos y sobreasignación, línea base; `.novaplan`, XML de Microsoft Project (MSPDI) y CSV |
| **Nova Plan** (`apps/suite/src/plan`) | Gantt con horas del día, duraciones transcurridas, divisiones y programación manual; calendarios por proyecto, tarea y recurso; trabajo y costos reales, tipos de tarea y esfuerzo; 11 líneas base y valor ganado; subproyectos, campos personalizados con fórmulas, filtros y agrupaciones; diagrama de red (PERT); hoja, uso y gráfico de recursos; informes visuales y propios (a Excel, CSV y HTML); configurar página, Gantt como imagen y Excel de ida y vuelta; proyectos de partida; «lo más tarde posible», nivelación de recursos con prioridades, zona horaria, valor ganado por reparto y subproyectos con vínculo vivo. XML de Project (MSPDI) y `.novaplan`. **No abre `.mpp`** (ver docs/LIMITACIONES.md) |
| Dibujo (`packages/diagram-core`) | Modelo de páginas, formas y conectores, 64 formas propias (básicas, diagrama de flujo, UML, redes, BPMN), enrutado de conectores, exportación SVG, `.novadiagram` y lectura/escritura de `.vsdx` |
| **Nova Diagram** (`apps/suite/src/diagram`) | Lienzo con selección, mover/redimensionar/girar, conectores pegados a puntos de conexión, texto, alinear/distribuir, páginas, cuadrícula; exportar SVG, PNG, PDF (imprimir) y Visio (`.vsdx`) Incluye grupos, capas, contenedores y carriles que se redimensionan solos, diseño automático, imágenes, hipervínculos, datos de forma, reflejar y conectores repartidos en un mismo punto. |
| Formularios (`packages/forms-core`) | Modelo de formulario (11 tipos de pregunta, condiciones, cuestionarios con puntos), validación, resumen de resultados, CSV, archivo `.novaforms`, importación de respuestas con comprobación, y la página web autónoma (un solo `.html`) |
| **Nova Forms** (`apps/suite/src/forms`) | Diseñador (**clasificación, subida de archivos, restricciones, opciones barajadas, estrellas y ecuaciones; **secciones, ramificación y orden aleatorio**, **cierre y fechas, tiempo límite, nombre, comprobante, fondo y respuesta en español o inglés**), vista previa (ordenador o móvil), rellenar y guardar respuestas, resultados (resumen con barras y gráficos, tabla, respuestas individuales, búsqueda, filtro y tiempo de respuesta), resumen para imprimir o compartir, exportar página web, Excel y CSV, plantillas, importar respuestas, **importar formularios de Google Forms (página guardada) y de Microsoft/Google Forms (hoja de respuestas)**, **cuestionarios con comentarios, modo práctica, corrección a mano y hojas de devolución**, **recoger respuestas por la red local (aplicación de escritorio, dirección y QR, sin cifrado)** y recibirlas desde Nova Mail. **No hay servicio en internet** |

Consulta [docs/LIMITACIONES.md](docs/LIMITACIONES.md) para lo que está verificado, lo que no, y lo que todavía no se soporta.

## Requisitos
Node 20+, pnpm 12, Rust estable, WebView2 y Visual Studio Build Tools (Windows).

## Comandos
```
pnpm install
pnpm dev            # solo frontend en http://localhost:1420  (?app=calc, writer, slides, base, notes, mail, plan, diagram, forms)
pnpm tauri dev      # aplicación de escritorio (usa el puerto 1420; cierra antes `pnpm dev`)
pnpm test           # pruebas unitarias (2943); cd apps/suite/src-tauri && cargo test: 74 más de Rust (4 se omiten)
pnpm typecheck
pnpm tauri build    # instaladores NSIS/MSI
node scripts/e2e-calc.mjs --shots dir        # pruebas de extremo a extremo en Edge (necesita `pnpm dev`)
node scripts/e2e-filter-cf.mjs --shots dir   # ídem para autofiltro y formato condicional
node scripts/e2e-writer.mjs --shots dir      # ídem para Nova Writer (19 comprobaciones, incluye el PDF); también e2e-writer-{layout,review,refs,objects,mail,spell,security,formats,macros}.mjs; y e2e-writer-{lists,float,textformat,fields,views,closing}.mjs
node scripts/e2e-slides.mjs --shots dir      # ídem para Nova Slides (26 comprobaciones; hay más guiones `scripts/e2e-slides-*.mjs`)
node scripts/e2e-base.mjs --shots dir        # ídem para Nova Base (14 comprobaciones)
node scripts/e2e-base-design.mjs --shots dir # Base: deshacer, diseñador de consultas, relaciones, rediseño (13)
node scripts/e2e-base-designers.mjs --shots dir # Base: diseñadores de formularios e informes (12)
node scripts/e2e-base-code.mjs --shots dir   # Base: macros, módulos, eventos y barra de seguridad (11)
node scripts/e2e-notes.mjs --shots dir       # ídem para Nova Notes (23 comprobaciones; con OCR real y grabación simulada; tarda unos 4 min)
node scripts/e2e-notes-more.mjs --shots dir  # segunda ronda de Nova Notes hacia OneNote (31 comprobaciones)
node scripts/e2e-mail.mjs --shots dir        # ídem para Nova Mail (18 comprobaciones; tarda unos 2 min)
node scripts/e2e-plan.mjs --shots dir        # ídem para Nova Plan (42 comprobaciones)
node scripts/e2e-plan-fixes.mjs --shots dir  # Plan: vínculos, teclado, guardado e impresión del Gantt (9)
node scripts/e2e-plan-entry.mjs --shots dir  # Plan: fila en blanco, portapapeles, rellenar, menú y fechas (15)
node scripts/e2e-plan-table.mjs --shots dir  # Plan: divisor, columnas, arrastrar tareas, buscar y ortografía (12)
node scripts/e2e-plan-chart.mjs --shots dir  # Plan: estilos del Gantt, escala y zoom, seguimiento y línea de progreso (13)
node scripts/e2e-plan-views.mjs --shots dir  # Plan: calendario, línea de tiempo, organizador, vista dividida e inspector (14)
node scripts/e2e-plan-programming.mjs --shots dir  # Plan: inactivas, periódicas, desde el fin, actualizar, tarifas y contornos (13)
node scripts/e2e-plan-exchange.mjs --shots dir  # Plan: configurar página, imagen, Excel, CSV e informes propios (16)
node scripts/e2e-plan-templates.mjs --shots dir  # Plan: proyectos de partida, usar un proyecto como partida e inglés (14)
pwsh scripts/validate-mspdi.ps1 -Schema mspdi_pj12.xsd -Reference de-project.xml archivo.xml  # XML contra el esquema de Microsoft (no incluido)
node scripts/e2e-diagram.mjs --shots dir     # ídem para Nova Diagram (27 comprobaciones)
node scripts/e2e-diagram-fixes.mjs --shots dir # Diagram: impresión, guardar al escribir, conectores, zoom (9)
node scripts/e2e-diagram-visio.mjs --shots dir # Diagram: abrir y guardar dibujos de Visio (6)
node scripts/e2e-diagram-draw.mjs --shots dir  # Diagram: ayudas para dibujar, portapapeles y búsqueda (10)
node scripts/e2e-diagram-text.mjs --shots dir  # Diagram: conectores, formato del texto y ortografía (11)
node scripts/e2e-diagram-look.mjs --shots dir  # Diagram: temas, fondos, campos, unidades e impresión (9)
node scripts/e2e-diagram-templates.mjs --shots dir # Diagram: plantillas, formas nuevas y galerías de Visio (7)
node scripts/e2e-diagram-data.mjs --shots dir # Diagram: datos, gráficos de datos, informes y comprobación (9)
node scripts/e2e-forms.mjs --shots dir       # ídem para Nova Forms (64 comprobaciones)
node scripts/e2e-forms-collect.mjs           # recoger por la red local y desde Nova Mail (13)
node scripts/e2e-forms-native.mjs            # la aplicación compilada: servidor solo en 127.0.0.1, correo y gráficos (10)
node scripts/e2e-plan-native.mjs             # la aplicación compilada: página, imagen, guardar, cerrar y plantillas de Plan (7)
node scripts/e2e-diagram-native.mjs          # la aplicación compilada: Diagram con datos, plantillas y galerías (6)
node scripts/e2e-mail-compose.mjs --shots dir # Mail: escribir en el panel, borradores, destinatarios y adjuntos (10 comprobaciones)
node scripts/e2e-mail-format.mjs --shots dir # Mail: formato, original de las respuestas, firmas, plantillas e importancia (10)
node scripts/e2e-mail-list.mjs --shots dir  # Mail: orden, filtros, conversaciones, selección, menús, arrastrar, deshacer, carpetas, imprimir y adjuntos (11)
node scripts/e2e-mail-organize.mjs --shots dir # Mail: categorías, seguimiento, reglas, pasos rápidos, búsqueda, carpetas de búsqueda y remitentes (10)
node scripts/e2e-mail-send.mjs --shots dir  # Mail: deshacer envío, enviar más tarde, Bandeja de salida, correo al instante, avisos y recordatorios (7)
node scripts/e2e-mail-calendar.mjs --shots dir # Mail: calendarios, arrastrar, repeticiones, reuniones por correo, agenda e imprimir (10)
node scripts/e2e-mail-people.mjs --shots dir # Mail: grupos, fotos, duplicados, contacto desde un mensaje, tareas periódicas y sus avisos (8)
node scripts/e2e-mail-remote.mjs --shots dir # ídem para las cuentas de Nova Mail (OAuth, carpetas, cambios en el servidor, sincronización automática, archivos de Outlook) con un servidor simulado (16 comprobaciones; con NOVA_OUTLOOK_SAMPLES=carpeta también prueba .msg y .pst)
node scripts/e2e-app-theme.mjs --shots dir   # temas del aplicativo: elección, migración y menú (18 comprobaciones)
node scripts/e2e-app-frame.mjs --shots dir   # marco de la ventana en cada tema (22)
node scripts/e2e-app-surfaces.mjs --shots dir # paneles, cuadros, menús y vista Archivo, con el contraste de su texto (unos 15 min)
node scripts/e2e-app-work.mjs --shots dir    # áreas de trabajo de cada producto (9)
node scripts/e2e-app-close.mjs --shots dir   # contraste alto, «Sistema», varias ventanas, foco del teclado y tiempos (13)
node scripts/e2e-window.mjs                  # barra de título propia (9); sobre el .exe compilado: e2e-window-native.mjs (18)
node scripts/tour-calc.mjs dir          # capturas para revisión visual
```

## Estructura
```
packages/core-ui     Cinta, comandos, atajos, keytips, backstage, temas, i18n
packages/calc-engine Libro, fórmulas, funciones, formatos, localización, gráficos (sin UI)
packages/xlsx-io     Lectura/escritura de .xlsx (JSZip + fast-xml-parser)
packages/writer-core Esquema del documento (ProseMirror), estilos, página y lectura/escritura de .docx
packages/slides-core Modelo de presentación y lectura/escritura de .pptx
packages/base-core   Motor de bases de datos (SQLite), diseñador de consultas, informes, CSV
packages/shapes-core Catálogo común de formas (187 geometrías de DrawingML, geometría personalizada, SVG, sitios de conexión y tiradores); lo usan Slides, Calc y Writer con una misma galería de formas (`apps/suite/src/shapes`)
packages/notes-core  Modelo de libretas (lienzo, tinta, versiones, cifrado, combinación), búsqueda, fórmulas, Markdown
apps/suite/public/ocr Motor de OCR (Tesseract, Apache-2.0) y datos de español e inglés que usa Nova Notes (ver NOTICE.txt)
packages/mail-core   Mensajes MIME, mbox, iCalendar, vCard, almacén de datos de correo
packages/forms-core  Formularios: preguntas, validación, resultados, página web autónoma
packages/plan-core   Planificador (camino crítico), calendario, costes, MSPDI, CSV
packages/diagram-core Formas, conectores, enrutado, SVG, .novadiagram, VSDX
apps/suite           Hub, módulos (React) y shell Tauri 2 (src-tauri)
scripts              Capturas y pruebas de extremo a extremo con el Edge del sistema
docs                 Limitaciones conocidas
```

Principios: todo control de la cinta se declara contra un `CommandRegistry` (una prueba verifica que no haya botones sin comando); el modelo de datos no depende de la interfaz; las bibliotecas del núcleo no tienen dependencias GPL.

## Instalar y probar (Windows)

Los instaladores se generan con `pnpm --filter @suitenova/suite tauri build` (unos 12 minutos la primera vez) y quedan en
`apps/suite/src-tauri/target/release/bundle/`. Una copia con sus sumas de comprobación está en `instaladores/`:

| Archivo | Para qué |
|---|---|
| `SuiteNova_0.0.22_x64-setup.exe` | Instalador normal (NSIS). Instala **solo para tu usuario**, sin permisos de administrador, y crea acceso directo y desinstalador. |
| `SuiteNova_0.0.22_x64_es-ES.msi` / `..._en-US.msi` | Paquete MSI (por ejemplo para despliegues). |

- **No mezcles `setup.exe` y MSI en un mismo equipo: elige uno.** El MSI toma la carpeta que dejó anotada el
  `setup.exe` y se instala encima: aparecen dos entradas en *Aplicaciones* que comparten archivos, y desinstalar una
  deja la otra sin funcionar. Esa anotación se conserva al desinstalar el `setup.exe` (salvo que se marque borrar los
  datos de la aplicación, que además borra tus datos): si pasas al MSI, revisa la carpeta de destino en su asistente. Si
  ya están mezclados, desinstala la entrada del MSI y vuelve a ejecutar el `setup.exe`.
- **Aviso de Windows SmartScreen:** los instaladores **no están firmados** (no hay certificado de firma de código), así que
  Windows mostrará «Windows protegió su PC»: *Más información → Ejecutar de todas formas*. Los hashes de `instaladores/SHA256.txt`
  permiten comprobar que el archivo es el generado aquí.
- Necesita **Microsoft Edge WebView2**, que ya viene con Windows 10/11 actualizados.
- Todo el código es de este repositorio; los instaladores se generaron sin cambios en el entorno donde se desarrolló.
- **Abrir archivos desde el Explorador:** los tipos propios (`.novanotes`, `.novamail`, `.novaplan`, `.novadiagram`, `.novaforms`)
  se asocian al instalar (doble clic). También funciona «Abrir con → SuiteNova» para `.docx`, `.xlsx`, `.pptx`, `.eml`, `.ics`,
  `.vcf`, `.csv`, `.vsdx`, etc., pero **no se asocian por defecto** para no quitarle esos tipos a tus programas actuales.
- Datos de la aplicación: las cuentas de correo (sin contraseñas) en la carpeta de datos de la aplicación
  (`%APPDATA%\org.suitenova.app`); las contraseñas, en el Administrador de credenciales de Windows. Desinstalar
  desde *Configuración → Aplicaciones* no toca tus documentos.
- Sin actualizaciones automáticas: para actualizar se instala la versión nueva encima.
