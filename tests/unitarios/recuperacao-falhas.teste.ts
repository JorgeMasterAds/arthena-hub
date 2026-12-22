import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarLimiteDeRecargas } from '../../src/desktop/recuperacao-falhas';

describe('limite de recargas depois de uma tela cair', () => {
  it('permite até 3 recargas por minuto e volta a permitir quando o minuto passa', () => {
    let agora = 0;
    const podeRecarregar = criarLimiteDeRecargas(3, 60_000, () => agora);
    assert.equal(podeRecarregar(), true);
    agora += 1000;
    assert.equal(podeRecarregar(), true);
    agora += 1000;
    assert.equal(podeRecarregar(), true);
    agora += 1000;
    assert.equal(podeRecarregar(), false, 'a quarta queda no mesmo minuto não recarrega');
    agora = 60_000;
    assert.equal(podeRecarregar(), true, 'a primeira recarga saiu da janela de um minuto');
    assert.equal(podeRecarregar(), false);
  });

  it('cada tela tem a sua contagem', () => {
    const agora = (): number => 0;
    const primeira = criarLimiteDeRecargas(1, 60_000, agora);
    const segunda = criarLimiteDeRecargas(1, 60_000, agora);
    assert.equal(primeira(), true);
    assert.equal(primeira(), false);
    assert.equal(segunda(), true);
  });
});
