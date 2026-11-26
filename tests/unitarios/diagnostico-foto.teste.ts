import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aceitaCandidatoFoto,
  type CandidatoFoto,
  deveTentarNovamenteFoto,
  escolherFotoPropria,
  esqueletoDoCabecalho,
  type EstruturaCapturada,
  formatarEstruturaDaPagina,
  hostDeFotoAceito,
  LIMITE_TENTATIVAS_FOTO,
  limparMotivo,
  lerRespostaFotoPerfil,
  linhaEhDoProprioNumero,
  montarDiagnosticoFoto,
  nomeDoErro,
  type NoCapturado,
  origemDaFoto,
  resumirEndereco,
} from '../../src/whatsapp/diagnostico-foto';

function no(tag: string, extra: Partial<NoCapturado> = {}): NoCapturado {
  return {
    tag,
    role: null,
    testid: null,
    temAriaLabel: false,
    temAlt: false,
    src: null,
    filhos: [],
    filhosOmitidos: 0,
    ...extra,
  };
}

describe('esqueletoDoCabecalho', () => {
  it('mostra só tag, role, data-testid e presença de aria-label e alt, com recuo por nível', () => {
    const raiz = no('header', {
      filhos: [no('div', { role: 'button', testid: 'menu-bar-userpic', temAriaLabel: true })],
    });
    assert.equal(
      esqueletoDoCabecalho(raiz),
      '<header> aria-label=não alt=não\n  <div> role=button data-testid=menu-bar-userpic aria-label=sim alt=não'
    );
  });

  it('mostra só o host da imagem, sem caminho nem query', () => {
    const texto = esqueletoDoCabecalho(
      no('img', { src: 'https://pps.whatsapp.net/v/t61.24694-24/foto.jpg?oe=ABC123&oh=SEGREDO', temAlt: true })
    );
    assert.equal(texto, '<img> aria-label=não alt=sim src=pps.whatsapp.net');
    assert.doesNotMatch(texto, /SEGREDO|oe=|t61|foto\.jpg/);
  });

  it('mostra blob: e data: sem expor o conteúdo da imagem', () => {
    assert.equal(
      esqueletoDoCabecalho(no('img', { src: 'blob:https://web.whatsapp.com/1f2e-3d4c' })),
      '<img> aria-label=não alt=não src=blob:'
    );
    const comData = esqueletoDoCabecalho(no('img', { src: 'data:image/jpeg;base64,AAAA' }));
    assert.equal(comData, '<img> aria-label=não alt=não src=data:');
    assert.doesNotMatch(comData, /AAAA/);
  });

  it('ignora texto e atributos que não estão na lista, mesmo quando o objeto os traz', () => {
    const suspeito = Object.assign(no('span'), {
      texto: 'Maria Silva',
      'aria-label': 'Maria Silva',
      alt: 'Maria Silva',
    });
    const texto = esqueletoDoCabecalho(suspeito);
    assert.equal(texto, '<span> aria-label=não alt=não');
    assert.doesNotMatch(texto, /Maria|Silva/);
  });

  it('descarta role com espaço e data-testid com sequência de números (telefone)', () => {
    const texto = esqueletoDoCabecalho(no('div', { testid: 'contato-5511999998888', role: 'botão grande' }));
    assert.equal(texto, '<div> role=(removido) data-testid=(removido) aria-label=não alt=não');
    assert.doesNotMatch(texto, /5511999998888/);
  });

  it('troca tag fora do padrão por desconhecida', () => {
    assert.equal(esqueletoDoCabecalho(no('div<script>')), '<desconhecida> aria-label=não alt=não');
  });

  it('avisa quantos filhos ficaram de fora da captura', () => {
    assert.equal(
      esqueletoDoCabecalho(no('div', { filhosOmitidos: 3 })),
      '<div> aria-label=não alt=não\n  ... (3 elementos omitidos)'
    );
  });

  it('informa quando o cabeçalho não existe na página', () => {
    assert.equal(esqueletoDoCabecalho(null), 'Cabeçalho lateral não encontrado na página.');
  });
});

