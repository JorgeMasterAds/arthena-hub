import { useEffect, useState } from 'react';
import { Plus, Settings } from 'lucide-react';
import { fotoDaConta } from '../../../core/contas';
import type { EstadoInsta } from '../../nucleo/tipos';
import { cn } from '../../../painel/lib/utils';
import { avisar } from '../../../painel/lib/avisos';
import { Button } from '../../../painel/componentes/ui/button';
import { pontePronta, resultadoSeguro } from '../ponte';
import { AvatarConta } from './AvatarConta';

/**
 * Faixa de contas à esquerda da janela (64 px): uma bolinha por conta do Instagram, o botão de conta nova e a
 * engrenagem (abre as Configurações, na seção Contas). É a única lista de contas na janela do trilho; o painel mostra só a conta ativa.
 */
export function FaixaContas() {
  const [estado, setEstado] = useState<EstadoInsta | null>(null);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaInsta.eventos.aoMudarEstado((novo) => setEstado(novo));
    void resultadoSeguro(window.arthenaInsta.painel.estado()).then((r) => {
      if (r.ok) setEstado(r.dados);
      else avisar('erro', r.erro);
    });
    return cancelarEscuta;
  }, []);

  async function ativar(id: string) {
    if (!estado || id === estado.contaAtivaId) return;
    const r = await resultadoSeguro(window.arthenaInsta.contas.ativar(id));
    if (r.ok) setEstado(r.dados);
    else avisar('erro', r.erro);
  }

  async function abrirNovaConta() {
    const r = await resultadoSeguro(window.arthenaInsta.painel.abrirNovaConta());
    if (!r.ok) avisar('erro', r.erro);
  }

  async function abrirGerenciarContas() {
    const r = await resultadoSeguro(window.arthenaInsta.painel.abrirGerenciarContas());
    if (!r.ok) avisar('erro', r.erro);
  }

  const contas = estado?.contas ?? [];

  return (
    <div className="flex h-screen w-full flex-col items-center gap-2 overflow-hidden bg-background py-3 text-foreground">
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-1 [scrollbar-width:none]">
        {contas.map((conta) => {
          const ativa = conta.id === estado?.contaAtivaId;
          const naoLidas = estado?.naoLidas?.[conta.id] ?? 0;
          return (
            <div key={conta.id} className="relative shrink-0">
              <button
                type="button"
                data-testid="botao-conta-trilho"
                data-conta-id={conta.id}
                aria-label={conta.nome}
                aria-pressed={ativa}
                title={conta.nome}
                onClick={() => void ativar(conta.id)}
                className={cn(
                  'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:hover:-translate-y-px',
                  ativa && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
                )}
              >
                <AvatarConta nome={conta.nome} foto={fotoDaConta(conta)} className="size-full" />
              </button>
              {naoLidas > 0 ? (
                <span
                  data-testid="selo-nao-lidas"
                  aria-label={`${naoLidas} avisos não lidos`}
                  className="pointer-events-none absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-bold text-primary-foreground ring-2 ring-background"
                >
                  {naoLidas > 99 ? '99+' : naoLidas}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <Button
        variante="primario"
        tamanho="icone"
        data-testid="botao-nova-conta-trilho"
        aria-label="Conectar conta"
        title="Conectar conta"
        onClick={() => void abrirNovaConta()}
      >
        <Plus />
      </Button>
      <Button
        variante="fantasma"
        tamanho="icone"
        data-testid="botao-gerenciar-contas-trilho"
        aria-label="Configurações"
        title="Configurações"
        onClick={() => void abrirGerenciarContas()}
      >
        <Settings />
      </Button>
    </div>
  );
}
