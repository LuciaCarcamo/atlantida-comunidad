// Palabra del día: se toman solo las CITAS de las lecturas de la misa; el texto se busca en la
// Biblia Latinoamericana (lib/biblia.mjs). Se leen al armar el sitio.
//
// 1. Vatican News (la fuente principal): primera lectura, segunda lectura (domingos y fiestas) y Evangelio,
//    y el nombre del día litúrgico.  https://www.vaticannews.va/es/evangelio-de-hoy/AAAA/MM/DD.html
// 2. Evangelizo.org: el salmo y su respuesta (de publication.evangelizo.ws), que Vatican News no publica. Solo se usa si la primera lectura
//    de Evangelizo es la misma que la del Vaticano (así el salmo es seguro del mismo día y de la misma misa).
//    Si Vatican News no responde, se usan las citas de Evangelizo para todo.
//      https://feed.evangelizo.org/v2/reader.php?date=AAAAMMDD&type=...&lang=SP&content=FR|PS|SR|GSP
// Si no se consiguen las citas de la primera lectura y del Evangelio, la sección "Palabra del día" no se
// publica (ni en el menú). Si una cita no se encuentra en la Biblia, esa lectura dice "Ocurrió un error.".

import { textoDeCita, respuestaDelSalmo, parsearCita } from './biblia.mjs';

const BASES = ['https://feed.evangelizo.org/v2/reader.php', 'http://feed.evangelizo.org/v2/reader.php'];

/** Lecturas en el orden en que se muestran. La segunda lectura solo existe domingos y solemnidades. */
export const PARTES = [
  { clave: 'FR', nombre: 'Primera lectura', obligatoria: true, cierre: 'Palabra de Dios.' },
  { clave: 'PS', nombre: 'Salmo', obligatoria: false, cierre: '' },
  { clave: 'SR', nombre: 'Segunda lectura', obligatoria: false, cierre: 'Palabra de Dios.' },
  { clave: 'GSP', nombre: 'Evangelio', obligatoria: true, cierre: 'Palabra del Señor.' },
];

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', ndash: '–', mdash: '—', hellip: '…' };