describe('limparMotivo', () => {
  it('troca endereço completo por host, sem query', () => {
    assert.equal(
      limparMotivo('Falha ao baixar https://pps.whatsapp.net/v/t61/foto.jpg?oe=ABC&oh=SEGREDO agora'),
      'Falha ao baixar pps.whatsapp.net agora'
    );
  });

  it('troca blob: pelo tipo, sem o endereço', () => {
    assert.equal(limparMotivo('Falhou com blob:https://web.whatsapp.com/abc'), 'Falhou com blob:');
  });

  it('junta quebras de linha em uma frase só', () => {
    assert.equal(limparMotivo('linha 1\n\nlinha 2'), 'linha 1 linha 2');
  });

  it('corta motivo longo em 300 caracteres', () => {
    const longo = limparMotivo('a'.repeat(500));
    assert.equal(longo.length, 300);
    assert.ok(longo.endsWith('...'));
  });

  it('aceita motivo vazio com um texto padrão', () => {
    assert.equal(limparMotivo(''), 'Motivo não informado.');
    assert.equal(limparMotivo('   '), 'Motivo não informado.');
  });
});

describe('resumirEndereco', () => {
  it('devolve o host em minúsculas, sem porta nem caminho', () => {
    assert.equal(resumirEndereco('https://Pps.WhatsApp.NET:443/foto.jpg?x=1'), 'pps.whatsapp.net');
  });

  it('trata ausência, endereço relativo e outro protocolo sem expor nada', () => {
    assert.equal(resumirEndereco(null), 'sem src');
    assert.equal(resumirEndereco('   '), 'sem src');
    assert.equal(resumirEndereco('relativo/foto.jpg'), 'relativo-ou-invalido');
    assert.equal(resumirEndereco('javascript:alert(1)'), 'outro-protocolo');
  });
});

describe('montarDiagnosticoFoto', () => {
  it('escreve data e hora em DD/MM/YYYY HH:mm, com conta, motivo e esqueleto', () => {
    const texto = montarDiagnosticoFoto({
      dataHora: new Date(2026, 9, 15, 14, 32),
      contaId: 'c1a2b3c4d5e6f',
      motivo: 'Nenhuma imagem encontrada.',
      esqueleto: '<header> aria-label=não alt=não',
    });
    assert.ok(texto.includes('Data e hora: 15/10/2026 14:32\n'));
    assert.ok(texto.includes('Conta: c1a2b3c4d5e6f\n'));
    assert.ok(texto.includes('Motivo: Nenhuma imagem encontrada.\n'));
    assert.ok(texto.endsWith('<header> aria-label=não alt=não\n'));
  });

  it('não grava endereço completo nem query do motivo', () => {
    const texto = montarDiagnosticoFoto({
      dataHora: new Date(2026, 0, 1, 0, 0),
      contaId: null,
      motivo: 'Falha ao baixar https://pps.whatsapp.net/a.jpg?oe=SEGREDO',
      esqueleto: '',
    });
    assert.ok(texto.includes('Motivo: Falha ao baixar pps.whatsapp.net\n'));
    assert.doesNotMatch(texto, /SEGREDO/);
  });

  it('usa "nenhuma conta identificada" quando o id não é um id simples', () => {
    const semConta = montarDiagnosticoFoto({ dataHora: new Date(), contaId: null, motivo: 'x', esqueleto: '' });
    const idEstranho = montarDiagnosticoFoto({ dataHora: new Date(), contaId: 'x y', motivo: 'x', esqueleto: '' });
    assert.ok(semConta.includes('Conta: nenhuma conta identificada\n'));
    assert.ok(idEstranho.includes('Conta: nenhuma conta identificada\n'));
  });

  it('nunca passa de 3000 caracteres e avisa quando corta', () => {
    const texto = montarDiagnosticoFoto({
      dataHora: new Date(),
      contaId: null,
      motivo: 'x',
      esqueleto: 'a'.repeat(10000),
    });
    assert.ok(texto.length <= 3000);
    assert.equal(texto.length, 3000);
    assert.ok(texto.includes('[conteúdo cortado no limite de 3000 caracteres]'));
  });

  it('nunca passa de 40 linhas e avisa quando corta', () => {
    const texto = montarDiagnosticoFoto({
      dataHora: new Date(2026, 9, 16, 18, 52),
      contaId: null,
      motivo: 'x',
      esqueleto: Array.from({ length: 80 }, (_, indice) => `linha ${indice}`).join('\n'),
    });
    const linhas = texto.replace(/\n$/, '').split('\n');
    assert.equal(linhas.length, 40);
    assert.equal(linhas[39], '[diagnóstico cortado no limite de 40 linhas]');
  });

  it('não corta diagnóstico que cabe no limite de linhas', () => {
    const texto = montarDiagnosticoFoto({
      dataHora: new Date(2026, 9, 16, 18, 52),
      contaId: null,
      motivo: 'x',
      esqueleto: 'linha única',
    });
    assert.ok(!texto.includes('cortado no limite de 40 linhas'));
    assert.ok(texto.endsWith('linha única\n'));
  });
});

