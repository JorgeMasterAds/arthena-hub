import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LIMITE_PASSOS_DA_VARREDURA,
  MAXIMO_FOTOS_NA_FAIXA,
  chavesDasFotos,
  concluirVarredura,
  conversasDoCache,
  criarCacheDaLista,
  decidirCliqueNaFaixa,
  decidirPassoDaVarredura,
  indiceDeEstilo,
  maiorIndiceDoCache,
  montarItensDaFaixa,
  passoDaRolagem,
  precisaVarrer,
  registrarLinhasVistas,
  rolagemParaLinha,
  rotuloDoBotaoArquivadas,
  type ConversaIndexada,
} from '../../src/whatsapp/injecao/faixa-fotos-regras';

function linha(indice: number, titulo: string, extra: Partial<ConversaIndexada> = {}): ConversaIndexada {
  return { indice, titulo, urlFoto: null, naoLidas: 0, ...extra };
}

/** Linhas de uma janela da lista: posições de `inicio` até `fim` (inclusive), com nomes sequenciais. */
function janela(inicio: number, fim: number): ConversaIndexada[] {
  const achadas: ConversaIndexada[] = [];
  for (let indice = inicio; indice <= fim; indice++) achadas.push(linha(indice, `Contato ${indice}`));
  return achadas;
}

describe('indiceDeEstilo: a posição da linha vem do translateY, dividido pela altura da linha', () => {
  it('lê o índice a partir do translateY em pixels', () => {
    assert.equal(indiceDeEstilo('z-index: 3; transition: none; height: 76px; transform: translateY(228px);'), 3);
    assert.equal(indiceDeEstilo('transform: translateY(0px);'), 0);
  });

  it('arredonda para a linha mais próxima', () => {
    assert.equal(indiceDeEstilo('transform: translateY(230px);'), 3);
    assert.equal(indiceDeEstilo('transform: translateY(266px);'), 4);
  });

  it('sem translateY, com posição negativa ou sem número, não há índice', () => {
    assert.equal(indiceDeEstilo(null), null);
    assert.equal(indiceDeEstilo('height: 76px;'), null);
    assert.equal(indiceDeEstilo('transform: translateY(-76px);'), null);
  });
});

describe('registrarLinhasVistas: o cache guarda cada conversa pela posição e avisa quando a lista reordenou', () => {
  it('guarda as linhas vistas sem mexer no cache anterior', () => {
    const antes = criarCacheDaLista();
    const depois = registrarLinhasVistas(antes, janela(0, 2), null);
    assert.equal(antes.conversas.size, 0, 'o cache anterior não muda');
    assert.equal(depois.conversas.size, 3);
  });

  it('a mesma posição com o mesmo nome não marca o cache como desatualizado', () => {
    const primeiro = registrarLinhasVistas(criarCacheDaLista(), [linha(0, 'Ana')], null);
    const segundo = registrarLinhasVistas(primeiro, [linha(0, 'Ana', { naoLidas: 4 })], null);
    assert.equal(segundo.desatualizada, false);
    assert.equal(segundo.conversas.get(0)?.naoLidas, 4, 'o dado novo da linha vale');
  });

  it('a mesma posição com outro nome marca o cache como desatualizado (a lista reordenou)', () => {
    const primeiro = registrarLinhasVistas(criarCacheDaLista(), [linha(0, 'Ana')], null);
    const segundo = registrarLinhasVistas(primeiro, [linha(0, 'Bia')], null);
    assert.equal(segundo.desatualizada, true);
  });

  it('guarda o total informado pela lista, e um total ausente não apaga o anterior', () => {
    const com = registrarLinhasVistas(criarCacheDaLista(), janela(0, 1), 26);
    assert.equal(com.total, 26);
    assert.equal(registrarLinhasVistas(com, janela(2, 3), null).total, 26);
  });

  it('ignora posições inválidas (negativas e não inteiras)', () => {
    const cache = registrarLinhasVistas(criarCacheDaLista(), [linha(-1, 'X'), linha(1.5, 'Y'), linha(2, 'Z')], null);
    assert.deepEqual([...cache.conversas.keys()], [2]);
  });
});

