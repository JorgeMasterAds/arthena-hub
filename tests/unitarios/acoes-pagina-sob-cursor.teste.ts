import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type DependenciasAcoesPagina,
  criarRegistroSobCursor,
  criarServicoAcoesPagina,
} from '../../src/desktop/acoes-pagina';

/** Relógio que o teste avança à mão, para checar a validade do registro. */
function relogioFalso(inicio: number): { agora: () => number; avancar(ms: number): void } {
  let instante = inicio;
  return {
    agora: () => instante,
    avancar(ms: number) {
      instante += ms;
    },
  };
}

/** Só o necessário para abrirConversaDaLinha: o resto das dependências não é usado nesse método. */
function depsParaAbrirLinha(sobrescrever: Partial<DependenciasAcoesPagina>): DependenciasAcoesPagina {
  return {
    crm: { leadDaConversa: async () => ({ situacao: 'erro', mensagem: '', telefone: null, lead: null }) },
    notas: { obter: async () => null, salvar: async () => null },
    respostas: { listar: async () => [], salvar: async () => { throw new Error('não usado'); } },
    nomeDaConta: () => 'Conta Um',
    contatoAberto: () => null,
    abrirLink: () => {},
    mostrarNoPainel: () => {},
    abrirLinhaNaPagina: () => true,
    esperar: async () => {},
    ...sobrescrever,
  };
}

describe('registro da linha sob o cursor', () => {
  it('devolve a linha quando o clique cai na mesma posição, com telefone só com dígitos', () => {
    const relogio = relogioFalso(1000);
    const registro = criarRegistroSobCursor(relogio.agora);
    assert.equal(
      registro.guardarLinha(7, { nome: 'Maria Souza', telefone: '+55 (11) 99999-8888', x: 120, y: 340 }),
      true,
    );
    assert.deepEqual(registro.linhaEm(7, 122, 338), {
      nome: 'Maria Souza',
      telefone: '5511999998888',
      x: 120,
      y: 340,
    });
  });

  it('não devolve a linha fora da tolerância de posição nem para outra janela', () => {
    const relogio = relogioFalso(1000);
    const registro = criarRegistroSobCursor(relogio.agora);
    registro.guardarLinha(7, { nome: 'Maria', telefone: null, x: 120, y: 340 });
    assert.equal(registro.linhaEm(7, 200, 340), null);
    assert.equal(registro.linhaEm(8, 120, 340), null);
  });

  it('deixa de valer depois de 2 segundos', () => {
    const relogio = relogioFalso(1000);
    const registro = criarRegistroSobCursor(relogio.agora);
    registro.guardarLinha(7, { nome: 'Maria', telefone: null, x: 120, y: 340 });
    relogio.avancar(2500);
    assert.equal(registro.linhaEm(7, 120, 340), null);
  });

  it('recusa dado com nome vazio, coordenada inválida ou formato errado', () => {
    const registro = criarRegistroSobCursor();
    assert.equal(registro.guardarLinha(7, { nome: '', telefone: null, x: 1, y: 1 }), false);
    assert.equal(registro.guardarLinha(7, { nome: 'A', telefone: null, x: Number.NaN, y: 1 }), false);
    assert.equal(registro.guardarLinha(7, { nome: 'A', telefone: null, x: -1, y: 1 }), false);
    assert.equal(registro.guardarLinha(7, { nome: 'A', telefone: null, x: 1, y: 20_000 }), false);
    assert.equal(registro.guardarLinha(7, 'texto solto'), false);
    assert.equal(registro.guardarLinha(7, null), false);
  });

  it('zera o telefone que não tem de 8 a 13 dígitos sem recusar a linha', () => {
    const registro = criarRegistroSobCursor();
    registro.guardarLinha(7, { nome: 'Maria', telefone: '123', x: 10, y: 10 });
    assert.equal(registro.linhaEm(7, 10, 10)?.telefone, null);
  });

  it('a linha mais recente substitui a anterior da mesma janela', () => {
    const registro = criarRegistroSobCursor();
    registro.guardarLinha(7, { nome: 'Ana', telefone: null, x: 10, y: 10 });
    registro.guardarLinha(7, { nome: 'Bruno', telefone: null, x: 10, y: 10 });
    assert.equal(registro.linhaEm(7, 10, 10)?.nome, 'Bruno');
  });
});

