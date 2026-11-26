import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dataDoArquivoBrasilia, formatarDataHoraBrasilia } from '../../src/core/formatacao';
import type { MensagemConversa } from '../../src/core/tipos';
import { limitarMensagens } from '../../src/core/whatsapp';
import {
  LIMITE_MENSAGENS_EXPORTACAO,
  conteudoDaConversa,
  lerConversaParaExportar,
  linhaDaMensagem,
  nomeDoArquivoDaConversa,
} from '../../src/desktop/menu-exportar-conversa';

/** 10/11/2026 17:32 em UTC, que é 14:32 em Brasília (UTC-3, sem horário de verão desde 2019). */
const EXPORTADA_EM = new Date('2026-11-10T17:32:00Z');

function mensagem(parcial: Partial<MensagemConversa> = {}): MensagemConversa {
  return { autor: 'Ana Silva', daMinha: false, texto: 'Oi', hora: '09:15', data: '10/11/2026', ...parcial };
}

describe('datas no horário de Brasília', () => {
  it('formata DD/MM/AAAA HH:mm em Brasília, seja qual for o fuso do computador', () => {
    assert.equal(formatarDataHoraBrasilia(EXPORTADA_EM), '10/11/2026 14:32');
  });

  it('muda o dia certo depois da meia-noite em Brasília', () => {
    const madrugadaUtc = new Date('2026-11-11T02:30:00Z');
    assert.equal(formatarDataHoraBrasilia(madrugadaUtc), '10/11/2026 23:30');
    assert.equal(dataDoArquivoBrasilia(madrugadaUtc), '2026-11-10');
  });

  it('data inválida vira vazio, sem lançar erro', () => {
    assert.equal(formatarDataHoraBrasilia(new Date('isso não é data')), '');
    assert.equal(dataDoArquivoBrasilia(new Date('isso não é data')), '');
  });
});

describe('linhaDaMensagem', () => {
  it('monta "DD/MM/AAAA HH:mm - Autor: texto"', () => {
    assert.equal(linhaDaMensagem(mensagem()), '10/11/2026 09:15 - Ana Silva: Oi');
  });

  it('mensagem enviada por mim sai com o autor Eu', () => {
    const minha = mensagem({ autor: 'Eu', daMinha: true, texto: 'Tudo bem?', hora: '09:16' });
    assert.equal(linhaDaMensagem(minha), '10/11/2026 09:16 - Eu: Tudo bem?');
  });

  it('sem data, usa só a hora', () => {
    assert.equal(linhaDaMensagem(mensagem({ data: '' })), '09:15 - Ana Silva: Oi');
  });

  it('sem data nem hora, sai só autor e texto', () => {
    assert.equal(linhaDaMensagem(mensagem({ data: '', hora: '' })), 'Ana Silva: Oi');
  });

  it('sem autor, sai data, hora e texto', () => {
    assert.equal(linhaDaMensagem(mensagem({ autor: '' })), '10/11/2026 09:15 - Oi');
  });

  it('sem data, hora nem autor, sai só o texto aparado', () => {
    assert.equal(linhaDaMensagem(mensagem({ autor: '', data: '', hora: '', texto: '  Oi  ' })), 'Oi');
  });
});

