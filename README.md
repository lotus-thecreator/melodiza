# Boceto · DAW minimalista en el navegador

Un DAW sencillo para anotar ideas musicales: sin anuncios, sin suscripciones, sin instalar nada.
Funciona en computadora y teléfono. Es un sitio estático (HTML + JavaScript), sin build.

## Qué incluye

- **Tus proyectos**: pantalla de inicio con tarjetas, y un menú *Nuevo proyecto* (Audio, Batería, MIDI, Plugin WAM o Vacío).
- **Línea de tiempo** (estilo BandLab): un carril por pista con **bloques** que se mueven, se alargan (el patrón se repite en bucle), se duplican y se eliminan. Ajuste al compás, a la negra o al paso, y zoom.
- **Editor emergente** al abrir un bloque: piano roll o loop de batería. Notas que se **mueven y se alargan/acortan**; en teléfono, 1 dedo dibuja y **2 dedos desplazan y hacen zoom**.
- **Bucles** (estilo Ableton): cuadrícula de pistas × filas; los bucles se lanzan al siguiente compás y se repiten. Se pueden copiar a la línea de tiempo.
- **Efectos por pista**: EQ de 3 bandas, Compresor y Reverb (también suenan en el WAV exportado).
- **Ayuda (?)** con una pestaña para teléfono y otra para computadora, y deshacer/rehacer.
- Pistas con **sintetizador**, **batería sintetizada**, **sampler** (tu propio audio) y **plugins WAM**.
- Guardado automático de cada proyecto en el navegador, y proyectos como archivo (`.boceto.json`, incluye tus samples).
- Exportar a **WAV** y a **MIDI**. Instalable como app (PWA) y abre sin internet.