describe('deveTentarNovamenteFoto', () => {
  it('o limite são 5 tentativas por carregamento da página', () => {
    assert.equal(LIMITE_TENTATIVAS_FOTO, 5);
  });

  it('não tenta de novo depois de sucesso', () => {
    assert.equal(deveTentarNovamenteFoto(true, 1), false);
  });

  it('tenta de novo depois de falha, até a quinta tentativa', () => {
    assert.equal(deveTentarNovamenteFoto(false, 1), true);
    assert.equal(deveTentarNovamenteFoto(false, 4), true);
    assert.equal(deveTentarNovamenteFoto(false, 5), false);
    assert.equal(deveTentarNovamenteFoto(false, 9), false);
  });

  it('respeita um limite diferente quando informado', () => {
    assert.equal(deveTentarNovamenteFoto(false, 1, 1), false);
  });
});

describe('lerRespostaFotoPerfil', () => {
  it('só ok === true conta como guardada', () => {
    assert.deepEqual(lerRespostaFotoPerfil({ ok: true }), { ok: true });
    assert.equal(lerRespostaFotoPerfil({ ok: 'sim' }).ok, false);
  });

  it('resposta vazia ou inválida vira falha com motivo', () => {
    assert.deepEqual(lerRespostaFotoPerfil(null), {
      ok: false,
      motivo: 'Resposta inválida do app ao envio da foto.',
    });
    assert.deepEqual(lerRespostaFotoPerfil({ ok: false }), { ok: false, motivo: 'O app não guardou a foto.' });
  });

  it('mantém o motivo da falha, sem endereço completo', () => {
    assert.deepEqual(lerRespostaFotoPerfil({ ok: false, motivo: 'Falha de rede.' }), {
      ok: false,
      motivo: 'Falha de rede.',
    });
    const comEndereco = lerRespostaFotoPerfil({ ok: false, motivo: 'Erro em https://pps.whatsapp.net/a.jpg?oe=X' });
    assert.equal(comEndereco.motivo, 'Erro em pps.whatsapp.net');
  });
});

describe('nomeDoErro', () => {
  it('devolve o nome do erro, sem a mensagem', () => {
    assert.equal(nomeDoErro(Object.assign(new Error('https://x.y/z?q=1'), { name: 'TimeoutError' })), 'TimeoutError');
  });

  it('valor que não tem nome vira erro desconhecido', () => {
    assert.equal(nomeDoErro('texto'), 'erro desconhecido');
    assert.equal(nomeDoErro({ name: 42 }), 'erro desconhecido');
  });
});

/**
 * Candidata de teste com nome, para ver qual foi escolhida. Os valores padrão são de uma foto válida na linha do próprio
 * número: o avatar, a 12 px da borda esquerda da linha.
 */
type CandidataDeTeste = CandidatoFoto & { nome: string };
function candidata(nome: string, extra: Partial<CandidatoFoto> = {}): CandidataDeTeste {
  return {
    nome,
    host: 'pps.whatsapp.net',
    largura: 49,
    altura: 49,
    x: 12,
    y: 20,
    dentroDeMain: false,
    dentroDeListaConversas: true,
    carregada: true,
    estrategia: 'linha-voce',
    deslocamentoNaLinha: 12,
    ...extra,
  };
}

