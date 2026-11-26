import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  alphaDaCor,
  ALTURA_BARRA_PX,
  ALTURA_LINHA_FINA_PX,
  avisoCabeAcima,
  ehCamadaDecorativa,
  ehDoPostPelaLigacao,
  ehModoCompacto,
  ehPontoNaCaixa,
  ehTextoVisivel,
  type EstadoVeredito,
  ESCALA_LINHA,
  ESPACO_AVISO_PX,
  escolherVideoDaBarra,
  interseccao,
  limitarAoRodape,
  LARGURA_COMPACTA_PX,
  LARGURA_MINIMA_BARRA_PX,
  lerResultadoDoDownload,
  modoDaBarra,
  PAPEIS_DE_CAMADA_PROPRIA,
  pintaAlgo,
  pontosDeAmostraDaBarra,
  posicaoDaBarra,
  proximoVeredito,
  rotuloTempo,
  SELETOR_CAMADA_PROPRIA,
  TEXTO_FALHA_BAIXAR,
  tempoDaLinha,
  tipoDeFundo,
  valorDaLinha,
  visivelNosPontos,
} from '../../src/insta/nucleo/player-regras';
import { decidirCobertura, VALIDADE_COBERTURA_MS } from '../../src/insta/pagina/player';

describe('decidirCobertura: quando a checagem de cobertura se repete', () => {
  it('sem checagem guardada, ou pedida à força, confere', () => {
    assert.equal(decidirCobertura(null, 1000, false), 'conferir');
    assert.equal(decidirCobertura({ quando: 1000 }, 1001, true), 'conferir');
  });

  it('dentro da validade, reaproveita (com a caixa e o ponteiro parados ou não)', () => {
    assert.equal(decidirCobertura({ quando: 1000 }, 1000 + VALIDADE_COBERTURA_MS - 1, false), 'reaproveitar');
  });

  it('vencida a validade, confere de novo mesmo com a caixa parada (camada que sai sem mexer no DOM)', () => {
    assert.equal(decidirCobertura({ quando: 1000 }, 1000 + 60_000, false), 'conferir');
    assert.equal(decidirCobertura({ quando: 1000 }, 1000 + VALIDADE_COBERTURA_MS, false), 'conferir');
  });

  it('a validade é de 250 ms', () => {
    assert.equal(VALIDADE_COBERTURA_MS, 250);
  });
});

describe('rotuloTempo', () => {
  it('mostra atual / total em m:ss, com h:mm:ss quando passa de 1 hora', () => {
    assert.equal(rotuloTempo(5, 80), '0:05 / 1:20');
    assert.equal(rotuloTempo(3723, 7200), '1:02:03 / 2:00:00');
  });

  it('duração desconhecida aparece como 0:00', () => {
    assert.equal(rotuloTempo(0, Number.NaN), '0:00 / 0:00');
    assert.equal(rotuloTempo(5, Number.POSITIVE_INFINITY), '0:05 / 0:00');
  });
});

describe('valorDaLinha e tempoDaLinha', () => {
  it('convertem tempo em posição da linha (0 a 1000) e de volta', () => {
    assert.equal(valorDaLinha(5, 10), 500);
    assert.equal(valorDaLinha(10, 10), ESCALA_LINHA);
    assert.equal(tempoDaLinha(500, 10), 5);
    assert.equal(tempoDaLinha(2000, 10), 10);
  });

  it('sem duração válida, a linha fica em 0', () => {
    assert.equal(valorDaLinha(5, Number.NaN), 0);
    assert.equal(valorDaLinha(5, Number.POSITIVE_INFINITY), 0);
    assert.equal(tempoDaLinha(500, 0), 0);
    assert.equal(tempoDaLinha(Number.NaN, 10), 0);
  });
});

