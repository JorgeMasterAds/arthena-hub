import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gerarIdConta, nomeParaNovaConta, particaoDaConta, plataformaDaConta, plataformaValida } from '../../src/core/contas';
import { ENDERECO_TELEGRAM, NOME_PADRAO_TELEGRAM, ehEnderecoDoTelegram } from '../../src/core/telegram';
import type { Conta } from '../../src/core/tipos';

function contaComNome(nome: string): Conta {
  return { id: gerarIdConta(), nome, cor: 'azul', criadaEm: '2026-11-12T00:00:00.000Z' };
}

describe('plataformaValida', () => {
  it('aceita whatsapp, instagram e telegram', () => {
    assert.equal(plataformaValida('whatsapp'), true);
    assert.equal(plataformaValida('instagram'), true);
    assert.equal(plataformaValida('telegram'), true);
  });

  it('recusa maiúsculas, texto desconhecido, undefined e null', () => {
    assert.equal(plataformaValida('Telegram'), false);
    assert.equal(plataformaValida('insta'), false);
    assert.equal(plataformaValida(undefined), false);
    assert.equal(plataformaValida(null), false);
  });
});

describe('plataformaDaConta', () => {
  it('conta sem plataforma (undefined) é do WhatsApp', () => {
    assert.equal(plataformaDaConta({}), 'whatsapp');
    assert.equal(plataformaDaConta({ plataforma: undefined }), 'whatsapp');
  });

  it('devolve telegram e instagram quando são válidas', () => {
    assert.equal(plataformaDaConta({ plataforma: 'telegram' }), 'telegram');
    assert.equal(plataformaDaConta({ plataforma: 'instagram' }), 'instagram');
  });

  it('valor inválido vira whatsapp', () => {
    assert.equal(plataformaDaConta({ plataforma: 'outra' as never }), 'whatsapp');
    assert.equal(plataformaDaConta({ plataforma: null }), 'whatsapp');
  });
});

describe('nomeParaNovaConta com nome base', () => {
  it('lista vazia com base Telegram devolve Telegram', () => {
    assert.equal(nomeParaNovaConta([], 'Telegram'), 'Telegram');
  });

  it('com uma conta chamada Telegram devolve Telegram 2', () => {
    assert.equal(nomeParaNovaConta([contaComNome('Telegram')], 'Telegram'), 'Telegram 2');
  });

  it('com Telegram e Telegram 2 em uso devolve Telegram 3', () => {
    const contas = [contaComNome('Telegram'), contaComNome('Telegram 2')];
    assert.equal(nomeParaNovaConta(contas, 'Telegram'), 'Telegram 3');
  });

  it('compara sem diferenciar maiúsculas: telegram minúsculo conta como em uso', () => {
    assert.equal(nomeParaNovaConta([contaComNome('telegram')], 'Telegram'), 'Telegram 2');
  });

  it('sem o segundo argumento continua devolvendo WhatsApp', () => {
    assert.equal(nomeParaNovaConta([]), 'WhatsApp');
  });
});

describe('partição da conta', () => {
  it('particaoDaConta de id gerado é persist:conta- seguido do id', () => {
    const id = gerarIdConta();
    assert.equal(particaoDaConta(id), `persist:conta-${id}`);
  });
});

describe('endereço do Telegram', () => {
  it('constantes têm os valores combinados', () => {
    assert.equal(ENDERECO_TELEGRAM, 'https://web.telegram.org/k/');
    assert.equal(NOME_PADRAO_TELEGRAM, 'Telegram');
  });

  it('aceita https em web.telegram.org, com ou sem caminho e fragmento', () => {
    assert.equal(ehEnderecoDoTelegram('https://web.telegram.org/k/'), true);
    assert.equal(ehEnderecoDoTelegram('https://web.telegram.org/k/#-123'), true);
  });

  it('recusa http, hosts parecidos, outros domínios e textos inválidos', () => {
    assert.equal(ehEnderecoDoTelegram('http://web.telegram.org/k/'), false);
    assert.equal(ehEnderecoDoTelegram('https://web.telegram.org.evil.com/'), false);
    assert.equal(ehEnderecoDoTelegram('https://xweb.telegram.org/'), false);
    assert.equal(ehEnderecoDoTelegram('https://telegram.org/'), false);
    assert.equal(ehEnderecoDoTelegram('https://t.me/algo'), false);
    assert.equal(ehEnderecoDoTelegram('isto não é um endereço'), false);
  });
});
