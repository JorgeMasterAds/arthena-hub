import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pausarVideosAoEsconder, silenciarEscondida } from '../../src/desktop/som-em-segundo-plano';

describe('silenciarEscondida', () => {
  it('Instagram escondido fica mudo, com ou sem mídia tocando', () => {
    assert.equal(silenciarEscondida('instagram', false), true);
    assert.equal(silenciarEscondida('instagram', true), true);
  });

  it('WhatsApp escondido com áudio ou vídeo tocando continua com som', () => {
    assert.equal(silenciarEscondida('whatsapp', true), false);
  });

  it('WhatsApp escondido parado fica mudo, como antes', () => {
    assert.equal(silenciarEscondida('whatsapp', false), true);
  });
});

describe('pausarVideosAoEsconder', () => {
  it('só o Instagram tem os vídeos pausados ao sair da tela', () => {
    assert.equal(pausarVideosAoEsconder('instagram'), true);
    assert.equal(pausarVideosAoEsconder('whatsapp'), false);
  });
});
