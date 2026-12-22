import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PRAZO_LEITURA_NOME_MS,
  aplicarVariaveis,
  lerNomeComPrazo,
  primeiroNomeDoContato,
  saudacaoDoHorario,
  type ContextoVariaveis,
} from '../../src/core/respostas';
import { RESPOSTAS_PADRAO } from '../../src/core/respostas-padrao';

/** Momento em Brasília (UTC-3 o ano todo desde 2019). Só a hora importa para as variáveis. */
function emBrasilia(hora: number, minuto = 0): Date {
  return new Date(Date.UTC(2026, 9, 22, hora + 3, minuto));
}

const agora = emBrasilia(10);

function contexto(parcial: Partial<ContextoVariaveis> = {}): ContextoVariaveis {
  return { nomeContato: 'ana', meuNome: null, agora, ...parcial };
}

describe('saudacaoDoHorario', () => {
  it('é bom dia de 05:00 a 11:59 no horário de Brasília', () => {
    assert.equal(saudacaoDoHorario(emBrasilia(5, 0)), 'Bom dia');
    assert.equal(saudacaoDoHorario(emBrasilia(11, 59)), 'Bom dia');
  });

  it('é boa tarde de 12:00 a 17:59', () => {
    assert.equal(saudacaoDoHorario(emBrasilia(12, 0)), 'Boa tarde');
    assert.equal(saudacaoDoHorario(emBrasilia(17, 59)), 'Boa tarde');
  });

  it('é boa noite de 18:00 a 04:59', () => {
    assert.equal(saudacaoDoHorario(emBrasilia(18, 0)), 'Boa noite');
    assert.equal(saudacaoDoHorario(emBrasilia(21, 30)), 'Boa noite');
    assert.equal(saudacaoDoHorario(emBrasilia(4, 59)), 'Boa noite');
  });

  it('dá a saudação de Brasília mesmo com o computador em UTC', () => {
    const fusoAnterior = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      assert.equal(saudacaoDoHorario(emBrasilia(10)), 'Bom dia');
      assert.equal(saudacaoDoHorario(emBrasilia(15)), 'Boa tarde');
      assert.equal(saudacaoDoHorario(emBrasilia(22)), 'Boa noite');
    } finally {
      if (fusoAnterior === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = fusoAnterior;
      }
    }
  });
});

describe('primeiroNomeDoContato', () => {
  it('é a primeira palavra com inicial maiúscula', () => {
    assert.equal(primeiroNomeDoContato('maria souza'), 'Maria');
    assert.equal(primeiroNomeDoContato('joão'), 'João');
  });

  it('fica vazio quando o contato é só telefone, vazio ou ausente', () => {
    assert.equal(primeiroNomeDoContato('+55 11 99999-0000'), '');
    assert.equal(primeiroNomeDoContato('   '), '');
    assert.equal(primeiroNomeDoContato(null), '');
  });
});