describe('limitarAoRodape: a barra do player fica acima da barra nativa do Instagram', () => {
  const trecho = { esquerda: 0, topo: 100, direita: 400, base: 700 };

  it('sem barra nativa (topo nulo) ou sem trecho visível, devolve o que veio', () => {
    assert.deepEqual(limitarAoRodape(trecho, null), trecho);
    assert.equal(limitarAoRodape(null, 600), null);
  });

  it('a barra nativa abaixo do trecho não corta nada', () => {
    assert.deepEqual(limitarAoRodape(trecho, 760), trecho);
  });

  it('a barra nativa no meio do trecho corta a base no topo dela', () => {
    assert.deepEqual(limitarAoRodape(trecho, 640), { esquerda: 0, topo: 100, direita: 400, base: 640 });
  });

  it('a barra nativa acima do trecho não deixa área: nada aparece', () => {
    assert.equal(limitarAoRodape(trecho, 50), null);
  });

  it('um valor inválido de topo não corta (NaN e infinito são ignorados)', () => {
    assert.deepEqual(limitarAoRodape(trecho, Number.NaN), trecho);
    assert.deepEqual(limitarAoRodape(trecho, Number.POSITIVE_INFINITY), trecho);
  });
});

describe('interseccao', () => {
  it('devolve a parte em comum de duas caixas', () => {
    assert.deepEqual(
      interseccao({ esquerda: 0, topo: 0, direita: 100, base: 100 }, { esquerda: 50, topo: 50, direita: 150, base: 150 }),
      { esquerda: 50, topo: 50, direita: 100, base: 100 }
    );
  });

  it('caixas separadas, ou só encostadas pela borda, não têm área comum', () => {
    assert.equal(
      interseccao({ esquerda: 0, topo: 0, direita: 10, base: 10 }, { esquerda: 20, topo: 0, direita: 30, base: 10 }),
      null
    );
    assert.equal(
      interseccao({ esquerda: 0, topo: 0, direita: 10, base: 10 }, { esquerda: 10, topo: 0, direita: 30, base: 10 }),
      null
    );
  });
});

describe('posicaoDaBarra', () => {
  it('põe a barra na parte de baixo do trecho visível do vídeo', () => {
    const visivel = { esquerda: 100, topo: 200, direita: 600, base: 500 };
    assert.deepEqual(posicaoDaBarra(visivel), {
      esquerda: 100,
      topo: 500 - ALTURA_BARRA_PX,
      largura: 500,
      altura: ALTURA_BARRA_PX,
    });
  });

  it('sem trecho visível, ou com trecho mais baixo que a barra, não há barra', () => {
    assert.equal(posicaoDaBarra(null), null);
    assert.equal(posicaoDaBarra({ esquerda: 100, topo: 440, direita: 600, base: 500 }), null);
  });

  it('largura visível abaixo do mínimo esconde a barra', () => {
    const estreito = { esquerda: 100, topo: 200, direita: 100 + LARGURA_MINIMA_BARRA_PX - 1, base: 500 };
    const minimo = { esquerda: 100, topo: 200, direita: 100 + LARGURA_MINIMA_BARRA_PX, base: 500 };
    assert.equal(posicaoDaBarra(estreito), null);
    assert.notEqual(posicaoDaBarra(minimo), null);
  });

  it('nunca é maior que o trecho visível do vídeo, nem sai dele', () => {
    const visivel = { esquerda: 100, topo: 200, direita: 600, base: 500 };
    const recorte = posicaoDaBarra(visivel);
    assert.notEqual(recorte, null);
    assert.ok(recorte !== null && recorte.largura <= visivel.direita - visivel.esquerda);
    assert.ok(recorte !== null && recorte.altura <= visivel.base - visivel.topo);
    assert.ok(recorte !== null && recorte.topo >= visivel.topo && recorte.topo + recorte.altura <= visivel.base);
  });
});

describe('ehPontoNaCaixa', () => {
  const caixa = { esquerda: 0, topo: 0, direita: 20, base: 20 };

  it('conta o ponto dentro da caixa, sem a borda direita e a base', () => {
    assert.equal(ehPontoNaCaixa(0, 0, caixa), true);
    assert.equal(ehPontoNaCaixa(19, 19, caixa), true);
    assert.equal(ehPontoNaCaixa(20, 10, caixa), false);
    assert.equal(ehPontoNaCaixa(10, 20, caixa), false);
    assert.equal(ehPontoNaCaixa(-1, 10, caixa), false);
  });
});

describe('ehModoCompacto', () => {
  it('fica compacta abaixo da largura de referência', () => {
    assert.equal(ehModoCompacto(LARGURA_COMPACTA_PX - 1), true);
    assert.equal(ehModoCompacto(LARGURA_COMPACTA_PX), false);
  });
});

