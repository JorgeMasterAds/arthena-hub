import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  chavesDoContato,
  chaveDoContato,
  lidValido,
  telefonesIguais,
  textoDeBuscaPeloFinalDoTelefone,
  textosDeBuscaDoTelefone,
} from '../../src/core/crm';
import {
  ehGrupoDoIdentificador,
  lerIdentificadoresComEspera,
  lidDoIdentificador,
  numeroDeTituloFormatado,
  numeroDoIdentificador,
  type IdentificadoresDaConversa,
} from '../../src/whatsapp/leitura';

describe('número do contato a partir do identificador da mensagem', () => {
  it('contato individual: lê o número nas duas direções da mensagem', () => {
    assert.equal(numeroDoIdentificador('false_5511999999999@c.us_3EB0ABCDEF'), '5511999999999');
    assert.equal(numeroDoIdentificador('true_5511999999999@c.us_3EB0ABCDEF'), '5511999999999');
  });

  it('grupo, lista de transmissão e identificador @lid não dão número', () => {
    assert.equal(numeroDoIdentificador('false_120363000000000000@g.us_3EB0ABCDEF'), null);
    assert.equal(numeroDoIdentificador('false_123456789012345@lid_3EB0ABCDEF'), null);
    assert.equal(numeroDoIdentificador('false_status@broadcast_3EB0ABCDEF'), null);
  });

  it('identificador ausente ou fora do formato não dá número', () => {
    assert.equal(numeroDoIdentificador(null), null);
    assert.equal(numeroDoIdentificador('lixo'), null);
    assert.equal(numeroDoIdentificador('false_123@c.us_X'), null);
  });
});

describe('número formatado no cabeçalho', () => {
  it('telefone de contato não salvo vira só dígitos', () => {
    assert.equal(numeroDeTituloFormatado('+55 11 99999-9999'), '5511999999999');
    assert.equal(numeroDeTituloFormatado('  (11) 99999-9999 '), '11999999999');
  });

  it('nome com letra nunca é tratado como telefone', () => {
    assert.equal(numeroDeTituloFormatado('Maria Silva'), null);
    assert.equal(numeroDeTituloFormatado('Maria 99999-9999'), null);
  });

  it('número curto demais ou nulo não conta', () => {
    assert.equal(numeroDeTituloFormatado('12'), null);
    assert.equal(numeroDeTituloFormatado(null), null);
  });
});

describe('chave do contato', () => {
  it('telefone vira tel: só com dígitos', () => {
    assert.equal(chaveDoContato({ telefone: '+55 (11) 99999-0000', lid: null, nome: 'Zé' }), 'tel:5511999990000');
  });

  it('sem telefone, o id @lid vale como chave', () => {
    assert.equal(chaveDoContato({ telefone: null, lid: '1234@lid', nome: 'Zé' }), 'lid:1234@lid');
  });

  it('sem número nem id, o nome vira chave sem acento e em minúsculas', () => {
    assert.equal(chaveDoContato({ telefone: null, lid: null, nome: 'José Âncora' }), 'nome:jose ancora');
  });

  it('espaços repetidos e nas pontas do nome não mudam a chave', () => {
    assert.equal(chaveDoContato({ telefone: null, lid: null, nome: '  Maria   Clara ' }), 'nome:maria clara');
  });

  it('telefone curto demais não vira chave: vale o id ou o nome', () => {
    assert.equal(chaveDoContato({ telefone: '1234', lid: null, nome: 'Ana' }), 'nome:ana');
  });

  it('sem nada para identificar, a chave é vazia', () => {
    assert.equal(chaveDoContato({ telefone: null, lid: '  ', nome: '   ' }), '');
  });
});

describe('identificadores da página: @lid, grupo e a chave do contato', () => {
  it('lê o id @lid do identificador da mensagem e não o trata como número', () => {
    assert.equal(lidDoIdentificador('false_123456789012345@lid_3EB0ABCDEF'), '123456789012345@lid');
    assert.equal(lidDoIdentificador('false_5511999999999@c.us_3EB0ABCDEF'), null);
    assert.equal(numeroDoIdentificador('false_123456789012345@lid_3EB0ABCDEF'), null);
  });

  it('reconhece a conversa de grupo pelo @g.us', () => {
    assert.equal(ehGrupoDoIdentificador('false_120363000000000000@g.us_3EB0ABCDEF'), true);
    assert.equal(ehGrupoDoIdentificador('false_5511999999999@c.us_3EB0ABCDEF'), false);
    assert.equal(ehGrupoDoIdentificador(null), false);
  });

  it('chavesDoContato devolve tel, lid e nome na ordem, sem repetir', () => {
    assert.deepEqual(chavesDoContato({ telefone: '5511999999999', lid: '1@lid', nome: 'Zé' }), [
      'tel:5511999999999',
      'lid:1@lid',
      'nome:ze',
    ]);
    assert.deepEqual(chavesDoContato({ telefone: null, lid: null, nome: null }), []);
  });
});

