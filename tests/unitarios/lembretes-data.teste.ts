import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lerDataHora, mascararDataHora } from '../../src/painel/componentes/lembretes/dataHora';

describe('mascararDataHora', () => {
  it('põe as barras e os dois-pontos conforme o usuário digita', () => {
    assert.equal(mascararDataHora('1'), '1');
    assert.equal(mascararDataHora('14'), '14');
    assert.equal(mascararDataHora('141'), '14/1');
    assert.equal(mascararDataHora('14102026'), '14/10/2026');
    assert.equal(mascararDataHora('1410202609'), '14/10/2026 09');
    assert.equal(mascararDataHora('141020260930'), '14/10/2026 09:30');
  });

  it('ignora letras e corta no formato completo', () => {
    assert.equal(mascararDataHora('14a10b2026 09:30 99'), '14/10/2026 09:30');
  });
});

describe('lerDataHora', () => {
  it('converte DD/MM/AAAA HH:mm do horário local para ISO em UTC', () => {
    const esperado = new Date(2026, 9, 14, 9, 30, 0, 0).toISOString();
    assert.deepEqual(lerDataHora('14/10/2026 09:30'), { ok: true, iso: esperado });
  });

  it('aceita espaços nas pontas', () => {
    assert.equal(lerDataHora('  14/10/2026 09:30  ').ok, true);
  });

  it('recusa dia que não existe no mês e respeita ano bissexto', () => {
    assert.equal(lerDataHora('31/02/2026 10:00').ok, false);
    assert.equal(lerDataHora('29/02/2026 10:00').ok, false);
    assert.equal(lerDataHora('29/02/2028 10:00').ok, true);
  });

  it('recusa mês, hora e minuto fora do intervalo', () => {
    assert.equal(lerDataHora('14/13/2026 10:00').ok, false);
    assert.equal(lerDataHora('14/00/2026 10:00').ok, false);
    assert.equal(lerDataHora('14/10/2026 24:00').ok, false);
    assert.equal(lerDataHora('14/10/2026 09:60').ok, false);
  });

  it('recusa ano fora de 2000 a 2100', () => {
    assert.equal(lerDataHora('14/10/1999 09:30').ok, false);
    assert.equal(lerDataHora('14/10/2101 09:30').ok, false);
  });

  it('recusa formato incompleto e texto livre', () => {
    for (const texto of ['14/10/2026', '14/10/2026 9:30', '2026-10-14 09:30', '', 'amanhã']) {
      assert.equal(lerDataHora(texto).ok, false, texto);
    }
  });
});
