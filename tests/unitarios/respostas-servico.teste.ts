import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { RESPOSTAS_PADRAO } from '../../src/core/respostas-padrao';
import type { Caminhos } from '../../src/desktop/caminhos';
import { criarServicoRespostas } from '../../src/desktop/respostas-servico';

const pastas: string[] = [];

after(() => {
  for (const pasta of pastas) {
    rmSync(pasta, { recursive: true, force: true });
  }
});

/** Pasta temporária isolada: cada teste começa sem respostas.json. */
function novosCaminhos(): Caminhos {
  const pasta = mkdtempSync(join(tmpdir(), 'arthena-respostas-'));
  pastas.push(pasta);
  return { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
}

describe('criarServicoRespostas', () => {
  it('na primeira execução traz as respostas padrão, sem nenhum uso', async () => {
    const lista = await criarServicoRespostas(novosCaminhos()).listar();
    assert.deepEqual(
      lista.map((resposta) => resposta.titulo).sort(),
      RESPOSTAS_PADRAO.map((resposta) => resposta.titulo).sort(),
    );
    assert.ok(lista.every((resposta) => resposta.usos === 0));
  });

  it('depois que o usuário apaga todas, a lista fica vazia e não volta a ser reposta', async () => {
    const servico = criarServicoRespostas(novosCaminhos());
    for (const resposta of await servico.listar()) {
      await servico.excluir(resposta.id);
    }
    assert.deepEqual(await servico.listar(), []);
    assert.deepEqual(await servico.listar(), []);
  });

  it('registrar uso soma 1 e leva a resposta para o topo da lista', async () => {
    const servico = criarServicoRespostas(novosCaminhos());
    const ultima = (await servico.listar()).at(-1);
    assert.ok(ultima);
    await servico.registrarUso(ultima.id);
    await servico.registrarUso(ultima.id);
    const lista = await servico.listar();
    assert.equal(lista[0]?.id, ultima.id);
    assert.equal(lista[0]?.usos, 2);
  });

  it('salva o título e, ao editar, mantém o uso da resposta', async () => {
    const servico = criarServicoRespostas(novosCaminhos());
    const criada = await servico.salvar({ titulo: 'Retorno', atalho: '/retorno', texto: 'Oi, tudo bem?' });
    await servico.registrarUso(criada.id);
    const editada = await servico.salvar({ id: criada.id, titulo: 'Retorno novo', atalho: '/retorno', texto: 'Oi!' });
    assert.equal(editada.titulo, 'Retorno novo');
    assert.equal(editada.usos, 1);
  });
});
