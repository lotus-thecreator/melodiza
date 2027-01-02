// Ayuda (?): qué hace cada gesto, con pestañas para teléfono y computadora.
import { $, on } from './state.js';

const S = (id, title, rows) => ({ id, title, rows });

const PHONE = [
  S('timeline', 'Línea de tiempo', [
    ['1 toque en un bloque', 'Lo selecciona. Abajo aparecen sus botones: Editar, Dividir, Duplicar y Eliminar.'],
    ['✂ Dividir', 'Corta el bloque seleccionado en dos. Corta donde está el cursor de reproducción (toca la regla para ponerlo); si el cursor no está dentro del bloque, lo corta por la mitad. El sonido no cambia.'],
    ['2 toques seguidos en un bloque', 'Abre el editor de notas o de batería.'],
    ['Arrastrar un bloque (1 dedo)', 'Lo mueve. Se pega al compás; cambia el imán 🧲 de abajo a Negra o Paso para más precisión. Si lo arrastras a otra pista del mismo tipo, se cambia de pista.'],
    ['Arrastrar el borde derecho', 'Alarga o acorta el bloque. Al alargar, el patrón se repite (loop).'],
    ['2 toques en un carril vacío', 'Crea un bloque nuevo ahí.'],
    ['Deslizar en zona vacía (1 dedo)', 'Mueve la vista de la línea de tiempo.'],
    ['Tocar la regla de arriba', 'Pone el cursor de reproducción en ese punto.'],
    ['Botones − y +', 'Acercan o alejan la línea de tiempo. El «+» de la regla agrega 4 compases.'],
    ['Tocar el nombre de una pista', 'Abre sus ajustes: sonido, volumen, paneo y efectos.'],
    ['Pista de audio', 'Toca su nombre → Cargar audio. El audio aparece como un bloque con su onda y suena tal cual (sin notas). Se puede mover, recortar con el borde derecho, dividir y duplicar.'],
    ['Bucles y línea de tiempo', 'Son los mismos bloques: lo que dibujas en una vista aparece en la otra (hasta 8 bloques por pista tienen fila en Bucles).'],
    ['🎹 Piano virtual', 'Toca el botón 🎹 (arriba, o en el editor). Toca las teclas y desliza el dedo para tocar varias notas seguidas. Con ◀ ▶ cambias de octava. Si la pista es de batería, salen 12 pads, cada uno con su tecla (u i o p / j k l ñ / 7 8 9 0) para tocarlos con el teclado de la computadora.'],
    ['∿ Automatización', 'Toca el botón ∿ en el encabezado de la pista y se abre una ventanita debajo. Elige qué mover (volumen, paneo, EQ, reverb, compresor; en sintetizador también brillo, ataque y release). Toca para crear puntos, arrástralos para moverlos y toca dos veces un punto para borrarlo.'],
    ['Ruedas PITCH y BRILLO', 'Arrastra la rueda PITCH hacia arriba o abajo para doblar el tono: al soltarla regresa sola al centro. La rueda BRILLO abre o cierra el filtro y se queda donde la dejes.'],
    ['● Grabar', 'Toca ● y se pone a sonar el proyecto; lo que toques en el piano o en un teclado MIDI se guarda en un bloque nuevo (o en el bloque donde estás, o en el del editor, en bucle). Las notas se ajustan a 1/16. 🔔 activa el metrónomo.'],
    ['Teclado MIDI', 'Conéctalo por USB y toca el botón MIDI del piano (Chrome o Edge). Funcionan las notas, la rueda de pitch, la de modulación (brillo) y el pedal de sustain. En batería, tus pads deben mandar notas seguidas desde E1 (nota 40; banco 1 de casi todos los controladores). Si los tuyos empiezan en otra nota, toca el botón Pads y luego tu primer pad.'],
  ]),
  S('editor', 'Editor de notas (piano roll)', [
    ['1 toque en un espacio vacío', 'Pone una nota con el largo elegido en «Largo».'],
    ['Tocar, no soltar y arrastrar a la derecha', 'Crea la nota y la estira mientras arrastras.'],
    ['Arrastrar el extremo derecho de una nota', 'La alarga o la acorta. Es la parte derecha, con una rayita oscura.'],
    ['Arrastrar el cuerpo de una nota', 'La mueve en tiempo y en tono.'],
    ['1 toque sobre una nota', 'La borra. Si fue sin querer, toca ↶ para deshacer.'],
    ['2 dedos arrastrando', 'Mueve la vista arriba, abajo y a los lados (con 1 dedo la cuadrícula no se desplaza porque ahí dibujas).'],
    ['2 dedos separándose o juntándose', 'Zoom horizontal. También sirven los botones − y +.'],
    ['⬚ Selección', 'Activa el modo selección. Toca notas para sumarlas o quitarlas; arrastra en un espacio vacío para encerrar varias con un recuadro; toca un espacio vacío para limpiar.'],
    ['Con notas seleccionadas', 'Arrastra una para mover todas juntas (tiempo y tono) o arrastra su extremo derecho para alargarlas juntas. Abajo: Todo, Duplicar (las copia justo después) y Borrar.'],
    ['Tocar una tecla de la izquierda', 'Suena esa nota.'],
    ['Compases', 'Cambia el largo del patrón: 1, 2, 4 u 8 compases.'],
    ['⋯', 'Renombrar, repetir el patrón al doble, borrar notas o eliminar el bloque.'],
  ]),
  S('drums', 'Loop de batería', [
    ['1 toque en una casilla', 'Pone o quita un golpe.'],
    ['Arrastrar con 1 dedo sobre varias casillas', 'Pinta golpes (o los borra, según con qué casilla empezaste).'],
    ['2 dedos arrastrando', 'Mueve la vista.'],
  ]),
  S('session', 'Bucles (como Ableton)', [
    ['1 toque en un bucle', 'Lo lanza: empieza en el siguiente compás y se repite. Otro toque lo detiene.'],
    ['Toque en una casilla con «+»', 'Crea un bucle vacío y abre el editor.'],
    ['✎', 'Edita el bucle.'],
    ['▶ de la izquierda (1 a 8)', 'Lanza toda la fila a la vez.'],
    ['■ del encabezado', 'Detiene esa pista (o todas, la de la esquina).'],
    ['Editor → ⋯ → Copiar a la línea de tiempo', 'Lleva un bucle a la línea de tiempo como bloque.'],
  ]),
  S('fx', 'Efectos', [
    ['Nombre de la pista → pestaña Efectos', 'EQ (graves, medios, agudos), Reverb y Compresor. Activa cada uno con su interruptor.'],
    ['Punto verde junto al nombre', 'Esa pista tiene efectos activos.'],
  ]),
];