/** Pasa la respuesta (texto con algo de HTML) a texto plano, respetando los saltos de línea. */
export function aTexto(crudo) {
  return String(crudo ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Saca el pie que Evangelizo agrega a cada lectura:
 *   "Extraído de la Biblia: Libro del Pueblo de Dios.
 *    Para recibir cada mañana el Evangelio por correo electrónico, registrarse: evangeliodeldia.org"
 */
export function quitarPie(texto) {
  return String(texto ?? '')
    .replace(/\s*Extra[ií]do de la Biblia[\s\S]*?evangeliodeldia\.org\.?/gi, '')
    .replace(/\s*Extra[ií]do de la Biblia[^\n]*/gi, '')
    .replace(/\s*Para recibir cada mañana el Evangelio[^\n]*/gi, '')
    .trim();
}

/** ¿La respuesta parece un error o la página de ayuda del Reader (y no una lectura)? */
export function respuestaInvalida(crudo) {
  const t = String(crudo ?? '').trim();
  return /^<!doctype|^<html|<body|Reader Evangelizo|reader\.php/i.test(t);
}

/** "2026-11-29" => "20261129" */
const fechaEvangelizo = (iso) => iso.replace(/-/g, '');

async function pedir(params, fetchFn) {
  const qs = new URLSearchParams({ lang: 'SP', ...params }).toString();
  let ultimoError;
  for (const base of BASES) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetchFn(`${base}?${qs}`, { signal: ctl.signal, redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const texto = await r.text();
      if (respuestaInvalida(texto)) throw new Error('respuesta inesperada');
      return quitarPie(aTexto(texto));
    } catch (e) {
      ultimoError = e;
    } finally {
      clearTimeout(t);
    }
  }
  throw ultimoError;
}

/* ---------- Vatican News ---------- */

const VATICANO = 'https://www.vaticannews.va/es/evangelio-de-hoy';

/** Algunas citas del Vaticano traen letras griegas parecidas a las nuestras ("Isaίas"): se cambian. */
const GRIEGAS = { 'ά': 'á', 'έ': 'é', 'ί': 'í', 'ό': 'ó', 'ύ': 'ú', 'α': 'a', 'ε': 'e', 'ι': 'i', 'ο': 'o', 'υ': 'u', 'Ι': 'I', 'Ο': 'O', 'Α': 'A', 'Ε': 'E' };
const sinGriegas = (s) => String(s ?? '').replace(/[Ͱ-Ͽ]/g, (c) => GRIEGAS[c] ?? c);

/** ¿Este renglón es una cita bíblica ("Isaías 61, 1-2. 10-11", "1 Tesalonicenses 5, 16-24")? */
export function esCita(linea) {
  const l = String(linea ?? '').trim();
  return l.length <= 90 && /^(?:[1-3]\s*)?[A-ZÁÉÍÓÚÑ]/.test(l) && parsearCita(l) !== null;
}

/** Renglones de texto de la sección cuyo título <h2> empieza con `titulo` (hasta el cierre de la sección). */
function renglonesDeSeccion(html, titulo) {
  const i = html.search(new RegExp(`<h2[^>]*>\\s*${titulo}`, 'i'));
  if (i < 0) return [];
  const fin = html.indexOf('</section>', i);
  const trozo = html.slice(i, fin < 0 ? undefined : fin).replace(/<\/?(?:h\d|div|li|ul|section)\b[^>]*>/gi, '\n');
  return aTexto(trozo).split('\n').map((l) => l.trim()).filter(Boolean);
}

/**
 * Lee la página de Vatican News de ese día (el HTML ya bajado).
 * Devuelve { titulo, citas: { FR, SR, GSP } }; lanza un error si no es la página del día o faltan citas.
 */
export function leerPaginaVaticano(html, iso) {
  const pagina = sinGriegas(html);
  const [a, m, d] = iso.split('-');
  const fecha = pagina.match(/id="dataFilter-text"[^>]*>\s*(\d{2}\/\d{2}\/\d{4})/)?.[1];
  if (fecha !== `${d}/${m}/${a}`) throw new Error(fecha ? `la página es del ${fecha}` : 'la página no tiene la fecha');
  const titulo = aTexto(pagina.match(/class="indicazioneLiturgica"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '').replace(/\n+/g, ' ');
  const lectura = renglonesDeSeccion(pagina, 'Lectura del D(?:í|&iacute;)a').filter(esCita);
  const evangelio = renglonesDeSeccion(pagina, 'Evangelio del D(?:í|&iacute;)a').filter(esCita);
  if (!lectura[0] || !evangelio[0]) {
    throw new Error(`no vino la cita de: ${[!lectura[0] && 'Primera lectura', !evangelio[0] && 'Evangelio'].filter(Boolean).join(', ')}`);
  }
  return { titulo, citas: { FR: lectura[0], SR: lectura[1] ?? '', GSP: evangelio[0] } };
}

async function leerVaticano(iso, fetchFn) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetchFn(`${VATICANO}/${iso.replace(/-/g, '/')}.html`, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; atlantida-comunidad; sitio parroquial)', 'Accept-Language': 'es' },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return leerPaginaVaticano(await r.text(), iso);
  } finally {
    clearTimeout(t);
  }
}

/* ---------- Evangelizo ---------- */

/** Cita de Evangelizo de una parte (FR, PS, SR, GSP), en un solo renglón; '' si no hay. */
const citaEvangelizo = (date, clave, fetchFn) =>
  pedir({ date, type: 'reading_lt', content: clave }, fetchFn).then((r) => r.replace(/\n+/g, ' ').trim());

/**
 * Citas de Evangelizo. Con `soloSalmo` pide solo la primera lectura (para comparar) y el salmo.
 * Devuelve { titulo, citas: { FR, PS, SR, GSP }, respuesta }.
 */
async function leerEvangelizo(iso, fetchFn, { soloSalmo = false } = {}) {
  const date = fechaEvangelizo(iso);
  const claves = soloSalmo ? ['FR', 'PS'] : ['FR', 'PS', 'SR', 'GSP'];
  const [titulo, ...lista] = await Promise.all([
    soloSalmo ? '' : pedir({ date, type: 'liturgic_t' }, fetchFn).catch(() => ''),
    ...claves.map((c) => citaEvangelizo(date, c, fetchFn).catch((e) => {
      if (!soloSalmo && (c === 'FR' || c === 'GSP')) throw e;
      return '';
    })),
  ]);
  const citas = Object.fromEntries(claves.map((c, i) => [c, lista[i]]));
  if (!soloSalmo) {
    const faltan = PARTES.filter((p) => p.obligatoria && !citas[p.clave]).map((p) => p.nombre);
    if (faltan.length) throw new Error(`no vino la cita de: ${faltan.join(', ')}`);
  }
  let respuesta = '';
  if (citas.PS) {
    respuesta = await respuestaDeEvangelizo(iso, citas.PS, fetchFn).catch(() => '');
    // Por si acaso: algunos días la respuesta viene dentro del texto del salmo ("R. ...")
    if (!respuesta) respuesta = respuestaDelSalmo(await pedir({ date, type: 'reading', content: 'PS' }, fetchFn).catch(() => ''));
  }
  return { titulo: titulo.replace(/\n+/g, ' '), citas, respuesta };
}

const PUBLICACION = 'https://publication.evangelizo.ws/SP/days';

/**
 * Respuesta del salmo (lo que se repite, en negrita en evangeliodeldia.org). Viene en el campo "chorus"
 * de los datos del día que usa la página de Evangelizo. Si ese día hay más de un salmo (por ejemplo,
 * Navidad tiene varias misas), se toma el que tiene la misma cita que `citaSalmo`.
 */
export async function respuestaDeEvangelizo(iso, citaSalmo, fetchFn) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetchFn(`${PUBLICACION}/${iso}`, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return respuestaDeDatos(JSON.parse(await r.text()), citaSalmo);
  } finally {
    clearTimeout(t);
  }
}

