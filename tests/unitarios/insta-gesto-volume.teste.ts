import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ehRotuloDeSom } from '../../src/insta/pagina/gesto-volume';

describe('ehRotuloDeSom', () => {
  it('reconhece o botão de som do Instagram em português e em inglês', () => {
    assert.equal(ehRotuloDeSom('Ativar som'), true);
    assert.equal(ehRotuloDeSom('Desativar som'), true);
    assert.equal(ehRotuloDeSom('Ativar áudio'), true);
    assert.equal(ehRotuloDeSom('Unmute'), true);
    assert.equal(ehRotuloDeSom('Mute'), true);
    assert.equal(ehRotuloDeSom('Silenciar'), true);
  });

  it('ignora os botões das outras ações do Reel e do player', () => {
    assert.equal(ehRotuloDeSom('Curtir'), false);
    assert.equal(ehRotuloDeSom('Comentar'), false);
    assert.equal(ehRotuloDeSom('Compartilhar'), false);
    assert.equal(ehRotuloDeSom('Baixar'), false);
    assert.equal(ehRotuloDeSom('Tocar'), false);
    assert.equal(ehRotuloDeSom(''), false);
  });
});
