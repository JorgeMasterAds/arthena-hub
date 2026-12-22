import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permissaoAceita } from '../../src/insta/nucleo/permissoes';

const INSTAGRAM = 'https://www.instagram.com';

describe('permissaoAceita: permissões simples', () => {
  it('aceita notificações, área de transferência e tela cheia em qualquer origem', () => {
    assert.equal(permissaoAceita('notifications', 'https://qualquer.com'), true);
    assert.equal(permissaoAceita('clipboard-sanitized-write', INSTAGRAM), true);
    assert.equal(permissaoAceita('fullscreen', undefined), true);
  });

  it('nega o resto, como localização', () => {
    assert.equal(permissaoAceita('geolocation', INSTAGRAM, ['audio']), false);
  });
});

describe('permissaoAceita: microfone (media)', () => {
  it('aceita áudio pedido pelo Instagram, com ou sem "www"', () => {
    assert.equal(permissaoAceita('media', INSTAGRAM, ['audio']), true);
    assert.equal(permissaoAceita('media', 'https://instagram.com', ['audio']), true);
  });

  it('aceita quando a origem vem como endereço completo', () => {
    assert.equal(permissaoAceita('media', 'https://www.instagram.com/direct/inbox/', ['audio']), true);
  });

  it('nega quando o pedido inclui vídeo', () => {
    assert.equal(permissaoAceita('media', INSTAGRAM, ['audio', 'video']), false);
    assert.equal(permissaoAceita('media', INSTAGRAM, ['video']), false);
  });

  it('nega de outra origem, de domínio falso, de http e sem origem', () => {
    assert.equal(permissaoAceita('media', 'https://outra.com', ['audio']), false);
    assert.equal(permissaoAceita('media', 'https://www.instagram.com.evil.com', ['audio']), false);
    assert.equal(permissaoAceita('media', 'http://www.instagram.com', ['audio']), false);
    assert.equal(permissaoAceita('media', undefined, ['audio']), false);
  });

  it('nega quando não diz o tipo de mídia ou diz um tipo desconhecido', () => {
    assert.equal(permissaoAceita('media', INSTAGRAM), false);
    assert.equal(permissaoAceita('media', INSTAGRAM, []), false);
    assert.equal(permissaoAceita('media', INSTAGRAM, ['unknown']), false);
  });
});