describe('conteudoDaConversa', () => {
  it('começa com BOM e tem o cabeçalho com contato e hora de Brasília, seguido de uma linha em branco', () => {
    const conteudo = conteudoDaConversa({ contato: 'Ana Silva', mensagens: [mensagem()], exportadaEm: EXPORTADA_EM });
    assert.equal(conteudo.charCodeAt(0), 0xfeff);
    const linhas = conteudo.slice(1).split('\r\n');
    assert.equal(linhas[0], 'Conversa com Ana Silva — exportada em 10/11/2026 14:32 (horário de Brasília)');
    assert.equal(linhas[1], '');
    assert.equal(linhas[2], '10/11/2026 09:15 - Ana Silva: Oi');
  });

  it('usa só CRLF, inclusive em mensagem com quebra de linha', () => {
    const conteudo = conteudoDaConversa({
      contato: 'Ana Silva',
      mensagens: [mensagem({ texto: 'linha 1\nlinha 2' })],
      exportadaEm: EXPORTADA_EM,
    });
    assert.equal(/(?<!\r)\n/.test(conteudo), false);
    assert.ok(conteudo.includes('10/11/2026 09:15 - Ana Silva: linha 1\r\nlinha 2\r\n'));
    assert.ok(conteudo.endsWith('\r\n'));
  });

  it('grava em UTF-8 com acentos e emoji', () => {
    const conteudo = conteudoDaConversa({
      contato: 'João Ção',
      mensagens: [mensagem({ autor: 'João Ção', texto: 'Ótimo, não? 😀' })],
      exportadaEm: EXPORTADA_EM,
    });
    const bytes = Buffer.from(conteudo, 'utf8');
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.ok(bytes.toString('utf8').includes('Ótimo, não? 😀'));
  });

  it('sem mensagens, sai só o cabeçalho', () => {
    const conteudo = conteudoDaConversa({ contato: 'Ana Silva', mensagens: [], exportadaEm: EXPORTADA_EM });
    assert.equal(conteudo, '﻿Conversa com Ana Silva — exportada em 10/11/2026 14:32 (horário de Brasília)\r\n\r\n');
  });
});

describe('nomeDoArquivoDaConversa', () => {
  it('monta "Conversa - <contato> - AAAA-MM-DD.txt" com a data de Brasília', () => {
    assert.equal(nomeDoArquivoDaConversa('Ana Silva', EXPORTADA_EM), 'Conversa - Ana Silva - 2026-11-10.txt');
  });

  it('tira do contato os caracteres que o Windows não aceita em nome de arquivo', () => {
    assert.equal(nomeDoArquivoDaConversa('Ana/Silva: "Oi"?', EXPORTADA_EM), 'Conversa - Ana Silva Oi - 2026-11-10.txt');
  });

  it('corta o contato em 60 caracteres', () => {
    assert.equal(nomeDoArquivoDaConversa('a'.repeat(100), EXPORTADA_EM), `Conversa - ${'a'.repeat(60)} - 2026-11-10.txt`);
  });

  it('contato que sobra vazio depois de limpo vira "Contato"', () => {
    assert.equal(nomeDoArquivoDaConversa(':::', EXPORTADA_EM), 'Conversa - Contato - 2026-11-10.txt');
  });
});

describe('lerConversaParaExportar', () => {
  it('sem conversa aberta devolve contato null e nem pede as mensagens', async () => {
    const pedidos: string[] = [];
    const ponte = {
      async pedirContato(conta: string) {
        pedidos.push(`contato ${conta}`);
        return null;
      },
      async pedirMensagens(conta: string, limite: number) {
        pedidos.push(`mensagens ${conta} ${limite}`);
        return [mensagem()];
      },
    };
    assert.deepEqual(await lerConversaParaExportar(ponte, 'conta-1'), { contato: null, mensagens: [] });
    assert.deepEqual(pedidos, ['contato conta-1']);
  });

  it('com conversa aberta pede até 500 mensagens e devolve contato e mensagens', async () => {
    const pedidos: string[] = [];
    const lida = mensagem();
    const ponte = {
      async pedirContato(conta: string) {
        pedidos.push(`contato ${conta}`);
        return 'Ana Silva';
      },
      async pedirMensagens(conta: string, limite: number) {
        pedidos.push(`mensagens ${conta} ${limite}`);
        return [lida];
      },
    };
    assert.deepEqual(await lerConversaParaExportar(ponte, 'conta-1'), { contato: 'Ana Silva', mensagens: [lida] });
    assert.deepEqual(pedidos, ['contato conta-1', 'mensagens conta-1 500']);
  });
});

describe('limite de leitura da exportação', () => {
  it('são 500 mensagens, e o corte fica com as mais recentes', () => {
    assert.equal(LIMITE_MENSAGENS_EXPORTACAO, 500);
    const lista = Array.from({ length: 600 }, (_, i) => mensagem({ texto: `m${i}` }));
    const cortada = limitarMensagens(lista, LIMITE_MENSAGENS_EXPORTACAO);
    assert.equal(cortada.length, 500);
    assert.equal(cortada[0]?.texto, 'm100');
    assert.equal(cortada.at(-1)?.texto, 'm599');
  });
});
