import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lerResposta } from '../../src/core/whatsapp';

describe('ponte do WhatsApp: leitura da resposta da página', () => {
  it('o @lid e o aviso de grupo chegam ao CRM', () => {
    const resposta = lerResposta({
      requisicaoId: 'r1',
      ok: true,
      telefone: null,
      lid: '123456789012345@lid',
      grupo: false,
      contato: 'Maria',
    });
    assert.equal(resposta?.lid, '123456789012345@lid');
    assert.equal(resposta?.grupo, false);

    const grupo = lerResposta({ requisicaoId: 'r2', ok: true, telefone: null, lid: null, grupo: true, contato: 'Família' });
    assert.equal(grupo?.grupo, true);
    assert.equal(grupo?.lid, null);
  });

  it('campos fora do formato viram null ou false', () => {
    const resposta = lerResposta({ requisicaoId: 'r3', ok: true, lid: 42, grupo: 'sim' });
    assert.equal(resposta?.lid, null);
    assert.equal(resposta?.grupo, false);
    assert.equal(lerResposta({ ok: true }), null);
  });
});
