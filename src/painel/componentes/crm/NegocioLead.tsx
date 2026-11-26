import { useCallback, useEffect, useMemo, useState } from 'react';
import { BadgeCheck, CircleDollarSign, Trophy, XCircle } from 'lucide-react';
import type { ColunaNegocio, LeadCrm, NegocioCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SkeletonLinhas } from './EstadosCrm';
import { formatarDataCrm, formatarValorCrm } from './formatar-crm';

interface PropsNegocioLead {
  contaId: string;
  lead: LeadCrm;
}

/** "1.234,56" ou "1234.56" para número. Vazio vira null; texto inválido vira NaN. */
function lerValor(texto: string): number | null {
  const limpo = texto.trim().replace(/[R$\s]/g, '');
  if (limpo === '') return null;
  const normal = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  return Number(normal);
}

function valorParaCampo(valor: number | null): string {
  return valor === null ? '' : String(valor).replace('.', ',');
}

/**
 * Negócio do contato no Kanban do CRM: coluna, valor, ganho ou perdido, e os pagamentos que o Nexus recebeu da
 * plataforma de venda. Salvar grava no CRM na hora (o clique em salvar é a confirmação).
 */
export function NegocioLead({ contaId, lead }: PropsNegocioLead) {
  const [dados, setDados] = useState<NegocioCrm | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [valor, setValor] = useState('');
  const [quadroId, setQuadroId] = useState<string | null>(null);
  const [colunaId, setColunaId] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  const preencher = useCallback(
    (novo: NegocioCrm) => {
      setDados(novo);
      const negocio = novo.negocio;
      const quadroPadrao = novo.quadros.find((q) => q.id === negocio?.quadroId) ?? novo.quadros[0] ?? null;
      setTitulo(negocio?.titulo ?? lead.nome);
      setValor(valorParaCampo(negocio?.valor ?? lead.valor));
      setQuadroId(quadroPadrao?.id ?? null);
      setColunaId(negocio?.colunaId ?? quadroPadrao?.colunas[0]?.id ?? null);
      setMotivo('');
    },
    [lead.nome, lead.valor],
  );

  useEffect(() => {
    let cancelado = false;
    setDados(null);
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.negocio(contaId, lead.id)).then((r) => {
      if (cancelado) return;
      if (r.ok) preencher(r.dados);
      else setErro(r.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, lead.id, tentativa, preencher]);

  const quadro = useMemo(() => dados?.quadros.find((q) => q.id === quadroId) ?? null, [dados, quadroId]);
  const colunaAtual: ColunaNegocio | null = quadro?.colunas.find((c) => c.id === colunaId) ?? null;
  const colunaGanha = quadro?.colunas.find((c) => c.tipo === 'ganha') ?? null;
  const colunaPerdida = quadro?.colunas.find((c) => c.tipo === 'perdida') ?? null;

  async function salvar(colunaDestino: string | null = colunaId) {
    if (dados === null || salvando) return;
    const numero = lerValor(valor);
    if (numero !== null && (!Number.isFinite(numero) || numero < 0)) {
      avisar('erro', 'Valor do negócio inválido. Use números, por exemplo 1997,00.');
      return;
    }
    if (titulo.trim() === '') {
      avisar('erro', 'Escreva um título para o negócio.');
      return;
    }
    const destino = quadro?.colunas.find((c) => c.id === colunaDestino) ?? null;
    if (destino?.tipo === 'perdida' && motivo.trim() === '') {
      avisar('erro', 'Conte o motivo da perda antes de marcar como perdido.');
      return;
    }
    setSalvando(true);
    const r = await resultadoSeguro(
      window.arthenaZap.crm.salvarNegocio(contaId, lead.id, {
        negocioId: dados.negocio?.id ?? null,
        titulo: titulo.trim(),
        valor: numero,
        quadroId,
        colunaId: colunaDestino,
        motivoPerda: destino?.tipo === 'perdida' ? motivo.trim() : null,
      }),
    );
    setSalvando(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    preencher(r.dados);
    avisar('sucesso', 'Negócio salvo no CRM.');
  }

  if (erro !== null) {
    return (
      <EstadoErro
        mensagem={erro}
        onTentar={() => setTentativa((n) => n + 1)}
        testid="crm-negocio-erro"
        testidTentar="crm-negocio-tentar"
      />
    );
  }
  if (dados === null) {
    return <SkeletonLinhas linhas={4} />;
  }

  const negocio = dados.negocio;
  const ganho = negocio?.ganhoEm != null;
  const perdido = negocio?.perdidoEm != null;
  const pagamentos = dados.pagamentos;

  return (
    <section data-testid="crm-lead-negocio" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[-0.01em]">
          <CircleDollarSign className="size-4 text-primary" aria-hidden="true" />
          Negócio no Kanban
        </h3>
        {negocio === null ? (
          <Badge variante="neutro">Sem negócio</Badge>
        ) : ganho ? (
          <Badge variante="sucesso">Ganho</Badge>
        ) : perdido ? (
          <Badge variante="perigo">Perdido</Badge>
        ) : (
          <Badge variante="neutro">Aberto</Badge>
        )}
      </div>

      <div
        data-testid="crm-negocio-pagamento"
        className={cn(
          'flex items-start gap-2 rounded-[var(--radius)] border px-3 py-2 text-[12.5px] leading-snug',
          pagamentos.aprovados > 0 ? 'border-success/40 text-foreground' : 'border-border text-muted-foreground',
        )}
      >
        <BadgeCheck
          className={cn('mt-0.5 size-4 shrink-0', pagamentos.aprovados > 0 ? 'text-success' : 'text-muted-foreground')}
          aria-hidden="true"
        />
        <div className="flex flex-col gap-0.5">
          {pagamentos.aprovados > 0 ? (
            <>
              <strong className="font-semibold">
                Pagou {formatarValorCrm(pagamentos.receitaBrl)} ({pagamentos.aprovados}{' '}
                {pagamentos.aprovados === 1 ? 'compra aprovada' : 'compras aprovadas'})
              </strong>
              {pagamentos.itens
                .filter((item) => item.status === 'approved')
                .slice(0, 3)
                .map((item, indice) => (
                  <span key={`${item.produto}-${indice}`} className="text-muted-foreground">
                    {item.produto} · {formatarValorCrm(item.valor)}
                    {item.metodo ? ` · ${item.metodo}` : ''} · {formatarDataCrm(item.data)}
                  </span>
                ))}
            </>
          ) : (
            <span>Nenhuma compra aprovada no Nexus para este contato. O pagamento chega sozinho da plataforma de venda.</span>
          )}
        </div>
      </div>

      <CampoTexto
        id="campo-negocio-titulo"
        data-testid="campo-negocio-titulo"
        rotulo="Título do negócio"
        valor={titulo}
        maxLength={120}
        onChange={setTitulo}
      />
      <CampoTexto
        id="campo-negocio-valor"
        data-testid="campo-negocio-valor"
        rotulo="Valor do negócio (R$)"
        placeholder="1997,00"
        valor={valor}
        maxLength={16}
        onChange={setValor}
      />

      {dados.quadros.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">Este projeto ainda não tem quadro de negócios no Nexus.</p>
      ) : (
        <>
          {dados.quadros.length > 1 && negocio === null ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campo-negocio-quadro">Quadro</Label>
              <Select
                value={quadroId ?? undefined}
                onValueChange={(id) => {
                  setQuadroId(id);
                  setColunaId(dados.quadros.find((q) => q.id === id)?.colunas[0]?.id ?? null);
                }}
              >
                <SelectTrigger id="campo-negocio-quadro" data-testid="campo-negocio-quadro">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dados.quadros.map((q) => (
                    <SelectItem key={q.id} value={q.id}>
                      {q.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="campo-negocio-coluna">Coluna do Kanban{quadro ? ` (${quadro.nome})` : ''}</Label>
            <Select value={colunaId ?? undefined} onValueChange={setColunaId}>
              <SelectTrigger id="campo-negocio-coluna" data-testid="campo-negocio-coluna">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(quadro?.colunas ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                    {c.tipo === 'ganha' ? ' ✓' : c.tipo === 'perdida' ? ' ✗' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {colunaAtual?.tipo === 'perdida' ? (
            <CampoTexto
              id="campo-negocio-motivo"
              data-testid="campo-negocio-motivo"
              rotulo="Motivo da perda"
              valor={motivo}
              maxLength={200}
              onChange={setMotivo}
            />
          ) : null}
        </>
      )}

      {negocio?.ganhoEm ? (
        <p className="text-[12px] text-muted-foreground">Fechado como ganho em {formatarDataCrm(negocio.ganhoEm)}.</p>
      ) : null}
      {negocio?.perdidoEm ? (
        <p className="text-[12px] text-muted-foreground">Marcado como perdido em {formatarDataCrm(negocio.perdidoEm)}.</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          variante="primario"
          data-testid="crm-negocio-salvar"
          carregando={salvando}
          disabled={dados.quadros.length === 0}
          onClick={() => void salvar()}
        >
          {negocio === null ? 'Criar negócio' : 'Salvar negócio'}
        </Button>
        {colunaGanha !== null && !ganho ? (
          <Button
            variante="contorno"
            data-testid="crm-negocio-ganho"
            disabled={salvando}
            onClick={() => {
              setColunaId(colunaGanha.id);
              void salvar(colunaGanha.id);
            }}
          >
            <Trophy className="size-4 text-success" aria-hidden="true" />
            Cliente fechado
          </Button>
        ) : null}
        {colunaPerdida !== null && !perdido ? (
          <Button
            variante="contorno"
            data-testid="crm-negocio-perdido"
            disabled={salvando}
            onClick={() => setColunaId(colunaPerdida.id)}
          >
            <XCircle className="size-4 text-destructive" aria-hidden="true" />
            Perdido
          </Button>
        ) : null}
      </div>
    </section>
  );
}
