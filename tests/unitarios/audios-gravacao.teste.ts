import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { concluirSalvamento } from '../../src/desktop/audios-gravacao';

const pastas: string[] = [];

after(async () => {
  for (const pasta of pastas) {
    await rm(pasta, { recursive: true, force: true });
  }
});

async function arquivos(): Promise<{ temporario: string; caminhoSalvo: string }> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-audios-'));
  pastas.push(pasta);
  const temporario = join(pasta, 'captura.bin');
  const caminhoSalvo = join(pasta, 'salvo.ogg');
  await writeFile(temporario, 'bytes');
  await writeFile(caminhoSalvo, 'bytes');
  return { temporario, caminhoSalvo };
}

const erroAoGravar = (): Error => new Error('gravar');
const erroSemRegistro = (): Error => new Error('sumiu');

describe('concluirSalvamento', () => {
  it('grava o registro antes de apagar o temporário', async () => {
    const { temporario, caminhoSalvo } = await arquivos();
    let temporarioExistiaAoGravar = false;
    const registro = await concluirSalvamento({
      temporario,
      caminhoSalvo,
      gravarRegistro: async () => {
        temporarioExistiaAoGravar = existsSync(temporario);
        return { id: 'a1' };
      },
      erroAoGravar,
      erroSemRegistro,
    });
    assert.deepEqual(registro, { id: 'a1' });
    assert.equal(temporarioExistiaAoGravar, true);
    assert.equal(existsSync(temporario), false);
    assert.equal(existsSync(caminhoSalvo), true);
  });

  it('mantém o temporário quando o JSON falha e tira a cópia sem registro', async () => {
    const { temporario, caminhoSalvo } = await arquivos();
    await assert.rejects(
      concluirSalvamento({
        temporario,
        caminhoSalvo,
        gravarRegistro: async () => {
          throw new Error('disco cheio');
        },
        erroAoGravar,
        erroSemRegistro,
      }),
      /gravar/,
    );
    assert.equal(existsSync(temporario), true);
    assert.equal(existsSync(caminhoSalvo), false);
  });

  it('mantém o temporário quando o registro sumiu', async () => {
    const { temporario, caminhoSalvo } = await arquivos();
    await assert.rejects(
      concluirSalvamento({ temporario, caminhoSalvo, gravarRegistro: async () => null, erroAoGravar, erroSemRegistro }),
      /sumiu/,
    );
    assert.equal(existsSync(temporario), true);
  });
});