describe('modoDaBarra', () => {
  const sem = { mouseSobreVideo: false, pausado: false, arrastando: false, focoNoPlayer: false };

  it('vídeo tocando com o mouse fora: só a linha fina de progresso', () => {
    assert.equal(modoDaBarra(sem), 'linhaFina');
  });

  it('mouse sobre o vídeo: barra completa, mesmo tocando', () => {
    assert.equal(modoDaBarra({ ...sem, mouseSobreVideo: true }), 'completa');
  });

  it('vídeo pausado (antes de tocar, pausa ou fim): barra completa, mesmo com o mouse fora', () => {
    assert.equal(modoDaBarra({ ...sem, pausado: true }), 'completa');
  });

  it('arrasto da linha do tempo ou foco de teclado na barra mantêm a barra completa', () => {
    assert.equal(modoDaBarra({ ...sem, arrastando: true }), 'completa');
    assert.equal(modoDaBarra({ ...sem, focoNoPlayer: true }), 'completa');
  });
});

describe('ALTURA_LINHA_FINA_PX', () => {
  it('a linha fina tem de 2 a 3 px', () => {
    assert.ok(ALTURA_LINHA_FINA_PX >= 2 && ALTURA_LINHA_FINA_PX <= 3);
  });
});

describe('avisoCabeAcima', () => {
  it('o aviso fica acima da barra só com a folga ESPACO_AVISO_PX no alto da janela', () => {
    assert.equal(avisoCabeAcima(ESPACO_AVISO_PX), true);
    assert.equal(avisoCabeAcima(ESPACO_AVISO_PX - 1), false);
    assert.equal(avisoCabeAcima(0), false);
  });

  it('valor inválido desce o aviso para dentro da barra', () => {
    assert.equal(avisoCabeAcima(Number.NaN), false);
  });
});

describe('pontosDeAmostraDaBarra', () => {
  it('são três pontos na linha do meio da barra, em 1/4, 1/2 e 3/4 da largura', () => {
    assert.deepEqual(pontosDeAmostraDaBarra({ esquerda: 100, topo: 400, largura: 400, altura: 84 }), [
      { x: 200, y: 442 },
      { x: 300, y: 442 },
      { x: 400, y: 442 },
    ]);
  });
});

describe('visivelNosPontos', () => {
  it('o vídeo só some quando todos os pontos de amostra da barra estão cobertos', () => {
    assert.equal(visivelNosPontos([true, true, true]), false);
    assert.equal(visivelNosPontos([true, false, true]), true);
    assert.equal(visivelNosPontos([]), false);
  });
});

describe('escolherVideoDaBarra', () => {
  const principal = { area: 560 * 900, sobPonteiro: false };

  it('sem ponteiro sobre vídeo, a barra vai para o de maior área', () => {
    assert.deepEqual(
      escolherVideoDaBarra([
        { area: 1000, sobPonteiro: false },
        { area: 5000, sobPonteiro: false },
      ]),
      { sobPonteiro: -1, ativo: 1 }
    );
  });

  it('vídeo coberto (área zero) não recebe a barra, mesmo com o ponteiro sobre o trecho dele', () => {
    assert.deepEqual(escolherVideoDaBarra([{ area: 0, sobPonteiro: true }, principal]), { sobPonteiro: -1, ativo: 1 });
  });

  it('o vídeo sob o ponteiro recebe a barra mesmo menor; entre vários sob o ponteiro, vale a maior área', () => {
    assert.deepEqual(escolherVideoDaBarra([principal, { area: 300, sobPonteiro: true }]), { sobPonteiro: 1, ativo: 1 });
    assert.deepEqual(
      escolherVideoDaBarra([
        { area: 200, sobPonteiro: true },
        { area: 900, sobPonteiro: true },
      ]),
      { sobPonteiro: 1, ativo: 1 }
    );
  });

  it('sem nenhum vídeo que caiba a barra, ninguém recebe', () => {
    assert.deepEqual(escolherVideoDaBarra([{ area: 0, sobPonteiro: false }]), { sobPonteiro: -1, ativo: -1 });
    assert.deepEqual(escolherVideoDaBarra([]), { sobPonteiro: -1, ativo: -1 });
  });
});