/** Saca la respuesta del salmo de los datos del día de Evangelizo. */
export function respuestaDeDatos(datos, citaSalmo = '') {
  const salmos = (datos?.data?.readings ?? []).filter((l) => l?.type === 'psalm' && l.chorus);
  const sinEspacios = (s) => String(s ?? '').replace(/\s+/g, '');
  const elegido = salmos.find((l) => l.reference_displayed && sinEspacios(citaSalmo).includes(sinEspacios(l.reference_displayed))) ?? salmos[0];
  return elegido ? aTexto(elegido.chorus).replace(/\s*\n+\s*/g, ' ').replace(/^(?:R\s*[./:]|℟\.?)\s*/, '') : '';
}

/** ¿Las dos citas empiezan en el mismo libro y capítulo? (para saber si las dos fuentes hablan de la misma misa) */
function mismaLectura(a, b) {
  const x = parsearCita(a);
  const y = parsearCita(b);
  return !!(x && y && x.libro === y.libro && x.tramos[0].desde.cap === y.tramos[0].desde.cap);
}

/* ---------- Las lecturas del día ---------- */

/**
 * Lecturas de un día. Devuelve { iso, titulo, fuente, lecturas: [{ clave, nombre, referencia, texto, respuesta, cierre, error }] }
 * (fuente: 'vaticano' o 'evangelizo'), o null si no hay citas de la primera lectura y del Evangelio.
 * `biblia`: los datos de la Biblia Latinoamericana (ver cargarBiblia en lib/biblia.mjs).
 */
export async function leerPalabra(iso, { fetchFn = fetch, avisos = [], biblia = null } = {}) {
  let vaticano = null;
  let errorVaticano = null;
  try {
    vaticano = await leerVaticano(iso, fetchFn);
  } catch (e) {
    errorVaticano = e;
  }

  let evangelizo = null;
  try {
    evangelizo = await leerEvangelizo(iso, fetchFn, { soloSalmo: !!vaticano });
  } catch (e) {
    if (!vaticano) {
      avisos.push(`Palabra del día (${iso}): no se pudo leer de Vatican News (${errorVaticano.message}) ni de Evangelizo (${e.message}). La sección no se publica.`);
      return null;
    }
  }
  if (errorVaticano) avisos.push(`Palabra del día (${iso}): no se pudo leer de Vatican News (${errorVaticano.message}). Se usan las citas de Evangelizo.`);

  const citas = vaticano ? { ...vaticano.citas, PS: '' } : evangelizo.citas;
  let respuesta = evangelizo?.respuesta ?? '';
  if (vaticano && evangelizo?.citas.PS) {
    if (mismaLectura(vaticano.citas.FR, evangelizo.citas.FR)) citas.PS = evangelizo.citas.PS;
    else {
      respuesta = '';
      avisos.push(`Palabra del día (${iso}): la primera lectura de Evangelizo ("${evangelizo.citas.FR}") no es la del Vaticano ("${vaticano.citas.FR}"). No se muestra el salmo.`);
    }
  }

  const lecturas = PARTES.filter((p) => citas[p.clave]).map((p) => {
    const referencia = citas[p.clave];
    const texto = textoDeCita(biblia, referencia);
    return { clave: p.clave, nombre: p.nombre, referencia, texto: texto ?? '', respuesta: p.clave === 'PS' ? respuesta : '', cierre: p.cierre, error: !texto };
  });
  for (const l of lecturas.filter((l) => l.error)) {
    avisos.push(`Palabra del día (${iso}): no se encontró "${l.referencia}" en la Biblia (${l.nombre}). Se muestra "Ocurrió un error.".`);
  }
  return { iso, titulo: vaticano?.titulo || evangelizo?.titulo || '', fuente: vaticano ? 'vaticano' : 'evangelizo', lecturas };
}
