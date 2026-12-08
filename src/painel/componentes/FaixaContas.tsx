import { useEffect, useRef, useState } from 'react';
import { PanelRightClose, PanelRightOpen, Settings } from 'lucide-react';
import { fotoDaConta, hexDaCor, plataformaDaConta } from '../../core/contas';
import type { Conta, EstadoLayoutPainel, EstadoNaoLidas, EstadoPainel } from '../../core/tipos';
import { cn } from '../lib/utils';
import { avisar } from '../lib/avisos';
import { ehModoCompacto, useLayoutPainel } from '../lib/layout-painel';
import { pontePronta, resultadoSeguro } from '../ponte';
import { BotaoConectarNumero } from './BarraContas';
import { Button } from './ui/button';

function IconeWhatsapp({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2zm.01 1.67c4.54 0 8.24 3.7 8.24 8.24 0 2.2-.86 4.27-2.42 5.82a8.188 8.188 0 0 1-5.82 2.42c-1.42 0-2.81-.37-4.04-1.07l-.29-.17-3.11.82.83-3.03-.19-.3a8.16 8.16 0 0 1-1.25-4.48c0-4.54 3.7-8.24 8.24-8.24zm4.52 11.64c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.02-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.38-.44.13-.15.17-.25.25-.42.08-.17.04-.32-.02-.44-.06-.13-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.87.85-.87 2.08 0 1.22.89 2.41 1.02 2.58.13.17 1.76 2.68 4.26 3.76.59.26 1.06.41 1.42.53.6.19 1.15.16 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29z" />
    </svg>
  );
}

function IconeTelegram({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M22 2 2 9l8.2 3.4L13.6 22 22 2Z" />
    </svg>
  );
}

function IconeInstagram({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
    </svg>
  );
}

/**
 * Faixa de contas: a coluna à esquerda (64 px no modo largo e 48 px nos estreitos). Uma bolinha por número ou perfil
 * conectado, o botão de novo e a engrenagem. Nos modos vertical e celular, a coluna também tem o botão que abre a gaveta
 * do painel. É a única lista de contas do app: o painel não repete a lista.
 */