describe('hostDeFotoAceito', () => {
  it('aceita https do domínio de fotos: pps.whatsapp.net e media-xxx.cdn.whatsapp.net', () => {
    assert.equal(hostDeFotoAceito('https://media-gru2-1.cdn.whatsapp.net/v/t61.24694-24/x.jpg?oh=1'), true);
    assert.equal(hostDeFotoAceito('https://pps.whatsapp.net/v/t61/x.jpg'), true);
  });

  it('recusa outro host, http sem s, porta e host que só começa igual ao do WhatsApp', () => {
    assert.equal(hostDeFotoAceito('https://static.whatsapp.net/rsrc.php/x.png'), false);
    assert.equal(hostDeFotoAceito('http://media-gru2-1.cdn.whatsapp.net/x.jpg'), false);
    assert.equal(hostDeFotoAceito('https://media-gru2-1.cdn.whatsapp.net.exemplo.com/x.jpg'), false);
    assert.equal(hostDeFotoAceito('https://pps.whatsapp.net:8443/x.jpg'), false);
    assert.equal(hostDeFotoAceito('não é um endereço'), false);
  });
});

describe('aceitaCandidatoFoto', () => {
  it('aceita a foto do CDN do WhatsApp na linha do próprio número, no tamanho de foto de perfil', () => {
    const foto = candidata('foto-cdn', { host: 'media-gru2-1.cdn.whatsapp.net', largura: 49, altura: 49 });
    assert.equal(aceitaCandidatoFoto(foto), true);
  });

  it('recusa o ícone do static.whatsapp.net, mesmo na linha do próprio número', () => {
    const icone = candidata('icone-static', { host: 'static.whatsapp.net', y: 990 });
    assert.equal(aceitaCandidatoFoto(icone), false);
  });

  it('recusa imagem dentro da conversa aberta, em qualquer estratégia', () => {
    assert.equal(aceitaCandidatoFoto(candidata('conversa', { dentroDeMain: true })), false);
    const seletor = candidata('conversa-seletor', { estrategia: 'seletor', dentroDeMain: true });
    assert.equal(aceitaCandidatoFoto(seletor), false);
  });

  it('aceita a foto do botão Perfil do menu com origem do WhatsApp, e recusa outra origem', () => {
    const botao = candidata('botao', { estrategia: 'botao-perfil', dentroDeListaConversas: false });
    assert.equal(aceitaCandidatoFoto(botao), true);
    const outra = candidata('botao-outro', { estrategia: 'botao-perfil', host: 'exemplo.com', dentroDeListaConversas: false });
    assert.equal(aceitaCandidatoFoto(outra), false);
  });

  it('o cabeçalho antigo fora da lista segue aceito, de qualquer origem e tamanho', () => {
    const antigo = candidata('antigo', {
      estrategia: 'seletor',
      host: 'data:',
      largura: 300,
      altura: 300,
      dentroDeListaConversas: false,
    });
    assert.equal(aceitaCandidatoFoto(antigo), true);
  });

  it('na linha do próprio número, a foto precisa estar na coluna da esquerda: a miniatura de mensagem, à direita, fica de fora', () => {
    assert.equal(aceitaCandidatoFoto(candidata('avatar', { deslocamentoNaLinha: 14 })), true);
    assert.equal(aceitaCandidatoFoto(candidata('no-limite', { deslocamentoNaLinha: 80 })), true);
    assert.equal(aceitaCandidatoFoto(candidata('miniatura', { deslocamentoNaLinha: 300 })), false);
    assert.equal(aceitaCandidatoFoto(candidata('sem-posicao', { deslocamentoNaLinha: undefined })), false);
    assert.equal(aceitaCandidatoFoto(candidata('negativa', { deslocamentoNaLinha: -4 })), false);
  });
});

