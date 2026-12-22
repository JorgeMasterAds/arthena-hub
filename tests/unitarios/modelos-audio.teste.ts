import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Caminhos } from '../../src/desktop/caminhos';
import { criarServicoModelosAudio } from '../../src/desktop/modelos-audio-servico';

async function criarCaminhosTemp(): Promise<{ caminhos: Caminhos; limpar: () => Promise<void> }> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-modelos-audio-'));
  const caminhos: Caminhos = {
    usuario: pasta,
    dados: join(pasta, 'dados'),
    contas: join(pasta, 'contas'),
    audios: join(pasta, 'audios'),
  };
  return {
    caminhos,
    limpar: () => rm(pasta, { recursive: true, force: true }),
  };
}

describe('criarServicoModelosAudio', () => {
  it('salva, lista, lê os bytes, registra uso e exclui templates de áudio', async () => {
    const { caminhos, limpar } = await criarCaminhosTemp();
    try {
      const servico = criarServicoModelosAudio(caminhos);
      assert.deepEqual(await servico.listar(), []);

      const base64Original = Buffer.from('conteudo-falso-de-audio').toString('base64');
      const criado = await servico.salvar({
        titulo: 'Boas-vindas comercial',
        mime: 'audio/ogg',
        base64: base64Original,
        duracaoSegundos: 12.4,
      });

      assert.equal(criado.titulo, 'Boas-vindas comercial');
      assert.equal(criado.duracaoSegundos, 12);
      assert.equal(criado.usos, 0);

      const lido = await servico.obterAudio(criado.id);
      assert.equal(lido.mime, 'audio/ogg');
      assert.equal(lido.base64, base64Original);

      await servico.registrarUso(criado.id);
      const aposUso = await servico.listar();
      assert.equal(aposUso.length, 1);
      assert.equal(aposUso[0]?.usos, 1);

      const renomeado = await servico.salvar({ id: criado.id, titulo: 'Apresentação rápida' });
      assert.equal(renomeado.titulo, 'Apresentação rápida');

      await servico.excluir(criado.id);
      assert.deepEqual(await servico.listar(), []);
    } finally {
      await limpar();
    }
  });
});
