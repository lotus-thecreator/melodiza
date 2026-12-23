# Boceto · DAW minimalista en el navegador

Un DAW sencillo para anotar ideas musicales: sin anuncios, sin suscripciones, sin instalar nada.
Funciona en computadora y teléfono. Es un sitio estático (HTML + JavaScript), sin build.

## Qué incluye

- **Pantalla de inicio «Tus proyectos»**: tarjetas con miniatura, y un menú *Nuevo proyecto* para empezar con **Audio**, **Batería**, **MIDI · Teclado**, **Plugin WAM** o **Vacío**. Cada proyecto tiene un menú ⋯ para renombrar, duplicar, exportar a archivo o eliminar, y un botón **Importar**.
- Pistas con **sintetizador**, **batería sintetizada**, **sampler** (cargas tu propio audio) y **plugins WAM** (instrumentos del navegador).
- Piano roll táctil: toca para poner o quitar una nota, arrastra para desplazarte.
- Volumen, paneo, mute y solo por pista.
- Guardado automático de cada proyecto en el navegador, y proyectos como archivo (`.boceto.json`, incluye tus samples).
- Exportar a **WAV** y a **MIDI**.
- Instalable como app (PWA) y abre sin internet.

## Probar en tu computadora

El navegador no permite módulos ES desde `file://`, así que usa un servidor local:

```bash
cd daw
python3 -m http.server 8000
# abre http://localhost:8000
```

## Subir a GitHub

1. Crea un repositorio vacío en GitHub (por ejemplo `boceto-daw`).
2. En esta carpeta:

```bash
git init
git add .
git commit -m "Primera versión"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/boceto-daw.git
git push -u origin main
```

## Conectar con Cloudflare

En el panel de Cloudflare (Workers & Pages) crea un proyecto **Pages** conectado a tu repositorio de GitHub:

- Framework preset: **None**
- Build command: *(vacío)*
- Build output directory: `/` (la raíz del repositorio)

Cada `git push` a `main` publica una versión nueva. Si cambias archivos, sube el número `VERSION` en `sw.js`
para que los dispositivos que ya instalaron la app descarguen la actualización.

## Plugins WAM (instrumentos del navegador)

1. Agrega una pista y elige **Plugin WAM**.
2. Pega la URL del `index.js` del plugin (debe ser un instrumento WAM 2.0 y el servidor debe permitir CORS).
3. Toca **Cargar plugin**. Las notas del piano roll se envían al plugin como MIDI.

Notas importantes:

- Los plugins VST/AU instalados en Windows **no funcionan** en el navegador; solo los WAM.
- Para iniciar el host WAM la app importa el SDK desde la URL que aparece en **Menú → Ajustes de plugins WAM**.
  Si tu plugin no carga, revisa esa URL (debe apuntar al archivo `initializeWamHost.js` del SDK de WAM) o aloja una copia en tu propio repositorio.
- Las pistas WAM suenan en tiempo real, pero **no entran en el WAV exportado** (sí en el MIDI).

## Estructura

| Archivo | Para qué sirve |
|---|---|
| `index.html`, `style.css` | Interfaz |
| `main.js` | Rutas: `#/` = inicio, `#/p/<id>` = estudio |
| `home.js` | Pantalla de inicio y menú de nuevo proyecto |
| `app.js` | Estudio: pistas, piano roll, menús |
| `audio.js` | Sintetizador, batería, sampler, secuenciador, host WAM |
| `export.js` | WAV y MIDI |
| `storage.js` | Varios proyectos en IndexedDB y archivos de proyecto |
| `sw.js`, `manifest.webmanifest` | App instalable y modo sin conexión |

## Ideas para después

Carpetas o etiquetas de proyectos, notas con duración arrastrable, deshacer/rehacer, grabar con teclado MIDI, efectos por pista, y cuentas con Keycloak para guardar proyectos en la nube.
