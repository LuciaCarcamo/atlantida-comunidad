import test from 'node:test';
import assert from 'node:assert/strict';
import { aTexto, respuestaInvalida, leerPalabra, quitarPie, leerPaginaVaticano, esCita, respuestaDeDatos } from '../lib/palabra.mjs';

const respuesta = (texto, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => texto });

/** Biblia de prueba */
const biblia = {
  Is: { 48: { 17: '\nAsí dice Yavé.', 18: 'Si hubieras estado atento.' } },
  Sal: { 1: { 1: '\nDichoso el hombre', 2: '\nque medita la Ley.' } },
  Flp: { 4: { 4: '\nAlégrense siempre en el Señor.' } },
  Mt: { 11: { 16: '\n¿Con quién compararé?', 17: 'Les tocamos la flauta.' } },
};

/** Simula el Reader de Evangelizo. `citas` = cita por clave (FR, PS, SR, GSP); falta = vacío */
function falsoEvangelizo(citas, { titulo = 'Primer Domingo de Adviento', textoSalmo = 'R. Dichoso el que confía en el Señor.<br>Verso', vaticano = null, estribillo = null } = {}) {
  const pedidos = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    if (u.hostname.includes('vaticannews')) return vaticano ? vaticano(u) : respuesta('No encontrado', false);
    if (u.hostname.includes('publication.evangelizo')) return estribillo ? respuesta(JSON.stringify({ data: { readings: [{ type: 'psalm', chorus: estribillo, reference_displayed: '1(2),1-2.' }] } })) : respuesta('', false);
    pedidos.push(u.search);
    const type = u.searchParams.get('type');
    const c = u.searchParams.get('content');
    if (type === 'liturgic_t') return respuesta(titulo);
    if (!(c in citas)) return respuesta('');
    if (type === 'reading_lt') return respuesta(citas[c]);
    return respuesta(c === 'PS' ? textoSalmo : 'Texto de Evangelizo que no se usa');
  };
  return { fetchFn, pedidos };
}

const SEMANA = { FR: 'Libro de Isaías 48,17-18.', PS: 'Salmo 1(2),1-2.', GSP: 'Evangelio según San Mateo 11,16-17.' };

test('aTexto convierte <br>, entidades y espacios', () => {
  assert.equal(aTexto('Línea uno<br />línea&nbsp;dos<br><br>&laquo;Cita&raquo; &#191;sí?'), 'Línea uno\nlínea dos\n\n«Cita» ¿sí?');
  assert.equal(aTexto('<p>Uno</p><p>Dos</p>'), 'Uno\n\nDos');
  assert.equal(aTexto('<b>negrita</b> <script>x</script>'), 'negrita x');
});

test('respuestaInvalida detecta la página de ayuda del Reader', () => {
  assert.equal(respuestaInvalida('<!DOCTYPE html><html>Reader Evangelizo'), true);
  assert.equal(respuestaInvalida('Texto de una lectura'), false);
});

test('día de semana: el texto sale de la Biblia, con respuesta del salmo y cierres', async () => {
  const { fetchFn, pedidos } = falsoEvangelizo(SEMANA);
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia });
  assert.deepEqual(p.lecturas.map((l) => l.nombre), ['Primera lectura', 'Salmo', 'Evangelio']);
  assert.equal(p.lecturas[0].texto, 'Así dice Yavé. Si hubieras estado atento.');
  assert.equal(p.lecturas[0].referencia, 'Libro de Isaías 48,17-18.');
  assert.equal(p.lecturas[1].texto, 'Dichoso el hombre\nque medita la Ley.');
  assert.equal(p.lecturas[1].respuesta, 'Dichoso el que confía en el Señor.');
  assert.deepEqual(p.lecturas.map((l) => l.cierre), ['Palabra de Dios.', '', 'Palabra del Señor.']);
  assert.ok(p.lecturas.every((l) => !l.error));
  assert.equal(p.titulo, 'Primer Domingo de Adviento');
  assert.ok(pedidos.every((q) => q.includes('lang=SP') && q.includes('date=20261130')));
});

test('domingo: incluye la segunda lectura con "Palabra de Dios."', async () => {
  const { fetchFn } = falsoEvangelizo({ ...SEMANA, SR: 'Carta de San Pablo a los Filipenses 4,4.' });
  const p = await leerPalabra('2026-11-29', { fetchFn, biblia });
  assert.deepEqual(p.lecturas.map((l) => l.clave), ['FR', 'PS', 'SR', 'GSP']);
  assert.equal(p.lecturas[2].texto, 'Alégrense siempre en el Señor.');
  assert.equal(p.lecturas[2].cierre, 'Palabra de Dios.');
});

test('si una cita no está en la Biblia, esa lectura queda con error y las demás se muestran', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo({ ...SEMANA, FR: 'Libro de Isaías 50,1-3.' });
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia, avisos });
  assert.equal(p.lecturas[0].error, true);
  assert.equal(p.lecturas[2].error, false);
  assert.ok(avisos.some((a) => /no se encontró/.test(a)));
});

