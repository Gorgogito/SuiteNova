# Nova Writer frente a Microsoft Word, tercera ronda

**Estado: aprobado** (2026-12-12): las 8 fases en este orden y con este alcance, con Carlito y Caladea en la fase 2. **Las 8 fases hechas** (2026-12-14); la bitácora está en la sección 5.

## 1. Cómo se comparó

- **Microsoft Word 16.0 (compilación 20809)**, instalado en este equipo y **automatizable** (VBScript con `cscript`,
  instancia propia, documentos nuevos en la carpeta temporal). Hasta ahora ningún `.docx` de Nova se había abierto en
  Word; esta ronda lo hace por primera vez.
- **Prueba de ida y vuelta:** se crea en Word un documento con estilos, listas, tabla con celdas combinadas, vínculo,
  nota al pie, comentario, cambio controlado, marcador, control de contenido, tabla de contenido, encabezado y pie con
  campo de página, cuadro de texto y forma. Se lee con el lector de Nova, se vuelve a escribir con el escritor de Nova y
  se abre el resultado en Word, comparando el original con la copia.
- **Prueba de paginación:** un documento de 9 páginas hecho en Word (80 párrafos, dos secciones, una horizontal con dos
  columnas, imagen flotante y en línea) se carga en Nova Writer en el navegador y se cuentan las páginas.
- Lo que no se midió y se dice por conocimiento del producto está marcado como «sin medir».

## 2. Lo que se midió

### Lo que va bien
- **Todo lo que escribe Nova se abre en Word sin error**, incluidos los documentos con comentarios, notas, controles de
  contenido, campos, cuadros de texto y formas. (Antes no estaba comprobado.)
- Se conservan: estilos de título y subtítulo, negrita, cursiva, subrayado, vínculo, alineación, sangrías, espaciado,
  interlineado, borde del párrafo, tabla con encabezado repetido, nota al pie, cambio controlado, control de contenido,
  encabezado, márgenes y propiedades del documento (título y autor).

### Fallos reales (de Word a Nova y de vuelta a Word)

| Fallo | En Word | Tras pasar por Nova |
|---|---|---|
| **Viñetas:** el carácter de la viñeta (`U+F0B7`, fuente Symbol) se pierde al leer; `lvlText` queda vacío | lista con viñetas (`wdListBullet`) | Word la ve como lista **numerada** sin símbolo |
| **Comentarios de Word:** se leen (el panel los muestra) pero al escribir no salen las marcas `commentRangeStart/End/Reference` | 1 comentario | **0 comentarios** (`comments.xml` queda huérfano) |
| **Marcador que envuelve un párrafo** (`marca1`) | 1 marcador | **0** (solo sobreviven los `_Toc…` ocultos) |
| **Tabla de contenido** hecha por Word (campo `TOC`) | 1 tabla de contenido que se actualiza | texto plano: **se pierde el campo** |
| Campos en total | 4 | 3 |
| Pie con número de página | el campo `PAGE` | el pie existe, su contenido cambia (sin medir el detalle) |
| Cuadro de texto anclado | flotante, a la derecha | queda **dentro del primer párrafo** (se lee en línea) |
| Espacios y tildes en nombres de estilo (`Párrafo de lista`) | id `Prrafodelista` en el archivo de Word | se conserva, pero la copia tiene otro id: sin medir su efecto al combinar |

### Paginación
| Documento | Word | Nova Writer |
|---|---|---|
| 1 página con lista, tabla y notas | 1 | 1 |
| 80 párrafos, 2 secciones (una horizontal con 2 columnas), imagen flotante | **9 páginas** | **7 páginas** (−22 %) |

Causas probables (sin aislar): falta de Calibri/Cambria (el navegador usa otra fuente de otra anchura), imagen flotante
tratada como en línea con texto alrededor, y valores predeterminados de Word (espacio posterior de 8 pt, interlineado
1,08) que hay que contrastar uno a uno. En la captura, además, **no se ven** la sombra del texto, la escala y la posición
de caracteres (150 % y elevado 3 pt) ni el superíndice de todo un párrafo (sin medir si es de lectura o de dibujo).