describe('barra no rodapé do vídeo principal (sequência de uso)', () => {
  // Vídeo principal com 560 px de largura, base na altura da janela. O feed atrás do modal (trecho no alto) fica coberto: área zero.
  const principal = { esquerda: 200, topo: 0, direita: 760, base: 900 };
  const areaPrincipal = (principal.direita - principal.esquerda) * (principal.base - principal.topo);
  const rodape = principal.base - ALTURA_BARRA_PX;

  it('no início, sem ponteiro sobre vídeo, a barra fica no rodapé do principal', () => {
    const escolha = escolherVideoDaBarra([
      { area: areaPrincipal, sobPonteiro: false },
      { area: 0, sobPonteiro: false },
    ]);
    assert.equal(escolha.ativo, 0);
    assert.equal(posicaoDaBarra(principal)?.topo, rodape);
  });

  it('ponteiro sobre o trecho do feed coberto não tira a barra do principal', () => {
    const escolha = escolherVideoDaBarra([
      { area: areaPrincipal, sobPonteiro: false },
      { area: 0, sobPonteiro: true },
    ]);
    assert.equal(escolha.sobPonteiro, -1);
    assert.equal(escolha.ativo, 0);
    assert.equal(posicaoDaBarra(principal)?.topo, rodape);
  });

  it('clique na linha do tempo (ponteiro sobre a barra do principal) mantém a barra no rodapé', () => {
    const escolha = escolherVideoDaBarra([
      { area: areaPrincipal, sobPonteiro: true },
      { area: 0, sobPonteiro: false },
    ]);
    assert.equal(escolha.sobPonteiro, 0);
    assert.equal(escolha.ativo, 0);
    assert.equal(posicaoDaBarra(principal)?.topo, rodape);
  });

  it('aviso de erro do Baixar não muda a posição: a barra continua no rodapé e o aviso fica acima dela', () => {
    assert.equal(posicaoDaBarra(principal)?.topo, rodape);
    assert.equal(avisoCabeAcima(rodape), true);
  });
});

describe('lerResultadoDoDownload', () => {
  it('resposta sem formato válido vira erro com a mensagem padrão', () => {
    assert.deepEqual(lerResultadoDoDownload(null), { ok: false, mensagem: TEXTO_FALHA_BAIXAR });
    assert.deepEqual(lerResultadoDoDownload('oi'), { ok: false, mensagem: TEXTO_FALHA_BAIXAR });
    assert.deepEqual(lerResultadoDoDownload({ ok: 'sim' }), { ok: false, mensagem: TEXTO_FALHA_BAIXAR });
  });

  it('sucesso sem mensagem ganha "Baixado."; com mensagem, mantém o texto', () => {
    assert.deepEqual(lerResultadoDoDownload({ ok: true, mensagem: '' }), { ok: true, mensagem: 'Baixado.' });
    assert.deepEqual(lerResultadoDoDownload({ ok: true, mensagem: '3 arquivos baixados.' }), {
      ok: true,
      mensagem: '3 arquivos baixados.',
    });
  });

  it('erro mostra o motivo sem espaços sobrando e com no máximo 160 caracteres', () => {
    assert.deepEqual(lerResultadoDoDownload({ ok: false, mensagem: '  O Instagram respondeu com erro (400).  ' }), {
      ok: false,
      mensagem: 'O Instagram respondeu com erro (400).',
    });
    assert.equal(lerResultadoDoDownload({ ok: false, mensagem: 'x'.repeat(300) }).mensagem.length, 160);
  });
});

describe('alphaDaCor: alfa da cor de fundo, como o navegador devolve', () => {
  it('transparente, ou com alfa zero, vale 0', () => {
    assert.equal(alphaDaCor('transparent'), 0);
    assert.equal(alphaDaCor('rgba(0, 0, 0, 0)'), 0);
    assert.equal(alphaDaCor('rgb(0 0 0 / 0)'), 0);
    assert.equal(alphaDaCor('color(srgb 0 0 0 / 0)'), 0);
  });

  it('cor sem alfa, ou com alfa cheio, vale 1', () => {
    assert.equal(alphaDaCor('rgb(0, 0, 0)'), 1);
    assert.equal(alphaDaCor('rgba(0, 0, 0, 1)'), 1);
    assert.equal(alphaDaCor('rgb(0 0 0)'), 1);
  });

  it('alfa parcial, em número ou em porcentagem', () => {
    assert.equal(alphaDaCor('rgba(0, 0, 0, 0.6)'), 0.6);
    assert.equal(alphaDaCor('rgb(0 0 0 / 50%)'), 0.5);
  });

  it('texto que não dá para ler vale 1 (opaco): o caminho seguro é tratar a camada como coberta', () => {
    assert.equal(alphaDaCor(''), 1);
    assert.equal(alphaDaCor('cor-inventada'), 1);
    assert.equal(alphaDaCor('rgba(0, 0, 0, abc)'), 1);
  });
});

