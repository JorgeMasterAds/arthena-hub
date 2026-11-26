import { type FormEvent, useRef, useState } from 'react';
import { LIMITE_MOTIVO_LEMBRETE } from '../../../core/lembretes';
import { LIMITE_CONTATO } from '../../../core/notas';
import type { DadosNovoLembrete, Lembrete, Resultado } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { CampoTexto } from '../CampoTexto';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { lerDataHora, mascararDataHora } from './dataHora';

interface PropsFormularioLembrete {
  contaId: string;
  /** Contato que já vem preenchido (pedido do menu da conversa). Vazio quando o formulário abre sozinho. */
  contatoInicial: string;
  criar(dados: DadosNovoLembrete): Promise<Resultado<Lembrete>>;
  onCriado(): void;
  onCancelar(): void;
}

interface Erros {
  contato?: string;
  quando?: string;
  motivo?: string;
}

/** Formulário de um lembrete de retorno: contato, data e hora (DD/MM/AAAA HH:mm) e motivo. */
export function FormularioLembrete({ contaId, contatoInicial, criar, onCriado, onCancelar }: PropsFormularioLembrete) {
  const [contato, setContato] = useState(contatoInicial);
  const [quando, setQuando] = useState('');
  const [motivo, setMotivo] = useState('');
  const [erros, setErros] = useState<Erros>({});
  const [enviando, setEnviando] = useState(false);
  // Trava síncrona: dois cliques antes do próximo desenho não criam dois lembretes.
  const enviandoRef = useRef(false);

  function validar(): { erros: Erros; iso: string | null } {
    const novos: Erros = {};
    const contatoLimpo = contato.trim();
    if (contatoLimpo === '') {
      novos.contato = 'Informe o contato do retorno.';
    } else if (Array.from(contatoLimpo).length > LIMITE_CONTATO) {
      novos.contato = `O contato pode ter no máximo ${LIMITE_CONTATO} caracteres.`;
    }
    const data = lerDataHora(quando);
    if (!data.ok) {
      novos.quando = data.erro;
    }
    const tamanhoMotivo = Array.from(motivo.trim()).length;
    if (tamanhoMotivo === 0) {
      novos.motivo = 'Escreva o motivo do retorno.';
    } else if (tamanhoMotivo > LIMITE_MOTIVO_LEMBRETE) {
      novos.motivo = `O motivo pode ter no máximo ${LIMITE_MOTIVO_LEMBRETE} caracteres.`;
    }
    return { erros: novos, iso: data.ok ? data.iso : null };
  }

  async function salvar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    if (enviandoRef.current) return;
    const { erros: novos, iso } = validar();
    setErros(novos);
    if (iso === null || Object.keys(novos).length > 0) return;
    enviandoRef.current = true;
    setEnviando(true);
    const resultado = await criar({ contaId, contato: contato.trim(), quando: iso, motivo: motivo.trim() });
    enviandoRef.current = false;
    setEnviando(false);
    if (resultado.ok) {
      avisar('sucesso', 'Lembrete criado.');
      onCriado();
    } else {
      avisar('erro', resultado.erro);
    }
  }

  return (
    <form
      onSubmit={salvar}
      noValidate
      data-testid="lembrete-formulario"
      className="flex min-w-0 flex-col gap-3 rounded-[var(--radius-xl)] border border-border bg-card p-3"
    >
      <CampoTexto
        id="lembrete-contato"
        data-testid="lembrete-contato"
        rotulo="Contato"
        valor={contato}
        onChange={setContato}
        maxLength={LIMITE_CONTATO}
        placeholder="Nome ou telefone"
        erro={erros.contato}
        ajuda={contatoInicial.trim() !== '' ? 'Vinculado ao lead desta conversa.' : undefined}
        desabilitado={enviando}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor="lembrete-quando">Data e hora do retorno</Label>
        <Input
          id="lembrete-quando"
          data-testid="lembrete-quando"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          autoFocus={contatoInicial.trim() !== ''}
          placeholder="DD/MM/AAAA HH:mm"
          value={quando}
          disabled={enviando}
          aria-invalid={erros.quando ? true : undefined}
          aria-describedby={erros.quando ? 'lembrete-quando-erro' : undefined}
          onChange={(evento) => setQuando(mascararDataHora(evento.target.value))}
        />
        {erros.quando ? (
          <span id="lembrete-quando-erro" role="alert" className="text-[12px] leading-snug text-destructive">
            {erros.quando}
          </span>
        ) : null}
      </div>
      <CampoTexto
        id="lembrete-motivo"
        data-testid="lembrete-motivo"
        rotulo="Motivo do retorno"
        multilinha
        valor={motivo}
        onChange={setMotivo}
        maxLength={LIMITE_MOTIVO_LEMBRETE}
        placeholder="Ex.: confirmar se fechou o orçamento"
        erro={erros.motivo}
        desabilitado={enviando}
      />
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          variante="fantasma"
          tamanho="pequeno"
          disabled={enviando}
          onClick={onCancelar}
          data-testid="lembrete-cancelar"
        >
          Cancelar
        </Button>
        <Button type="submit" variante="primario" tamanho="pequeno" carregando={enviando} data-testid="lembrete-salvar">
          Salvar lembrete
        </Button>
      </div>
    </form>
  );
}