describe('conversasDoCache: a faixa mostra o que o cache tem, na ordem da lista', () => {
  it('devolve na ordem da lista, mesmo que as linhas tenham chegado fora de ordem', () => {
    const cache = registrarLinhasVistas(criarCacheDaLista(), [linha(2, 'C'), linha(0, 'A'), linha(1, 'B')], null);
    assert.deepEqual(
      conversasDoCache(cache).map((conversa) => conversa.titulo),
      ['A', 'B', 'C'],
    );
  });

  it('posições além do total que a lista informa ficam de fora', () => {
    const cache = registrarLinhasVistas(criarCacheDaLista(), janela(0, 3), 2);
    assert.deepEqual(
      conversasDoCache(cache).map((conversa) => conversa.indice),
      [0, 1],
    );
  });

  it(`o teto é de ${MAXIMO_FOTOS_NA_FAIXA} conversas`, () => {
    const cache = registrarLinhasVistas(criarCacheDaLista(), janela(0, 349), null);
    const conversas = conversasDoCache(cache);
    assert.equal(conversas.length, MAXIMO_FOTOS_NA_FAIXA);
    assert.equal(conversas[0].indice, 0);
    assert.equal(conversas[conversas.length - 1].indice, MAXIMO_FOTOS_NA_FAIXA - 1);
  });

  it('a faixa monta as conversas do cache inteiras (26 de uma conta, sem o limite antigo de 20)', () => {
    const cache = registrarLinhasVistas(criarCacheDaLista(), janela(0, 25), 26);
    assert.equal(montarItensDaFaixa(conversasDoCache(cache), null).length, 26);
  });

  it('janelas vistas em sequência (rolagem) juntam todas as conversas, sem repetir', () => {
    let cache = criarCacheDaLista();
    cache = registrarLinhasVistas(cache, janela(0, 12), 26);
    cache = registrarLinhasVistas(cache, janela(5, 21), 26);
    cache = registrarLinhasVistas(cache, janela(14, 25), 26);
    assert.equal(conversasDoCache(cache).length, 26);
    assert.equal(maiorIndiceDoCache(cache), 25);
    assert.equal(cache.desatualizada, false, 'as janelas batem entre si');
  });
});

describe('precisaVarrer e concluirVarredura: a varredura refaz o cache na validade ou quando a lista muda', () => {
  it('cache que nunca foi completo precisa de varredura', () => {
    assert.equal(precisaVarrer(criarCacheDaLista()), true);
  });

  it('depois de uma varredura completa, não rola de novo só porque o tempo passou', () => {
    const completo = concluirVarredura(criarCacheDaLista(), 1000, false);
    assert.equal(precisaVarrer(completo), false);
    assert.equal(precisaVarrer({ ...completo, completaEm: 1000 - 10 * 60_000 }), false);
  });

  it('cache desatualizado precisa de varredura mesmo dentro da validade', () => {
    const completo = concluirVarredura(criarCacheDaLista(), 1000, false);
    const reordenado = registrarLinhasVistas(completo, [linha(0, 'Outra')], null);
    const comNome = registrarLinhasVistas(registrarLinhasVistas(completo, [linha(0, 'Ana')], null), [linha(0, 'Bia')], null);
    assert.equal(precisaVarrer(comNome), true);
    assert.equal(reordenado.conversas.get(0)?.titulo, 'Outra');
  });

  it('concluir a varredura limpa a desatualização e guarda se parou no teto', () => {
    const cache = concluirVarredura({ ...criarCacheDaLista(), desatualizada: true }, 5, true);
    assert.equal(cache.desatualizada, false);
    assert.equal(cache.limitada, true);
    assert.equal(cache.completaEm, 5);
  });
});

describe('decidirPassoDaVarredura: rola até o fim, sem passar do máximo nem do teto', () => {
  const base = { rolagem: 0, alturaVisivel: 800, alturaTotal: 2131, maiorIndice: 9, total: 26, passos: 1 };

  it('sem área visível (a lista não tem layout), não há o que rolar', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, alturaVisivel: 0 }), { fim: true, limitada: false });
  });

  it('rola metade da área visível por passo', () => {
    assert.deepEqual(decidirPassoDaVarredura(base), { rolarPara: 400 });
  });

  it('não passa do máximo da rolagem', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, rolagem: 1000 }), { rolarPara: 1331 });
  });

  it('para quando já viu o último índice da lista', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, maiorIndice: 25 }), { fim: true, limitada: false });
  });

  it('para no fim da rolagem, mesmo sem o total', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, rolagem: 1331, total: null }), { fim: true, limitada: false });
  });

  it('para no teto de conversas, e marca limitada quando a lista tem mais', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, maiorIndice: MAXIMO_FOTOS_NA_FAIXA - 1, total: 500 }), {
      fim: true,
      limitada: true,
    });
    assert.deepEqual(decidirPassoDaVarredura({ ...base, maiorIndice: MAXIMO_FOTOS_NA_FAIXA - 1, total: MAXIMO_FOTOS_NA_FAIXA }), {
      fim: true,
      limitada: false,
    });
  });

  it('para no teto de passos (segurança)', () => {
    assert.deepEqual(decidirPassoDaVarredura({ ...base, passos: LIMITE_PASSOS_DA_VARREDURA }), { fim: true, limitada: false });
  });

  it('o passo nunca é menor que 120 px', () => {
    assert.equal(passoDaRolagem(100), 120);
    assert.equal(passoDaRolagem(800), 400);
  });
});

