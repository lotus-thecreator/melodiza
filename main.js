// Punto de entrada: elige entre la pantalla de inicio y el estudio según la URL (#/ o #/p/<id>).
import { initHome, render as renderHome, toast } from './home.js';
import { initStudio, openStudio, afterOpen, closeStudio } from './app.js';

const $ = (id) => document.getElementById(id);
initHome();
initStudio();

let busy = Promise.resolve();
const route = () => (busy = busy.then(doRoute).catch((e) => console.warn(e)));

async function doRoute() {
  const m = location.hash.match(/^#\/p\/([\w-]+)(?:\?new=(\w+))?/);
  if (m) {
    const [, id, fresh] = m;
    if (!(await openStudio(id))) { toast('No se encontró el proyecto'); location.replace('#/'); return; }
    $('home').hidden = true; $('studio').hidden = false;
    if (fresh) history.replaceState(null, '', `#/p/${id}`); // que al recargar no se repita el asistente
    afterOpen(fresh);
  } else {
    await closeStudio();
    $('studio').hidden = true; $('home').hidden = false;
    await renderHome();
  }
}

window.addEventListener('hashchange', route);
route();

// Pide al navegador que no borre los proyectos guardados si falta espacio (mejor esfuerzo).
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
