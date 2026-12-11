// Arma el sitio completo en la carpeta dist/.
//   node build.mjs                      usa los links de datos/fuentes.json (y el respaldo si fallan)
//   node build.mjs --actualizar-respaldo  además guarda lo leído de Google como nuevo respaldo
//   HOY=2026-11-03 node build.mjs       arma el sitio como si hoy fuera esa fecha (para probar)
import { mkdir, rm, cp, writeFile, readFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import {
  cargarHoja, normalizarIglesias, normalizarHorarios, normalizarGrupos, normalizarAvisos, normalizarConfig, normalizarSecretaria,
} from './lib/datos.mjs';
import { resolverMapas } from './lib/mapas.mjs';
import { partesEnZona, fechaMasDias, isoDeFecha } from './lib/fechas.mjs';
import { medidasImagen, formaFoto } from './lib/imagen.mjs';
import { paginaInicio, paginaMisas, paginaCaminos, paginaIglesia, paginaUnirse, paginaPalabra } from './lib/plantillas.mjs';
import { leerPalabra } from './lib/palabra.mjs';
import { cargarBiblia } from './lib/biblia.mjs';
import { resolverImagenesAvisos } from './lib/imagenesAvisos.mjs';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(RAIZ, 'dist');
const actualizarRespaldo = process.argv.includes('--actualizar-respaldo');
const dos = (n) => String(n).padStart(2, '0');

const leerJson = async (ruta) => JSON.parse(await readFile(path.join(RAIZ, ruta), 'utf8'));

const advertencias = [];
const configLocal = await leerJson('datos/config.json');
const fuentes = await leerJson('datos/fuentes.json');
const dirRespaldo = path.join(RAIZ, 'datos', 'respaldo');
const opciones = { dirRespaldo, avisos: advertencias, actualizarRespaldo };

const [hIglesias, hHorarios, hGrupos, hAvisos, hSecretaria, hConfig] = await Promise.all([
  cargarHoja('iglesias', fuentes.iglesias, opciones),
  cargarHoja('horarios', fuentes.horarios, opciones),
  cargarHoja('grupos', fuentes.grupos, opciones),
  cargarHoja('avisos', fuentes.avisos, opciones),
  cargarHoja('secretaria', fuentes.secretaria, opciones),
  cargarHoja('config', fuentes.config, opciones),
]);

const config = { ...configLocal };
for (const [k, v] of Object.entries(normalizarConfig(hConfig.filas))) if (v) config[k] = v;
config.zona_horaria ||= 'America/Montevideo';
config.nombre_sitio ||= 'Comunidades Católicas';

const iglesias = normalizarIglesias(hIglesias.filas, advertencias);
if (!iglesias.length) {
  console.error('ERROR: no hay iglesias para publicar. Revisá la hoja Iglesias o datos/respaldo/iglesias.json.');
  process.exit(1);
}
const horarios = normalizarHorarios(hHorarios.filas, iglesias, advertencias);
const grupos = normalizarGrupos(hGrupos.filas, iglesias, advertencias);
const avisosTodos = normalizarAvisos(hAvisos.filas, iglesias, advertencias);
const secretariaTodas = normalizarSecretaria(hSecretaria.filas, advertencias);

// Fecha de hoy en Uruguay (o la de la variable HOY, para probar)
const ahora = partesEnZona(config.zona_horaria);
if (process.env.HOY && /^\d{4}-\d{2}-\d{2}$/.test(process.env.HOY)) {
  const [y, m, d] = process.env.HOY.split('-').map(Number);
  Object.assign(ahora, { y, m, d });
}
const fechaHoy = fechaMasDias(ahora, 0);
const hoyIso = isoDeFecha(fechaHoy);

// Lo vencido no se publica; lo que empieza más adelante se incluye oculto y aparece solo en su fecha.
const noVencido = (x) => !x.hasta || x.hasta >= hoyIso;
const avisos = avisosTodos.filter(noVencido);
const horariosNoVencidos = horarios.filter(noVencido);
// Imágenes de los avisos (columna nombre_imagen_aviso): se bajan de la carpeta de Drive de carpeta_imagenes_avisos
const resImagenes = await resolverImagenesAvisos(avisos, {
  carpeta: config.carpeta_imagenes_avisos,
  dirLocal: path.join(RAIZ, 'assets/img/avisos'),
  advertencias,
});
const secretaria = secretariaTodas.filter((s) => (!s.desde || s.desde <= hoyIso) && noVencido(s));

// Mapas: coordenadas sacadas de los links de Google Maps (si no se puede, solo "Cómo llegar")
const coordenadas = await resolverMapas(iglesias, { archivoCache: path.join(dirRespaldo, 'mapas.json'), avisos: advertencias });

// Fotos: assets/img/iglesias/<cod_iglesia>.webp|jpg|jpeg|png (o el nombre indicado en la columna foto).
// Se tolera mayúsculas y guion bajo en lugar de guion (las_toscas.png = las-toscas).
const DIR_FOTOS = path.join(RAIZ, 'assets/img/iglesias');
const normalizarNombre = (n) => n.toLowerCase().replace(/_/g, '-');
const archivosFotos = new Map([...readdirSync(DIR_FOTOS), ...readdirSync(path.join(RAIZ, 'assets/img'))].map((f) => [normalizarNombre(f), f]));
const EXT = ['webp', 'jpg', 'jpeg', 'png'];
const cacheFotos = new Map();
function fotoDe(ig) {
  if (cacheFotos.has(ig.cod)) return cacheFotos.get(ig.cod);
  let resultado = null;
  const candidatos = [ig.foto, ...EXT.map((e) => `${ig.cod}.${e}`)].filter(Boolean).map(normalizarNombre);
  for (const c of candidatos) {
    if (!archivosFotos.has(c)) continue;
    const real = archivosFotos.get(c);
    const datos = readFileSync(path.join(DIR_FOTOS, real));
    resultado = { src: `img/iglesias/${real}`, bytes: datos.length, ...(medidasImagen(datos) ?? {}) };
    break;
  }
  cacheFotos.set(ig.cod, resultado);
  return resultado;
}
for (const ig of iglesias) {
  const f = fotoDe(ig);
  if (!f) continue;
  if (f.bytes > 600 * 1024) advertencias.push(`Foto de ${ig.cod}: pesa ${Math.round(f.bytes / 1024)} KB. Conviene comprimirla (menos de 300 KB) para que cargue rápido en el celular.`);
  if (formaFoto(f) === 'c') advertencias.push(`Foto de ${ig.cod}: es chica (${f.w}x${f.h}). Se muestra en tamaño reducido; una de al menos 1200 px de ancho se vería mejor.`);
}

// Foto de la secretaría: assets/img/secretaria.(webp|jpg|jpeg|png)
const fotoSecretaria = (() => {
  for (const e of EXT) {
    const real = archivosFotos.get(`secretaria.${e}`);
    if (!real) continue;
    const datos = readFileSync(path.join(RAIZ, 'assets/img', real));
    return { src: `img/${real}`, bytes: datos.length, ...(medidasImagen(datos) ?? {}) };
  }
  return null;
})();

let qrSvg = '';
if (config.whatsapp_comunidad) {
  qrSvg = (await QRCode.toString(config.whatsapp_comunidad, {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14233A', light: '#FFFFFF' },
  })).replace('<svg ', '<svg class="qr" role="img" aria-label="Código QR para unirse a la comunidad de WhatsApp" ');
}

// QR de cada iglesia: se arma solo a partir del link de su grupo de WhatsApp (columna whatsapp_iglesia).
// Las iglesias sin link propio no muestran el bloque "Sumate a nuestra comunidad".
const qrIglesia = {};
for (const ig of iglesias) {
  if (!ig.whatsapp) continue;
  if (!/^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com)\//i.test(ig.whatsapp)) {
    advertencias.push(`Iglesia ${ig.cod}: el link de WhatsApp "${ig.whatsapp}" no parece un link de grupo (debería empezar con https://chat.whatsapp.com/). Se usa igual.`);
  }
  qrIglesia[ig.cod] = (await QRCode.toString(ig.whatsapp, {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2B2322', light: '#FFFFFF' },
  })).replace('<svg ', `<svg class="qr" role="img" aria-label="Código QR del grupo de WhatsApp de ${ig.nombre.replace(/"/g, '')}" `);
}

