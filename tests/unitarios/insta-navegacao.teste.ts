import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  destinoDoLinkDeSaida,
  enderecoDoPerfil,
  enderecoExterno,
  hostDentroDoApp,
  navegacaoPermitida,
  proximoZoom
} from '../../src/insta/principal/navegacao';
import { PREFERENCIAS_PADRAO, normalizarPreferencias } from '../../src/insta/principal/preferencias-servico';
import { nomeEhAutomatico, nomeParaNovaContaInsta } from '../../src/insta/principal/contas-servico';
import { modoPausaEstaAtivo, type ContaInsta } from '../../src/insta/nucleo/tipos';

describe('navegação das vistas do Instagram', () => {
  it('permite https nos hosts do Instagram, do login pelo Facebook e da mídia', () => {
    assert.equal(navegacaoPermitida('https://www.instagram.com/jorgemaster.ads/'), true);
    assert.equal(navegacaoPermitida('https://instagram.com/'), true);
    assert.equal(navegacaoPermitida('https://www.facebook.com/login'), true);
    assert.equal(navegacaoPermitida('https://scontent.cdninstagram.com/v/x.jpg'), true);
  });

  it('recusa http, outros hosts, hosts parecidos e o link de saída', () => {
    assert.equal(navegacaoPermitida('http://www.instagram.com/'), false);
    assert.equal(navegacaoPermitida('https://instagram.com.evil.example/'), false);
    assert.equal(navegacaoPermitida('https://notinstagram.com/'), false);
    assert.equal(navegacaoPermitida('https://l.instagram.com/?u=https%3A%2F%2Fexemplo.com'), false);
    assert.equal(navegacaoPermitida('file:///C:/x.html'), false);
    assert.equal(hostDentroDoApp('evilfacebook.com'), false);
  });

  it('desembrulha o link de saída para o navegador padrão', () => {
    const saida = 'https://l.instagram.com/?u=https%3A%2F%2Fexemplo.com%2Fa%3Fb%3D1&e=abc';
    assert.equal(destinoDoLinkDeSaida(saida), 'https://exemplo.com/a?b=1');
    assert.equal(enderecoExterno(saida), 'https://exemplo.com/a?b=1');
    assert.equal(enderecoExterno('https://exemplo.com/'), 'https://exemplo.com/');
    assert.equal(enderecoExterno('javascript:alert(1)'), null);
    assert.equal(destinoDoLinkDeSaida('https://l.instagram.com/?u=javascript%3Aalert(1)'), null);
  });

  it('monta o endereço do perfil só com nome de usuário válido', () => {
    assert.equal(enderecoDoPerfil('@maria.silva_1'), 'https://www.instagram.com/maria.silva_1/');
    assert.equal(enderecoDoPerfil('maria/../x'), null);
    assert.equal(enderecoDoPerfil(''), null);
    assert.equal(enderecoDoPerfil('a'.repeat(31)), null);
  });
});

describe('preferências do Insta', () => {
  it('descarta valores de tipo errado e usa o padrão', () => {
    assert.deepEqual(normalizarPreferencias(null), PREFERENCIAS_PADRAO);
    assert.deepEqual(normalizarPreferencias({ velocidadePadrao: 9, painelADireita: 'sim' }), PREFERENCIAS_PADRAO);
    assert.equal(normalizarPreferencias({ avancarReelsSozinho: 'sim' }).avancarReelsSozinho, false);
    assert.equal(PREFERENCIAS_PADRAO.avancarReelsSozinho, false);
  });

  it('mantém valores válidos', () => {
    const lidas = normalizarPreferencias({
      velocidadePadrao: 2,
      somLigadoPadrao: true,
      avancarReelsSozinho: true,
      pastaDownloads: 'D:\Insta',
      modoPausa: true,
      modoPausaAte: '2026-12-31T23:59:59.000Z'
    });
    assert.equal(lidas.velocidadePadrao, 2);
    assert.equal(lidas.somLigadoPadrao, true);
    assert.equal(lidas.avancarReelsSozinho, true);
    assert.equal(lidas.pastaDownloads, 'D:\Insta');
    assert.equal(lidas.modoPausa, true);
    assert.equal(lidas.modoPausaAte, '2026-12-31T23:59:59.000Z');
  });

  it('avalia modoPausaEstaAtivo corretamente', () => {
    assert.equal(modoPausaEstaAtivo(null), false);
    assert.equal(modoPausaEstaAtivo(PREFERENCIAS_PADRAO), false);
    assert.equal(modoPausaEstaAtivo({ ...PREFERENCIAS_PADRAO, modoPausa: true, modoPausaAte: null }), true);
    const futuro = new Date(Date.now() + 60000).toISOString();
    const passado = new Date(Date.now() - 60000).toISOString();
    assert.equal(modoPausaEstaAtivo({ ...PREFERENCIAS_PADRAO, modoPausa: true, modoPausaAte: futuro }), true);
    assert.equal(modoPausaEstaAtivo({ ...PREFERENCIAS_PADRAO, modoPausa: true, modoPausaAte: passado }), false);
  });
});

describe('nomes de conta do Insta', () => {
  const conta = (nome: string): ContaInsta => ({ id: 'c000000000001', nome, criadaEm: '2026-10-27T00:00:00.000Z' });

  it('dá Instagram, Instagram 2, Instagram 3 sem repetir', () => {
    assert.equal(nomeParaNovaContaInsta([]), 'Instagram');
    assert.equal(nomeParaNovaContaInsta([conta('Instagram')]), 'Instagram 2');
    assert.equal(nomeParaNovaContaInsta([conta('Instagram'), conta('instagram 2')]), 'Instagram 3');
  });

  it('reconhece nome automático', () => {
    assert.equal(nomeEhAutomatico('Instagram'), true);
    assert.equal(nomeEhAutomatico('Instagram 12'), true);
    assert.equal(nomeEhAutomatico('Loja da Maria'), false);
  });
});

describe('proximoZoom', () => {
  it('anda 10% para cima e para baixo, sem erro de ponto flutuante', () => {
    assert.equal(proximoZoom(1, 1), 1.1);
    assert.equal(proximoZoom(1.1, 1), 1.2);
    assert.equal(proximoZoom(1, -1), 0.9);
  });

  it('fica entre 50% e 200%', () => {
    assert.equal(proximoZoom(2, 1), 2);
    assert.equal(proximoZoom(0.5, -1), 0.5);
    assert.equal(proximoZoom(0.55, -1), 0.5);
  });

  it('direção 0 volta a 100%, e valor inválido conta como 100%', () => {
    assert.equal(proximoZoom(1.7, 0), 1);
    assert.equal(proximoZoom(Number.NaN, 1), 1.1);
  });
});
