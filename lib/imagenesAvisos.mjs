// Imágenes de los avisos: se bajan de una carpeta de Google Drive al armar el sitio.
//
// En la planilla, la columna nombre_imagen_aviso tiene el nombre del archivo (por ejemplo aviso-2.jpeg),
// que se busca en la carpeta de Drive indicada en carpeta_imagenes_avisos (datos/config.json o pestaña Config).
// También acepta el link de un archivo de Drive.
//
// La carpeta tiene que estar compartida como "Cualquier persona con el enlace" (Lector).
// Si un archivo está además en assets/img/avisos/ con el mismo nombre, se usa ese y no se baja de Drive.
// Si la imagen no se encuentra o no se puede bajar, el aviso se publica igual, sin imagen, y el armado avisa.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { medidasImagen } from './imagen.mjs';

const TOPE_BYTES = 8 * 1024 * 1024; // más que esto no se publica
const AVISO_BYTES = 600 * 1024; // más que esto, se sugiere achicarla

/** De un link de carpeta (o del id solo) saca el id */
export function idCarpeta(valor) {
  const v = String(valor ?? '').trim();
  if (!v) return '';
  const m = v.match(/\/folders\/([\w-]{10,})/) || v.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(v) ? v : '';
}

/** Si el valor de la celda es un link a un archivo de Drive, devuelve su id */
export function idArchivoDeLink(valor) {
  const v = String(valor ?? '').trim();
  if (!/^https?:\/\//i.test(v)) return '';
  const m = v.match(/\/file\/d\/([\w-]{10,})/) || v.match(/[?&]id=([\w-]{10,})/) || v.match(/\/d\/([\w-]{10,})/);
  return m ? m[1] : '';
}

/** Para comparar nombres: sin mayúsculas, sin tildes, espacios y guiones bajos como guion */
export function claveNombre(n) {
  return String(n ?? '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_]+/g, '-');
}
const sinExtension = (n) => n.replace(/\.[a-z0-9]{2,5}$/i, '');

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const desescapar = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n.toLowerCase()] ?? m);

