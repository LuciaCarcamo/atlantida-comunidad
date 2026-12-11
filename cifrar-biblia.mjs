// Cifra la Biblia para poder subirla al repo público sin que se pueda leer.
//   npm run cifrar-biblia
// Lee ../biblia.json (la copia sin cifrar, fuera del repo), pide la contraseña dos veces y
// genera datos/biblia.cifrada. La misma contraseña va en GitHub como secreto BIBLIA_CLAVE.

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { cifrar, descifrar, ARCHIVO_CIFRADO, ARCHIVO_LOCAL } from './lib/biblia.mjs';

function preguntarOculto(pregunta) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(pregunta)) process.stdout.write(s); };
    rl.question(pregunta, (r) => { rl.close(); process.stdout.write('\n'); resolve(r); });
  });
}

if (!existsSync(ARCHIVO_LOCAL)) {
  console.error(`No encuentro la Biblia sin cifrar en ${ARCHIVO_LOCAL}`);
  process.exit(1);
}
const json = await readFile(ARCHIVO_LOCAL, 'utf8');
JSON.parse(json); // que sea un JSON válido

let clave = process.env.BIBLIA_CLAVE;
if (!clave) {
  clave = await preguntarOculto('Contraseña: ');
  const otra = await preguntarOculto('Repetí la contraseña: ');
  if (clave !== otra) {
    console.error('Las contraseñas no coinciden. No se cifró nada.');
    process.exit(1);
  }
}
if (!clave || clave.length < 8) {
  console.error('La contraseña tiene que tener al menos 8 caracteres. No se cifró nada.');
  process.exit(1);
}

const cifrado = cifrar(json, clave);
if (descifrar(cifrado, clave) !== json) throw new Error('la prueba de descifrado falló');
await writeFile(ARCHIVO_CIFRADO, cifrado);
console.log(`Listo: ${ARCHIVO_CIFRADO} (${(cifrado.length / 1e6).toFixed(1)} MB).`);
console.log('Acordate de guardar la misma contraseña en GitHub como secreto BIBLIA_CLAVE.');
