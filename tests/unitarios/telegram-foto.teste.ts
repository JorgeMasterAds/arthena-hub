import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INTERVALO_FOTO_TELEGRAM_MS,
  INTERVALO_NOVA_TENTATIVA_FOTO_TELEGRAM_MS,
  interpretarLeituraFotoTelegram,
  proximaLeituraFotoTelegram,
  SCRIPT_FOTO_DO_TELEGRAM,
} from '../../src/core/telegram';

const FOTO = 'data:image/jpeg;base64,AAAA';

describe('foto do próprio perfil no Telegram', () => {
  it('só vira foto a resposta com data URL de imagem; outras respostas ficam como pedem a página', () => {
    assert.deepEqual(interpretarLeituraFotoTelegram({ proprio: true, dataUrl: FOTO }), { tipo: 'foto', dataUrl: FOTO });
    assert.deepEqual(interpretarLeituraFotoTelegram({ semFoto: true }), { tipo: 'sem-foto' });
    assert.deepEqual(interpretarLeituraFotoTelegram({ adiada: true }), { tipo: 'adiada' });
    assert.deepEqual(interpretarLeituraFotoTelegram({ motivo: 'menu sem o próprio perfil' }), {
      tipo: 'falha',
      motivo: 'menu sem o próprio perfil',
    });
  });

  it('recusa respostas fora do combinado como falha, sem lançar', () => {
    const brutos: unknown[] = [null, undefined, 'texto', 42, { proprio: true, dataUrl: 'https://cdn.exemplo/foto.jpg' }, { motivo: '' }, {}];
    for (const bruto of brutos) {
      assert.equal(interpretarLeituraFotoTelegram(bruto).tipo, 'falha');
    }
  });

  it('agenda a próxima leitura: 1 min depois de adiada e 10 min depois das demais', () => {
    const agora = 1_000_000;
    assert.equal(INTERVALO_FOTO_TELEGRAM_MS, 600_000);
    assert.equal(INTERVALO_NOVA_TENTATIVA_FOTO_TELEGRAM_MS, 60_000);
    assert.equal(proximaLeituraFotoTelegram({ tipo: 'adiada' }, agora), agora + 60_000);
    assert.equal(proximaLeituraFotoTelegram({ tipo: 'foto', dataUrl: FOTO }, agora), agora + 600_000);
    assert.equal(proximaLeituraFotoTelegram({ tipo: 'sem-foto' }, agora), agora + 600_000);
    assert.equal(proximaLeituraFotoTelegram({ tipo: 'falha', motivo: 'x' }, agora), agora + 600_000);
  });

  it('o script da página é uma expressão válida, espera a conta na frente e confere o id da própria conta', () => {
    assert.doesNotThrow(() => new Function(`return ${SCRIPT_FOTO_DO_TELEGRAM}`));
    assert.match(SCRIPT_FOTO_DO_TELEGRAM, /visibilityState !== 'visible'/);
    assert.match(SCRIPT_FOTO_DO_TELEGRAM, /user_auth/);
    assert.match(SCRIPT_FOTO_DO_TELEGRAM, /data-peer-id/);
  });
});