describe('escolherFotoPropria', () => {
  it('a ordem é cabeçalho antigo, depois botão Perfil do menu e, por último, a linha "(você)"', () => {
    const cabecalho = candidata('cabecalho', { estrategia: 'seletor', host: 'data:', dentroDeListaConversas: false });
    const botao = candidata('botao', { estrategia: 'botao-perfil', dentroDeListaConversas: false });
    const linha = candidata('linha');
    assert.equal(escolherFotoPropria([linha, botao, cabecalho])?.nome, 'cabecalho');
    assert.equal(escolherFotoPropria([linha, botao])?.nome, 'botao');
    assert.equal(escolherFotoPropria([linha])?.nome, 'linha');
  });

  it('imagem já carregada vence a pendente', () => {
    const pendente = candidata('pendente', { carregada: false });
    const carregada = candidata('carregada', { carregada: true });
    assert.equal(escolherFotoPropria([pendente, carregada])?.nome, 'carregada');
  });

  it('empatando, vale a primeira imagem da página', () => {
    assert.equal(escolherFotoPropria([candidata('primeira'), candidata('segunda')])?.nome, 'primeira');
  });

  it('ignora imagem da conversa aberta (#main), em qualquer estratégia', () => {
    const conversa = candidata('conversa', { dentroDeMain: true });
    const conversaSeletor = candidata('conversa-seletor', { estrategia: 'seletor', dentroDeMain: true });
    assert.equal(escolherFotoPropria([conversa, conversaSeletor]), null);
  });

  it('o cabeçalho antigo dentro da lista de conversas não é a foto do próprio número', () => {
    const listaNoCabecalho = candidata('lista-cabecalho', { estrategia: 'seletor', dentroDeListaConversas: true });
    assert.equal(escolherFotoPropria([listaNoCabecalho]), null);
  });

  it('a linha do próprio número só aceita origem do WhatsApp ou blob:', () => {
    assert.equal(escolherFotoPropria([candidata('outro', { host: 'exemplo.com' })]), null);
    assert.equal(escolherFotoPropria([candidata('porta', { host: 'outro:pps.whatsapp.net' })]), null);
    assert.equal(escolherFotoPropria([candidata('static', { host: 'static.whatsapp.net' })]), null);
    assert.equal(escolherFotoPropria([candidata('blob', { host: 'blob:' })])?.nome, 'blob');
  });

  it('a linha do próprio número só aceita imagem de 20 a 80 px', () => {
    assert.equal(escolherFotoPropria([candidata('grande', { largura: 120, altura: 120 })]), null);
    assert.equal(escolherFotoPropria([candidata('pequena', { largura: 16, altura: 16 })]), null);
    assert.equal(escolherFotoPropria([candidata('limite-baixo', { largura: 20, altura: 20 })])?.nome, 'limite-baixo');
    assert.equal(escolherFotoPropria([candidata('limite-alto', { largura: 80, altura: 80 })])?.nome, 'limite-alto');
  });

  it('o ícone do static, mesmo mais embaixo que a foto do CDN, não é escolhido', () => {
    const icone = candidata('icone-static', { host: 'static.whatsapp.net', y: 990 });
    const fotoCdn = candidata('foto-cdn', { host: 'media-gru2-1.cdn.whatsapp.net', y: 967 });
    assert.equal(escolherFotoPropria([icone, fotoCdn])?.nome, 'foto-cdn');
    assert.equal(escolherFotoPropria([icone]), null);
  });

  it('entre duas fotos do mesmo lugar, vale a de maior y', () => {
    const acima = candidata('acima', { host: 'media-gru2-1.cdn.whatsapp.net', y: 264 });
    const abaixo = candidata('abaixo', { host: 'media-gru2-1.cdn.whatsapp.net', y: 967 });
    assert.equal(escolherFotoPropria([acima, abaixo])?.nome, 'abaixo');
    assert.equal(escolherFotoPropria([abaixo, acima])?.nome, 'abaixo');
  });

  it('retorna null quando a lista está vazia', () => {
    assert.equal(escolherFotoPropria([]), null);
  });

  it('a miniatura da última mensagem, mais à direita e mais embaixo na linha, não ganha do avatar', () => {
    const avatar = candidata('avatar', { deslocamentoNaLinha: 14, y: 20, largura: 49, altura: 49 });
    const miniatura = candidata('miniatura', { deslocamentoNaLinha: 300, y: 44, largura: 40, altura: 40 });
    assert.equal(escolherFotoPropria([miniatura, avatar])?.nome, 'avatar');
    assert.equal(escolherFotoPropria([miniatura]), null);
  });
});

