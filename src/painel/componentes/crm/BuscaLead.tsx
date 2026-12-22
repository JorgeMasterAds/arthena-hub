import { useState } from 'react';
import type { FormEvent } from 'react';
import { Search } from 'lucide-react';
import type { LeadCrm } from '../../../core/tipos';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { formatarTelefoneCrm } from './formatar-crm';

/** Menor texto aceito na busca manual. */
const MINIMO_BUSCA = 2;

interface PropsBuscaLead {
  contaId: string;
  onEscolher(lead: LeadCrm): void;
  /** Conta sem projeto: a escolha do projeto abre. */
  onSemProjeto?(): void;
}

/** Busca manual por nome ou telefone, para quando a conversa aberta não tem lead no CRM. */
export function BuscaLead({ contaId, onEscolher, onSemProjeto }: PropsBuscaLead) {
  const [texto, setTexto] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [ultimoTermo, setUltimoTermo] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState<LeadCrm[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [emAndamento, setEmAndamento] = useState(false);

  async function buscar(termo: string): Promise<void> {
    if (emAndamento) return;
    setEmAndamento(true);
    setBuscando(true);
    setErro(null);
    setUltimoTermo(termo);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.buscar(contaId, termo));
    setEmAndamento(false);
    setBuscando(false);
    if (resultado.ok) {
      setResultados(resultado.dados);
    } else {
      setResultados(null);
      if (resultado.codigo === 'SEM_PROJETO') onSemProjeto?.();
      setErro(resultado.erro);
    }
  }

  function enviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    const termo = texto.trim();
    if (termo.length < MINIMO_BUSCA) {
      setAviso(`Digite pelo menos ${MINIMO_BUSCA} caracteres para buscar.`);
      return;
    }
    setAviso(null);
    void buscar(termo);
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-2.5">
        <CampoTexto
          id="crm-busca-lead"
          data-testid="crm-buscar-lead"
          rotulo="Buscar por nome ou telefone"
          placeholder="Ex.: Maria ou 11 91234"
          valor={texto}
          onChange={(valor) => {
            setTexto(valor);
            setAviso(null);
          }}
          erro={aviso}
          desabilitado={buscando}
        />
        <div className="flex justify-end">
          <Button type="submit" variante="secundario" carregando={buscando} data-testid="crm-buscar-botao">
            {buscando ? null : <Search className="size-3.5" aria-hidden="true" />}
            Buscar
          </Button>
        </div>
      </form>
      {erro !== null ? (
        <EstadoErro mensagem={erro} onTentar={() => void buscar(ultimoTermo)} testidTentar="crm-tentar-busca" />
      ) : null}
      {resultados !== null && resultados.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhum lead encontrado com esse texto.</p>
      ) : null}
      {resultados !== null && resultados.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-[12px] text-muted-foreground">Escolha o lead certo para ver o cartão dele.</p>
          <ul
            data-testid="crm-busca-resultados"
            className="flex flex-col divide-y divide-border overflow-hidden rounded-[var(--radius)] border border-border"
          >
            {resultados.map((lead) => (
              <li key={lead.id}>
                <button
                  type="button"
                  data-testid="crm-busca-resultado"
                  onClick={() => onEscolher(lead)}
                  className="flex w-full min-w-0 cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="truncate text-[13px] font-medium">{lead.nome}</span>
                  <span className="truncate text-[12px] tabular-nums text-muted-foreground">
                    {formatarTelefoneCrm(lead.telefone)}
                    {lead.colunaNome !== null ? ` · ${lead.colunaNome}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