// Palabra del día (citas de Vatican News; el salmo, de Evangelizo): hoy y mañana, para que después de medianoche ya estén las del nuevo día.
// Si no se pueden leer las de hoy, no se publica la sección ni aparece en el menú.
// El texto de cada lectura sale de la Biblia Latinoamericana (de las fuentes solo se toman las citas).
const biblia = await cargarBiblia({ avisos: advertencias });
const [palabraHoy, palabraManana] = await Promise.all([
  leerPalabra(hoyIso, { avisos: advertencias, biblia }),
  leerPalabra(isoDeFecha(fechaMasDias(ahora, 1)), { avisos: [], biblia }),
]);
const palabra = palabraHoy ? [palabraHoy, palabraManana].filter(Boolean) : null;

const ctx = {
  palabra,
  config, iglesias, horarios, horariosNoVencidos, grupos, avisos, secretaria, coordenadas, fotoSecretaria, fechaHoy, hoyIso, fotoDe, qrSvg, qrIglesia,
  actualizado: `${dos(ahora.d)}/${dos(ahora.m)}/${ahora.y} ${dos(ahora.hh)}:${dos(ahora.mm)}`,
};

// Salida
await rm(DIST, { recursive: true, force: true });
await mkdir(path.join(DIST, 'js'), { recursive: true });
await cp(path.join(RAIZ, 'assets'), DIST, { recursive: true });
await cp(path.join(RAIZ, 'lib/fechas.mjs'), path.join(DIST, 'js/fechas.js'));
await rm(path.join(DIST, 'img/iglesias/.gitkeep'), { force: true });
await rm(path.join(DIST, 'img/avisos'), { recursive: true, force: true }); // solo se publican las de avisos vigentes
const imagenesAvisos = [...new Set(avisos.map((a) => a.imagen).filter(Boolean))];
if (imagenesAvisos.length) await mkdir(path.join(DIST, 'img/avisos'), { recursive: true });
for (const im of imagenesAvisos) await writeFile(path.join(DIST, 'img/avisos', im.archivo), im.datos);

