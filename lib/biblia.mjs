// Biblia Latinoamericana: busca el texto de una cita ("Libro de Isaías 48,17-19.") en el texto
// convertido del PDF. El texto completo NO está en el repo público: va cifrado en
// datos/biblia.cifrada y se descifra al armar el sitio con la contraseña del secreto BIBLIA_CLAVE.
//
// Formato de los datos: { "Is": { "48": { "17": "texto", ... } } }. En el texto de un versículo,
// "\n" es un salto de renglón; si empieza con "\n", el versículo empieza en un renglón nuevo.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createDecipheriv, createCipheriv, scryptSync, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ARCHIVO_CIFRADO = path.join(RAIZ, 'datos', 'biblia.cifrada');
/** Copia sin cifrar, fuera del repo (en la carpeta de arriba), para armar el sitio en la Mac. */
export const ARCHIVO_LOCAL = path.join(RAIZ, '..', 'biblia.json');

const MAGIA = Buffer.from('BIBLIA1');

/** Cifra el JSON con la contraseña (AES-256-GCM, clave derivada con scrypt). */
export function cifrar(json, clave) {
  const sal = randomBytes(16);
  const iv = randomBytes(12);
  const llave = scryptSync(clave, sal, 32);
  const c = createCipheriv('aes-256-gcm', llave, iv);
  const datos = Buffer.concat([c.update(Buffer.from(json, 'utf8')), c.final()]);
  return Buffer.concat([MAGIA, sal, iv, c.getAuthTag(), datos]);
}

export function descifrar(buf, clave) {
  if (!buf.subarray(0, MAGIA.length).equals(MAGIA)) throw new Error('el archivo cifrado no tiene el formato esperado');
  let p = MAGIA.length;
  const sal = buf.subarray(p, (p += 16));
  const iv = buf.subarray(p, (p += 12));
  const tag = buf.subarray(p, (p += 16));
  const d = createDecipheriv('aes-256-gcm', scryptSync(clave, sal, 32), iv);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(buf.subarray(p)), d.final()]).toString('utf8');
  } catch {
    throw new Error('la contraseña no es la correcta');
  }
}

/**
 * Carga la Biblia: primero la copia local sin cifrar (en la Mac), si no el archivo cifrado con
 * la contraseña de BIBLIA_CLAVE (en GitHub). Devuelve null y deja un aviso si no se puede.
 */
export async function cargarBiblia({ avisos = [], env = process.env } = {}) {
  try {
    if (existsSync(ARCHIVO_LOCAL)) return JSON.parse(await readFile(ARCHIVO_LOCAL, 'utf8'));
    if (!existsSync(ARCHIVO_CIFRADO)) throw new Error('no está datos/biblia.cifrada');
    if (!env.BIBLIA_CLAVE) throw new Error('falta la contraseña (secreto BIBLIA_CLAVE)');
    return JSON.parse(descifrar(await readFile(ARCHIVO_CIFRADO), env.BIBLIA_CLAVE));
  } catch (e) {
    avisos.push(`Biblia: no se pudo cargar (${e.message}). Las lecturas van a decir "Ocurrió un error."`);
    return null;
  }
}

/* ---------- Citas ---------- */

