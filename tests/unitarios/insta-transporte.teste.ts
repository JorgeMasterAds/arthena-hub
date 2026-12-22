import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import { APP_ID_WEB, erroDaResposta, montarScriptFetch, respostaDaPagina } from '../../src/insta/nucleo/api-instagram';

const CAMINHO = '/api/v1/users/42/info/';

interface ChamadaFalsa {
  url: string;
  opcoes: { method: string; credentials: string; headers: Record<string, string> };
}

interface ResultadoDaPagina {
  status: number;
  url: string;
  texto: string;
}

function erroDeCodigo(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

/** Copia para o realm deste teste. Objetos criados dentro do vm têm outro Object.prototype e falhariam no deepEqual. */
function paraTeste<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor)) as T;
}

/**
 * Página falsa para o script: document.cookie, sessionStorage e um fetch que anota a chamada.
 * A resposta traz o cabeçalho x-ig-set-www-claim quando o teste pede.
 */
function paginaFalsa(opcoes: { cookie?: string; claimNaPagina?: string | null } = {}) {
  const chamadas: ChamadaFalsa[] = [];
  let claimNaPagina: string | null = opcoes.claimNaPagina ?? null;
  let claimNaResposta: string | null = null;
  const contexto: Record<string, unknown> = {
    document: { cookie: opcoes.cookie ?? '' },
    sessionStorage: { getItem: (chave: string) => (chave === 'www-claim-v2' ? claimNaPagina : null) },
    AbortSignal,
    fetch: async (url: string, opcoesDaChamada: ChamadaFalsa['opcoes']) => {
      chamadas.push({ url, opcoes: opcoesDaChamada });
      return {
        status: 200,
        url: `https://www.instagram.com${url}`,
        headers: { get: (nome: string) => (nome === 'x-ig-set-www-claim' ? claimNaResposta : null) },
        text: async () => '{"user":{"pk":42}}'
      };
    }
  };
  createContext(contexto);
  return {
    contexto,
    chamadas,
    definirClaimNaResposta: (valor: string | null) => {
      claimNaResposta = valor;
    },
    definirClaimNaPagina: (valor: string | null) => {
      claimNaPagina = valor;
    },
    rodar: (script: string): Promise<ResultadoDaPagina> => runInContext(script, contexto) as Promise<ResultadoDaPagina>
  };
}

describe('script que chama a API dentro da página da conta', () => {
  it('chama o caminho exato, com credenciais do site e os cabeçalhos do app', async () => {
    const pagina = paginaFalsa({ cookie: 'mid=abc; csrftoken=TOKEN123; ds_user_id=42', claimNaPagina: 'hmac.CLAIM' });
    const resultado = await pagina.rodar(montarScriptFetch(CAMINHO));

    assert.equal(pagina.chamadas.length, 1);
    const chamada = pagina.chamadas[0];
    assert.equal(chamada.url, CAMINHO);
    assert.equal(chamada.opcoes.method, 'GET');
    assert.equal(chamada.opcoes.credentials, 'include');
    // Sem Referer nem User-Agent: a própria página do navegador já manda esses cabeçalhos.
    assert.deepEqual(paraTeste(chamada.opcoes.headers), {
      Accept: '*/*',
      'X-IG-App-ID': APP_ID_WEB,
      'X-ASBD-ID': '359341',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRFToken': 'TOKEN123',
      'X-IG-WWW-Claim': 'hmac.CLAIM'
    });
    assert.deepEqual(paraTeste(resultado), {
      status: 200,
      url: `https://www.instagram.com${CAMINHO}`,
      texto: '{"user":{"pk":42}}'
    });
  });

  it('escapa o caminho: aspas, crase, ${...} e </script> viram texto, nunca código', async () => {
    const perigoso = "/api/v1/x/');globalThis.injetado=1;//\"`${0}</script>";
    const pagina = paginaFalsa();
    await pagina.rodar(montarScriptFetch(perigoso));

    assert.equal(pagina.chamadas[0].url, perigoso);
    assert.equal(pagina.contexto.injetado, undefined);
  });

  it('caminho fora de /api/v1/ é recusado antes de qualquer chamada', () => {
    for (const ruim of ['https://evil.example/api/v1/x', '/accounts/login/', '/api/v1/../../accounts/', '/api/v1/x y', '/api/v1/x\n']) {
      assert.throws(() => montarScriptFetch(ruim), erroDeCodigo('IG_CAMINHO'), `aceitou ${JSON.stringify(ruim)}`);
    }
  });

  it('%2e em qualquer caixa é recusado: a URL trata como ponto e o caminho sairia de /api/v1/', () => {
    const ruins = [
      '/api/v1/%2e%2e/accounts/',
      '/api/v1/%2E%2E/accounts/',
      '/api/v1/%2E%2e/accounts/',
      '/api/v1/.%2e/accounts/',
      '/api/v1/%2e./accounts/'
    ];
    for (const ruim of ruins) {
      assert.throws(() => montarScriptFetch(ruim), erroDeCodigo('IG_CAMINHO'), `aceitou ${JSON.stringify(ruim)}`);
    }
  });

  it('o claim vem da página; sem ele, usa o último x-ig-set-www-claim visto; sem nada, manda 0', async () => {
    const pagina = paginaFalsa();
    pagina.definirClaimNaResposta('hmac.VISTO');
    await pagina.rodar(montarScriptFetch(CAMINHO));
    await pagina.rodar(montarScriptFetch(CAMINHO));
    assert.equal(pagina.chamadas[0].opcoes.headers['X-IG-WWW-Claim'], '0');
    assert.equal(pagina.chamadas[1].opcoes.headers['X-IG-WWW-Claim'], 'hmac.VISTO');

    pagina.definirClaimNaPagina('hmac.DA-PAGINA');
    await pagina.rodar(montarScriptFetch(CAMINHO));
    assert.equal(pagina.chamadas[2].opcoes.headers['X-IG-WWW-Claim'], 'hmac.DA-PAGINA');
  });

  it('sem cookie csrftoken, não manda X-CSRFToken', async () => {
    const pagina = paginaFalsa({ cookie: 'mid=abc' });
    await pagina.rodar(montarScriptFetch(CAMINHO));
    assert.equal('X-CSRFToken' in pagina.chamadas[0].opcoes.headers, false);
  });
});

