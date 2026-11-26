import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Caminhos } from '../../src/desktop/caminhos';
import { criarServicoContas } from '../../src/desktop/contas-servico';

const ID_INSTA = 'c0123456789ab';

/** Monta appData com a pasta do app novo (arthena-zap) e a do app antigo do Instagram (arthena-insta). */
async function comAppData(teste: (caminhos: Caminhos, appData: string) => Promise<void>): Promise<void> {
  const appData = await mkdtemp(join(tmpdir(), 'arthena-contas-migracao-'));
  try {
    const usuario = join(appData, 'arthena-zap');
    await teste({ usuario, dados: join(usuario, 'dados'), audios: join(appData, 'audios') }, appData);
  } finally {
    await rm(appData, { recursive: true, force: true });
  }
}

async function criarAppAntigo(appData: string): Promise<void> {
  await mkdir(join(appData, 'arthena-insta', 'dados'), { recursive: true });
  await writeFile(
    join(appData, 'arthena-insta', 'dados', 'contas.json'),
    JSON.stringify([{ id: ID_INSTA, nome: '', usuario: 'loja', criadaEm: '2026-01-01T00:00:00.000Z' }])
  );
  const particao = join(appData, 'arthena-insta', 'Partitions', `conta-${ID_INSTA}`);
  await mkdir(particao, { recursive: true });
  await writeFile(join(particao, 'Cookies'), 'sessao');
}

describe('migração das contas do app antigo do Instagram', () => {
  it('traz a conta antiga e a sessão dela na primeira listagem', async () => {
    await comAppData(async (caminhos, appData) => {
      await criarAppAntigo(appData);
      const contas = await criarServicoContas(caminhos).listar();
      const insta = contas.find((conta) => conta.id === ID_INSTA);
      assert.ok(insta);
      assert.equal(insta.plataforma, 'instagram');
      assert.equal(insta.nome, '@loja');
      assert.ok(existsSync(join(caminhos.usuario, 'Partitions', `conta-${ID_INSTA}`, 'Cookies')));
    });
  });

  it('conta migrada e removida não volta ao listar de novo, nem depois de reabrir o app', async () => {
    await comAppData(async (caminhos, appData) => {
      await criarAppAntigo(appData);
      const servico = criarServicoContas(caminhos);
      await servico.listar();
      await servico.remover(ID_INSTA);
      assert.ok(!(await servico.listar()).some((conta) => conta.id === ID_INSTA));
      // Serviço novo, como quando o app é reaberto.
      const reaberto = criarServicoContas(caminhos);
      assert.ok(!(await reaberto.listar()).some((conta) => conta.id === ID_INSTA));
    });
  });

  it('quem já tinha a conta migrada por versão anterior não recebe de volta as removidas', async () => {
    await comAppData(async (caminhos, appData) => {
      await criarAppAntigo(appData);
      const outroId = 'c0000000000ff';
      await writeFile(
        join(appData, 'arthena-insta', 'dados', 'contas.json'),
        JSON.stringify([
          { id: ID_INSTA, nome: 'Loja', criadaEm: '2026-01-01T00:00:00.000Z' },
          { id: outroId, nome: 'Removida', criadaEm: '2026-01-01T00:00:00.000Z' }
        ])
      );
      await mkdir(caminhos.dados, { recursive: true });
      await writeFile(
        join(caminhos.dados, 'contas.json'),
        JSON.stringify([{ id: ID_INSTA, nome: 'Loja', cor: 'rosa', plataforma: 'instagram', criadaEm: '2026-01-01T00:00:00.000Z' }])
      );
      const contas = await criarServicoContas(caminhos).listar();
      assert.deepEqual(contas.map((conta) => conta.id), [ID_INSTA]);
    });
  });

  it('foto que a versão antiga guardou como endereço de CDN não entra na migração: a conta fica sem foto até a próxima leitura', async () => {
    await comAppData(async (caminhos, appData) => {
      await criarAppAntigo(appData);
      await writeFile(
        join(appData, 'arthena-insta', 'dados', 'contas.json'),
        JSON.stringify([
          { id: ID_INSTA, nome: '', usuario: 'loja', fotoPerfil: 'https://scontent.cdninstagram.com/v/foto.jpg?oe=1', criadaEm: '2026-01-01T00:00:00.000Z' },
        ])
      );
      const insta = (await criarServicoContas(caminhos).listar()).find((conta) => conta.id === ID_INSTA);
      assert.ok(insta);
      assert.equal(insta.fotoPerfil ?? null, null);
    });
  });

  it('ao listar, foto que não é data URL de imagem sai como sem foto; a foto em data URL continua', async () => {
    await comAppData(async (caminhos) => {
      await mkdir(caminhos.dados, { recursive: true });
      await writeFile(
        join(caminhos.dados, 'contas.json'),
        JSON.stringify([
          { id: ID_INSTA, nome: 'Loja', cor: 'rosa', plataforma: 'instagram', fotoPerfil: 'https://scontent.cdninstagram.com/v/foto.jpg', criadaEm: '2026-01-01T00:00:00.000Z' },
          { id: 'c0123456789ad', nome: 'Vendas', cor: 'azul', plataforma: 'whatsapp', fotoPerfil: 'data:image/jpeg;base64,AAAA+/==', criadaEm: '2026-01-02T00:00:00.000Z' },
        ])
      );
      const contas = await criarServicoContas(caminhos).listar();
      assert.equal(contas.find((conta) => conta.id === ID_INSTA)?.fotoPerfil ?? null, null);
      assert.equal(contas.find((conta) => conta.id === 'c0123456789ad')?.fotoPerfil, 'data:image/jpeg;base64,AAAA+/==');
    });
  });

  it('sem app antigo, cria só a conta padrão do WhatsApp', async () => {
    await comAppData(async (caminhos) => {
      const contas = await criarServicoContas(caminhos).listar();
      assert.equal(contas.length, 1);
      assert.equal(contas[0]?.plataforma, 'whatsapp');
    });
  });
});