const PC = [
  S('timeline', 'Línea de tiempo', [
    ['Clic en un bloque', 'Lo selecciona; abajo aparecen Editar, Dividir, Duplicar y Eliminar.'],
    ['S  (o botón ✂ Dividir)', 'Divide el bloque seleccionado donde está el cursor de reproducción (clic en la regla para ponerlo); si no está dentro del bloque, lo divide por la mitad.'],
    ['Doble clic en un bloque', 'Abre el editor de notas o de batería.'],
    ['Arrastrar un bloque', 'Lo mueve (a otra pista del mismo tipo también). Se pega al compás; el imán 🧲 cambia el ajuste.'],
    ['Arrastrar el borde derecho', 'Alarga o acorta; al alargar, el patrón se repite (loop).'],
    ['Doble clic en un carril vacío', 'Crea un bloque nuevo.'],
    ['Clic en la regla', 'Mueve el cursor de reproducción.'],
    ['Rueda del mouse / Shift + rueda', 'Desplaza vertical / horizontal.'],
    ['Supr o Retroceso', 'Elimina el bloque seleccionado.'],
    ['Ctrl + D', 'Duplica el bloque seleccionado.'],
    ['Espacio', 'Reproducir / pausa (se queda donde estaba).'],
    ['Enter · Inicio · W', 'Regresa al inicio de la canción.'],
    ['S', 'Divide el bloque seleccionado.'],
    ['Ctrl + Z · Ctrl + Y', 'Deshacer · rehacer (también Ctrl + Mayús + Z).'],
    ['Clic en el nombre de una pista', 'Abre sus ajustes: sonido, volumen, paneo y efectos.'],
    ['Pista de audio', 'Clic en su nombre → Cargar audio. Aparece como un bloque con su onda y suena tal cual (sin notas); se mueve, se recorta, se divide (S) y se duplica.'],
    ['Bucles y línea de tiempo', 'Son los mismos bloques: lo que dibujas en una vista aparece en la otra (hasta 8 bloques por pista tienen fila en Bucles).'],
    ['🎹 Piano virtual', 'Botón 🎹 en la barra o en el editor. Clic y arrastra sobre las teclas para deslizarte entre notas; ◀ ▶ cambian la octava. En batería salen 12 pads con su tecla (u i o p j k l ñ 7 8 9 0).'],
    ['∿ Automatización', 'Botón ∿ en el encabezado de la pista: abre una ventana debajo con una curva. Elige el parámetro (volumen, paneo, EQ, reverb, compresor, brillo, ataque, release). Clic en vacío crea un punto, arrastra para moverlo, doble clic o clic derecho lo borra.'],
    ['Ruedas PITCH y BRILLO', 'Arrástralas con el mouse o usa las flechas: ↑ ↓ mueven el pitch (regresa al centro al soltar) y ← → el brillo (se queda donde lo dejes).'],
    ['● Grabar', 'Clic en ● y empieza a sonar; lo que toques con el mouse o un teclado MIDI se graba en un bloque (cuantizado a 1/16). Para detener: ■ o Espacio. 🔔 es el metrónomo.'],
    ['Teclado MIDI', 'Conéctalo y pulsa el botón MIDI del piano (Chrome o Edge). Notas, pitch bend, rueda de modulación (brillo) y pedal de sustain.'],
  ]),
  S('editor', 'Editor de notas (piano roll)', [
    ['Clic en un espacio vacío', 'Pone una nota con el largo elegido en «Largo».'],
    ['Clic, mantener y arrastrar a la derecha', 'Crea la nota y la estira.'],
    ['Arrastrar el extremo derecho de una nota', 'La alarga o la acorta (la parte derecha, con la rayita oscura).'],
    ['Arrastrar el cuerpo de una nota', 'La mueve en tiempo y en tono.'],
    ['Clic sobre una nota o clic derecho', 'La borra (Ctrl + Z la recupera).'],
    ['Shift + clic, o botón ⬚ Selección', 'Selecciona notas: clic suma o quita una; arrastrar en vacío dibuja un recuadro (con Shift suma a lo ya elegido).'],
    ['Arrastrar una nota elegida', 'Mueve todas las elegidas; su extremo derecho las alarga juntas.'],
    ['Ctrl + A · Ctrl + D · Supr', 'Elegir todas · duplicar las elegidas · borrarlas.'],
    ['Ctrl + rueda', 'Zoom horizontal. También los botones − y +.'],
    ['Rueda / Shift + rueda', 'Desplaza arriba-abajo / a los lados.'],
    ['Clic en una tecla de la izquierda', 'Suena esa nota.'],
  ]),
  S('drums', 'Loop de batería', [
    ['Clic en una casilla', 'Pone o quita un golpe.'],
    ['Arrastrar sobre varias casillas', 'Pinta o borra varios golpes.'],
  ]),
  S('session', 'Bucles (como Ableton)', [
    ['Clic en un bucle', 'Lo lanza al inicio del siguiente compás; otro clic lo detiene.'],
    ['Clic en «+»', 'Crea un bucle vacío y abre el editor.'],
    ['✎', 'Edita el bucle.'],
    ['▶ de la izquierda (1 a 8)', 'Lanza toda la fila.'],
    ['■', 'Detiene una pista (o todas, la de la esquina).'],
  ]),
  S('fx', 'Efectos', [
    ['Nombre de la pista → pestaña Efectos', 'EQ, Reverb y Compresor, cada uno con su interruptor.'],
  ]),
];