## 3. Lo que Word tiene y Nova Writer no (por pestaña)

Comprobado en el código de Nova (no existe): capitular, escala y posición de caracteres, efectos de texto (sombra,
contorno, relieve, brillo), Partes rápidas / Autotexto / bloques de creación, modo lectura, secciones repetidas de
controles de contenido, vinculación de cuadros de texto. Por conocimiento de producto (sin medir): vista dividida,
ventana nueva, cambiar de ventana, varias páginas en pantalla, Inspector de estilos, conjuntos de estilos, estilos de
carácter y vinculados, definir listas multinivel y listas de estilos, reiniciar o continuar numeración, viñetas de
imagen, diálogo «Tabulaciones», diálogo «Bordes y sombreado» de párrafo, diálogo «Insertar campo», STYLEREF/DOCPROPERTY,
«Fecha y hora» con formatos, texto desde archivo, objeto (OLE), línea de firma, comparar **y combinar** documentos,
mostrar marcas por revisor, cambios en filas de tabla, exportar a PDF directo (hoy «Imprimir / guardar como PDF…» usa el
cuadro del sistema), vista previa de impresión propia, Buscar con formato y comodines, ayuda contextual.

- **Imágenes y objetos flotantes:** hoy se leen como imágenes en línea (sin posición absoluta ni relativa, sin ajuste
  detrás/delante/estrecho/transparente, sin anclaje a párrafo).
- **No se hará** (se dice desde ya): VBA real y `.docm` con `vbaProject.bin`, firma con autoridad certificadora, traducir
  (depende de un servicio), Copilot, edición simultánea en la nube, Smart Lookup, Complementos de Office.

## 4. Plan propuesto (8 fases)

1. **Fidelidad con Word (los cuatro fallos medidos).** Viñetas de Symbol y Wingdings, comentarios de Word con su rango,
   marcadores que envuelven párrafos, campo `TOC` (y `PAGEREF`, `HYPERLINK`) leído y escrito como campo. Un script
   `scripts/word-compare/roundtrip.ps1` que pasa un `.docx` por Nova y compara con Word (párrafos, tablas, listas,
   comentarios, campos, páginas) y que sirve de prueba en las demás fases.
2. **Paginación y tipografía.** Aislar la diferencia de 9 contra 7: espacios y interlineado predeterminados de Word,
   métricas de Calibri y Cambria (fuentes de métrica compatible con licencia libre, p. ej. Carlito y Caladea, si se
   aceptan en el paquete), columnas, secciones y notas al pie; objetivo medido: diferencia de páginas ≤ 5 % en un
   conjunto de 6 documentos hechos en Word.
3. **Objetos flotantes.** `wp:anchor`: posición relativa a página, margen, columna o párrafo; ajuste cuadrado,
   estrecho, transparente, detrás, delante, arriba y abajo; anclaje, rotación y recorte de imágenes flotantes; cuadros de
   texto y formas flotantes; opciones de diseño en la cinta y en el cuadro «Diseño».
4. **Listas y numeración como Word.** Definir lista multinivel, estilos de lista, formatos de número (a, A, i, I, 01,
   1º…), viñetas de símbolo e imagen, reiniciar, continuar, establecer valor, sangrías por nivel, numeración de títulos.
5. **Texto y párrafo que faltan.** Efectos de texto, escala y posición de caracteres, capitular, diálogo «Bordes y
   sombreado» de párrafo, diálogo «Tabulaciones», estilos de carácter y vinculados, conjuntos de estilos, Inspector de
   estilos, Buscar con formato y comodines.
6. **Campos y bloques de creación.** «Insertar campo…» con los campos más usados (`DATE`, `TIME`, `PAGE`, `NUMPAGES`,
   `SEQ`, `REF`, `STYLEREF`, `DOCPROPERTY`, `IF`, `MERGEFIELD`), actualizarlos al imprimir, **Partes rápidas** y
   **Autotexto** (galerías de bloques de creación que viajan en `glossary/`), «Fecha y hora» con formatos, secciones
   repetidas.
