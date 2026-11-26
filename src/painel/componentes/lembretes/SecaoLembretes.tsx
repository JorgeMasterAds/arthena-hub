import { useEffect, useRef, useState } from 'react';
import { BellRing, Plus } from 'lucide-react';
import type { PedidoLembrete } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { CartaoLuz } from '../efeitos/cartao-luz';
import { ContadorAnimado } from '../efeitos/contador';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { FormularioLembrete } from './FormularioLembrete';
import { ListaLembretes } from './ListaLembretes';
import { consumirPedidoDeLembrete, ouvirPedidosDeLembrete } from './pedidosDeLembrete';
import { useLembretes } from './useLembretes';

interface PropsSecaoLembretes {
  contaId: string;
  contatoAberto?: string | null;
}

/** Seção "Lembretes de retorno" da aba Notas: criar pelo formulário, concluir e excluir. */
export function SecaoLembretes({ contaId, contatoAberto }: PropsSecaoLembretes) {
  const lembretes = useLembretes(contaId);
  const [formularioAberto, setFormularioAberto] = useState(false);
  const [contatoInicial, setContatoInicial] = useState('');
  const [versaoFormulario, setVersaoFormulario] = useState(0);
  const secaoRef = useRef<HTMLDivElement>(null);
  const contaRef = useRef(contaId);

  useEffect(() => {
    contaRef.current = contaId;
  }, [contaId]);

  // Pedido do menu de botão direito: abre o formulário com o contato já preenchido.
  useEffect(() => {
    function abrirComPedido(pedido: PedidoLembrete | null): void {
      if (pedido !== null && pedido.contaId !== contaRef.current) {
        avisar('info', 'Esse pedido veio de outra conta. Troque para ela e tente de novo.');
        return;
      }
      setContatoInicial(pedido?.contato ?? '');
      setVersaoFormulario((numero) => numero + 1);
      setFormularioAberto(true);
      window.requestAnimationFrame(() => {
        secaoRef.current?.scrollIntoView({ block: 'nearest' });
      });
    }
    // Pedido que chegou com a aba fechada fica guardado: entrega agora, ao abrir a aba.
    const guardado = consumirPedidoDeLembrete();
    if (guardado !== null) abrirComPedido(guardado.pedido);
    return ouvirPedidosDeLembrete(abrirComPedido);
  }, []);

  function abrirFormularioVazio(): void {
    setContatoInicial(contatoAberto ?? '');
    setVersaoFormulario((numero) => numero + 1);
    setFormularioAberto(true);
  }

  async function concluir(id: string): Promise<void> {
    const resultado = await lembretes.concluir(id);
    if (resultado.ok) avisar('sucesso', 'Retorno marcado como concluído.');
    else avisar('erro', resultado.erro);
  }

  const total = lembretes.lista.length;

  return (
    <div ref={secaoRef} data-testid="lembretes-secao">
      <CartaoLuz className="flex min-w-0 flex-col gap-3 p-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Lembretes de retorno</h2>
            <Badge variante="neutro" data-testid="lembretes-contagem">
              <ContadorAnimado valor={total} />
            </Badge>
          </div>
          {!formularioAberto ? (
            <Button variante="primario" tamanho="pequeno" onClick={abrirFormularioVazio} data-testid="lembrete-novo">
              <Plus className="size-3.5" aria-hidden="true" />
              Novo lembrete
            </Button>
          ) : null}
        </div>
        <p className="text-[12px] leading-snug text-muted-foreground">
          O aviso do sistema aparece na hora do retorno. Clicar nele abre o contato.
        </p>
        {formularioAberto ? (
          <FormularioLembrete
            key={versaoFormulario}
            contaId={contaId}
            contatoInicial={contatoInicial}
            criar={lembretes.criar}
            onCriado={() => setFormularioAberto(false)}
            onCancelar={() => setFormularioAberto(false)}
          />
        ) : null}
        {lembretes.situacao === 'erro' && total === 0 ? (
          <EstadoErro
            mensagem={lembretes.erro ?? 'Não consegui ler os lembretes.'}
            onTentar={() => void lembretes.carregar()}
            testidTentar="lembretes-tentar"
          />
        ) : null}
        {lembretes.situacao === 'carregando' && total === 0 ? <CarregandoLista linhas={2} /> : null}
        {lembretes.situacao === 'pronto' && total === 0 ? (
          <EstadoVazio
            className="px-2 py-4"
            icone={BellRing}
            titulo="Nenhum retorno agendado."
            texto="Crie um lembrete para não esquecer de voltar a falar com um contato."
          />
        ) : null}
        {total > 0 ? (
          <ListaLembretes
            lembretes={lembretes.lista}
            ocupados={lembretes.ocupados}
            onConcluir={(id) => void concluir(id)}
            onExcluir={lembretes.excluir}
          />
        ) : null}
      </CartaoLuz>
    </div>
  );
}
