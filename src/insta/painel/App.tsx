import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Download, Info, LoaderCircle, LogIn, PanelRightClose, Plus, Settings, UserRound, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EstadoInsta } from '../nucleo/tipos';
import { AbasSecao } from '../../painel/componentes/AbasSecao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../../painel/componentes/Estados';
import { Button } from '../../painel/componentes/ui/button';
import { avisar } from '../../painel/lib/avisos';
import { DialogoNovaConta } from './componentes/DialogoNovaConta';
import { FaixaRecolhida } from './componentes/FaixaRecolhida';
import { MarcaInsta } from './componentes/MarcaInsta';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from './ponte';
import { TelaBaixar } from './telas/Baixar';
import { TelaConfiguracoes } from './telas/Configuracoes';
import { TelaSeguidores } from './telas/Seguidores';

type AbaPainel = 'seguidores' | 'baixar';
type TelaPainel = 'principal' | 'configuracoes';

const ABAS: { id: AbaPainel; rotulo: string; testid: string; icone: LucideIcon }[] = [
  { id: 'seguidores', rotulo: 'Seguidores', testid: 'aba-seguidores', icone: Users },
  { id: 'baixar', rotulo: 'Baixar', testid: 'aba-baixar', icone: Download },
];

/** Aba que usa a conta do Instagram: sem login, mostra a orientação de entrar na conta (sem chamar o processo principal). */
function AvisoSemLogin() {
  return (
    <div data-testid="sem-login-aba">
      <EstadoVazio
        icone={LogIn}
        titulo="Entre na sua conta para usar esta aba."
        texto="Entre na conta do Instagram na área ao lado. Depois do login, as ferramentas ficam disponíveis."
      />
    </div>
  );
}

/**
 * Painel à direita da janela: cabeçalho com a conta ativa, as abas de ferramentas e a tela Configurações (com a seção Contas).
 * Sem conta ativa, mostra o estado vazio com o botão Conectar conta. O painel recolhido vira uma faixa de 52 px.
 */