describe('registro da mensagem sob o cursor', () => {
  it('corta o texto em 2000 caracteres e aceita áudio sem texto', () => {
    const relogio = relogioFalso(1000);
    const registro = criarRegistroSobCursor(relogio.agora);
    assert.equal(
      registro.guardarMensagem(7, { texto: 'a'.repeat(2500), ehAudio: false, idMensagem: 'false_5511_ABC', x: 50, y: 60 }),
      true,
    );
    const mensagem = registro.mensagemEm(7, 50, 60);
    assert.equal(mensagem?.texto.length, 2000);
    assert.equal(mensagem?.idMensagem, 'false_5511_ABC');

    registro.guardarMensagem(7, { texto: '', ehAudio: true, idMensagem: null, x: 50, y: 60 });
    assert.deepEqual(registro.mensagemEm(7, 50, 60), {
      texto: '',
      textoDaBolha: null,
      ehAudio: true,
      idMensagem: null,
      x: 50,
      y: 60,
    });
  });

  it('guarda o texto inteiro da bolha, sem o corte de 2000 caracteres, e trata valor fora do formato como ausente', () => {
    const registro = criarRegistroSobCursor();
    registro.guardarMensagem(7, { texto: 'Oi', textoDaBolha: 'b'.repeat(12_000), ehAudio: false, x: 5, y: 5 });
    assert.equal(registro.mensagemEm(7, 5, 5)?.textoDaBolha?.length, 10_000);
    registro.guardarMensagem(8, { texto: 'Oi', textoDaBolha: 42, ehAudio: false, x: 5, y: 5 });
    assert.equal(registro.mensagemEm(8, 5, 5)?.textoDaBolha, null);
    registro.guardarMensagem(9, { texto: 'Oi', textoDaBolha: '   ', ehAudio: false, x: 5, y: 5 });
    assert.equal(registro.mensagemEm(9, 5, 5)?.textoDaBolha, null);
  });

  it('descarta identificador de mensagem longo demais e trata ehAudio ausente como falso', () => {
    const registro = criarRegistroSobCursor();
    registro.guardarMensagem(7, { texto: 'Oi', idMensagem: 'x'.repeat(300), x: 5, y: 5 });
    const mensagem = registro.mensagemEm(7, 5, 5);
    assert.equal(mensagem?.idMensagem, null);
    assert.equal(mensagem?.ehAudio, false);
  });

  it('recusa mensagem sem texto em formato de texto', () => {
    const registro = criarRegistroSobCursor();
    assert.equal(registro.guardarMensagem(7, { ehAudio: false, x: 5, y: 5 }), false);
    assert.equal(registro.guardarMensagem(7, { texto: 42, ehAudio: false, x: 5, y: 5 }), false);
  });

  it('não devolve a mensagem depois da validade', () => {
    const relogio = relogioFalso(1000);
    const registro = criarRegistroSobCursor(relogio.agora);
    registro.guardarMensagem(7, { texto: 'Oi', ehAudio: false, x: 5, y: 5 });
    relogio.avancar(2001);
    assert.equal(registro.mensagemEm(7, 5, 5), null);
  });
});

describe('abrirConversaDaLinha', () => {
  const linha = { nome: 'JOÃO SILVA', telefone: null, x: 1, y: 1 };

  it('devolve falso sem esperar quando a conta não tem página aberta', async () => {
    const esperas: number[] = [];
    const servico = criarServicoAcoesPagina(
      depsParaAbrirLinha({
        abrirLinhaNaPagina: () => false,
        esperar: async (ms) => {
          esperas.push(ms);
        },
      }),
    );
    assert.equal(await servico.abrirConversaDaLinha('conta-1', linha), false);
    assert.deepEqual(esperas, []);
  });

  it('pede a abertura da linha e espera a página mudar de conversa, sem diferença de acento nem maiúsculas', async () => {
    let leituras = 0;
    const pedidos: Array<{ nome: string; telefone: string | null }> = [];
    const servico = criarServicoAcoesPagina(
      depsParaAbrirLinha({
        abrirLinhaNaPagina: (_conta, l) => {
          pedidos.push(l);
          return true;
        },
        contatoAberto: () => {
          leituras++;
          return leituras >= 3 ? 'João Silva' : 'Maria Souza';
        },
      }),
    );
    assert.equal(await servico.abrirConversaDaLinha('conta-1', linha), true);
    assert.deepEqual(pedidos, [{ nome: 'JOÃO SILVA', telefone: null }]);
    assert.equal(leituras, 3);
  });

  it('devolve falso quando a conversa não abre dentro do prazo', async () => {
    let esperas = 0;
    const servico = criarServicoAcoesPagina(
      depsParaAbrirLinha({
        contatoAberto: () => 'Maria Souza',
        esperar: async () => {
          esperas++;
        },
      }),
    );
    assert.equal(await servico.abrirConversaDaLinha('conta-1', linha), false);
    assert.equal(esperas, 30);
  });
});