describe('aplicarVariaveis', () => {
  it('troca a saudação e o primeiro nome', () => {
    assert.equal(
      aplicarVariaveis('{saudacao}, {primeiro_nome}!', contexto({ nomeContato: 'maria souza' })),
      'Bom dia, Maria!',
    );
  });

  it('tira a vírgula e o espaço que sobram quando o contato é só telefone', () => {
    assert.equal(
      aplicarVariaveis('Oi {primeiro_nome}, tudo bem?', contexto({ nomeContato: '+55 11 99999-0000' })),
      'Oi, tudo bem?',
    );
  });

  it('sem o seu nome, a frase que tem {meu_nome} sai inteira', () => {
    const modelo = '{saudacao} {primeiro_nome}, tudo bem? Aqui é {meu_nome}. Recebi seu cadastro.';
    assert.equal(aplicarVariaveis(modelo, contexto({ meuNome: null })), 'Bom dia Ana, tudo bem? Recebi seu cadastro.');
  });

  it('seu nome só com espaços conta como vazio', () => {
    const modelo = '{saudacao} {primeiro_nome}, tudo bem? Aqui é {meu_nome}. Recebi seu cadastro.';
    assert.equal(aplicarVariaveis(modelo, contexto({ meuNome: '   ' })), 'Bom dia Ana, tudo bem? Recebi seu cadastro.');
  });

  it('com o seu nome, a frase sai preenchida', () => {
    const modelo = '{saudacao} {primeiro_nome}, tudo bem? Aqui é {meu_nome}. Recebi seu cadastro.';
    assert.equal(
      aplicarVariaveis(modelo, contexto({ meuNome: 'Jorge' })),
      'Bom dia Ana, tudo bem? Aqui é Jorge. Recebi seu cadastro.',
    );
  });

  it('troca {nome} pelo nome como aparece na conversa', () => {
    assert.equal(aplicarVariaveis('Oi {nome}!', contexto({ nomeContato: 'Maria Souza' })), 'Oi Maria Souza!');
  });

  it('sem conversa aberta, {nome} some e a pontuação fica certa', () => {
    assert.equal(aplicarVariaveis('Oi {nome}!', contexto({ nomeContato: null })), 'Oi!');
  });

  it('deixa como está uma variável desconhecida', () => {
    assert.equal(aplicarVariaveis('Oi {xyz}, {primeiro_nome}', contexto()), 'Oi {xyz}, Ana');
  });

  it('limpa só o espaço colado a uma variável que saiu vazia', () => {
    assert.equal(
      aplicarVariaveis('Oi {primeiro_nome} , tudo bem?', contexto({ nomeContato: '+55 11 99999-0000' })),
      'Oi, tudo bem?',
    );
  });

  it('não mexe em espaço nem em pontuação longe das variáveis', () => {
    assert.equal(aplicarVariaveis('Oi :)', contexto()), 'Oi :)');
    assert.equal(aplicarVariaveis('Oi {nome} :)', contexto({ nomeContato: null })), 'Oi :)');
    assert.equal(aplicarVariaveis('Oi {nome} :)', contexto({ nomeContato: 'Ana Souza' })), 'Oi Ana Souza :)');
  });

  it('vírgula que sobraria depois de uma frase sai, e o espaço fica', () => {
    assert.equal(
      aplicarVariaveis('Oi! {primeiro_nome}, tudo bem?', contexto({ nomeContato: '+55 11 99999-0000' })),
      'Oi! tudo bem?',
    );
  });

  it('uma frase no meio que tem {meu_nome} sai sem deixar o resto quebrado', () => {
    assert.equal(
      aplicarVariaveis('Oi! Aqui é {meu_nome}, o seu consultor. Tudo bem?', contexto({ meuNome: null })),
      'Oi! Tudo bem?',
    );
  });

  it('uma frase do fim que tem {meu_nome} também sai', () => {
    assert.equal(aplicarVariaveis('Oi {primeiro_nome}. Sou o {meu_nome}', contexto({ meuNome: null })), 'Oi Ana.');
  });

  it('quebra de linha também separa frase: sem o seu nome, só a linha com {meu_nome} sai', () => {
    assert.equal(
      aplicarVariaveis('Oi {primeiro_nome}!\nAqui é {meu_nome}\nTudo bem? Me conta.', contexto({ nomeContato: null, meuNome: null })),
      'Oi!\nTudo bem? Me conta.',
    );
  });

  it('se a troca deixar o texto vazio, vale a troca simples: a frase não some por causa do seu nome', () => {
    const modelo = 'Oi {primeiro_nome}, aqui é {meu_nome}';
    assert.equal(aplicarVariaveis(modelo, contexto({ nomeContato: 'ana', meuNome: null })), 'Oi Ana, aqui é');
    assert.equal(aplicarVariaveis(modelo, contexto({ nomeContato: null, meuNome: null })), 'Oi, aqui é');
  });

  it('a resposta padrão de primeiro contato fica pronta sem o seu nome', () => {
    const primeiroContato = RESPOSTAS_PADRAO.find((resposta) => resposta.atalho === '/oi');
    assert.ok(primeiroContato);
    assert.equal(
      aplicarVariaveis(primeiroContato.texto, contexto({ meuNome: null })),
      'Bom dia Ana, tudo bem? Recebi seu cadastro e vim falar com você. Me conta, o que você está buscando resolver hoje?',
    );
  });

  it('nenhuma resposta padrão deixa chave, espaço duplo ou vírgula solta', () => {
    const contextos = [
      contexto({ nomeContato: 'maria souza', meuNome: 'Jorge' }),
      contexto({ nomeContato: '+55 11 99999-0000', meuNome: null }),
    ];
    for (const resposta of RESPOSTAS_PADRAO) {
      for (const contextoDoTeste of contextos) {
        const texto = aplicarVariaveis(resposta.texto, contextoDoTeste);
        assert.doesNotMatch(texto, /[{}]|[ ]{2}|\s[,.!?]|,\s*[,.!?]/, `${resposta.atalho}: ${texto}`);
      }
    }
  });
});

describe('RESPOSTAS_PADRAO', () => {
  it('traz as 10 respostas iniciais, cada uma com título, atalho e texto, e atalhos sem repetição', () => {
    assert.equal(RESPOSTAS_PADRAO.length, 10);
    for (const resposta of RESPOSTAS_PADRAO) {
      assert.notEqual(resposta.titulo.trim(), '');
      assert.match(resposta.atalho, /^\//);
      assert.notEqual(resposta.texto.trim(), '');
    }
    assert.equal(new Set(RESPOSTAS_PADRAO.map((resposta) => resposta.atalho)).size, 10);
  });
});

describe('lerNomeComPrazo', () => {
  it('devolve o nome quando a leitura chega dentro do prazo', async () => {
    assert.deepEqual(await lerNomeComPrazo(async () => 'Ana', 100), { nome: 'Ana', lido: true });
  });

  it('sem conversa aberta a leitura conta como feita, com nome nulo', async () => {
    assert.deepEqual(await lerNomeComPrazo(async () => null, 100), { nome: null, lido: true });
  });

  it('leitura que falha não lança: devolve lido false', async () => {
    const leitura = await lerNomeComPrazo(async () => {
      throw new Error('página sem resposta');
    }, 100);
    assert.deepEqual(leitura, { nome: null, lido: false });
  });

  it('leitura que passa do prazo devolve lido false sem esperar a resposta', async () => {
    const inicio = Date.now();
    const leitura = await lerNomeComPrazo(
      () => new Promise<string | null>((resolver) => setTimeout(() => resolver('Ana'), 300)),
      30,
    );
    assert.deepEqual(leitura, { nome: null, lido: false });
    assert.ok(Date.now() - inicio < 250, 'não esperou a leitura inteira');
  });

  it('falha que chega depois do prazo não vira erro solto', async () => {
    const leitura = await lerNomeComPrazo(
      () => new Promise<string | null>((_, rejeitar) => setTimeout(() => rejeitar(new Error('tarde')), 40)),
      10,
    );
    assert.deepEqual(leitura, { nome: null, lido: false });
    await new Promise((resolver) => setTimeout(resolver, 80));
  });

  it('o prazo padrão é de 1,5 segundo', () => {
    assert.equal(PRAZO_LEITURA_NOME_MS, 1500);
  });
});