describe('@lid que a página envia ao serviço', () => {
  it('aceita só o formato "<número>@lid", de 4 a 25 dígitos', () => {
    assert.equal(lidValido('1234@lid'), '1234@lid');
    assert.equal(lidValido('123456789012345@lid'), '123456789012345@lid');
    assert.equal(lidValido('123@lid'), null);
    assert.equal(lidValido('abc@lid'), null);
    assert.equal(lidValido('5511999999999@c.us'), null);
    assert.equal(lidValido(''), null);
    assert.equal(lidValido(null), null);
    assert.equal(lidValido(1234), null);
  });
});

describe('telefone salvo no CRM em qualquer formato', () => {
  it('com +55, parênteses, traço, espaço, 0 de discagem e com ou sem o 9: é o mesmo número', () => {
    const daPagina = '5519991234567';
    for (const salvo of ['+55 (19) 99123-4567', '(19) 99123-4567', '019 99123-4567', '19 9123-4567', '+55 19 9 9123 4567', '19991234567']) {
      assert.equal(telefonesIguais(salvo, daPagina), true, salvo);
    }
    assert.equal(telefonesIguais('(19) 99123-4568', daPagina), false);
  });

  it('0 de discagem sai antes de montar a busca', () => {
    assert.deepEqual(textosDeBuscaDoTelefone('011 99999-9999'), ['11999999999', '1199999999']);
  });

  it('a última busca usa os 4 dígitos finais, que ficam juntos em qualquer formato', () => {
    assert.equal(textoDeBuscaPeloFinalDoTelefone('5519991234567'), '4567');
    assert.equal(textoDeBuscaPeloFinalDoTelefone('123'), null);
    assert.equal(textoDeBuscaPeloFinalDoTelefone(null), null);
  });
});

describe('identificadores da conversa logo depois de abrir', () => {
  const VAZIO: IdentificadoresDaConversa = { telefone: null, lid: null, grupo: false };

  it('cabeçalho aberto e mensagens ainda chegando: espera e devolve o número', async () => {
    const leituras = [VAZIO, VAZIO, { telefone: '5511999999999', lid: null, grupo: false }];
    const esperas: number[] = [];
    const lidos = await lerIdentificadoresComEspera(
      { conversaAberta: () => true, identificadores: () => leituras.shift() ?? VAZIO, telefoneDoCabecalho: () => null },
      async (ms) => {
        esperas.push(ms);
      },
    );
    assert.equal(lidos.telefone, '5511999999999');
    assert.equal(esperas.length, 2);
  });

  it('número já visível, @lid ou grupo: responde na hora', async () => {
    let esperou = false;
    const esperar = async () => {
      esperou = true;
    };
    const lidos = await lerIdentificadoresComEspera(
      { conversaAberta: () => true, identificadores: () => ({ telefone: null, lid: '1234@lid', grupo: false }), telefoneDoCabecalho: () => null },
      esperar,
    );
    assert.equal(lidos.lid, '1234@lid');
    const doCabecalho = await lerIdentificadoresComEspera(
      { conversaAberta: () => true, identificadores: () => VAZIO, telefoneDoCabecalho: () => '5511988887777' },
      esperar,
    );
    assert.equal(doCabecalho.telefone, '5511988887777');
    assert.equal(esperou, false);
  });

  it('sem conversa aberta não espera; conversa sem mensagens desiste depois das tentativas', async () => {
    let esperas = 0;
    const esperar = async () => {
      esperas += 1;
    };
    await lerIdentificadoresComEspera({ conversaAberta: () => false, identificadores: () => VAZIO, telefoneDoCabecalho: () => null }, esperar);
    assert.equal(esperas, 0);
    const lidos = await lerIdentificadoresComEspera(
      { conversaAberta: () => true, identificadores: () => VAZIO, telefoneDoCabecalho: () => null },
      esperar,
      3,
    );
    assert.deepEqual(lidos, VAZIO);
    assert.equal(esperas, 3);
  });
});
