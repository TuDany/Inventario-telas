// instalar.js — Guarda el aviso de instalación de Chrome para ofrecer "Agregar a la pantalla de inicio".
let aviso = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); aviso = e; });
window.addEventListener('appinstalled', () => { aviso = null; });

export const puedeInstalar = () => !!aviso;
export const yaInstalada = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
export async function instalar() {
  if (!aviso) return 'no_disponible';
  aviso.prompt();
  const r = await aviso.userChoice;
  aviso = null;
  return r.outcome;
}
