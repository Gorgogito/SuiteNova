# Nova Slides frente a Microsoft PowerPoint, ronda 3

**Estado: aprobado** (2026-12-14): las 8 fases en este orden. Las 8 fases hechas.

## 1. Cómo se comparó

- **Microsoft PowerPoint 16.0 (compilación 20810)**, automatizado por COM (PowerShell).
- Una presentación de 6 diapositivas hecha en PowerPoint (tema Facet, viñetas, animaciones, desencadenador, trayectoria,
  transiciones con Transformación, SmartArt, gráfico, WordArt, conector, grupo, imagen con efectos 3D, tabla, audio,
  comentario, hipervínculo, secciones y presentación personalizada).
- **Ida y vuelta:** se lee y se escribe con `slides-core`; PowerPoint abre las dos y se comparan objeto a objeto, XML a
  XML y en imagen.
- **Pantalla:** la misma presentación abierta en Nova Slides (Edge sin ventana), comparada con la imagen de PowerPoint.
- Es **una sola muestra**: lo que no aparece en ella está sin medir. El inventario de funciones sale del código.

## 2. Lo que se midió

### Va bien
- PowerPoint abre lo que escribe Nova. Se conservan textos, fuentes, niveles, diseños (18), tema, secciones,
  presentación personalizada, las 6 animaciones con su disparo, el desencadenador, la trayectoria, las transiciones
  (también Transformación), notas, comentario, SmartArt, gráfico, tabla y su estilo, conector enganchado y grupo.

### Fallos al dibujar en Nova
| Fallo | Detalle |
|---|---|
| **Gráficos en el sitio equivocado** | Se dibujan siempre en la esquina superior izquierda; el marco de selección sí está bien. Pasa también con un gráfico insertado desde Nova. Causa: `ChartView` (`slides/render/chart.tsx`) no posiciona el dibujo. **Está en la 0.0.20.** |
| Colores del gráfico | El de un archivo con tema Facet sale en azul, naranja y gris; en PowerPoint, con los verdes del tema |
| Audio | Se ve un segundo icono de altavoz y los controles de audio del navegador encima |
| Imagen con giro 3D | Se dibuja plana (no hay 3D) |

### Pérdidas al guardar
| Se pierde | Efecto |
|---|---|
| Formato 3D (bisel, cámara, luz), en formas, imágenes y tema | La imagen girada en 3D queda plana en PowerPoint |
| Vínculo de reproducción del audio (`ppaction://media`) | Sin medir si el clic en el icono sigue reproduciendo |
| Patrón de notas: marcadores (de 6 a 2) y número en las notas | Páginas de notas distintas |
| Identificadores `creationId` | Sin medir; PowerPoint los usa en Transformación y en comentarios |
| Fuentes del tema por idioma (154 entradas) | Sin medir |

## 3. Lo que PowerPoint tiene y Nova Slides no (según el código, sin medir)

- **Animaciones:** 10 de entrada, 5 de énfasis y 5 de salida; ninguna trayectoria se puede crear; los desencadenadores
  se conservan pero no se crean.
- **Transiciones:** 17. Falta **Transformación (Morph)**, que se conserva pero no se reproduce, y muchas más.
- **Vistas:** sin patrón de notas ni patrón de documentos.
- **Dibujar:** no hay pestaña de tinta (sí lápiz y puntero láser al presentar).
- **Vídeo y grabación:** el vídeo exportado es WebM sin animaciones, transiciones ni sonido; la narración es por
  diapositiva.
- **`.ppt`:** solo texto.
- **No se hará:** Copilot y Diseñador, coautoría en la nube, traducción, imágenes de archivo en línea, VBA real.

## 4. Plan propuesto (8 fases)

1. **Fallos medidos.** Gráficos (posición y colores), audio, y no perder al guardar 3D, vínculo del audio, patrón de
   notas, `creationId` ni fuentes del tema.
2. **Fidelidad con más muestras.** Los temas de Office, todos los diseños, tipos de gráfico y SmartArt, tablas y texto;
   corregir lo que salga en el archivo y en pantalla, incluido dibujar bisel y giro 3D básicos.
3. **Animaciones.** Catálogo mucho más completo, trayectorias editables, desencadenadores, por párrafos, panel.
4. **Transiciones.** Transformación y las que faltan.
5. **Presentar, grabar y exportar.** Herramientas de la presentación y del moderador, grabar la presentación completa,
   vídeo con animaciones, transiciones y sonido.
6. **Patrones y diseño.** Patrón de notas y de documentos, formato del fondo, gestión de diseños.
7. **Dibujar y objetos.** Tinta sobre la diapositiva, y lo que falte en Insertar.
8. **Cierre.** Cinta y atajos contra PowerPoint, accesibilidad, rendimiento con 100 diapositivas, `.ppt`,
   documentación y versión.