7. **Vistas y revisión.** Modo lectura, vista dividida, ventana nueva y lado a lado, zoom de varias páginas, comparar
   **y combinar**, marcas por revisor, cambios en filas de tabla, exportar a PDF directo con marcadores y propiedades.
8. **Cierre.** Repaso de la cinta contra la de Word (botones, nombres, atajos), accesibilidad, rendimiento con
   documentos de 100 páginas, `.doc` con imágenes y encabezados (hoy solo lectura de texto), documentación y versión.

Cada fase se cierra como en Calc: pruebas unitarias, comprobación en **Word real** donde se pueda, e2e con capturas,
`docs/LIMITACIONES.md`, bitácora y memoria, y se pregunta antes del commit.

## 5. Bitácora

### Fase 1 — fidelidad con Word (2026-12-12)

- **Viñetas:** el escritor tenía las cadenas de los símbolos de Symbol y Wingdings **vacías** en el código fuente, así que
  **todas** las listas con viñetas que guardaba Nova salían sin viñeta en Word (no solo las que venían de Word).
- **Comentarios:** los encabezados y pies se generan antes que el cuerpo y no se reiniciaba el contador de posiciones:
  **cualquier documento con encabezado o pie perdía las marcas de sus comentarios** al guardar.
- **Marcadores** entre párrafos: pasan al inicio del párrafo siguiente. Nova guarda un marcador como un punto, no como un
  intervalo: el nombre se conserva, el texto que abarcaba no.
- **Tabla de contenido** escrita como campo suelto (sin el `sdt` de la galería): se agrupa en un bloque de tabla de
  contenido con su instrucción.
- **Campos que Nova no calcula** (`STYLEREF`, `DOCPROPERTY`, `SAVEDATE`, `NUMWORDS`, `USERNAME`…): se conservan con su
  instrucción y su último resultado.
- **Párrafo vacío sobrante** después de cada tabla: ya solo se añade cuando Word lo exige.
- **Comparador:** `scripts/word-compare/roundtrip.ps1 -Dir <carpeta>` pasa cada `.docx` por Nova y compara en Word
  páginas, párrafos, tablas, notas, comentarios, revisiones, vínculos, campos, tablas de contenido, marcadores, formas,
  imágenes, controles, secciones y tipos de lista. En los dos documentos de prueba de Word: **0 diferencias**.
- Verificado: writer-core 228 (la prueba de rendimiento de temas tarda 1,2 s sola; falló una vez por carga del equipo),
  apps/suite 835, e2e de Writer (base, referencias, revisión, formatos, objetos, maquetación y correspondencia).

### Fase 2 — paginación y tipografía (2026-12-12)

- **La causa principal no eran las fuentes** (este equipo tiene Office): Word multiplica el interlineado por la altura de
  línea de la fuente (Calibri: 1,22) y Nova solo por el tamaño, un 18 % menos por línea. Se resuelve con
  `writer-core/src/line-metrics.ts` (factor por fuente, variables CSS `--nw-mult`, `--nw-sl`, `--nw-exact`). El `.docx`
  guarda el mismo valor que antes.
- Un párrafo con texto más pequeño que el predeterminado reservaba una línea de Calibri 12: ahora sigue a su texto
  (`apps/suite/src/writer/line-strut.ts`).
- Las tablas añadían 8 pt debajo que Word no añade.
- **Carlito y Caladea** (OFL) como sustitutas métricas de Calibri y Cambria.
- **Medido:** `scripts/word-compare/corpus-pages.ps1` crea 6 documentos en Word y `pages.mjs` compara las páginas.
  Antes: el documento de prueba daba 7 páginas contra 9. Ahora: **0 % de diferencia en los 6** y en el de prueba (9 y 9).
  El objetivo era ≤ 5 %.
- Verificado: writer-core 229, apps/suite 835, los 26 e2e de Writer.
- Sin medir: un equipo sin Calibri ni Cambria (con Carlito y Caladea).