/** Lee la vista simple de la carpeta (embeddedfolderview) y devuelve [{ id, nombre }] */
export function leerListadoCarpeta(html) {
  const out = [];
  const partes = String(html).split(/id="entry-/).slice(1);
  for (const p of partes) {
    const id = p.match(/^([\w-]+)"/)?.[1];
    const nombre = p.match(/class="flip-entry-title"[^>]*>([^<]*)</)?.[1];
    if (id && nombre) out.push({ id, nombre: desescapar(nombre).trim() });
  }
  return out;
}

async function pedir(url, fetchFn) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetchFn(url, { signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  } finally {
    clearTimeout(t);
  }
}

/** Lista los archivos de la carpeta. Con DRIVE_API_KEY usa la API oficial; si no, la vista simple pública. */
async function listarCarpeta(id, { fetchFn, apiKey }) {
  if (apiKey) {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
    const r = await pedir(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1000&key=${encodeURIComponent(apiKey)}`, fetchFn);
    return (await r.json()).files.map((f) => ({ id: f.id, nombre: f.name }));
  }
  const r = await pedir(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`, fetchFn);
  const html = await r.text();
  if (/accounts\.google\.com\/(v3\/)?signin|ServiceLogin/i.test(html) && !/flip-entry/.test(html)) {
    throw new Error('la carpeta pide iniciar sesión: compartila como "Cualquier persona con el enlace"');
  }
  return leerListadoCarpeta(html);
}

async function bajarArchivo(id, { fetchFn, apiKey }) {
  const urls = [
    ...(apiKey ? [`https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(apiKey)}`] : []),
    `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${id}`,
  ];
  let ultimo;
  for (const u of urls) {
    try {
      const r = await pedir(u, fetchFn);
      const datos = Buffer.from(await r.arrayBuffer());
      if (!medidasImagen(datos)) throw new Error('lo que llegó no es una imagen JPG, PNG o WebP (¿el archivo es privado?)');
      return datos;
    } catch (e) {
      ultimo = e;
    }
  }
  throw ultimo;
}

const EXT_REAL = (b) => (b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpg' : 'webp');
const nombreSalida = (clave, datos, usados) => {
  const base = (sinExtension(clave).replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'aviso');
  let n = `${base}.${EXT_REAL(datos)}`;
  for (let i = 2; usados.has(n); i++) n = `${base}-${i}.${EXT_REAL(datos)}`;
  usados.add(n);
  return n;
};

/**
 * Busca la imagen de cada aviso y le agrega a.imagen = { src, w, h, archivo, datos }.
 * Los datos se escriben después en dist/ con escribirImagenesAvisos.
 */
export async function resolverImagenesAvisos(lista, { carpeta, dirLocal, advertencias, fetchFn = fetch, apiKey = process.env.DRIVE_API_KEY }) {
  const conImagen = lista.filter((a) => a.nombreImagen);
  if (!conImagen.length) return { bajadas: 0, locales: 0 };

  // Archivos locales (assets/img/avisos/)
  const locales = new Map();
  if (dirLocal && existsSync(dirLocal)) {
    for (const f of readdirSync(dirLocal)) {
      if (!/\.(jpe?g|png|webp)$/i.test(f)) continue;
      locales.set(claveNombre(f), f);
      if (!locales.has(sinExtension(claveNombre(f)))) locales.set(sinExtension(claveNombre(f)), f);
    }
  }

  // Listado de la carpeta de Drive (solo si hace falta)
  let listado = null;
  const idDrive = idCarpeta(carpeta);
  const necesitaDrive = conImagen.some((a) => !idArchivoDeLink(a.nombreImagen) && !locales.has(claveNombre(a.nombreImagen)) && !locales.has(sinExtension(claveNombre(a.nombreImagen))));
  if (necesitaDrive) {
    if (!idDrive) {
      advertencias.push('Avisos con imagen: falta carpeta_imagenes_avisos (el link de la carpeta de Drive) en datos/config.json. Se publican sin imagen.');
    } else {
      try {
        listado = new Map();
        for (const f of await listarCarpeta(idDrive, { fetchFn, apiKey })) {
          listado.set(claveNombre(f.nombre), f);
          if (!listado.has(sinExtension(claveNombre(f.nombre)))) listado.set(sinExtension(claveNombre(f.nombre)), f);
        }
        if (!listado.size) advertencias.push('Carpeta de imágenes de avisos: no se ve ningún archivo. Revisá que esté compartida como "Cualquier persona con el enlace" y que tenga las imágenes.');
      } catch (e) {
        listado = null;
        advertencias.push(`Carpeta de imágenes de avisos: no se pudo leer (${e.message}). Los avisos se publican sin imagen.`);
      }
    }
  }

  const usados = new Set();
  const cache = new Map();
  let bajadas = 0;
  let deLocal = 0;
  for (const a of conImagen) {
    const pedido = a.nombreImagen;
    const clave = claveNombre(pedido);
    const etiqueta = `Aviso "${(a.titulo || a.texto).replace(/\s+/g, " ").slice(0, 40)}"`;
    if (cache.has(clave)) { a.imagen = cache.get(clave); continue; }
    let datos = null;
    let nombre = pedido;
    try {
      const local = locales.get(clave) || locales.get(sinExtension(clave));
      const idLink = idArchivoDeLink(pedido);
      if (local) {
        datos = readFileSync(path.join(dirLocal, local));
        nombre = local;
        if (!medidasImagen(datos)) throw new Error(`assets/img/avisos/${local} no es una imagen JPG, PNG o WebP`);
        deLocal++;
      } else if (idLink) {
        datos = await bajarArchivo(idLink, { fetchFn, apiKey });
        nombre = `aviso-${idLink.slice(0, 8)}`;
        bajadas++;
      } else if (listado) {
        const f = listado.get(clave) || listado.get(sinExtension(clave));
        if (!f) {
          advertencias.push(`${etiqueta}: no está la imagen "${pedido}" en la carpeta de Drive (revisá el nombre y la extensión). Se publica sin imagen.`);
          continue;
        }
        datos = await bajarArchivo(f.id, { fetchFn, apiKey });
        nombre = f.nombre;
        bajadas++;
      } else {
        continue; // ya se avisó por qué
      }
    } catch (e) {
      advertencias.push(`${etiqueta}: no se pudo usar la imagen "${pedido}" (${e.message}). Se publica sin imagen.`);
      continue;
    }
    if (datos.length > TOPE_BYTES) {
      advertencias.push(`${etiqueta}: la imagen "${pedido}" pesa ${Math.round(datos.length / 1048576)} MB, demasiado para la web. Achicala (menos de 600 KB). Se publica sin imagen.`);
      continue;
    }
    if (datos.length > AVISO_BYTES) {
      advertencias.push(`${etiqueta}: la imagen "${pedido}" pesa ${Math.round(datos.length / 1024)} KB. Conviene achicarla (menos de 600 KB) para que cargue rápido en el celular.`);
    }
    const archivo = nombreSalida(claveNombre(nombre), datos, usados);
    a.imagen = { src: `img/avisos/${archivo}`, archivo, datos, ...(medidasImagen(datos) ?? {}) };
    cache.set(clave, a.imagen);
  }
  return { bajadas, locales: deLocal };
}