describe('rolagemParaLinha: a rolagem que mostra a linha pedida, entre zero e o máximo', () => {
  it('a primeira linha fica no topo, sem rolar', () => {
    assert.equal(rolagemParaLinha(0, 800, 2131, 56), 0);
  });

  it('uma linha no meio da lista fica perto do terço de cima da área visível', () => {
    assert.equal(rolagemParaLinha(20, 800, 2131, 56), 1310);
  });

  it('a última linha não passa do máximo da rolagem', () => {
    assert.equal(rolagemParaLinha(25, 800, 2131, 56), 1331);
  });
});

describe('decidirCliqueNaFaixa: clica na linha certa, rola quando ela não está renderizada', () => {
  it('a linha com a mesma posição e o mesmo nome é a escolhida', () => {
    assert.deepEqual(decidirCliqueNaFaixa({ indice: 3, titulo: 'Ana' }, [{ indice: 3, titulo: 'Ana' }]), {
      tipo: 'linha',
      indice: 3,
    });
  });

  it('se a posição mudou, mas só uma linha renderizada tem esse nome, clica nela', () => {
    assert.deepEqual(decidirCliqueNaFaixa({ indice: 3, titulo: 'Bia' }, [{ indice: 5, titulo: 'Bia' }]), {
      tipo: 'linha',
      indice: 5,
    });
  });

  it('dois nomes iguais e a posição fora da janela: rola até ela, sem adivinhar', () => {
    const renderizadas = [
      { indice: 5, titulo: 'Bia' },
      { indice: 6, titulo: 'Bia' },
    ];
    assert.deepEqual(decidirCliqueNaFaixa({ indice: 3, titulo: 'Bia' }, renderizadas), { tipo: 'rolar' });
  });

  it('posição renderizada com outro nome: a lista mudou, então não clica', () => {
    assert.deepEqual(decidirCliqueNaFaixa({ indice: 3, titulo: 'Ana' }, [{ indice: 3, titulo: 'Caio' }]), { tipo: 'nada' });
  });

  it('posição fora da janela renderizada: rola até ela', () => {
    assert.deepEqual(
      decidirCliqueNaFaixa({ indice: 20, titulo: 'Carla' }, [
        { indice: 0, titulo: 'A' },
        { indice: 1, titulo: 'B' },
      ]),
      { tipo: 'rolar' },
    );
  });
});

describe('rotuloDoBotaoArquivadas: o botão diz o que faz agora', () => {
  it('fora das arquivadas: Arquivadas, com ícone de arquivo', () => {
    assert.deepEqual(rotuloDoBotaoArquivadas(false), { rotulo: 'Arquivadas', icone: 'arquivo' });
  });

  it('nas arquivadas: Voltar às conversas, com seta', () => {
    assert.deepEqual(rotuloDoBotaoArquivadas(true), { rotulo: 'Voltar às conversas', icone: 'voltar' });
  });
});

describe('montarItensDaFaixa com o índice do cache', () => {
  it('cada foto leva a posição da conversa na lista, e só a conversa aberta fica marcada', () => {
    const itens = montarItensDaFaixa([linha(4, 'Ana'), linha(9, 'Bia')], 'Bia');
    assert.deepEqual(
      itens.map((item) => [item.indice, item.aberta]),
      [
        [4, false],
        [9, true],
      ],
    );
  });
});

describe('chavesDasFotos: a chave segue o nome e a ocorrência, não a posição', () => {
  it('dois contatos com o mesmo nome ganham chaves diferentes, na ordem da lista', () => {
    const itens = montarItensDaFaixa([linha(0, 'Ana'), linha(3, 'Ana'), linha(5, 'Bia')], null);
    assert.equal(new Set(chavesDasFotos('principal', itens)).size, 3);
  });

  it('quando a lista reordena, cada conversa mantém a chave: a posição muda, o nome não', () => {
    const antes = montarItensDaFaixa([linha(0, 'Ana'), linha(1, 'Bia')], null);
    const depois = montarItensDaFaixa([linha(0, 'Bia'), linha(1, 'Ana')], null);
    const chavesAntes = chavesDasFotos('principal', antes);
    const chavesDepois = chavesDasFotos('principal', depois);
    assert.equal(chavesDepois[1], chavesAntes[0], 'Ana tem a mesma chave nas duas ordens');
    assert.equal(chavesDepois[0], chavesAntes[1], 'Bia tem a mesma chave nas duas ordens');
  });

  it('origens diferentes não compartilham chaves', () => {
    const itens = montarItensDaFaixa([linha(0, 'Ana')], null);
    assert.notEqual(chavesDasFotos('principal', itens)[0], chavesDasFotos('arquivadas', itens)[0]);
  });
});
