import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearCita, textoDeCita, claveLibro, respuestaDelSalmo, cifrar, descifrar } from '../lib/biblia.mjs';

const biblia = {
  Is: { 48: { 16: '\nAcérquense a mí.', 17: '\nAsí dice Yavé: «Yo soy tu Dios.', 18: '\nSi hubieras estado atento a mis leyes,', 19: 'y tus hijos, numerosos.»', 20: '\n«¡Salgan de Babilonia!»' } },
  Sal: { 23: { 1: '\nEl Señor es mi pastor: nada me falta;', 2: '\nen verdes pastos él me hace reposar.\nA las aguas de descanso me conduce,', 3: '\ny reconforta mi alma.' } },
  Mt: { 9: { 35: '\nJesús recorría las ciudades.', 36: 'Al ver a la muchedumbre, sintió compasión.', 37: 'Dijo:', 38: 'Rueguen.' }, 10: { 1: '\nLlamó a sus doce discípulos.', 2: 'Estos son.', 5: '\nJesús los envió.', 6: 'Vayan.', 7: 'Anuncien.', 8: 'Sanen.' } },
};

test('reconoce los libros por su nombre en Evangelizo', () => {
  assert.equal(claveLibro('Libro de Isaías'), 'Is');
  assert.equal(claveLibro('Evangelio según San Juan'), 'Jn');
  assert.equal(claveLibro('Primera Carta de San Juan'), '1Jn');
  assert.equal(claveLibro('Primera Carta de San Pablo a los Corintios'), '1Cor');
  assert.equal(claveLibro('Segundo Libro de Samuel'), '2Sam');
  assert.equal(claveLibro('Libro del Eclesiástico'), 'Sir');
  assert.equal(claveLibro('Salmo'), 'Sal');
  assert.equal(claveLibro('Libro del Apocalipsis'), 'Ap');
});

test('interpreta citas con saltos, medios versículos y cambio de capítulo', () => {
  assert.deepEqual(parsearCita('Libro de Isaías 48,17-19.'), { libro: 'Is', tramos: [{ desde: { cap: 48, vers: 17 }, hasta: { cap: 48, vers: 19 } }] });
  const s = parsearCita('Salmo 146(145),6c-7.8-9a.9bc-10.');
  assert.equal(s.libro, 'Sal');
  assert.deepEqual(s.tramos.map((t) => [t.desde.cap, t.desde.vers, t.hasta.vers]), [[146, 6, 7], [146, 8, 9], [146, 9, 10]]);
  const m = parsearCita('Evangelio según San Mateo 9,35-38.10,1.5a.6-8.');
  assert.deepEqual(m.tramos.map((t) => `${t.desde.cap},${t.desde.vers}-${t.hasta.cap},${t.hasta.vers}`), ['9,35-9,38', '10,1-10,1', '10,5-10,5', '10,6-10,8']);
  const x = parsearCita('Evangelio según San Mateo 9,35–10,1.');
  assert.deepEqual(x.tramos[0], { desde: { cap: 9, vers: 35 }, hasta: { cap: 10, vers: 1 } });
  assert.equal(parsearCita('cualquier cosa'), null);
});

test('arma el texto sin números de versículo', () => {
  assert.equal(textoDeCita(biblia, 'Libro de Isaías 48,17-19.'),
    'Así dice Yavé: «Yo soy tu Dios.\nSi hubieras estado atento a mis leyes, y tus hijos, numerosos.»');
});

test('salmo: respeta los renglones y no repite un versículo partido (3a, 3b)', () => {
  assert.equal(textoDeCita(biblia, 'Salmo 23(22),1-2a.2b-3.'),
    'El Señor es mi pastor: nada me falta;\nen verdes pastos él me hace reposar.\nA las aguas de descanso me conduce,\ny reconforta mi alma.');
});

test('cita que cruza de capítulo', () => {
  assert.match(textoDeCita(biblia, 'Evangelio según San Mateo 9,35–10,1.'), /^Jesús recorría.*Rueguen\.\n\nLlamó a sus doce discípulos\.$/s);
});

test('si la cita no se encuentra devuelve null (la web muestra "Ocurrió un error.")', () => {
  assert.equal(textoDeCita(biblia, 'Libro de Isaías 50,1-3.'), null);
  assert.equal(textoDeCita(biblia, 'Libro de Nadie 1,1.'), null);
  assert.equal(textoDeCita(null, 'Libro de Isaías 48,17-19.'), null);
});

test('respuesta del salmo', () => {
  assert.equal(respuestaDelSalmo('R. El Señor es mi pastor, nada me falta.\nVerso'), 'El Señor es mi pastor, nada me falta.');
  assert.equal(respuestaDelSalmo('R/ Ven, Señor'), 'Ven, Señor');
  assert.equal(respuestaDelSalmo('Sin respuesta'), '');
});

test('cifrar y descifrar', () => {
  const c = cifrar('{"a":1}', 'una clave larga');
  assert.equal(descifrar(c, 'una clave larga'), '{"a":1}');
  assert.throws(() => descifrar(c, 'otra clave'), /contraseña/);
});

test('citas como las escribe Vatican News', () => {
  assert.deepEqual(parsearCita('Génesis 15, 1-6; 21, 1-3').tramos.map((t) => [t.desde.cap, t.desde.vers, t.hasta.cap, t.hasta.vers]), [[15, 1, 15, 6], [21, 1, 21, 3]]);
  assert.deepEqual(parsearCita('1 Juan 1, 5–2, 2').tramos.map((t) => [t.desde.cap, t.desde.vers, t.hasta.cap, t.hasta.vers]), [[1, 5, 2, 2]]);
  assert.equal(parsearCita('1 Juan 1, 5–2, 2').libro, '1Jn');
  assert.equal(parsearCita('Isaίas 61, 1-2. 10-11').libro, 'Is');
  assert.equal(parsearCita('Eclesiástico (Sirácide) 48, 1-4. 9-11').libro, 'Sir');
});