const escribir = async (ruta, texto) => {
  const destino = path.join(DIST, ruta);
  await mkdir(path.dirname(destino), { recursive: true });
  await writeFile(destino, texto);
};

await escribir('index.html', paginaInicio(ctx));
await escribir('misas/index.html', paginaMisas(ctx));
await escribir('caminos-de-fe/index.html', paginaCaminos(ctx));
for (const ig of iglesias) await escribir(`iglesias/${ig.cod}/index.html`, paginaIglesia(ctx, ig));
if (config.whatsapp_comunidad) await escribir('unirse/index.html', paginaUnirse(ctx));
if (palabra) await escribir('palabra-del-dia/index.html', paginaPalabra(ctx));
await escribir('.nojekyll', '');

const url = (config.url_sitio || '').replace(/\/+$/, '');
await escribir('robots.txt', `User-agent: *\nAllow: /\n${url ? `Sitemap: ${url}/sitemap.xml\n` : ''}`);
if (url) {
  const rutas = ['', 'misas/', 'caminos-de-fe/', ...iglesias.map((i) => `iglesias/${i.cod}/`), ...(config.whatsapp_comunidad ? ['unirse/'] : []), ...(palabra ? ['palabra-del-dia/'] : [])];
  await escribir('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rutas.map((r) => `  <url><loc>${url}/${r}</loc></url>`).join('\n')}\n</urlset>\n`);
}

// Resumen
const origen = (h) => h.origen;
console.log(`Sitio armado en dist/ para el ${ctx.actualizado} (hoy = ${hoyIso})`);
console.log(`  Iglesias: ${iglesias.length} (${origen(hIglesias)}), horarios: ${horarios.length} (${origen(hHorarios)}), grupos: ${grupos.length} (${origen(hGrupos)}), avisos: ${avisos.length} de ${avisosTodos.length} (${origen(hAvisos)}), secretaría: ${secretaria.length} (${origen(hSecretaria)})`);
console.log(`  Mapas: ${Object.keys(coordenadas).length} de ${iglesias.filter((i) => i.maps).length}.`);
console.log(`  Fotos: ${iglesias.filter((i) => fotoDe(i)).length} de ${iglesias.length}. WhatsApp de la comunidad: ${config.whatsapp_comunidad ? 'sí' : 'no cargado'}.`);
console.log(`  Imágenes de avisos: ${avisos.filter((a) => a.imagen).length} de ${avisos.filter((a) => a.nombreImagen).length} (${resImagenes.bajadas} de Drive, ${resImagenes.locales} de assets/img/avisos).`);
console.log(`  Palabra del día: ${palabra ? `sí (${palabra.map((p) => p.iso).join(' y ')})` : 'no se pudo leer, no se publica'}.`);
console.log(`  Grupos de WhatsApp por iglesia: ${Object.keys(qrIglesia).length} de ${iglesias.length}${Object.keys(qrIglesia).length ? ` (${Object.keys(qrIglesia).join(', ')})` : ''}.`);
if (advertencias.length) {
  console.log(`\nAdvertencias (${advertencias.length}):`);
  for (const a of advertencias) console.log(`  - ${a}`);
}
