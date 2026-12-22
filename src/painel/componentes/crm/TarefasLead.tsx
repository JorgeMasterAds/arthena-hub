import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, ListTodo } from 'lucide-react';
import type { PrioridadeTarefa, TarefaCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SkeletonLinhas } from './EstadosCrm';

interface PropsTarefasLead {
  contaId: string;
  leadId: string;
}

const PRIORIDADES: { valor: PrioridadeTarefa; rotulo: string }[] = [
  { valor: 'baixa', rotulo: 'Baixa' },
  { valor: 'normal', rotulo: 'Normal' },
  { valor: 'alta', rotulo: 'Alta' },
  { valor: 'urgente', rotulo: 'Urgente' },
];

/** Tarefas do contato no CRM (retornar, enviar proposta…). Criar grava no quadro de tarefas do Nexus na hora. */
export function TarefasLead({ contaId, leadId }: PropsTarefasLead) {
  const [tarefas, setTarefas] = useState<TarefaCrm[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [prazo, setPrazo] = useState('');
  const [prioridade, setPrioridade] = useState<PrioridadeTarefa>('normal');
  const [salvando, setSalvando] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  const carregar = useCallback(() => setTentativa((n) => n + 1), []);

  useEffect(() => {
    let cancelado = false;
    setTarefas(null);
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.tarefas(contaId, leadId)).then((r) => {
      if (cancelado) return;
      if (r.ok) setTarefas(r.dados);
      else setErro(r.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, leadId, tentativa]);

  async function criar() {
    if (salvando) return;
    if (titulo.trim() === '') {
      avisar('erro', 'Escreva o título da tarefa.');
      return;
    }
    setSalvando(true);
    const r = await resultadoSeguro(
      window.arthenaZap.crm.criarTarefa(contaId, leadId, {
        titulo: titulo.trim(),
        prazo: prazo === '' ? null : prazo,
        prioridade,
      }),
    );
    setSalvando(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    // A criação devolve a lista atualizada: se a lista tinha falhado ao abrir, o aviso de erro sai e ela aparece.
    setErro(null);
    setTarefas(r.dados);
    setTitulo('');
    setPrazo('');
    setPrioridade('normal');
    avisar('sucesso', 'Tarefa criada no CRM.');
  }

  return (
    <section data-testid="crm-lead-tarefas" className="flex flex-col gap-3">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[-0.01em]">
        <ListTodo className="size-4 text-primary" aria-hidden="true" />
        Tarefas do contato
      </h3>

      {erro !== null ? (
        <EstadoErro mensagem={erro} onTentar={carregar} testid="crm-tarefas-erro" testidTentar="crm-tarefas-tentar" />
      ) : tarefas === null ? (
        <SkeletonLinhas linhas={2} />
      ) : tarefas.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhuma tarefa para este contato.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" data-testid="crm-tarefas-lista">
          {tarefas.map((tarefa) => (
            <li
              key={tarefa.id}
              className="flex flex-col gap-1 rounded-[var(--radius)] border border-border px-3 py-2 text-[12.5px]"
            >
              <span className="font-medium leading-snug">{tarefa.titulo}</span>
              <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                {tarefa.coluna !== null ? <span>{tarefa.coluna}</span> : null}
                {tarefa.prazo !== null ? (
                  <span className={cn('inline-flex items-center gap-1', tarefa.atrasada ? 'text-destructive' : '')}>
                    <CalendarClock className="size-3.5" aria-hidden="true" />
                    {tarefa.prazo.split('-').reverse().join('/')}
                    {tarefa.atrasada ? ' (atrasada)' : ''}
                  </span>
                ) : null}
                {tarefa.prioridade !== 'normal' ? (
                  <Badge variante={tarefa.prioridade === 'urgente' || tarefa.prioridade === 'alta' ? 'perigo' : 'neutro'}>
                    {PRIORIDADES.find((p) => p.valor === tarefa.prioridade)?.rotulo}
                  </Badge>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      <CampoTexto
        id="campo-tarefa-titulo"
        data-testid="campo-tarefa-titulo"
        rotulo="Nova tarefa"
        placeholder="Ex.: Retornar sobre a proposta"
        valor={titulo}
        maxLength={120}
        onChange={setTitulo}
        onEnter={() => void criar()}
      />
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="campo-tarefa-prazo">Prazo</Label>
          <Input
            id="campo-tarefa-prazo"
            data-testid="campo-tarefa-prazo"
            type="date"
            value={prazo}
            onChange={(evento) => setPrazo(evento.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="campo-tarefa-prioridade">Prioridade</Label>
          <Select value={prioridade} onValueChange={(v) => setPrioridade(v as PrioridadeTarefa)}>
            <SelectTrigger id="campo-tarefa-prioridade" data-testid="campo-tarefa-prioridade">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORIDADES.map((p) => (
                <SelectItem key={p.valor} value={p.valor}>
                  {p.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <Button variante="primario" carregando={salvando} data-testid="crm-tarefa-criar" onClick={() => void criar()}>
          Criar tarefa
        </Button>
      </div>
    </section>
  );
}