test('si falta la cita del Evangelio no se muestra nada', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo({ FR: SEMANA.FR, PS: SEMANA.PS });
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos, biblia }), null);
  assert.match(avisos[0], /no se publica/);
});

test('si no responden ni el Vaticano ni Evangelizo no se muestra nada', async () => {
  const avisos = [];
  const fetchFn = async () => { throw new Error('sin conexión'); };
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos, biblia }), null);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Vatican News.*Evangelizo.*no se publica/);
});

test('si el Vaticano no responde se usan las citas de Evangelizo y queda un aviso', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo(SEMANA);
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia, avisos });
  assert.equal(p.fuente, 'evangelizo');
  assert.ok(avisos.some((a) => /Vatican News.*Se usan las citas de Evangelizo/.test(a)));
});

/* ---------- Vatican News ---------- */

/** Página de Vatican News de prueba, con la misma forma que la real */
function paginaVaticano({ fecha = '30/11/2026', liturgia = 'Lunes de la primera semana de Adviento', lectura, evangelio }) {
  const seccion = (titulo, cuerpo) => `<section class="section section--evidence section--isStatic"><div class="section__head"><h2>${titulo}</h2></div><div class="section__wrapper"><div class="section__content">${cuerpo}</div></div></section>`;
  return `<html><body><div class="dateSelector"><input id="dataFilter" type="text"> Fecha<span id="dataFilter-text">${fecha}</span></div>
<div class="indicazioneLiturgica"> <span>${liturgia}</span> </div>
${seccion('Lectura del Día', lectura)}
${seccion('Evangelio del Día', evangelio)}
${seccion('Las palabras de los Papas', '<p>Comentario 1, 2-3 que no es una cita.</p><p>Mateo 5, 1-3</p>')}</body></html>`;
}

const VAT_SEMANA = paginaVaticano({
  lectura: '<p>Lectura del libro de Isa&iacute;as<br /> Isaίas 48, 17-18</p> <p>As&iacute; dice el Se&ntilde;or, 1 vez.<br /> Otro rengl&oacute;n.</p>',
  evangelio: '<p>Mateo 11, 16-17</p> <p>En aquel tiempo, dijo Jes&uacute;s.</p>',
});

const VAT_DOMINGO = paginaVaticano({
  fecha: '29/11/2026',
  liturgia: 'Primer Domingo de Adviento',
  lectura: '<p>Primera lectura</p> <p>Lectura del libro de Isa&iacute;as&nbsp;</p> <p>Isaías 48, 17-18</p> <p>Texto.</p> <p>Segunda lectura</p> <p>Filipenses 4, 4</p> <p>Hermanos: texto.</p>',
  evangelio: '<p>Lectura del santo evangelio seg&uacute;n san Mateo&nbsp;</p> <p>Mateo 11, 16-17</p> <p>Texto.</p>',
});

test('esCita reconoce las citas del Vaticano y no los renglones de texto', () => {
  assert.equal(esCita('Isaías 61, 1-2. 10-11'), true);
  assert.equal(esCita('Isaίas 9, 1-3. 5-6'), true);
  assert.equal(esCita('1 Tesalonicenses 5, 16-24'), true);
  assert.equal(esCita('Eclesiástico (Sirácide) 48, 1-4. 9-11'), true);
  assert.equal(esCita('1 Juan 3, 1-2'), true);
  assert.equal(esCita('Primera lectura'), false);
  assert.equal(esCita('Lectura del libro de Isaías'), false);
  assert.equal(esCita('Hermanos: vivan siempre alegres, 2 veces.'), false);
});

test('leerPaginaVaticano saca el día litúrgico y las citas', () => {
  assert.deepEqual(leerPaginaVaticano(VAT_SEMANA, '2026-11-30'), {
    titulo: 'Lunes de la primera semana de Adviento',
    citas: { FR: 'Isaías 48, 17-18', SR: '', GSP: 'Mateo 11, 16-17' },
  });
  assert.deepEqual(leerPaginaVaticano(VAT_DOMINGO, '2026-11-29').citas, { FR: 'Isaías 48, 17-18', SR: 'Filipenses 4, 4', GSP: 'Mateo 11, 16-17' });
});

test('leerPaginaVaticano rechaza la página de otro día o sin Evangelio', () => {
  assert.throws(() => leerPaginaVaticano(VAT_SEMANA, '2026-12-01'), /30\/11\/2026/);
  assert.throws(() => leerPaginaVaticano(paginaVaticano({ lectura: '<p>Isaías 48, 17-18</p>', evangelio: '<p>Texto</p>' }), '2026-11-30'), /Evangelio/);
});

