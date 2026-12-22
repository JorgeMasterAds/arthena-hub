// Roda os testes unitários: empacota cada tests/unitarios/*.teste.ts com esbuild e executa com node --test.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pastaTestes = join(raiz, 'tests', 'unitarios');
const pastaSaida = join(raiz, 'tests', '.tmp', 'unitarios');
const SUFIXO_TESTE = '.teste.ts';

const fontes = readdirSync(pastaTestes)
  .filter((nome) => nome.endsWith(SUFIXO_TESTE))
  .sort();

if (fontes.length === 0) {
  console.error('Nenhum teste unitário encontrado em tests/unitarios.');
  process.exit(1);
}

rmSync(pastaSaida, { recursive: true, force: true });
mkdirSync(pastaSaida, { recursive: true });

const saidas = [];
for (const fonte of fontes) {
  const nome = fonte.slice(0, -SUFIXO_TESTE.length);
  const saida = join(pastaSaida, `${nome}.cjs`);
  await build({
    entryPoints: [join(pastaTestes, fonte)],
    outfile: saida,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'warning'
  });
  saidas.push(saida);
}

const resultado = spawnSync(process.execPath, ['--test', ...saidas], { cwd: raiz, stdio: 'inherit' });
process.exit(resultado.status ?? 1);