export function FaixaContas() {
  const [estado, setEstado] = useState<EstadoPainel | null>(null);
  const [naoLidas, setNaoLidas] = useState<EstadoNaoLidas | null>(null);
  const trocandoRef = useRef(false);
  const layout = useLayoutPainel();
  const compacto = ehModoCompacto(layout);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaZap.eventos.aoMudarEstado((novo) => setEstado(novo));
    void resultadoSeguro(window.arthenaZap.painel.estado()).then((r) => {
      if (r.ok) setEstado(r.dados);
      else avisar('erro', r.erro);
    });
    const cancelarNaoLidas = window.arthenaZap.eventos.aoMudarNaoLidas((novo) => setNaoLidas(novo));
    void resultadoSeguro(window.arthenaZap.naoLidas.obter()).then((r) => {
      if (r.ok) setNaoLidas(r.dados);
    });
    return () => {
      cancelarEscuta();
      cancelarNaoLidas();
    };
  }, []);

  async function ativar(id: string) {
    if (!estado || id === estado.contaAtivaId || trocandoRef.current) return;
    trocandoRef.current = true;
    try {
      const r = await resultadoSeguro(window.arthenaZap.contas.ativar(id));
      if (r.ok) setEstado(r.dados);
      else avisar('erro', r.erro);
    } finally {
      trocandoRef.current = false;
    }
  }

  async function abrirConfiguracoes() {
    const r = await resultadoSeguro(window.arthenaZap.painel.abrirConfiguracoes());
    if (!r.ok) avisar('erro', r.erro);
  }

  async function alternarGaveta(gaveta: EstadoLayoutPainel) {
    const r = await resultadoSeguro(window.arthenaZap.painel.gaveta(!gaveta.gavetaAberta));
    if (!r.ok) avisar('erro', r.erro);
  }

  const contas = estado?.contas ?? [];
  const contaAtivaEhTelegram = contas.some(
    (conta) => conta.id === estado?.contaAtivaId && plataformaDaConta(conta) === 'telegram',
  );

  const bolinhas = contas.map((conta) => {
    const ativa = conta.id === estado?.contaAtivaId;
    // Modo dormir: a página da conta foi fechada para liberar memória. Volta ao clicar.
    const dormindo = !ativa && (estado?.contasDormindo ?? []).includes(conta.id);
    const pendentes = naoLidas?.porConta[conta.id] ?? 0;
    const ehInstagram = conta.plataforma === 'instagram';
    const ehTelegram = plataformaDaConta(conta) === 'telegram';
    const rotulo = ehInstagram ? 'Instagram' : ehTelegram ? 'Telegram' : 'WhatsApp';
    const bgStyle = ehInstagram && !conta.fotoPerfil && !conta.fotoPersonalizada
      ? { background: 'linear-gradient(135deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%)' }
      : { background: hexDaCor(conta.cor) };

    return (
      <div key={conta.id} className="relative shrink-0">
        <button
          type="button"
          data-testid="botao-conta-trilho"
          data-conta-id={conta.id}
          data-dormindo={dormindo ? 'sim' : undefined}
          aria-label={dormindo ? `${conta.nome} (${rotulo}). Dormindo: clique para acordar` : `${conta.nome} (${rotulo})`}
          aria-pressed={ativa}
          title={dormindo ? `${conta.nome} (${rotulo})\nDormindo: clique para acordar` : `${conta.nome} (${rotulo})`}
          onClick={() => void ativar(conta.id)}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full text-[13px] font-semibold text-white outline-none transition-[filter,opacity] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-faixa',
            // Modos estreitos: a faixa tem 48 px, então a bolinha vai a 34 px (no largo, continua a 36 px).
            compacto ? 'size-[34px]' : 'size-9',
            dormindo && 'opacity-45 grayscale-[60%] hover:opacity-80',
            ativa && (ehInstagram
              ? 'ring-2 ring-pink-500 ring-offset-2 ring-offset-faixa'
              : ehTelegram
              ? 'ring-2 ring-sky-500 ring-offset-2 ring-offset-faixa'
              : 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-faixa')
          )}
          style={bgStyle}
        >
          <AvatarConta conta={conta} />
        </button>

        {/* Selo da plataforma no canto inferior direito */}
        <span
          className={cn(
            'pointer-events-none absolute -bottom-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full text-white ring-1 ring-faixa shadow-xs',
            ehInstagram
              ? 'bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888]'
              : ehTelegram
              ? 'bg-sky-500'
              : 'bg-[#25D366]'
          )}
          title={rotulo}
        >
          {ehInstagram ? <IconeInstagram className="size-2" /> : ehTelegram ? <IconeTelegram className="size-2" /> : <IconeWhatsapp className="size-2" />}
        </span>

        {/* Selo de notificações não lidas no canto superior direito */}
        {pendentes > 0 ? (
          <span
            data-testid="selo-nao-lidas"
            aria-label={`${pendentes} mensagens não lidas`}
            className={cn(
              'pointer-events-none absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-faixa',
              ehInstagram ? 'bg-pink-600' : ehTelegram ? 'bg-sky-600' : 'bg-emerald-500'
            )}
          >
            {pendentes > 99 ? '99+' : pendentes}
          </span>
        ) : null}
      </div>
    );
  });

  return (
    <div className="flex h-screen w-full flex-col items-center gap-2 overflow-hidden bg-faixa py-3 text-foreground">
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-1 [scrollbar-width:none]">
        {bolinhas}
      </div>
      {estado ? <BotaoConectarNumero compacto /> : null}
      <Button
        variante="fantasma"
        tamanho="icone"
        data-testid="botao-configuracoes"
        aria-label="Configurações"
        title="Configurações"
        onClick={() => void abrirConfiguracoes()}
      >
        <Settings />
      </Button>
      {compacto && layout !== null && !contaAtivaEhTelegram ? (
        <Button
          variante="fantasma"
          tamanho="icone"
          data-testid="botao-painel-gaveta"
          aria-label={layout.gavetaAberta ? 'Fechar painel do Arthena' : 'Abrir painel do Arthena'}
          title={layout.gavetaAberta ? 'Fechar painel do Arthena' : 'Abrir painel do Arthena'}
          onClick={() => void alternarGaveta(layout)}
        >
          {layout.gavetaAberta ? <PanelRightClose /> : <PanelRightOpen />}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Foto do número/perfil (a escolhida pelo usuário ou a da rede), em círculo. Sem foto, ou se a imagem falhar ao carregar,
 * mostra a inicial do nome.
 */
function AvatarConta({ conta }: { conta: Conta }) {
  const [fotoFalhou, setFotoFalhou] = useState<string | null>(null);
  const foto = fotoDaConta(conta);
  if (foto && foto !== fotoFalhou) {
    return (
      <img
        src={foto}
        alt={conta.nome}
        className="size-full rounded-full object-cover"
        onError={() => setFotoFalhou(foto)}
      />
    );
  }
  return <>{inicialDaConta(conta.nome)}</>;
}

function inicialDaConta(nome: string): string {
  const primeira = Array.from(nome.trim())[0];
  return primeira ? primeira.toUpperCase() : '?';
}
