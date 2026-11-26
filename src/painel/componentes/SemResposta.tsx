import { useEffect, useState } from 'react';
import type { Conta, EstadoSemResposta, ItemSemResposta } from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { pontePronta, resultadoSeguro } from '../ponte';
import { CartaoLuz } from './efeitos/cartao-luz';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

/**
 * Chip "Sem resposta · N" do painel: conversas individuais de todas as contas em que a última mensagem é do contato e
 * já passaram de 2 horas. Clicar mostra a lista, da mais antiga para a mais nova. Clicar numa linha abre a conversa na
 * conta dela. Nada é enviado: a página só clica na linha.
 */
export function SemResposta({ contas }: { contas: Conta[] }) {
  const [estado, setEstado] = useState<EstadoSemResposta | null>(null);
  const [aberta, setAberta] = useState(false);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaZap.eventos.aoMudarSemResposta((novo) => setEstado(novo));
    void resultadoSeguro(window.arthenaZap.semResposta.obter()).then((r) => {
      if (r.ok) setEstado(r.dados);
    });
    return cancelarEscuta;
  }, []);

  async function abrir(item: ItemSemResposta) {
    if (item.contaId === undefined) return;
    const r = await resultadoSeguro(window.arthenaZap.semResposta.abrir(item.contaId, item.nome, item.telefone));
    if (r.ok) setAberta(false);
    else avisar('erro', r.erro);
  }

  const itens = estado?.itens ?? [];
  // Com mais de uma conta, cada linha diz de qual conta é a conversa.
  const mostrarConta = contas.length > 1;

  return (
    <div className="flex flex-col gap-2" data-testid="sem-resposta">
      <Button
        variante="secundario"
        tamanho="pequeno"
        aria-expanded={aberta}
        aria-controls={aberta ? 'lista-sem-resposta' : undefined}
        data-testid="chip-sem-resposta"
        className="self-start"
        onClick={() => setAberta((atual) => !atual)}
      >
        <Badge variante={itens.length > 0 ? 'perigo' : 'neutro'}>Sem resposta · {itens.length}</Badge>
      </Button>
      {aberta ? (
        <CartaoLuz id="lista-sem-resposta" className="p-2" data-testid="lista-sem-resposta">
          {itens.length === 0 ? (
            <p className="px-2 py-3 text-[12.5px] text-muted-foreground">Nenhuma conversa sem resposta há 2 h ou mais.</p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto" aria-label="Conversas sem resposta">
              {itens.map((item, indice) => (
                <li key={`${indice}-${item.contaId ?? ''}-${item.nome}`}>
                  <button
                    type="button"
                    data-testid="item-sem-resposta"
                    onClick={() => void abrir(item)}
                    className="flex w-full min-w-0 flex-col gap-0.5 rounded-[var(--radius)] px-2 py-1.5 text-left hover:bg-accent"
                  >
                    <span className="flex w-full min-w-0 items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.nome}</span>
                      {mostrarConta ? (
                        <span className="max-w-[45%] shrink-0 truncate text-[11px] text-muted-foreground">
                          {contas.find((conta) => conta.id === item.contaId)?.nome ?? ''}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[11.5px] text-muted-foreground">Última mensagem: {item.rotuloHora}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CartaoLuz>
      ) : null}
    </div>
  );
}