describe('pintaAlgo: a camada pinta alguma coisa na tela (cobre o vídeo)', () => {
  const semPintura = { opacidade: 1, alphaDoFundo: 0, fundo: 'nenhum' as const, temBorda: false, temConteudo: false };

  it('camada transparente não pinta: só recebe o clique e não cobre o vídeo', () => {
    assert.equal(pintaAlgo(semPintura), false);
    assert.equal(pintaAlgo({ ...semPintura, alphaDoFundo: alphaDaCor('rgba(0, 0, 0, 0)') }), false);
  });

  it('opacidade zero não pinta, mesmo com fundo escuro', () => {
    assert.equal(pintaAlgo({ ...semPintura, opacidade: 0, alphaDoFundo: 1 }), false);
  });

  it('camada escura opaca (fundo de janela) pinta e cobre', () => {
    assert.equal(pintaAlgo({ ...semPintura, alphaDoFundo: 1 }), true);
  });

  it('fundo translúcido também pinta', () => {
    assert.equal(pintaAlgo({ ...semPintura, alphaDoFundo: 0.8 }), true);
  });

  it('degradê, imagem de fundo, borda, texto ou conteúdo substituído (imagem, vídeo, desenho) pintam', () => {
    assert.equal(pintaAlgo({ ...semPintura, fundo: 'gradiente' }), true);
    assert.equal(pintaAlgo({ ...semPintura, fundo: 'imagem' }), true);
    assert.equal(pintaAlgo({ ...semPintura, temBorda: true }), true);
    assert.equal(pintaAlgo({ ...semPintura, temConteudo: true }), true);
  });
});

describe('ehTextoVisivel: só texto que aparece na tela torna a camada não decorativa', () => {
  const VISIVEL = { largura: 80, altura: 16, visibilidade: 'visible', opacidade: 1 };

  it('texto em caixa normal, visível e opaco conta', () => {
    assert.equal(ehTextoVisivel(VISIVEL), true);
    assert.equal(ehTextoVisivel({ ...VISIVEL, opacidade: 0.5 }), true);
  });

  it('rótulo sr-only (caixa de 1 px, clip) não conta, mesmo com opacidade cheia', () => {
    assert.equal(ehTextoVisivel({ ...VISIVEL, largura: 1, altura: 1 }), false);
    assert.equal(ehTextoVisivel({ ...VISIVEL, largura: 1, altura: 80 }), false);
  });

  it('caixa de exatamente 2×2 px não conta: o limite é maior que 2', () => {
    assert.equal(ehTextoVisivel({ ...VISIVEL, largura: 2, altura: 2 }), false);
    assert.equal(ehTextoVisivel({ ...VISIVEL, largura: 3, altura: 3 }), true);
  });

  it('visibility hidden e opacidade zero não contam', () => {
    assert.equal(ehTextoVisivel({ ...VISIVEL, visibilidade: 'hidden' }), false);
    assert.equal(ehTextoVisivel({ ...VISIVEL, visibilidade: 'collapse' }), true);
    assert.equal(ehTextoVisivel({ ...VISIVEL, opacidade: 0 }), false);
  });

  it('caixa sem tamanho (display none) não conta', () => {
    assert.equal(ehTextoVisivel({ largura: 0, altura: 0, visibilidade: 'visible', opacidade: 1 }), false);
  });
});

