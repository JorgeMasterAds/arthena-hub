import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lerContagemDoTituloTelegram } from '../../src/core/telegram';
import { criarServicoNaoLidas } from '../../src/desktop/nao-lidas';

describe('lerContagemDoTituloTelegram', () => {
  it('lê o número no começo do título, em português e em inglês', () => {
    assert.equal(lerContagemDoTituloTelegram('3 notificações'), 3);
    assert.equal(lerContagemDoTituloTelegram('1 notification'), 1);
  });

  it('zero notificação dá zero, e título sem contagem também', () => {
    assert.equal(lerContagemDoTituloTelegram('0 notificações'), 0);
    assert.equal(lerContagemDoTituloTelegram('Telegram Web'), 0);
    assert.equal(lerContagemDoTituloTelegram(''), 0);
  });

  it('não lê o formato do WhatsApp, espaço antes do número nem número colado na palavra', () => {
    assert.equal(lerContagemDoTituloTelegram('(3) Telegram'), 0);
    assert.equal(lerContagemDoTituloTelegram(' 3 notificações'), 0);
    assert.equal(lerContagemDoTituloTelegram('3notificações'), 0);
  });

  it('corta números acima de 100000', () => {
    assert.equal(lerContagemDoTituloTelegram('250000 notificações'), 100000);
  });

  it('devolve 0 para valor que não é texto', () => {
    assert.equal(lerContagemDoTituloTelegram(undefined as unknown as string), 0);
  });
});

describe('registrarTitulo com o leitor do Telegram', () => {
  const dependencias = {
    publicar: () => undefined,
    contaAtivaId: () => null,
    notificacoesDesligadas: () => [],
    notificar: () => undefined,
    agendar: () => () => undefined,
  };

  it('a conta do Telegram conta pelo título, e a do WhatsApp segue com "(N)"', () => {
    const servico = criarServicoNaoLidas(dependencias);
    servico.acompanharConta('conta-telegram');
    servico.acompanharConta('conta-whatsapp');
    servico.registrarTitulo('conta-telegram', '3 notificações', lerContagemDoTituloTelegram);
    servico.registrarTitulo('conta-whatsapp', '(5) WhatsApp');
    assert.deepEqual(servico.obter(), { porConta: { 'conta-telegram': 3, 'conta-whatsapp': 5 }, total: 8 });
  });

  it('sem o leitor do Telegram, o título "3 notificações" não conta', () => {
    const servico = criarServicoNaoLidas(dependencias);
    servico.acompanharConta('conta-telegram');
    servico.registrarTitulo('conta-telegram', '3 notificações');
    assert.deepEqual(servico.obter(), { porConta: { 'conta-telegram': 0 }, total: 0 });
  });
});