### Fase 4 — listas y numeración (2026-12-12)

- **Medido antes:** un documento de Word con 30 párrafos (títulos numerados, lista 1./1.1./1.1.1., letras con
  continuación y reinicio, empieza en 5, romanos, 01, «Capitulo %1:», viñetas Wingdings y ordinales) volvía de Nova con
  **26 diferencias**. **Ahora: 0**, comparando el texto de cada número, su nivel, sus sangrías, su estilo y las páginas.
- `writer-core/src/lists.ts`: definición de lista de 9 niveles y cálculo de los números de todo el documento; el lector y
  el escritor de `.docx` conservan la definición (también estilos de lista, estilos vinculados y viñetas de imagen). Se
  conserva además el «espaciado contextual» de los párrafos.
- En pantalla, `apps/suite/src/writer/list-labels.ts` dibuja los números con las sangrías de cada nivel.
- **Interfaz:** galerías de viñetas, numeración y lista multinivel; «Definir nueva viñeta / formato / lista multinivel»,
  «Reiniciar en 1», «Continuar numeración», «Establecer valor», títulos numerados y estilos de lista guardados.
- **Comprobado:** `scripts/e2e-writer-lists.mjs` (7 comprobaciones) y los documentos creados en Nova abiertos en Word 16
  (mismos números, sangrías y viñeta de imagen).
- **Límites corregidos después (mismo día):** los estilos de lista viajan en el documento como estilos de numeración de
  Word; «Cambiar nivel de lista» en la cinta; el texto tras un número ancho salta a la siguiente tabulación; y las
  tablas sin estilo se guardan sin «Table Grid», con lo que `3-tablas.docx` vuelve a tener 5 páginas en Word (antes 4).
  La e2e de listas tiene ahora 10 comprobaciones y los 7 documentos de muestra vuelven de Word con 0 diferencias.

### Fase 3 — objetos flotantes (2026-12-12)

- **Medido antes:** un documento de Word con 6 objetos (imágenes cuadrada, estrecha, detrás y arriba-abajo; cuadro de
  texto; forma delante) volvía de Nova con **6 diferencias**: se perdía a qué era relativa la posición, las alineaciones
  y el ajuste estrecho. **Ahora: 0 diferencias**, comparando también relleno, línea y color de letra de las formas.
- El ancla (`wp:anchor`) se guarda como la escribió Word (`writer-core/src/docx/anchor.ts`) y se escribe igual
  mientras no cambie el ajuste; arrastrar solo cambia la distancia.
- En pantalla, `apps/suite/src/writer/float-layout.ts` coloca los objetos después de paginar, con una hoja de estilo
  propia dentro de la hoja (así también se imprimen). Comparado a la vista con el PDF de Word del mismo documento.
- **Estilo de tema de las formas** (`wps:style`): las formas de Word salían sin relleno; ahora se ven y se conservan.
- **Interfaz:** menú «Posición» (en línea y las nueve posiciones) y cuadro «Opciones de diseño» (ajuste, lado, posición
  horizontal y vertical, alineada o a una distancia, y distancia al texto) en imágenes, formas, SmartArt y gráficos.
- **Comprobado:** `scripts/e2e-writer-float.mjs` (8 comprobaciones: cinta, cuadro, arrastre, guardar y reabrir,
  imprimir); un documento creado en Nova abierto en Word 16 da la posición y el ajuste esperados.
- **Pendiente para la fase 7:** la vista de impresión baja todo el texto unos 11 px respecto a la pantalla (con o sin
  objetos); se vio al probar esta fase.

### Fase 5 — texto y párrafo que faltaban (2026-12-13)

- **Medido antes:** un documento hecho en Word con efectos, escala, posición, interletraje, texto oculto, borde de
  carácter, efectos de Word 2010, capitular, bordes por lado, trama y estilos de carácter volvía de Nova con
  **31 diferencias**. **Ahora: 0** (sin contar el formato de la marca de párrafo, que Nova no guarda).
  `roundtrip.ps1` compara ahora también ese formato letra a letra y párrafo a párrafo.
