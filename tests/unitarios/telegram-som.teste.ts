import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pausarVideosAoEsconder, silenciarEscondida } from '../../src/desktop/som-em-segundo-plano';

describe('Telegram escondido, como o WhatsApp', () => {
  it('sem mídia tocando, fica mudo', () => {
    assert.equal(silenciarEscondida('telegram', false), true);
  });

  it('com áudio ou vídeo tocando (mensagem de voz), não fica mudo', () => {
    assert.equal(silenciarEscondida('telegram', true), false);
  });

  it('não pausa os vídeos ao esconder', () => {
    assert.equal(pausarVideosAoEsconder('telegram'), false);
  });

  it('dá o mesmo resultado que o WhatsApp em todos os casos', () => {
    for (const midiaTocando of [true, false]) {
      assert.equal(silenciarEscondida('telegram', midiaTocando), silenciarEscondida('whatsapp', midiaTocando));
    }
    assert.equal(pausarVideosAoEsconder('telegram'), pausarVideosAoEsconder('whatsapp'));
  });
});