Cada fase se cierra con pruebas, comparación en PowerPoint real, capturas revisadas y `docs/LIMITACIONES.md`, y se pide
permiso antes del commit. `LIMITACIONES.md` dice aún que nada se ha abierto en PowerPoint: se corrige en la fase 1.

## 5. Bitácora

### Fase 1 — fallos medidos (2026-12-14)

- **Gráficos:** `ChartView` no posicionaba el dibujo (todos salían en la esquina, también en miniaturas e impresión).
  Ahora va en su caja, con `data-id`. Los colores salen del tema del archivo: una serie con su acento automático no fija
  color, así que sigue al tema y el XML original se conserva.
- **Audio:** el icono se pintaba dos veces. Los controles del navegador ya no tapan la diapositiva: un reproductor sale
  debajo del icono solo con el audio seleccionado.
- **Al guardar** se conservan 3D (formas, imágenes, tema), `creationId` de objetos y diapositivas (y el comentario
  apunta al de su diapositiva), fuentes del tema por idioma, patrón de notas, marcadores de la página de notas y el
  vínculo de reproducción del audio.
- **Comprobado en PowerPoint:** la muestra pasada por Nova da el mismo volcado y la misma imagen que el original.
  Pruebas: `pptx/preserve.test.ts`, colores en `chart-core/src/dml.test.ts`, posición en `e2e-slides-chart.mjs`.
- **Queda para la fase 2:** bisel y giro 3D en pantalla, texto de los gráficos como PowerPoint, detalles de patrón y
  diseños que no se conservan (efectos vacíos, `buFontTx`).

### Fase 2 — fidelidad con más muestras (2026-12-14)

Banco de 16 presentaciones hechas en PowerPoint por COM. De cada una: ida y vuelta por Nova, volcado de ambas en
PowerPoint y captura de cada diapositiva en Nova junto a la exportación de PowerPoint.

- **Grave, estaba en la 0.0.20:** los temas con fondo de imagen (Ion, Integral, Ion Boardroom, Organic) se guardaban como
  archivos que PowerPoint daba por dañados (el tema salía sin su relación ni el espacio de nombres `r:`).
- **Al guardar:** los estilos de tabla del archivo vuelven enteros (se perdían el fondo y la sombra de los temáticos).
- **En pantalla:** formas sombreadas en gris; conectores de SmartArt fuera de sitio (rutas en EMU); textos de SmartArt
  mal colocados (`txXfrm`); fondos sin duotono; tablas temáticas vacías o sin encabezado; puntas de flecha en formas
  cerradas.
- **Gráficos** (también en Calc y Writer): barras horizontales invertidas, fechas como números, áreas translúcidas,
  ejes de dispersión sin cero, radar al revés, sin título automático y paredes 3D oscuras.
- **3D:** giro de las cámaras (`slides-core/three.ts`, ángulos medidos en PowerPoint) y bisel básico.
- **Pendiente:** ver `docs/LIMITACIONES.md`.

### Fase 3 — animaciones (2026-12-14)

- **Catálogo medido:** PowerPoint generó por COM cada efecto con cada dirección (514 variantes); de ahí sale
  `slides-core/src/animcatalog.ts` (273 entradas: el XML exacto de cada efecto).
- **Modelo:** cada efecto conserva su XML. Editar una animación ya no convierte las demás en algo más simple.
- **Guardado:** `p:timing` se genera como PowerPoint (secuencias interactivas, `bldLst`, inicio automático, repetición).
  Las 514 variantes, leídas y regeneradas, dan en PowerPoint el mismo volcado; una presentación creada en Nova con los
  197 efectos, por letras, desencadenador y trayectoria dibujada se abre y se reconoce entera.
- **En pantalla:** un solo intérprete (`animfx.ts`, `present/fx.ts`) para cualquier efecto; los estados finales se
  mantienen (trayectorias, tamaño, giro), los desencadenadores funcionan y la primera diapositiva ya reproduce sus
  animaciones automáticas.
- **Interfaz:** galería completa, opciones por dirección, párrafo, palabra y letra, intervalos, desencadenador, panel con
  barras de tiempo y arrastre, trayectorias dibujadas y editables sobre la diapositiva, «Copiar animación».
- **Corregido de paso:** duplicar o pegar una diapositiva borraba sus animaciones.

### Fase 4 — transiciones (2026-12-14)

- **Catálogo medido:** PowerPoint puso por COM cada `PpEntryEffect` (147) y los tres modos de Transformación; de ahí sale
  `slides-core/src/transitions.ts` (56 tipos, 149 variantes).
