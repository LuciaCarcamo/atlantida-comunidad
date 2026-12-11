import test from 'node:test';
import assert from 'node:assert/strict';
import { aTexto, respuestaInvalida, leerPalabra, quitarPie } from '../lib/palabra.mjs';

const respuesta = (texto, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => texto });

/** Biblia de prueba */
const biblia = {
  Is: { 48: { 17: '\nAsí dice Yavé.', 18: 'Si hubieras estado atento.' } },
  Sal: { 1: { 1: '\nDichoso el hombre', 2: '\nque medita la Ley.' } },
  Flp: { 4: { 4: '\nAlégrense siempre en el Señor.' } },
  Mt: { 11: { 16: '\n¿Con quién compararé?', 17: 'Les tocamos la flauta.' } },
};

/** Simula el Reader de Evangelizo. `citas` = cita por clave (FR, PS, SR, GSP); falta = vacío */
function falsoEvangelizo(citas, { titulo = 'Primer Domingo de Adviento', textoSalmo = 'R. Dichoso el que confía en el Señor.<br>Verso' } = {}) {
  const pedidos = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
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
  assert.match(avisos[0], /no se encontró/);
});

test('si falta la cita del Evangelio no se muestra nada', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo({ FR: SEMANA.FR, PS: SEMANA.PS });
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos, biblia }), null);
  assert.match(avisos[0], /no se publica/);
});

test('si Evangelizo no responde no se muestra nada', async () => {
  const avisos = [];
  const fetchFn = async () => { throw new Error('sin conexión'); };
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos, biblia }), null);
  assert.equal(avisos.length, 1);
});

test('se quita el pie de Evangelizo', () => {
  const pie = '\n\nExtraído de la Biblia: Libro del Pueblo de Dios.\nPara recibir cada mañana el Evangelio por correo electrónico, registrarse: evangeliodeldia.org';
  assert.equal(quitarPie('Texto' + pie), 'Texto');
  assert.equal(quitarPie('Texto\n\nExtraido de la Biblia: Libro del Pueblo de Dios.'), 'Texto');
});