describe('linhaEhDoProprioNumero', () => {
  it('reconhece a conversa consigo mesmo pelo final do nome, sem diferença de maiúscula ou espaço', () => {
    assert.equal(linhaEhDoProprioNumero('Jorge (você)'), true);
    assert.equal(linhaEhDoProprioNumero('Jorge (você) '), true);
    assert.equal(linhaEhDoProprioNumero('Jorge  (você)'), true);
    assert.equal(linhaEhDoProprioNumero('Jorge (Você)'), true);
    assert.equal(linhaEhDoProprioNumero('Jorge (you)'), true);
  });

  it('não reconhece contato comum, "(você)" no meio do nome nem só "Você"', () => {
    assert.equal(linhaEhDoProprioNumero('Maria Silva'), false);
    assert.equal(linhaEhDoProprioNumero('Maria (você) e eu'), false);
    assert.equal(linhaEhDoProprioNumero('Você'), false);
    assert.equal(linhaEhDoProprioNumero(''), false);
  });

  it('sem nome (ausente ou nulo) não é a linha do próprio número', () => {
    assert.equal(linhaEhDoProprioNumero(null), false);
    assert.equal(linhaEhDoProprioNumero(undefined), false);
  });
});

describe('origemDaFoto', () => {
  it('aceita só o prefixo exato do WhatsApp e devolve o host, sem caminho nem query', () => {
    const origem = origemDaFoto('https://pps.whatsapp.net/v/t61.24694-24/foto.jpg?oe=SEGREDO');
    assert.equal(origem, 'pps.whatsapp.net');
    assert.doesNotMatch(origem, /SEGREDO|foto\.jpg|t61/);
  });

  it('devolve blob: pelo tipo, sem o endereço', () => {
    assert.equal(origemDaFoto('blob:https://web.whatsapp.com/1f2e-3d4c'), 'blob:');
  });

  it('marca como outra origem o host parecido com o do WhatsApp', () => {
    assert.equal(origemDaFoto('https://pps.whatsapp.net.evil.com/foto.jpg'), 'pps.whatsapp.net.evil.com');
    assert.equal(origemDaFoto('https://pps.whatsapp.net:8443/foto.jpg'), 'outro:pps.whatsapp.net');
    assert.equal(origemDaFoto('BLOB:https://web.whatsapp.com/x'), 'outro:blob:');
  });

  it('devolve o host do CDN do WhatsApp, e marca como outra origem o mesmo host em http', () => {
    assert.equal(
      origemDaFoto('https://media-gru2-1.cdn.whatsapp.net/v/t61.24694-24/foto.jpg?oh=SEGREDO'),
      'media-gru2-1.cdn.whatsapp.net'
    );
    assert.equal(origemDaFoto('http://media-gru2-1.cdn.whatsapp.net/foto.jpg'), 'outro:media-gru2-1.cdn.whatsapp.net');
  });

  it('trata data:, ausência de endereço e host de outro site sem expor nada', () => {
    assert.equal(origemDaFoto('data:image/png;base64,AAAA'), 'data:');
    assert.equal(origemDaFoto(null), 'sem src');
    assert.equal(origemDaFoto('https://exemplo.com/foto.jpg?x=1'), 'exemplo.com');
  });
});

