import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Caminhos } from '../../src/desktop/caminhos';
import { ErroApp } from '../../src/core/erros';
import {
  LIMITE_TEXTO_MODELO,
  LIMITE_TITULO_MODELO,
  MODELOS_INICIAIS,
  juntarTextoModelo,
  validarModelo,
} from '../../src/core/modelos-nota';
import { criarServicoModelosNota } from '../../src/desktop/modelos-nota-servico';

describe('validarModelo', () => {
  it('aceita título e texto preenchidos', () => {
    assert.equal(validarModelo({ titulo: 'Retorno', texto: 'Algo a fazer' }), null);
  });

  it('aceita os limites exatos de título e de texto', () => {
    const titulo = 'a'.repeat(LIMITE_TITULO_MODELO);
    const texto = 'b'.repeat(LIMITE_TEXTO_MODELO);
    assert.equal(validarModelo({ titulo, texto }), null);
  });

  it('recusa título vazio ou só com espaços', () => {
    assert.equal(validarModelo({ titulo: '', texto: 'x' }), 'Informe um título para o modelo.');
    assert.equal(validarModelo({ titulo: '   ', texto: 'x' }), 'Informe um título para o modelo.');
  });

  it('recusa título com mais de 60 caracteres', () => {
    const titulo = 'a'.repeat(LIMITE_TITULO_MODELO + 1);
    assert.equal(validarModelo({ titulo, texto: 'x' }), 'O título pode ter no máximo 60 caracteres.');
  });

  it('recusa texto vazio, só com espaços ou quebras de linha', () => {
    assert.equal(validarModelo({ titulo: 'Título', texto: '' }), 'Escreva o texto do modelo.');
    assert.equal(validarModelo({ titulo: 'Título', texto: ' \n\t ' }), 'Escreva o texto do modelo.');
  });

  it('recusa texto com mais de 2000 caracteres', () => {
    const texto = 'b'.repeat(LIMITE_TEXTO_MODELO + 1);
    assert.equal(validarModelo({ titulo: 'Título', texto }), 'O texto pode ter no máximo 2000 caracteres.');
  });

  it('informa o título antes do texto quando os dois estão errados', () => {
    assert.equal(validarModelo({ titulo: '', texto: '' }), 'Informe um título para o modelo.');
  });
});

describe('MODELOS_INICIAIS', () => {
  it('traz os cinco modelos com os títulos exatos', () => {
    assert.deepEqual(
      MODELOS_INICIAIS.map((modelo) => modelo.titulo),
      [
        'Primeiro contato',
        'Qualificação: dor, orçamento, prazo, decisor',
        'Objeção de preço',
        'Retorno agendado',
        'Pós-venda',
      ],
    );
  });

  it('todo modelo inicial é válido e tem pelo menos um campo a preencher', () => {
    for (const modelo of MODELOS_INICIAIS) {
      assert.equal(validarModelo(modelo), null, `${modelo.titulo} deveria ser válido`);
      assert.ok(modelo.texto.includes(':'), `${modelo.titulo} sem campo a preencher`);
    }
  });
});

describe('juntarTextoModelo', () => {
  it('nota vazia recebe só o texto do modelo', () => {
    assert.equal(juntarTextoModelo('', 'Próximo passo: '), 'Próximo passo: ');
  });

  it('nota com conteúdo recebe o modelo em nova linha', () => {
    assert.equal(juntarTextoModelo('Quer visitar', 'Dor principal: '), 'Quer visitar\nDor principal: ');
  });

  it('não cria linha em branco quando a nota já termina com quebra de linha', () => {
    assert.equal(juntarTextoModelo('Quer visitar\n', 'Dor principal: '), 'Quer visitar\nDor principal: ');
  });
});

describe('criarServicoModelosNota', () => {
  let pastaRaiz = '';

  before(async () => {
    pastaRaiz = await mkdtemp(join(tmpdir(), 'arthena-modelos-'));
  });

  after(async () => {
    await rm(pastaRaiz, { recursive: true, force: true });
  });

  /** Cada teste usa a própria pasta, para não depender da ordem em que rodam. */
  function novoServico(nome: string) {
    const dados = join(pastaRaiz, nome);
    const servico = criarServicoModelosNota({ caminhos: { dados } as Caminhos });
    return { dados, servico };
  }

  it('primeira leitura semeia os cinco modelos iniciais e grava o arquivo', async () => {
    const { dados, servico } = novoServico('primeira');
    const lista = await servico.listar();
    assert.deepEqual(
      lista.map((modelo) => modelo.titulo),
      MODELOS_INICIAIS.map((modelo) => modelo.titulo),
    );
    assert.equal(new Set(lista.map((modelo) => modelo.id)).size, 5);
    const gravado = JSON.parse(await readFile(join(dados, 'modelos-nota.json'), 'utf8')) as unknown[];
    assert.equal(gravado.length, 5);
  });

  it('leituras seguintes devolvem a mesma lista, sem semear de novo', async () => {
    const { servico } = novoServico('segunda-leitura');
    const primeira = await servico.listar();
    const segunda = await servico.listar();
    assert.deepEqual(
      segunda.map((modelo) => modelo.id),
      primeira.map((modelo) => modelo.id),
    );
  });

  it('excluir todos os modelos deixa a lista vazia e não repõe os iniciais', async () => {
    const { servico } = novoServico('excluir-todos');
    for (const modelo of await servico.listar()) {
      await servico.excluir(modelo.id);
    }
    assert.deepEqual(await servico.listar(), []);
    assert.deepEqual(await servico.listar(), []);
  });

  it('salvar sem id cria um modelo novo no fim da lista', async () => {
    const { servico } = novoServico('criar');
    const criado = await servico.salvar({ titulo: '  Follow-up  ', texto: 'Dor principal: ' });
    assert.equal(criado.titulo, 'Follow-up');
    const lista = await servico.listar();
    assert.equal(lista.length, 6);
    assert.equal(lista.at(-1)?.id, criado.id);
  });

  it('salvar com id atualiza título e texto, mantém a data de criação e a posição', async () => {
    const { servico } = novoServico('atualizar');
    const [primeiro] = await servico.listar();
    assert.ok(primeiro, 'a lista inicial deveria ter modelos');
    const atualizado = await servico.salvar({
      id: primeiro.id,
      titulo: 'Primeiro contato (revisado)',
      texto: 'Texto revisado',
    });
    assert.equal(atualizado.id, primeiro.id);
    assert.equal(atualizado.titulo, 'Primeiro contato (revisado)');
    assert.equal(atualizado.texto, 'Texto revisado');
    assert.equal(atualizado.criadoEm, primeiro.criadoEm);
    assert.ok(atualizado.atualizadoEm >= primeiro.atualizadoEm);
    const lista = await servico.listar();
    assert.equal(lista.length, 5);
    assert.equal(lista[0]?.texto, 'Texto revisado');
  });

  it('recusa salvar com título vazio e não grava nada', async () => {
    const { servico } = novoServico('invalido');
    await assert.rejects(
      servico.salvar({ titulo: '  ', texto: 'x' }),
      (erro: unknown) => erro instanceof ErroApp && erro.message === 'Informe um título para o modelo.',
    );
    assert.equal((await servico.listar()).length, 5);
  });

  it('excluir um id que não existe devolve erro claro', async () => {
    const { servico } = novoServico('inexistente');
    await assert.rejects(
      servico.excluir('id-que-nao-existe'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'MODELO_NAO_ENCONTRADO',
    );
  });
});