- **Al comparar de nuevo los documentos de fases anteriores** salieron pérdidas que no se medían antes; se corrigieron
  la de los estilos integrados (tomaban el aspecto de Nova y no el del archivo), la de la tabulación propia de cada
  nivel de lista y la del formato del resultado de un campo.
- `writer-core`: `para-format.ts` (bordes por lado, trama, capitular, efectos) y `docx/text-fx.ts` (efectos `w14`).
- **Interfaz:** «Efectos de texto» y «Bordes» en Inicio, «Letra capital» en Insertar > Texto, «Conjuntos de estilos»
  en Diseño, Inspector de estilos, cuadros «Bordes y sombreado», «Tabulaciones» y «Letra capital», opciones nuevas en
  «Fuente» y en «Estilos», y filtros de formato en «Buscar».
- **Comprobado:** `scripts/e2e-writer-textformat.mjs` (11 comprobaciones) y el documento creado en Nova por esa prueba,
  abierto en Word 16.

### Fase 6 — campos y bloques de creación (2026-12-14)

- **Medido antes:** un documento de Word con 22 campos, un control de fecha y una sección repetida volvía de Nova con
  **11 diferencias** (modificadores de `PAGE`/`TITLE`, el campo dentro del `IF`, el tipo del control de fecha, la
  sección repetida, la hora). **Ahora: 1**, el resultado de un campo con formatos mezclados (límite conocido).
  `roundtrip.ps1` compara ahora cada campo (instrucción y resultado) y cada control.
- La hora cambiaba porque Nova marcaba todos los documentos como `es-ES`: ahora se conserva el idioma del documento.
- `writer-core/src/fields.ts`: interpreta y calcula las instrucciones (formatos de fecha y número, `IF`,
  `DOCPROPERTY`, `STYLEREF`, campos anidados). Se leen y escriben también Empresa, propiedades personalizadas, fecha
  de creación y el glosario (bloques de creación).
- **Interfaz:** «Insertar campo», «Fecha y hora», «Partes rápidas», organizador y «Crear bloque de creación»; «Sección
  repetida» en Programador; «Mostrar códigos de campo»; empresa y propiedades personalizadas en «Propiedades».
- **Comprobado:** `scripts/e2e-writer-fields.mjs` (8 comprobaciones); el documento creado en Nova abierto en Word 16
  (mismos valores tras actualizar allí los campos, sección repetida con 2 elementos); y una plantilla de Word pasada por
  Nova, en la que Word ve los mismos 2 bloques de creación.
- **Límites cerrados después (mismo día):** filas de tabla como sección repetida (antes se perdían al abrir: en una muestra con campos
  y una tabla repetida, 25 diferencias → 4, las 4 de resultados con formato mezclado); bloques de creación importados desde
  plantillas de Word; más campos calculados, variables del documento y números con letras (comprobados contra Word 16); y
  corregido un fallo de la fase: una fórmula fuera de una tabla daba «!Error de sintaxis» al actualizar. 11 comprobaciones
  en el e2e; Word ve las secciones repetidas creadas en Nova con sus 2 elementos.

### Fase 7 — vistas y revisión (2026-12-14)

- **Impresión desplazada:** no era la impresión, sino que el HTML se volvía a interpretar: un párrafo con un cuadro de
  texto tiene bloques dentro de un `<p>`, el navegador lo cerraba antes y todo bajaba 8 pt. Ahora esos párrafos se
  escriben como `div` al imprimir y exportar (`serializable.ts`). El e2e de flotantes mide desde la hoja.
- **Revisión:** filas de tabla con `w:ins`/`w:del` (leer, escribir, registrar, aceptar y rechazar); «Revisores» para
  ocultar las marcas de quien se quiera; «Combinar» (`writer-core/src/combine.ts`).
- **PDF directo:** la copia de impresión se monta en la propia ventana, el comando de Rust `print_to_pdf` llama a
  `Page.printToPDF` de WebView2 y `pdf-lib` (MIT) añade propiedades y marcadores.