let tab = null;

function render(which, scrollTo) {
  tab = which;
  $('helpTabPhone').classList.toggle('on', which === 'phone');
  $('helpTabPC').classList.toggle('on', which === 'pc');
  const data = which === 'phone' ? PHONE : PC;
  $('helpBody').innerHTML = data.map((s) => `<section id="help-${s.id}"><h3>${s.title}</h3><dl>${
    s.rows.map(([k, v]) => `<div class="hrow"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`).join('');
  if (scrollTo) {
    const el = $('help-' + scrollTo);
    if (el) $('helpBody').scrollTop = el.offsetTop - 8;
  } else $('helpBody').scrollTop = 0;
}

export function openHelp(section) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const dlg = $('helpDlg');
  if (!dlg.open) dlg.showModal();
  render(tab || (coarse ? 'phone' : 'pc'), section);
}

export function initHelp() {
  $('helpTabPhone').onclick = () => render('phone');
  $('helpTabPC').onclick = () => render('pc');
  $('helpClose').onclick = () => $('helpDlg').close();
  $('helpBtn').onclick = () => openHelp(sectionForView());
  on('openHelp', openHelp);
}

function sectionForView() {
  if ($('editor').open) return 'editor';
  return document.body.dataset.mode === 'session' ? 'session' : 'timeline';
}
