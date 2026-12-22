import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alterarJson, lerJson, removerArquivo } from '../../src/desktop/armazenamento';

/** Roda o teste numa pasta temporária, apagada no fim. */
async function comPasta(teste: (pasta: string) => Promise<void>): Promise<void> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-armazenamento-'));
  try {
    await teste(pasta);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

/** Esconde os avisos do console durante o teste, para a saída ficar limpa. */
async function semAvisos(tarefa: () => Promise<void>): Promise<void> {
  const original = console.warn;
  console.warn = () => undefined;
  try {
    await tarefa();
  } finally {
    console.warn = original;
  }
}

describe('armazenamento em JSON', () => {
  it('cada gravação bem-sucedida deixa uma cópia de reserva igual ao arquivo', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'dados.json');
      await alterarJson<number[]>(arquivo, [], () => [1, 2]);
      assert.equal(await readFile(`${arquivo}.bak`, 'utf8'), await readFile(arquivo, 'utf8'));
      await alterarJson<number[]>(arquivo, [], (atual) => [...atual, 3]);
      assert.deepEqual(JSON.parse(await readFile(`${arquivo}.bak`, 'utf8')), [1, 2, 3]);
      // Nenhum temporário fica para trás.
      assert.deepEqual(readdirSync(pasta).filter((nome) => nome.endsWith('.tmp')), []);
    });
  });

  it('arquivo corrompido volta à última cópia boa e guarda o corrompido ao lado', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'dados.json');
      await alterarJson<number[]>(arquivo, [], () => [7, 8]);
      await writeFile(arquivo, '[7, 8', 'utf8');
      await semAvisos(async () => {
        assert.deepEqual(await lerJson<number[]>(arquivo, []), [7, 8]);
      });
      assert.deepEqual(JSON.parse(await readFile(arquivo, 'utf8')), [7, 8], 'o arquivo principal foi restaurado');
      assert.equal(readdirSync(pasta).filter((nome) => nome.startsWith('dados.json.corrompido-')).length, 1);
    });
  });

  it('alterar um arquivo corrompido parte da cópia boa, sem perder dados', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'dados.json');
      await alterarJson<number[]>(arquivo, [], () => [1]);
      await writeFile(arquivo, '{{', 'utf8');
      await semAvisos(async () => {
        assert.deepEqual(await alterarJson<number[]>(arquivo, [], (atual) => [...atual, 2]), [1, 2]);
      });
    });
  });

  it('sem cópia boa, o corrompido vira o valor padrão', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'dados.json');
      await writeFile(arquivo, 'lixo', 'utf8');
      await writeFile(`${arquivo}.bak`, 'lixo também', 'utf8');
      await semAvisos(async () => {
        assert.deepEqual(await lerJson<number[]>(arquivo, [0]), [0]);
      });
    });
  });

  it('remover apaga o arquivo e a cópia de reserva', async () => {
    await comPasta(async (pasta) => {
      const arquivo = join(pasta, 'dados.json');
      await alterarJson<number[]>(arquivo, [], () => [1]);
      await removerArquivo(arquivo);
      assert.equal(existsSync(arquivo), false);
      assert.equal(existsSync(`${arquivo}.bak`), false);
      await removerArquivo(arquivo);
    });
  });
});