describe('proximoVeredito: a barra muda de veredito só com duas leituras seguidas', () => {
  /** O que vale depois de cada leitura, começando sem leitura anterior. */
  function valoresDepois(leituras: boolean[]): boolean[] {
    const valores: boolean[] = [];
    leituras.reduce<EstadoVeredito | null>((anterior, leitura) => {
      const estado = proximoVeredito(anterior, leitura);
      valores.push(estado.mostrando);
      return estado;
    }, null);
    return valores;
  }

  it('a primeira leitura vale direto', () => {
    assert.deepEqual(valoresDepois([true]), [true]);
    assert.deepEqual(valoresDepois([false]), [false]);
  });

  it('uma leitura isolada diferente do que vale não muda a barra', () => {
    assert.deepEqual(valoresDepois([true, false, true]), [true, true, true]);
    assert.deepEqual(valoresDepois([false, true, false]), [false, false, false]);
  });

  it('duas leituras seguidas iguais, diferentes do que vale, mudam a barra', () => {
    assert.deepEqual(valoresDepois([true, false, false]), [true, true, false]);
    assert.deepEqual(valoresDepois([false, true, true]), [false, false, true]);
  });

  it('oscilação de cobertura (uma leitura de cada lado) não pisca a barra', () => {
    assert.deepEqual(valoresDepois([true, false, true, false, true, false, true]), [true, true, true, true, true, true, true]);
    assert.deepEqual(valoresDepois([false, true, false, true]), [false, false, false, false]);
  });

  it('depois de uma mudança, a volta também precisa de duas leituras', () => {
    // Esconde com duas falsas; uma verdadeira isolada não mostra; duas verdadeiras seguidas mostram.
    assert.deepEqual(valoresDepois([true, false, false, true, false, true, true]), [true, true, false, false, false, false, true]);
  });
});

describe('tipoDeFundo: url() é imagem, mesmo com degradê junto', () => {
  const degrade = 'linear-gradient(rgba(0, 0, 0, 0) 40%, rgba(0, 0, 0, 0.6))';
  const imagem = 'url("https://cdn.exemplo.com/capa.jpg")';

  it('sem fundo, nenhum; só degradê, gradiente', () => {
    assert.equal(tipoDeFundo('none'), 'nenhum');
    assert.equal(tipoDeFundo(''), 'nenhum');
    assert.equal(tipoDeFundo(degrade), 'gradiente');
  });

  it('url() é imagem, sozinho ou junto de um degradê, em qualquer ordem', () => {
    assert.equal(tipoDeFundo(imagem), 'imagem');
    assert.equal(tipoDeFundo(`${degrade}, ${imagem}`), 'imagem');
    assert.equal(tipoDeFundo(`${imagem}, ${degrade}`), 'imagem');
  });

  it('camada transparente com degradê e imagem não é decorativa: cobre o vídeo', () => {
    const transparente = { opacidade: 1, alphaDoFundo: 0, temBorda: false, temConteudo: false };
    assert.equal(ehCamadaDecorativa({ ...transparente, fundo: tipoDeFundo(`${degrade}, ${imagem}`) }), false);
    assert.equal(ehCamadaDecorativa({ ...transparente, fundo: tipoDeFundo(degrade) }), true);
  });
});

describe('ehDoPostPelaLigacao: o que é do post do vídeo e o que é outra camada', () => {
  const longe = { ligadoAoVideo: false, emCamadaPropriaSemOVideo: false, pertoDoVideo: false };

  it('o vídeo, quem o contém e o que está dentro dele são do post', () => {
    assert.equal(ehDoPostPelaLigacao({ ...longe, ligadoAoVideo: true }), true);
    assert.equal(ehDoPostPelaLigacao({ ...longe, ligadoAoVideo: true, emCamadaPropriaSemOVideo: true }), true);
  });

  it('controles e legenda nos contêineres perto do vídeo são do post', () => {
    assert.equal(ehDoPostPelaLigacao({ ...longe, pertoDoVideo: true }), true);
  });

  // Regressão: com 20 níveis de contêiner (feed expandido), o menu "Denunciar" aberto ao lado do vídeo passou a contar
  // como parte do post, e a barra aparecia por cima dele.
  it('menu ou diálogo à parte não é do post, mesmo perto do vídeo', () => {
    assert.equal(ehDoPostPelaLigacao({ ...longe, pertoDoVideo: true, emCamadaPropriaSemOVideo: true }), false);
  });

  it('o que não está perto nem ligado ao vídeo é outra camada', () => {
    assert.equal(ehDoPostPelaLigacao(longe), false);
  });

  it('o seletor cobre menu, lista, diálogo e dica', () => {
    for (const papel of ['menu', 'listbox', 'dialog', 'alertdialog', 'tooltip']) {
      assert.ok((PAPEIS_DE_CAMADA_PROPRIA as readonly string[]).includes(papel), papel);
      assert.ok(SELETOR_CAMADA_PROPRIA.includes(`[role="${papel}"]`), papel);
    }
  });
});
