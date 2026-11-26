import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rotaBloqueadaModoFoco, URL_DESTINO_MODO_FOCO } from '../../src/insta/nucleo/modo-foco';

describe('Modo Foco do Instagram (bloqueio de Feed e Reels)', () => {
  it('bloqueia a página inicial (Feed) com ou sem query string', () => {
    assert.equal(rotaBloqueadaModoFoco('/'), true);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/'), true);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/?variant=following'), true);
  });

  it('bloqueia a aba Reels e links individuais de Reels', () => {
    assert.equal(rotaBloqueadaModoFoco('/reels'), true);
    assert.equal(rotaBloqueadaModoFoco('/reels/'), true);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/reels/C8abc123/'), true);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/reel/C8abc123/'), true);
    assert.equal(rotaBloqueadaModoFoco('/reel/C8abc123/?igsh=xyz'), true);
  });

  it('libera Direct, Perfis, Posts diretos, Notificações e Login para trabalho', () => {
    assert.equal(rotaBloqueadaModoFoco(URL_DESTINO_MODO_FOCO), false);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/direct/t/123456/'), false);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/jorgemaster.ads/'), false);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/p/DF111222/'), false);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/notifications/'), false);
    assert.equal(rotaBloqueadaModoFoco('https://www.instagram.com/accounts/login/'), false);
  });

  it('ignora URLs fora do Instagram ou vazias', () => {
    assert.equal(rotaBloqueadaModoFoco(''), false);
    assert.equal(rotaBloqueadaModoFoco(null), false);
    assert.equal(rotaBloqueadaModoFoco('https://google.com/'), false);
  });
});