- **Vistas:** modo de lectura, una o varias páginas, vista dividida, nueva ventana y ver en paralelo.
- **Comprobado:** `scripts/e2e-writer-views.mjs` (10 comprobaciones); en Word 16, un documento con una fila insertada y
  otra eliminada conserva las dos (solo cambia el recuento por las marcas de formato de celda, que no se guardan); el
  comando de PDF, ejecutado en la aplicación de escritorio de desarrollo (3 páginas como en Nova, A4, título y marcador).
- **Sin comprobar:** «Nueva ventana» y el diálogo de guardar del PDF en la aplicación de escritorio (la ventana nueva se
  probó en el navegador).

### Fase 7 — límites principales cerrados (2026-12-14)

- **Varias páginas editable:** la hoja real se presta a la casilla pulsada (`views.tsx`), la cinta sigue disponible y el
  cursor arrastra el editor de una página a otra. Esc deja de escribir; otro Esc cierra.
- **Nueva ventana editable:** `twin.ts`. La segunda ventana es el editor completo; los cambios del texto viajan como
  pasos de ProseMirror con un número de versión que lleva la primera, y el resto del documento entero cuando cambia.
- **Ver en paralelo:** `side.ts`. El otro documento se abre en su ventana, paginado y editable; en el escritorio las dos
  se reparten la pantalla. Sustituye al panel de texto continuo.
- **Cambios de formato:** `prChange` en párrafo, tabla y celda (`w:pPrChange`, `w:tblPrChange`, `w:tcPrChange`); Nova
  no conservaba ninguno. También los registra.
- **Papel por sección:** al imprimir y exportar, cada tramo de páginas iguales va en una página CSS con nombre.
- **Comprobado:** `e2e-writer-views.mjs` (13); en Word 16, un documento suyo con 4 revisiones de formato vuelve con 0
  diferencias, y uno de Nova muestra sus 3 revisiones y al rechazarlas queda como estaba; en la aplicación de
  escritorio, nueva ventana y ver en paralelo (cada una en media pantalla) y PDF con una hoja vertical y otra apaisada.
- **Sin comprobar:** el cuadro de guardar del PDF y el de abrir de «Ver en paralelo» en la aplicación de escritorio.

### Fase 8 — cierre (2026-12-14)

- **Atajos, medidos en Word:** este Word está en español y usa otros que Nova. Se añadió el juego de Word en español como
  opción (el de por defecto no cambia), con `writer/shortcuts.ts`; se corrigió Ctrl+5 (tachaba; en Word es interlineado
  1,5) y que Ctrl+Alt se comiera los caracteres de AltGr.
- **Cinta:** Ordenar párrafos, Sombreado, Página en blanco e Insertar texto de archivo; nombres de Word («Vínculo»,
  «Guiones», «Insertar nota al final», «Elementos rápidos»).
- **Accesibilidad:** ningún control sin nombre en la cinta ni en 57 cuadros.
- **Rendimiento:** con 106 páginas cada pulsación tardaba **376 ms**. Causas: un selector CSS de hermanos
  (`.nw-gap + *`) que hacía recalcular los estilos de todo el documento, y la paginación en cada pulsación. Ahora ~**90 ms**.
- **`.doc`:** imágenes en línea y flotantes, secciones, encabezados, pies y campos, probado con documentos hechos en
  Word; convertidos a `.docx` y abiertos en Word coinciden en encabezados, secciones, imágenes, notas y campos. Sigue sin
  estilos (el tamaño heredado del estilo se pierde: 12 pt salen como 11). Una muestra daba 4 páginas en Word contra 2 en
  Nova; la causa es el modo de compatibilidad 2003 del `.doc`: convertido por Word al modo actual también da 2.
- **Comprobado:** `scripts/e2e-writer-closing.mjs` (9 comprobaciones); `formats/doc-word.test.ts` usa los `.doc` de Word
  si `NOVA_DOC_DIR` apunta a ellos.
