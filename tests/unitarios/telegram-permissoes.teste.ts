import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permissaoDoTelegramLiberada } from '../../src/desktop/permissoes-telegram';

const PAGINA = 'https://web.telegram.org/k/';

describe('permissaoDoTelegramLiberada: permissões comuns', () => {
  it('libera notificações e área de transferência', () => {
    assert.equal(permissaoDoTelegramLiberada('notifications', PAGINA, undefined), true);
    assert.equal(permissaoDoTelegramLiberada('clipboard-sanitized-write', PAGINA, undefined), true);
  });

  it('nega tela cheia e as demais', () => {
    assert.equal(permissaoDoTelegramLiberada('fullscreen', PAGINA, undefined), false);
    assert.equal(permissaoDoTelegramLiberada('geolocation', PAGINA, undefined), false);
  });
});

describe('permissaoDoTelegramLiberada: microfone', () => {
  it('libera só áudio vindo do Telegram Web', () => {
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, ['audio']), true);
    assert.equal(permissaoDoTelegramLiberada('media', 'https://web.telegram.org', ['audio']), true);
  });

  it('nega câmera, mistura de áudio e vídeo, lista vazia e tipo ausente', () => {
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, ['video']), false);
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, ['audio', 'video']), false);
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, []), false);
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, undefined), false);
  });

  it('nega outro site, outro protocolo, host parecido e a página do WhatsApp', () => {
    assert.equal(permissaoDoTelegramLiberada('media', 'https://exemplo.com', ['audio']), false);
    assert.equal(permissaoDoTelegramLiberada('media', 'http://web.telegram.org', ['audio']), false);
    assert.equal(permissaoDoTelegramLiberada('media', 'https://web.telegram.org.evil.com', ['audio']), false);
    assert.equal(permissaoDoTelegramLiberada('media', 'https://web.whatsapp.com', ['audio']), false);
    assert.equal(permissaoDoTelegramLiberada('media', undefined, ['audio']), false);
    assert.equal(permissaoDoTelegramLiberada('media', 'isto-nao-e-endereco', ['audio']), false);
  });

  it('usa a origem configurada quando ela é passada', () => {
    assert.equal(permissaoDoTelegramLiberada('media', 'http://localhost:8080/k/', ['audio'], 'http://localhost:8080'), true);
    assert.equal(permissaoDoTelegramLiberada('media', PAGINA, ['audio'], 'http://localhost:8080'), false);
  });
});
