import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dataDaMensagem,
  LIMITE_FALTA_RESPOSTA_MS,
  rotuloFaltaResposta,
  type UltimaMensagemDaConversa,
} from '../../src/core/falta-responder';

const MINUTO_MS = 60 * 1000;
const HORA_MS = 60 * MINUTO_MS;
const agora = new Date(2026, 10, 10, 18, 0);

/** Instante `milissegundos` antes de agora. Aritmética em milissegundos, então não depende do fuso. */
function haQuanto(milissegundos: number): Date {
  return new Date(agora.getTime() - milissegundos);
}

function doContato(quando: Date | null): UltimaMensagemDaConversa {
  return { deQuem: 'contato', quando };
}

describe('dataDaMensagem', () => {
  it('lê a data pt-BR (dia/mês/ano) do cabeçalho que a página grava', () => {
    assert.deepEqual(dataDaMensagem('[14:05, 10/11/2026] Maria Teste: '), new Date(2026, 10, 10, 14, 5));
  });

  it('aceita as marcas invisíveis de direção de texto antes do cabeçalho', () => {
    assert.deepEqual(dataDaMensagem('‎[09:30, 01/12/2026] Ana: '), new Date(2026, 11, 1, 9, 30));
  });

  it('lê mês/dia quando o segundo número passa de 12 e dia/mês quando o primeiro passa', () => {
    assert.deepEqual(dataDaMensagem('[10:05, 11/25/2026] Bob: '), new Date(2026, 10, 25, 10, 5));
    assert.deepEqual(dataDaMensagem('[10:05, 25/11/2026] Ana: '), new Date(2026, 10, 25, 10, 5));
  });

  it('lê a hora em 12 horas (AM/PM) da forma em inglês', () => {
    assert.deepEqual(dataDaMensagem('[2:05 PM, 11/25/2026] Bob: '), new Date(2026, 10, 25, 14, 5));
    assert.deepEqual(dataDaMensagem('[12:30 PM, 11/25/2026] Bob: '), new Date(2026, 10, 25, 12, 30));
    assert.deepEqual(dataDaMensagem('[12:15 AM, 11/25/2026] Bob: '), new Date(2026, 10, 25, 0, 15));
  });

  it('lê como dia/mês quando os dois números são até 12 (padrão do produto)', () => {
    assert.deepEqual(dataDaMensagem('[10:00, 05/11/2026] Ana: '), new Date(2026, 10, 5, 10, 0));
  });

  it('devolve null quando não há data ou a data não existe', () => {
    assert.equal(dataDaMensagem(''), null);
    assert.equal(dataDaMensagem('Sem cabeçalho nenhum'), null);
    assert.equal(dataDaMensagem('[25:00, 10/11/2026] Ana: '), null);
    assert.equal(dataDaMensagem('[10:60, 10/11/2026] Ana: '), null);
    assert.equal(dataDaMensagem('[10:00, 31/02/2026] Ana: '), null);
    assert.equal(dataDaMensagem('[10:00, 13/13/2026] Ana: '), null);
    assert.equal(dataDaMensagem('[13:00 PM, 11/10/2026] Ana: '), null);
  });
});

describe('rotuloFaltaResposta', () => {
  it('usa 2 horas como limite', () => {
    assert.equal(LIMITE_FALTA_RESPOSTA_MS, 2 * HORA_MS);
  });

  it('não mostra nada quando não há última mensagem, quando a última é sua ou quando não tem data', () => {
    assert.equal(rotuloFaltaResposta(null, agora), null);
    assert.equal(rotuloFaltaResposta({ deQuem: 'eu', quando: haQuanto(30 * HORA_MS) }, agora), null);
    assert.equal(rotuloFaltaResposta(doContato(null), agora), null);
    assert.equal(rotuloFaltaResposta(doContato(new Date('nao-e-data')), agora), null);
  });

  it('não mostra nada antes de 2 horas e mostra a partir de exatas 2 horas', () => {
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(2 * HORA_MS - MINUTO_MS)), agora), null);
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(2 * HORA_MS)), agora), 'Sem resposta há 2 h');
  });

  it('mostra horas inteiras até 23 horas e 59 minutos', () => {
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(3 * HORA_MS)), agora), 'Sem resposta há 3 h');
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(23 * HORA_MS + 59 * MINUTO_MS)), agora), 'Sem resposta há 23 h');
  });

  it('passa a mostrar dias a partir de 24 horas, no singular e no plural', () => {
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(24 * HORA_MS)), agora), 'Sem resposta há 1 dia');
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(47 * HORA_MS)), agora), 'Sem resposta há 1 dia');
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(48 * HORA_MS)), agora), 'Sem resposta há 2 dias');
    assert.equal(rotuloFaltaResposta(doContato(haQuanto(5 * 24 * HORA_MS)), agora), 'Sem resposta há 5 dias');
  });

  it('não mostra nada quando a mensagem tem horário depois de agora (relógio desencontrado)', () => {
    assert.equal(rotuloFaltaResposta(doContato(new Date(agora.getTime() + 5 * HORA_MS)), agora), null);
  });
});
