import test from 'node:test';
import assert from 'node:assert/strict';
import { aTexto, respuestaInvalida, leerPalabra, quitarPie } from '../lib/palabra.mjs';

const respuesta = (texto, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => texto });

/** Simula el Reader de Evangelizo. `partes` = contenido por clave (FR, PS, SR, GSP); falta = vacío */
function falsoEvangelizo(partes, { titulo = 'Primer Domingo de Adviento' } = {}) {
  const pedidos = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    pedidos.push(u.search);
    const type = u.searchParams.get('type');
    const c = u.searchParams.get('content');
    if (type === 'liturgic_t') return respuesta(titulo);
    if (!(c in partes)) return respuesta('');
    return respuesta(type === 'reading_lt' ? `Referencia ${c} 1,1-5.` : partes[c]);
  };
  return { fetchFn, pedidos };
}

test('aTexto convierte <br>, entidades y espacios', () => {
  assert.equal(aTexto('Línea uno<br />línea&nbsp;dos<br><br>&laquo;Cita&raquo; &#191;sí?'), 'Línea uno\nlínea dos\n\n«Cita» ¿sí?');
  assert.equal(aTexto('<p>Uno</p><p>Dos</p>'), 'Uno\n\nDos');
  assert.equal(aTexto('<b>negrita</b> <script>x</script>'), 'negrita x');
});

test('respuestaInvalida detecta la página de ayuda del Reader', () => {
  assert.equal(respuestaInvalida('<!DOCTYPE html><html>Reader Evangelizo'), true);
  assert.equal(respuestaInvalida('Texto de una lectura'), false);
});

test('día de semana: primera lectura, salmo y Evangelio (sin segunda)', async () => {
  const { fetchFn, pedidos } = falsoEvangelizo({ FR: 'Lectura uno', PS: 'R. Respuesta<br>Verso', GSP: 'Evangelio de prueba' });
  const p = await leerPalabra('2026-11-30', { fetchFn });
  assert.deepEqual(p.lecturas.map((l) => l.nombre), ['Primera lectura', 'Salmo', 'Evangelio']);
  assert.equal(p.lecturas[1].texto, 'R. Respuesta\nVerso');
  assert.equal(p.titulo, 'Primer Domingo de Adviento');
  assert.ok(pedidos.every((q) => q.includes('lang=SP') && q.includes('date=20261130')));
});

test('domingo: incluye la segunda lectura', async () => {
  const { fetchFn } = falsoEvangelizo({ FR: 'a', PS: 'b', SR: 'c', GSP: 'd' });
  const p = await leerPalabra('2026-11-29', { fetchFn });
  assert.deepEqual(p.lecturas.map((l) => l.clave), ['FR', 'PS', 'SR', 'GSP']);
});

test('si falta el Evangelio no se muestra nada', async () => {
  const avisos = [];
  const { fetchFn } = falsoEvangelizo({ FR: 'a', PS: 'b' });
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos }), null);
  assert.match(avisos[0], /no se publica/);
});

test('si Evangelizo no responde no se muestra nada', async () => {
  const avisos = [];
  const fetchFn = async () => { throw new Error('sin conexión'); };
  assert.equal(await leerPalabra('2026-11-29', { fetchFn, avisos }), null);
  assert.equal(avisos.length, 1);
});

test('se quita el pie de Evangelizo de todas las lecturas', async () => {
  const pie = '<br /><br />Extraído de la Biblia: Libro del Pueblo de Dios.<br />Para recibir cada mañana el Evangelio por correo electrónico, registrarse: evangeliodeldia.org';
  const { fetchFn } = falsoEvangelizo({ FR: 'Lectura uno' + pie, PS: 'Salmo' + pie, SR: 'Segunda' + pie, GSP: 'Evangelio' + pie });
  const p = await leerPalabra('2026-11-29', { fetchFn });
  assert.deepEqual(p.lecturas.map((l) => l.texto), ['Lectura uno', 'Salmo', 'Segunda', 'Evangelio']);
  assert.equal(quitarPie('Texto\n\nExtraido de la Biblia: Libro del Pueblo de Dios.'), 'Texto');
});
