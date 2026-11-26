import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ehRotaDeReels,
  type EstadoDoAvanco,
  INTERVALO_MINIMO_AVANCO_MS,
  podeAvancarReel,
  voltouAoInicio
} from '../../src/insta/pagina/reels-regras';

describe('voltouAoInicio', () => {
  it('vê a volta do loop: do fim do Reel de volta ao começo', () => {
    assert.equal(voltouAoInicio(9.8, 0.05, 10), true);
    assert.equal(voltouAoInicio(29.6, 0.3, 30), true);
  });

  it('aceita a última leitura até 1 s antes do fim, mas não antes disso', () => {
    assert.equal(voltouAoInicio(9, 0.1, 10), true);
    assert.equal(voltouAoInicio(8.9, 0.1, 10), false);
  });

  it('não vê nada enquanto o Reel anda no meio ou chega ao fim', () => {
    assert.equal(voltouAoInicio(4.2, 4.45, 10), false);
    assert.equal(voltouAoInicio(9.5, 9.75, 10), false);
    assert.equal(voltouAoInicio(9.9, 10, 10), false);
  });

  it('não conta o pulo para trás que começa longe do fim', () => {
    assert.equal(voltouAoInicio(20, 0, 30), false);
  });

  it('ignora tempo inválido e vídeo sem duração, como transmissão ao vivo', () => {
    assert.equal(voltouAoInicio(Number.NaN, 0.05, 10), false);
    assert.equal(voltouAoInicio(9.8, 0.05, Number.NaN), false);
    assert.equal(voltouAoInicio(9.8, 0.05, Number.POSITIVE_INFINITY), false);
    assert.equal(voltouAoInicio(9.8, 0.05, 0), false);
  });
});

describe('podeAvancarReel', () => {
  const pronto: EstadoDoAvanco = {
    ligado: true,
    emReels: true,
    digitando: false,
    dialogoAberto: false,
    videoEhOVisivel: true,
    desdeUltimoAvancoMs: Number.POSITIVE_INFINITY
  };

  it('avança quando está ligado, em Reels, sem digitação nem diálogo, e o vídeo é o visível', () => {
    assert.equal(podeAvancarReel(pronto), true);
  });

  it('não avança com a preferência desligada ou fora de Reels', () => {
    assert.equal(podeAvancarReel({ ...pronto, ligado: false }), false);
    assert.equal(podeAvancarReel({ ...pronto, emReels: false }), false);
  });

  it('espera enquanto o usuário digita ou um diálogo, como os comentários, está aberto', () => {
    assert.equal(podeAvancarReel({ ...pronto, digitando: true }), false);
    assert.equal(podeAvancarReel({ ...pronto, dialogoAberto: true }), false);
  });

  it('não avança pelo vídeo que não é o visível', () => {
    assert.equal(podeAvancarReel({ ...pronto, videoEhOVisivel: false }), false);
  });

  it('não encadeia dois avanços: espera o intervalo mínimo desde o último', () => {
    assert.equal(podeAvancarReel({ ...pronto, desdeUltimoAvancoMs: INTERVALO_MINIMO_AVANCO_MS - 1 }), false);
    assert.equal(podeAvancarReel({ ...pronto, desdeUltimoAvancoMs: INTERVALO_MINIMO_AVANCO_MS }), true);
  });
});

describe('ehRotaDeReels', () => {
  it('vale para /reels e /reel/<código>, e não para o resto do Instagram', () => {
    assert.equal(ehRotaDeReels('/reels/'), true);
    assert.equal(ehRotaDeReels('/reel/CxYz123/'), true);
    assert.equal(ehRotaDeReels('/jorgemaster.ads/'), false);
    assert.equal(ehRotaDeReels('/direct/inbox/'), false);
  });
});
