// Palabra del día: lecturas de la misa desde el Reader de Evangelizo.org (español, calendario romano ordinario).
// Se leen al armar el sitio. Si no se pueden leer, la sección "Palabra del día" no se publica (ni en el menú).
//   https://feed.evangelizo.org/v2/reader.php?date=AAAAMMDD&type=...&lang=SP&content=FR|PS|SR|GSP

const BASES = ['https://feed.evangelizo.org/v2/reader.php', 'http://feed.evangelizo.org/v2/reader.php'];

/** Lecturas en el orden en que se muestran. La segunda lectura solo existe domingos y solemnidades. */
export const PARTES = [
  { clave: 'FR', nombre: 'Primera lectura', obligatoria: true },
  { clave: 'PS', nombre: 'Salmo', obligatoria: false },
  { clave: 'SR', nombre: 'Segunda lectura', obligatoria: false },
  { clave: 'GSP', nombre: 'Evangelio', obligatoria: true },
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

/**
 * Lecturas de un día. Devuelve { iso, titulo, lecturas: [{ clave, nombre, referencia, texto }] }
 * o null si falta la primera lectura o el Evangelio (en ese caso no se muestra nada).
 */
export async function leerPalabra(iso, { fetchFn = fetch, avisos = [] } = {}) {
  const date = fechaEvangelizo(iso);
  try {
    const [titulo, ...partes] = await Promise.all([
      pedir({ date, type: 'liturgic_t' }, fetchFn).catch(() => ''),
      ...PARTES.map(async (p) => {
        const [referencia, texto] = await Promise.all([
          pedir({ date, type: 'reading_lt', content: p.clave }, fetchFn),
          pedir({ date, type: 'reading', content: p.clave }, fetchFn),
        ]).catch((e) => {
          if (p.obligatoria) throw e;
          return ['', ''];
        });
        return { clave: p.clave, nombre: p.nombre, referencia: referencia.replace(/\n+/g, ' '), texto, obligatoria: p.obligatoria };
      }),
    ]);
    const faltan = partes.filter((p) => p.obligatoria && !p.texto).map((p) => p.nombre);
    if (faltan.length) throw new Error(`no vino: ${faltan.join(', ')}`);
    return {
      iso,
      titulo: titulo.replace(/\n+/g, ' '),
      lecturas: partes.filter((p) => p.texto).map(({ obligatoria, ...p }) => p),
    };
  } catch (e) {
    avisos.push(`Palabra del día (${iso}): no se pudo leer de Evangelizo (${e.message}). La sección no se publica.`);
    return null;
  }
}