describe('formatarEstruturaDaPagina', () => {
  function estruturaDeTeste(extra: Partial<EstruturaCapturada> = {}): EstruturaCapturada {
    return {
      paineis: [
        { nome: 'lista de conversas (#pane-side)', caixa: { x: 0, y: 0, largura: 380, altura: 800 }, quantidade: 1 },
        { nome: 'conversa aberta (#main)', caixa: null, quantidade: 0 },
        { nome: 'barra esquerda (nav)', caixa: { x: 0, y: 0, largura: 72, altura: 800 }, quantidade: 2 },
      ],
      imagens: [],
      totalImagensCandidatas: 0,
      imagensNaLista: 0,
      imagensNaConversa: 0,
      imagensNoBotaoPerfil: 1,
      linhaDoProprioNumero: { encontrada: true, imagens: 1 },
      ...extra,
    };
  }

  it('mostra se cada painel existe, com posição arredondada, e a contagem quando há mais de um', () => {
    const texto = formatarEstruturaDaPagina(estruturaDeTeste());
    assert.ok(texto.includes('  lista de conversas (#pane-side): sim, x=0 y=0 largura=380 altura=800\n'));
    assert.ok(texto.includes('  conversa aberta (#main): não\n'));
    assert.ok(texto.includes('  barra esquerda (nav): sim, x=0 y=0 largura=72 altura=800, 2 elementos\n'));
  });

  it('lista cada imagem com tamanho, posição, origem e a cadeia de pais, sem class', () => {
    const texto = formatarEstruturaDaPagina(
      estruturaDeTeste({
        imagens: [
          {
            caixa: { x: 12, y: 20, largura: 40, altura: 40 },
            origem: 'pps.whatsapp.net',
            pais: [
              { tag: 'div', role: 'button', testid: 'menu-bar-userpic' },
              { tag: 'nav', role: null, testid: null },
            ],
          },
        ],
        totalImagensCandidatas: 1,
      })
    );
    assert.ok(texto.includes('  1. <img> 40x40 em x=12 y=20, origem=pps.whatsapp.net\n'));
    assert.ok(texto.includes('     pais: <div> role=button data-testid=menu-bar-userpic > <nav>\n'));
    assert.doesNotMatch(texto, /class/);
  });

  it('remove do data-testid dos pais a sequência de números (telefone)', () => {
    const texto = formatarEstruturaDaPagina(
      estruturaDeTeste({
        imagens: [
          {
            caixa: { x: 1, y: 1, largura: 30, altura: 30 },
            origem: 'blob:',
            pais: [{ tag: 'div', role: null, testid: 'contato-5511999998888' }],
          },
        ],
        totalImagensCandidatas: 1,
      })
    );
    assert.ok(texto.includes('data-testid=(removido)'));
    assert.doesNotMatch(texto, /5511999998888/);
  });

  it('conta as imagens que não couberam na lista e as da lista e da conversa', () => {
    const imagem = { caixa: { x: 1, y: 1, largura: 30, altura: 30 }, origem: 'blob:', pais: [] };
    const texto = formatarEstruturaDaPagina(
      estruturaDeTeste({ imagens: [imagem], totalImagensCandidatas: 4, imagensNaLista: 12, imagensNaConversa: 3 })
    );
    assert.ok(texto.includes('  Mais 3 imagem(ns) não listadas.\n'));
    assert.ok(texto.includes('Imagens na lista de conversas: 12. Imagens na conversa aberta: 3.'));
  });

  it('diz quando não há imagem candidata', () => {
    assert.ok(formatarEstruturaDaPagina(estruturaDeTeste()).includes('  Nenhuma.'));
  });

  it('mostra quantas imagens há no botão Perfil do menu lateral', () => {
    const texto = formatarEstruturaDaPagina(estruturaDeTeste({ imagensNoBotaoPerfil: 0 }));
    assert.ok(texto.includes('Botão Perfil do menu lateral (menu-bar-userpic): 0 imagem(ns).'));
  });

  it('diz se a linha do próprio número foi encontrada e quantas imagens tem, sem o nome', () => {
    const texto = formatarEstruturaDaPagina(estruturaDeTeste());
    assert.ok(
      texto.includes('Linha do próprio número na lista (nome termina com "(você)"): encontrada, com 1 imagem(ns).')
    );
    const semLinha = formatarEstruturaDaPagina(
      estruturaDeTeste({ linhaDoProprioNumero: { encontrada: false, imagens: 0 } })
    );
    assert.ok(semLinha.includes('(nome termina com "(você)"): não encontrada.'));
  });
});
