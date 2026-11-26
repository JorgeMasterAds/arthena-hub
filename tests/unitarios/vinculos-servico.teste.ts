import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import { criarServicoVinculos } from '../../src/desktop/vinculos-servico';

const pastas: string[] = [];

after(async () => {
  for (const pasta of pastas) {
    await rm(pasta, { recursive: true, force: true });
  }
});

/** Pasta própria para cada teste. Devolve o serviço e o caminho do arquivo, para o teste mexer nele quando precisar. */
async function criar() {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-vinculos-teste-'));
  pastas.push(pasta);
  const caminhos = { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
  return {
    servico: criarServicoVinculos({ caminhos }),
    arquivo: join(pasta, 'dados', 'integracoes', 'vinculos.json'),
  };
}

describe('vínculos entre contato e lead', () => {
  it('sem vínculo gravado, obter devolve null', async () => {
    const { servico } = await criar();
    assert.equal(await servico.obter('c1', 'tel:5511999999999'), null);
  });

  it('grava e lê o vínculo da conta e da chave', async () => {
    const { servico } = await criar();
    await servico.gravar('c1', 'tel:5511999999999', 'L1');
    assert.equal(await servico.obter('c1', 'tel:5511999999999'), 'L1');
  });

  it('o vínculo é separado por conta: a mesma chave em outra conta não aparece', async () => {
    const { servico } = await criar();
    await servico.gravar('c1', 'tel:5511999999999', 'L1');
    assert.equal(await servico.obter('c2', 'tel:5511999999999'), null);
  });

  it('remover tira só o vínculo pedido', async () => {
    const { servico } = await criar();
    await servico.gravar('c1', 'tel:5511999999999', 'L1');
    await servico.gravar('c1', 'nome:bia', 'L2');
    await servico.remover('c1', 'tel:5511999999999');
    assert.equal(await servico.obter('c1', 'tel:5511999999999'), null);
    assert.equal(await servico.obter('c1', 'nome:bia'), 'L2');
  });

  it('o vínculo fica gravado em disco: outra instância do serviço lê o mesmo', async () => {
    const { servico, arquivo } = await criar();
    await servico.gravar('c1', 'nome:bia', 'L2');
    const outra = criarServicoVinculos({
      caminhos: { usuario: '', dados: join(arquivo, '..', '..'), audios: '' },
    });
    assert.equal(await outra.obter('c1', 'nome:bia'), 'L2');
  });

  it('arquivo com formato estranho é ignorado sem derrubar a leitura', async () => {
    const { servico, arquivo } = await criar();
    await mkdir(join(arquivo, '..'), { recursive: true });
    await writeFile(arquivo, JSON.stringify({ c1: 'texto no lugar do mapa', c2: { 'nome:ana': 42 } }));
    assert.equal(await servico.obter('c1', 'nome:ana'), null);
    assert.equal(await servico.obter('c2', 'nome:ana'), null);
    await servico.gravar('c1', 'nome:ana', 'L3');
    assert.equal(await servico.obter('c1', 'nome:ana'), 'L3');
  });

  it('chave ou lead vazios são recusados antes de gravar', async () => {
    const { servico } = await criar();
    await assert.rejects(servico.gravar('c1', '  ', 'L1'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'DADOS_INVALIDOS');
    await assert.rejects(servico.gravar('c1', 'nome:ana', ''), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'DADOS_INVALIDOS');
  });
});