export function App() {
  const [estado, setEstado] = useState<EstadoInsta | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [tela, setTela] = useState<TelaPainel>('principal');
  const [aba, setAba] = useState<AbaPainel>('seguidores');
  const [recolhendo, setRecolhendo] = useState(false);
  const [novaContaAberta, setNovaContaAberta] = useState(false);

  const carregarEstado = useCallback(async () => {
    setErroCarga(null);
    const r = await resultadoSeguro(window.arthenaInsta.painel.estado());
    if (r.ok) setEstado(r.dados);
    else setErroCarga(r.erro);
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaInsta.eventos.aoMudarEstado((novo) => setEstado(novo));
    void carregarEstado();
    return cancelarEscuta;
  }, [carregarEstado]);

  // "+" da faixa de contas: o processo principal pede o diálogo de conta nova aqui no painel.
  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaInsta.eventos.aoPedirNovaConta(() => setNovaContaAberta(true));
  }, []);

  // Engrenagem da faixa de contas: abre as Configurações, na seção Contas.
  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaInsta.eventos.aoPedirGerenciarContas(() => setTela('configuracoes'));
  }, []);

  // A página pediu uma aba do painel (por exemplo, Baixar, pelo botão da própria página).
  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaInsta.eventos.aoPedirAba((nome) => {
      const destino = ABAS.find((item) => item.id === nome);
      if (!destino) return;
      setAba(destino.id);
      setTela('principal');
    });
  }, []);

  if (!pontePronta()) {
    return (
      <div className="app flex h-screen w-[360px] flex-col bg-background p-4 text-foreground">
        <p
          role="alert"
          className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive"
        >
          {MENSAGEM_SEM_PONTE}
        </p>
      </div>
    );
  }

  const contas = estado?.contas ?? [];
  const contaAtivaId = estado?.contaAtivaId ?? null;
  const contaAtiva = contas.find((conta) => conta.id === contaAtivaId) ?? null;
  const principal = tela === 'principal';

  async function recolherPainel(recolher: boolean) {
    if (recolhendo) return;
    setRecolhendo(true);
    const r = await resultadoSeguro(window.arthenaInsta.painel.recolher(recolher));
    setRecolhendo(false);
    if (r.ok) setEstado(r.dados);
    else avisar('erro', r.erro);
  }

  function aoMudarAba(id: string) {
    const destino = ABAS.find((item) => item.id === id);
    if (destino) setAba(destino.id);
  }

  if (estado?.recolhido) {
    return (
      <div className="app app--recolhido flex h-screen w-[52px] flex-col overflow-hidden border-l border-border bg-background text-foreground">
        <FaixaRecolhida onEstado={(novo) => setEstado(novo)} />
      </div>
    );
  }

  let conteudo: ReactNode;
  if (tela === 'configuracoes') {
    conteudo = <TelaConfiguracoes aoVoltar={() => setTela('principal')} />;
  } else if (erroCarga && !estado) {
    conteudo = <EstadoErro mensagem={erroCarga} onTentar={() => void carregarEstado()} testid="erro-carga-painel" />;
  } else if (!estado) {
    conteudo = (
      <div className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Carregando o painel...
        </p>
        <CarregandoLista linhas={2} />
      </div>
    );
  } else if (!contaAtiva) {
    conteudo =
      contas.length === 0 ? (
        <EstadoVazio
          icone={Users}
          titulo="Conecte uma conta do Instagram para começar."
          texto="Cada conta tem a própria sessão. Elas não se misturam."
          acao={
            <Button variante="primario" data-testid="botao-conectar-conta" onClick={() => setNovaContaAberta(true)}>
              <Plus className="size-3.5" aria-hidden="true" />
              Conectar conta
            </Button>
          }
        />
      ) : (
        <EstadoVazio icone={UserRound} titulo="Escolha uma conta na faixa à esquerda." />
      );
  } else {
    conteudo = (
      <div
        key={aba}
        role="tabpanel"
        id={`painel-${aba}`}
        aria-labelledby={`aba-${aba}`}
        className="flex min-w-0 flex-col gap-3 motion-safe:animate-[entrada-painel_220ms_ease-out]"
      >
        {aba === 'seguidores' ? <TelaSeguidores key={contaAtiva.id} contaId={contaAtiva.id} /> : null}
        {aba === 'baixar' ? (
          contaAtiva.logada ? <TelaBaixar key={contaAtiva.id} contaId={contaAtiva.id} /> : <AvisoSemLogin />
        ) : null}
      </div>
    );
  }

  return (
    <div className="app flex h-screen w-[360px] max-w-full flex-col overflow-hidden border-l border-border bg-background text-foreground">
      <DialogoNovaConta
        aberto={novaContaAberta}
        contas={contas}
        onFechar={() => setNovaContaAberta(false)}
        onConectada={(novo) => setEstado(novo)}
      />

      <header
        data-testid="cabecalho-app"
        className="vidro flex h-12 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-3"
      >
        <MarcaInsta tamanho={26} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] leading-tight font-semibold" data-testid="conta-atual">
            {contaAtiva ? contaAtiva.nome : 'Arthena Hub'}
          </p>
          {contaAtiva ? (
            <p className="truncate text-[11.5px] leading-tight text-muted-foreground">
              {contaAtiva.usuario
                ? `@${contaAtiva.usuario}`
                : contaAtiva.logada
                  ? 'Logada no Instagram'
                  : 'Sem login ainda'}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variante="fantasma"
            tamanho="icone"
            data-testid="botao-configuracoes"
            aria-label="Configurações"
            title="Configurações"
            onClick={() => setTela('configuracoes')}
          >
            <Settings />
          </Button>
          <Button
            variante="fantasma"
            tamanho="icone"
            data-testid="botao-recolher"
            aria-label="Recolher painel"
            title="Recolher painel"
            carregando={recolhendo}
            onClick={() => void recolherPainel(true)}
          >
            {recolhendo ? null : <PanelRightClose />}
          </Button>
        </div>
      </header>

      {principal && contaAtiva && !contaAtiva.logada ? (
        <p
          data-testid="dica-login"
          className="mx-3 mt-2.5 flex shrink-0 gap-2 rounded-[var(--radius)] border border-border bg-secondary/40 px-3 py-2.5 text-[12.5px] leading-snug"
        >
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>Entre na sua conta do Instagram na área ao lado. Depois do login, as ferramentas ficam disponíveis.</span>
        </p>
      ) : null}

      {principal && contaAtiva ? (
        <div className="shrink-0 px-3 pt-2.5 pb-2">
          <AbasSecao itens={ABAS} ativa={aba} onMudar={aoMudarAba} rotuloGrupo="Seções do painel" />
        </div>
      ) : null}

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-4">{conteudo}</main>

      <footer
        data-testid="rodape"
        className="vidro flex shrink-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-border px-3 py-2 text-[11.5px] text-muted-foreground"
      >
        <span className="break-words">Arthena Hub, por JM Ads (@jorgemaster.ads)</span>
      </footer>
    </div>
  );
}