const sinTildes = (s) => s.replace(/[ίι]/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// [palabra clave en el nombre del libro, clave en los datos]. Los que se repiten (Samuel, Reyes…)
// llevan el número delante según "Primer/Segundo/Tercera" o "1/2/3" o "I/II/III".
const LIBROS = [
  ['genesis', 'Gn'], ['exodo', 'Ex'], ['levitico', 'Lv'], ['numeros', 'Nm'], ['deuteronomio', 'Dt'],
  ['josue', 'Jos'], ['jueces', 'Jue'], ['rut', 'Rut'], ['samuel', 'Sam'], ['reyes', 'Re'],
  ['cronicas', 'Cro'], ['esdras', 'Esd'], ['nehemias', 'Neh'], ['tobias', 'Tob'], ['judit', 'Jdt'],
  ['ester', 'Est'], ['macabeos', 'Mac'], ['job', 'Job'], ['salmo', 'Sal'], ['proverbios', 'Prov'],
  ['eclesiastes', 'Ecl'], ['qohelet', 'Ecl'], ['cantar', 'Cant'], ['sabiduria', 'Sab'],
  ['eclesiastico', 'Sir'], ['sirac', 'Sir'], ['isaias', 'Is'], ['jeremias', 'Jer'],
  ['lamentaciones', 'Lam'], ['baruc', 'Bar'], ['ezequiel', 'Ez'], ['daniel', 'Dn'], ['oseas', 'Os'],
  ['joel', 'Jl'], ['amos', 'Am'], ['abdias', 'Abd'], ['jonas', 'Jon'], ['miqueas', 'Miq'],
  ['nahum', 'Nah'], ['habacuc', 'Hab'], ['habacuq', 'Hab'], ['sofonias', 'Sof'], ['ageo', 'Ag'],
  ['zacarias', 'Zac'], ['malaquias', 'Mal'], ['mateo', 'Mt'], ['marcos', 'Mc'], ['lucas', 'Lc'],
  ['hechos', 'Hch'], ['romanos', 'Rom'], ['corintios', 'Cor'], ['galatas', 'Gal'], ['efesios', 'Ef'],
  ['filipenses', 'Flp'], ['colosenses', 'Col'], ['tesalonicenses', 'Tes'], ['timoteo', 'Tim'],
  ['tito', 'Tit'], ['filemon', 'Flm'], ['hebreos', 'Heb'], ['santiago', 'Sant'], ['pedro', 'Pe'],
  ['judas', 'Jds'], ['apocalipsis', 'Ap'],
];
const CON_NUMERO = new Set(['Sam', 'Re', 'Cro', 'Mac', 'Cor', 'Tes', 'Tim', 'Pe']);
const ORDINALES = [[/\b(primer|primera|primero|1|i)\b/, '1'], [/\b(segundo|segunda|2|ii)\b/, '2'], [/\b(tercer|tercera|tercero|3|iii)\b/, '3']];

/** "Primera Carta de San Pablo a los Corintios" -> "1Cor"; null si no se reconoce. */
export function claveLibro(nombre) {
  const n = sinTildes(nombre).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const ord = () => ORDINALES.find(([re]) => re.test(n))?.[1];
  // Juan: el Evangelio o una de las cartas
  const cartaJuan = n.match(/^([123]) (?:san )?juan$/); // "1 Juan 3, 1-2" (así lo escribe Vatican News)
  if (cartaJuan) return `${cartaJuan[1]}Jn`;
  if (/\bjuan\b/.test(n) && !/\b(apocalipsis)\b/.test(n)) {
    if (/\bcarta\b/.test(n)) return `${ord() ?? '1'}Jn`;
    if (/\bevangelio\b/.test(n) || n === 'juan' || n === 'san juan') return 'Jn';
  }
  for (const [palabra, clave] of LIBROS) {
    if (new RegExp(`\\b${palabra}`).test(n)) {
      if (!CON_NUMERO.has(clave)) return clave;
      const o = ord();
      return o ? `${o}${clave}` : null;
    }
  }
  return null;
}

/**
 * Separa una cita de Evangelizo en libro y tramos de versículos.
 *   "Libro de Isaías 48,17-19."                    -> Is, [48:17-48:19]
 *   "Salmo 146(145),6c-7.8-9a.9bc-10."             -> Sal 146 (numeración hebrea, la de esta Biblia)
 *   "Evangelio según San Mateo 9,35-38.10,1.5a.6-8." -> Mt, [9:35-9:38, 10:1, 10:5, 10:6-10:8]
 *   "Evangelio según San Mateo 9,35–10,1."          -> cruza de capítulo
 * Las letras (5a, 9bc) se ignoran: se toma el versículo entero.
 */
export function parsearCita(cita) {
  // "Génesis 15, 1-6; 21, 1-3" (Vatican News separa con punto y coma): igual que "15,1-6.21,1-3"
  const limpia = String(cita ?? '').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim().replace(/[.;]\s*$/, '').replace(/\s*;\s*/g, '. ');
  const m = limpia.match(/^(.*?)\s*(\d{1,3})\s*(?:\(\s*\d{1,3}\s*\))?\s*,\s*([\d\s,.\-a-z]+)$/i);
  if (!m) return null;
  const libro = claveLibro(m[1]);
  if (!libro) return null;
  let cap = Number(m[2]);
  const tramos = [];
  for (const parte of m[3].split('.').map((s) => s.trim()).filter(Boolean)) {
    // "10,1" cambia de capítulo; "35-10,1" cruza de capítulo; "6-8" rango; "5a" un versículo
    const r = parte.match(/^(?:(\d+)\s*,\s*)?(\d+)[a-z]*\s*(?:-\s*(?:(\d+)\s*,\s*)?(\d+)[a-z]*)?$/i);
    if (!r) return null;
    if (r[1]) cap = Number(r[1]);
    const desde = { cap, vers: Number(r[2]) };
    let hasta = desde;
    if (r[4]) {
      if (r[3]) cap = Number(r[3]);
      hasta = { cap, vers: Number(r[4]) };
    }
    tramos.push({ desde, hasta });
  }
  return tramos.length ? { libro, tramos } : null;
}

// Versículos que esta edición no trae (la Biblia los pone entre paréntesis o los omite).
const OMITIDOS = new Set(['Mt 17,21', 'Mt 18,11', 'Mt 21,44', 'Mt 23,14', 'Mc 7,16', 'Mc 9,44', 'Mc 9,46', 'Mc 11,26', 'Mc 15,28', 'Lc 17,36', 'Lc 23,17', 'Jn 5,4', 'Hch 8,37', 'Hch 15,34', 'Hch 24,7', 'Hch 28,29', 'Rom 16,24']);

/**
 * Texto de la cita en la Biblia, sin números de versículo. Respeta los renglones de la poesía
 * (salmos, cánticos) y separa los párrafos. Devuelve null si falta algún versículo.
 */
export function textoDeCita(biblia, cita) {
  const c = parsearCita(cita);
  if (!biblia || !c) return null;
  const libro = biblia[c.libro];
  if (!libro) return null;
  const versiculos = [];
  const usados = new Set();
  const agregar = (cap, v, t) => {
    const k = `${cap},${v}`;
    if (usados.has(k)) return; // "3a" y "3b" en dos tramos: el versículo va una sola vez
    usados.add(k);
    if (t !== '') versiculos.push(t);
  };
  for (const { desde, hasta } of c.tramos) {
    if (hasta.cap < desde.cap || (hasta.cap === desde.cap && hasta.vers < desde.vers)) return null;
    for (let cap = desde.cap; cap <= hasta.cap; cap++) {
      const capitulo = libro[String(cap)];
      if (!capitulo) return null;
      const ultimo = Math.max(...Object.keys(capitulo).map(Number));
      const ini = cap === desde.cap ? desde.vers : 1;
      const fin = cap === hasta.cap ? hasta.vers : ultimo;
      for (let v = ini; v <= fin; v++) {
        const t = capitulo[String(v)];
        if (t === undefined) {
          // Faltante aceptable: versículo que la edición no trae, título de un salmo (v. 1-2), o
          // versículo cuyo número no figura en el PDF y cuyo texto quedó pegado al anterior (que sí se incluyó).
          if (OMITIDOS.has(`${c.libro} ${cap},${v}`) || (c.libro === 'Sal' && v <= 2)) continue;
          if (capitulo[String(v - 1)] !== undefined) {
            agregar(cap, v - 1, capitulo[String(v - 1)]);
            continue;
          }
          return null;
        }
        agregar(cap, v, t);
      }
    }
  }
  if (!versiculos.length) return null;
  return unirVersiculos(versiculos);
}

/** Une los versículos: un renglón nuevo dentro de la poesía, una línea en blanco entre párrafos de prosa. */
function unirVersiculos(versiculos) {
  const renglones = [];
  for (const v of versiculos) {
    v.split('\n').forEach((p, j) => {
      if (j === 0) {
        if (p === '') return; // el versículo empieza en un renglón nuevo
        if (renglones.length) renglones[renglones.length - 1] += ' ' + p;
        else renglones.push(p);
      } else if (p !== '') {
        renglones.push(p);
      }
    });
  }
  // Renglón corto (verso) seguido de otro corto = poesía (salto simple); si no, párrafo nuevo.
  let salida = '';
  renglones.forEach((r, i) => {
    if (i === 0) { salida = r; return; }
    const anterior = renglones[i - 1];
    // Renglón largo cortado en medio de una frase (por ejemplo, en un cambio de página): se une
    if (anterior.length >= 80 && !/[.!?:;»”)]$/.test(anterior)) {
      salida += ' ' + r;
      return;
    }
    const poesia = anterior.length < 80 && r.length < 80;
    salida += (poesia ? '\n' : '\n\n') + r;
  });
  return salida.replace(/[ \t]+/g, ' ').trim();
}

/** Respuesta del salmo en el texto de Evangelizo: el renglón que empieza con "R." o "R/". */
export function respuestaDelSalmo(texto) {
  for (const linea of String(texto ?? '').split('\n')) {
    const m = linea.trim().match(/^(?:R\s*[./:]|℟\.?)\s*(.+)$/);
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}