test('con el Vaticano: citas y día del Vaticano, salmo de Evangelizo, texto de la Biblia', async () => {
  const avisos = [];
  const { fetchFn, pedidos } = falsoEvangelizo(SEMANA, { titulo: 'Otro título', vaticano: () => respuesta(VAT_SEMANA) });
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia, avisos });
  assert.equal(p.fuente, 'vaticano');
  assert.equal(p.titulo, 'Lunes de la primera semana de Adviento');
  assert.deepEqual(p.lecturas.map((l) => l.referencia), ['Isaías 48, 17-18', 'Salmo 1(2),1-2.', 'Mateo 11, 16-17']);
  assert.equal(p.lecturas[0].texto, 'Así dice Yavé. Si hubieras estado atento.');
  assert.equal(p.lecturas[1].respuesta, 'Dichoso el que confía en el Señor.');
  assert.ok(p.lecturas.every((l) => !l.error));
  assert.deepEqual(avisos, []);
  // De Evangelizo solo se pide la primera lectura (para comparar) y el salmo
  assert.ok(pedidos.every((q) => /content=(FR|PS)/.test(q)));
});

test('domingo con el Vaticano: incluye la segunda lectura', async () => {
  const { fetchFn } = falsoEvangelizo({ ...SEMANA, SR: 'Carta a los Filipenses 4,4.' }, { vaticano: () => respuesta(VAT_DOMINGO) });
  const p = await leerPalabra('2026-11-29', { fetchFn, biblia });
  assert.deepEqual(p.lecturas.map((l) => l.clave), ['FR', 'PS', 'SR', 'GSP']);
  assert.equal(p.lecturas[2].texto, 'Alégrense siempre en el Señor.');
});

test('si la primera lectura de Evangelizo no coincide con la del Vaticano, no se muestra el salmo', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo({ ...SEMANA, FR: 'Libro de Isaías 9,1-3.' }, { vaticano: () => respuesta(VAT_SEMANA) });
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia, avisos });
  assert.deepEqual(p.lecturas.map((l) => l.clave), ['FR', 'GSP']);
  assert.match(avisos[0], /No se muestra el salmo/);
});

test('si Evangelizo no responde pero el Vaticano sí, se muestran las lecturas sin salmo', async () => {
  const avisos = [];
  const fetchFn = async (url) => (url.includes('vaticannews') ? respuesta(VAT_SEMANA) : Promise.reject(new Error('sin conexión')));
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia, avisos });
  assert.deepEqual(p.lecturas.map((l) => l.clave), ['FR', 'GSP']);
  assert.deepEqual(avisos, []);
});

test('se quita el pie de Evangelizo', () => {
  const pie = '\n\nExtraído de la Biblia: Libro del Pueblo de Dios.\nPara recibir cada mañana el Evangelio por correo electrónico, registrarse: evangeliodeldia.org';
  assert.equal(quitarPie('Texto' + pie), 'Texto');
  assert.equal(quitarPie('Texto\n\nExtraido de la Biblia: Libro del Pueblo de Dios.'), 'Texto');
});

/* ---------- Respuesta del salmo ---------- */

test('respuestaDeDatos toma el "chorus" del salmo de esa cita', () => {
  const datos = { data: { readings: [
    { type: 'reading', chorus: null },
    { type: 'psalm', chorus: 'Muéstranos, Señor, tu misericordia, y danos tu salvación.', reference_displayed: '85(84),9ab-10.11-12.13-14.' },
  ] } };
  assert.equal(respuestaDeDatos(datos, 'Salmo 85(84),9ab-10.11-12.13-14.'), 'Muéstranos, Señor, tu misericordia, y danos tu salvación.');
  const navidad = { data: { readings: [
    { type: 'psalm', chorus: 'Hoy nos ha nacido un Salvador.', reference_displayed: '96(95),1-2a.2b-3.11-12.13.' },
    { type: 'psalm', chorus: 'Hoy brilla una luz sobre nosotros.', reference_displayed: '97(96),1.6.11-12.' },
  ] } };
  assert.equal(respuestaDeDatos(navidad, 'Salmo 97(96),1.6.11-12.'), 'Hoy brilla una luz sobre nosotros.');
  assert.equal(respuestaDeDatos({ data: { readings: [] } }, 'Salmo 1'), '');
  assert.equal(respuestaDeDatos({ data: { readings: [{ type: 'psalm', chorus: 'R. Aleluya.' }] } }), 'Aleluya.');
});

test('la respuesta del salmo sale de los datos del día de Evangelizo', async () => {
  const { fetchFn } = falsoEvangelizo(SEMANA, { textoSalmo: 'Verso sin respuesta', estribillo: 'Dichoso el que medita la Ley.', vaticano: () => respuesta(VAT_SEMANA) });
  const p = await leerPalabra('2026-11-30', { fetchFn, biblia });
  assert.equal(p.lecturas[1].respuesta, 'Dichoso el que medita la Ley.');
});