describe('leitura da resposta que a página devolve', () => {
  it('lê o JSON do corpo', () => {
    assert.deepEqual(respostaDaPagina({ status: 200, url: `https://www.instagram.com${CAMINHO}`, texto: '{"user":{"pk":42}}' }), {
      status: 200,
      json: { user: { pk: 42 } }
    });
  });

  it('corpo que não é JSON vira json nulo', () => {
    assert.deepEqual(respostaDaPagina({ status: 400, url: `https://www.instagram.com${CAMINHO}`, texto: '<html>' }), {
      status: 400,
      json: null
    });
  });

  it('redirecionamento para o login vira 401, ou seja, conta não logada', () => {
    const resposta = respostaDaPagina({ status: 200, url: 'https://www.instagram.com/accounts/login/?next=%2F', texto: '<html>' });
    assert.equal(resposta.status, 401);
    assert.equal(erroDaResposta(resposta)?.codigo, 'IG_NAO_LOGADO');
  });

  it('resposta da página fora do formato vira erro de rede', () => {
    assert.throws(() => respostaDaPagina(null), erroDeCodigo('IG_REDE'));
    assert.throws(() => respostaDaPagina({ status: '200', url: '', texto: '' }), erroDeCodigo('IG_REDE'));
  });
});

describe('mapeamento das respostas do Instagram', () => {
  const MENSAGEM_DE_ESPERA = 'O Instagram pediu para esperar um pouco. Aguarde alguns minutos antes de tentar de novo.';

  it('pedido de espera (400 com "wait a few minutes") vira IG_LIMITE com a mensagem de espera', () => {
    const erro = erroDaResposta({ status: 400, json: { message: 'Please wait a few minutes before you try again.' } });
    assert.equal(erro?.codigo, 'IG_LIMITE');
    assert.equal(erro?.message, MENSAGEM_DE_ESPERA);
  });

  it('429 vira IG_LIMITE', () => {
    assert.equal(erroDaResposta({ status: 429, json: null })?.codigo, 'IG_LIMITE');
  });

  it('400 sem pedido de espera vira IG_FALHA com o status na mensagem', () => {
    const erro = erroDaResposta({ status: 400, json: { message: 'useragent mismatch' } });
    assert.equal(erro?.codigo, 'IG_FALHA');
    assert.match(erro?.message ?? '', /\(400\)/);
  });

  it('401 e login_required viram IG_NAO_LOGADO', () => {
    assert.equal(erroDaResposta({ status: 401, json: null })?.codigo, 'IG_NAO_LOGADO');
    assert.equal(erroDaResposta({ status: 200, json: { require_login: true } })?.codigo, 'IG_NAO_LOGADO');
  });

  it('403 vira IG_NEGADO', () => {
    assert.equal(erroDaResposta({ status: 403, json: null })?.codigo, 'IG_NEGADO');
  });

  it('sucesso sem JSON vira IG_FORMATO, e sucesso com objeto não é erro', () => {
    assert.equal(erroDaResposta({ status: 200, json: null })?.codigo, 'IG_FORMATO');
    assert.equal(erroDaResposta({ status: 200, json: { user: {} } }), null);
  });
});