- **Comprobado en PowerPoint:** las 146 regeneradas desde el modelo dan el mismo efecto y duración; las 149 creadas
  desde cero se abren y son distintas entre sí; el sonido se reconoce.
- **Hallazgo:** PowerPoint no abre un archivo con Galería, Transportador, Noria, Conmutar o Voltear sin `dir`, aunque sea
  el valor por defecto.
- **En pantalla:** todas tienen reproducción (`present/transitions.ts`) y Transformación funciona por objetos, palabras y
  caracteres (`present/morph.ts`).
- **Corregido de paso:** la presentación podía saltarse la transición si React tardaba más de dos fotogramas en montar
  las dos diapositivas (así pasaba en Edge sin ventana); «Sonido» no tenía control y se perdía al editar la transición.

### Fase 5 — presentar, grabar y exportar (2026-12-14)

- **Vídeo:** MP4 (H.264 + AAC) generado fotograma a fotograma con animaciones, transiciones, narración, sonidos y vídeos
  incrustados (`export/video.tsx`, `export/timeline.ts`, `export/mp4.ts`, sin dependencias nuevas). PowerPoint 16 lo
  inserta con su duración, 30 fps y sonido.
- **Grabar la presentación:** narración, tiempos y clics por diapositiva; pausar, detener, guardar o descartar; borrar
  narración o tiempos.
- **Herramientas:** colores de tinta, borrador, conservar la tinta como forma libre, todas las diapositivas, zoom, pausar
  el avance, última vista. En la vista de moderador: lápiz, borrador, láser, pausar y reiniciar el reloj, hora, todas las
  diapositivas y disparadores.
- **Corregido de paso (fallos anteriores):** no se guardaba ninguna opción de audio y vídeo (inicio automático, repetir,
  volumen, silencio, ocultar, recorte), así que una narración dejaba de sonar sola al reabrir; con tiempos, cada clic
  pendiente sumaba otra vez el tiempo entero de la diapositiva; «Reproducir las narraciones» no tenía control.

### Fase 6 — patrones y diseño (2026-12-14)

- **Fondo:** los 12 estilos de fondo de PowerPoint (antes eran propios), con el tercer relleno de fondo del tema Office
  igual al de PowerPoint; opciones de mosaico para fondos y rellenos con imagen.
- **Patrón de notas y de documentos:** vistas editables (`pagemaster.ts`), leídas y escritas en `.pptx`, encabezado y
  pie de las páginas, e impresión de notas y documentos según su patrón.
- **Diseños:** casillas de título, texto y pies en el patrón y en los diseños; marcadores verticales.
- **Corregido de paso (fallos anteriores):** un fondo con degradado, imagen o trama se dibujaba con el de la primera
  diapositiva en pantalla (todos usaban el mismo identificador); los marcadores añadidos a un diseño recibían todos el
  mismo índice; el patrón de documentos del archivo se perdía al guardar.

### Fase 7 — dibujar y objetos (2026-12-14)

- **Pestaña Dibujar:** lápiz, resaltador, borrador de trazos, colores y grosores, *Tinta a forma*. La tinta es un objeto
  propio (`ink.ts`), leído y escrito como `p:contentPart` con InkML. Comprobado en PowerPoint 16 en los dos sentidos.
- Las anotaciones de la presentación se conservan como tinta (antes como formas libres).
- **Corregido de paso (fallo anterior):** un objeto incrustado hecho con PowerPoint se veía vacío y se perdía al guardar.
- **Insertar:** *Objeto* desde un archivo de Office y *Grabación de pantalla*; PowerPoint abre ambos.
- **Queda para la fase 8:** menú contextual (no existe en Slides), cinta y atajos.

### Fase 8 — cierre (2026-12-14)

- **Menús del botón derecho** (no existían) en objeto, diapositiva, miniatura y sección, también con Mayús+F10.
- **Cinta y atajos:** pestaña *Grabar*; atajos que faltaban (Ctrl+H, Ctrl+Espacio, Ctrl+[ y ], F12, Alt+F5, Alt+F9,
  Mayús+F9, Alt+F10, moverse entre diapositivas y mover diapositivas con el teclado).
- **Corregido:** en una presentación recién abierta, *Diseño*, *Ocultar*, *Duplicar* y *Eliminar diapositiva* no hacían
  nada hasta hacer clic en una miniatura.
- **Accesibilidad:** revisados pestañas, paneles y diálogos: controles con nombre, foco dentro del diálogo y Esc.
- **100 diapositivas:** todo por debajo de 0,3 s en el equipo de desarrollo.
- **`.ppt`:** además del texto, formas, imágenes, formato, fondo y notas; comparado con PowerPoint 16.
- **Versión 0.0.21.**
