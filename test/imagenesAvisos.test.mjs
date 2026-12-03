import test from 'node:test';
import assert from 'node:assert/strict';
import { idCarpeta, idArchivoDeLink, claveNombre, leerListadoCarpeta, resolverImagenesAvisos } from '../lib/imagenesAvisos.mjs';

// JPEG mínimo de 800x1200 (solo el encabezado que lee medidasImagen)
const jpeg = () => {
  const b = Buffer.alloc(40);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0; b.writeUInt16BE(17, 4); b[6] = 8;
  b.writeUInt16BE(1200, 7); b.writeUInt16BE(800, 9);
  return b;
};
const respuesta = (cuerpo, status = 200) => ({
  ok: status < 400, status,
  text: async () => String(cuerpo),
  json: async () => JSON.parse(cuerpo),
  arrayBuffer: async () => { const b = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(String(cuerpo)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
});
const LISTADO = `<div class="flip-entries"><div class="flip-entry" id="entry-1AAAAAAAAAAAAAAAAAAAAA" tabindex="0"><div class="flip-entry-info"><a href="https://drive.google.com/file/d/1AAAAAAAAAAAAAAAAAAAAA/view"><div class="flip-entry-title">aviso-2.jpeg</div></a></div></div>
<div class="flip-entry" id="entry-1BBBBBBBBBBBBBBBBBBBBB" tabindex="0"><div class="flip-entry-title">Fiesta de Navidad &amp; pesebre.JPG</div></div></div>`;

test('idCarpeta acepta el link o el id', () => {
  assert.equal(idCarpeta('https://drive.google.com/drive/folders/17ioVAlbwwP88MXENM5X4O-BvFltK5_0H?usp=sharing'), '17ioVAlbwwP88MXENM5X4O-BvFltK5_0H');
  assert.equal(idCarpeta('17ioVAlbwwP88MXENM5X4O-BvFltK5_0H'), '17ioVAlbwwP88MXENM5X4O-BvFltK5_0H');
  assert.equal(idCarpeta(''), '');
});

test('idArchivoDeLink reconoce links de archivos de Drive', () => {
  assert.equal(idArchivoDeLink('https://drive.google.com/file/d/1XYZabcdefghij123/view?usp=sharing'), '1XYZabcdefghij123');
  assert.equal(idArchivoDeLink('aviso-2.jpeg'), '');
});

test('claveNombre ignora mayúsculas, tildes y espacios', () => {
  assert.equal(claveNombre(' Misa de Navidad.JPG '), 'misa-de-navidad.jpg');
  assert.equal(claveNombre('peregrinación_luján.png'), 'peregrinacion-lujan.png');
});

test('leerListadoCarpeta saca id y nombre', () => {
  assert.deepEqual(leerListadoCarpeta(LISTADO), [
    { id: '1AAAAAAAAAAAAAAAAAAAAA', nombre: 'aviso-2.jpeg' },
    { id: '1BBBBBBBBBBBBBBBBBBBBB', nombre: 'Fiesta de Navidad & pesebre.JPG' },
  ]);
});

test('resolverImagenesAvisos baja la imagen de la carpeta y avisa lo que falta', async () => {
  const pedidos = [];
  const fetchFn = async (url) => {
    pedidos.push(url);
    if (url.includes('embeddedfolderview')) return respuesta(LISTADO);
    if (url.includes('1AAAAAAAAAAAAAAAAAAAAA')) return respuesta(jpeg());
    return respuesta('no', 404);
  };
  const avisos = [
    { texto: 'Asamblea parroquial', nombreImagen: 'Aviso-2.jpeg' },
    { texto: 'Otro con la misma', nombreImagen: 'aviso-2.jpeg' },
    { texto: 'Sin imagen' },
    { texto: 'Mal escrito', nombreImagen: 'aviso-9.jpeg' },
  ];
  const advertencias = [];
  const r = await resolverImagenesAvisos(avisos, { carpeta: 'https://drive.google.com/drive/folders/17ioVAlbwwP88MXENM5X4O-BvFltK5_0H', dirLocal: '/no-existe', advertencias, fetchFn, apiKey: '' });
  assert.equal(r.bajadas, 1);
  assert.equal(avisos[0].imagen.src, 'img/avisos/aviso-2.jpg');
  assert.equal(avisos[0].imagen.w, 800);
  assert.equal(avisos[0].imagen.h, 1200);
  assert.equal(avisos[1].imagen, avisos[0].imagen);
  assert.equal(avisos[2].imagen, undefined);
  assert.equal(avisos[3].imagen, undefined);
  assert.equal(advertencias.length, 1);
  assert.match(advertencias[0], /aviso-9\.jpeg/);
  assert.equal(pedidos.filter((u) => u.includes('embeddedfolderview')).length, 1);
});

test('si la carpeta no se puede leer, los avisos quedan sin imagen', async () => {
  const fetchFn = async () => respuesta('error', 500);
  const avisos = [{ texto: 'Asamblea', nombreImagen: 'aviso-2.jpeg' }];
  const advertencias = [];
  await resolverImagenesAvisos(avisos, { carpeta: '17ioVAlbwwP88MXENM5X4O-BvFltK5_0H', dirLocal: '/no-existe', advertencias, fetchFn, apiKey: '' });
  assert.equal(avisos[0].imagen, undefined);
  assert.match(advertencias[0], /no se pudo leer/);
});

test('si Drive devuelve una página en vez de la imagen, no se usa', async () => {
  const fetchFn = async (url) => respuesta(url.includes('embeddedfolderview') ? LISTADO : '<html>Iniciar sesión</html>');
  const avisos = [{ texto: 'Asamblea', nombreImagen: 'aviso-2.jpeg' }];
  const advertencias = [];
  await resolverImagenesAvisos(avisos, { carpeta: '17ioVAlbwwP88MXENM5X4O-BvFltK5_0H', dirLocal: '/no-existe', advertencias, fetchFn, apiKey: '' });
  assert.equal(avisos[0].imagen, undefined);
  assert.match(advertencias[0], /no es una imagen/);
});
