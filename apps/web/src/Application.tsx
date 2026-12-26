import { useState } from 'react';
import type {
  ApplicationChecklistId,
  ApplicationManualCheck,
  CoverLetterDraft,
  Opportunity,
  State,
} from '@jobfinder/shared';

const checklistLabels: Record<ApplicationChecklistId, string> = {
  conditions: 'Condições e requisitos compatíveis e confirmados',
  listing_reviewed: 'Revi o anúncio original e as condições',
  cv: 'CV aprovado para esta vaga',
  documents_ready: 'Revisei carta de apresentação e documentos pedidos',
  applied: 'Candidatura submetida manualmente',
};

const stateLabels: Record<State, string> = {
  new: 'Nova',
  saved: 'Guardada',
  applied: 'Candidatura submetida',
  ignored: 'Ignorada',
};

function errorMessage(data: unknown): string | undefined {
  if (
    data &&
    typeof data === 'object' &&
    'error' in data &&
    data.error &&
    typeof data.error === 'object' &&
    'message' in data.error &&
    typeof data.error.message === 'string'
  ) {
    return data.error.message;
  }
  return undefined;
}

function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function Application({
  item,
  onReload,
}: {
  item: Opportunity;
  onReload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<CoverLetterDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const checklist = item.checklist ?? [];
  const stateHistory = item.stateHistory ?? [];
  const done = checklist.filter((entry) => entry.done).length;
  const blocked = checklist.some((entry) => entry.blocked);
  const ref = { source: item.source, id: item.id };

  async function toggle(itemCode: ApplicationManualCheck, checked: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/v1/discovery/checklist', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref, item: itemCode, done: checked }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(errorMessage(data) ?? 'Não foi possível guardar a checklist.');
        return;
      }
      await onReload();
      setMessage(
        checked
          ? 'Passo marcado. Guardado apenas para esta vaga.'
          : 'Passo desmarcado. Guardado apenas para esta vaga.',
      );
    } catch {
      setMessage('Não foi possível guardar a checklist. Tenta novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/v1/discovery/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(errorMessage(data) ?? 'Não foi possível gerar a carta.');
        return;
      }
      const generated = data as CoverLetterDraft;
      setDraft(generated);
      setSubject(generated.subject);
      setBody(generated.body);
      setMessage('Rascunho gerado localmente a partir do perfil aprovado. Revê antes de usar.');
    } catch {
      setMessage('Não foi possível gerar a carta. Tenta novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const text = `${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Carta copiada para a área de transferência.');
    } catch {
      window.prompt('Copia a carta de apresentação', text);
    }
  }

  function download() {
    downloadText(`${subject}\n\n${body}\n`, `Carta-${item.source}-${item.id}.txt`);
    setMessage('Carta descarregada. Nada foi enviado automaticamente.');
  }

  return (
    <details className="application-panel">
      <summary>
        Candidatura manual · Checklist {done}/{checklist.length}
        {stateHistory.length ? ` · Histórico (${stateHistory.length})` : ''}
      </summary>
      <p className="hint">
        Acompanha a tua candidatura manual. Nada é submetido nem enviado automaticamente; a checklist e o estado
        ficam guardados apenas nesta aplicação local.
      </p>
      <h4>Checklist</h4>
      <ul className="checklist">
        {checklist.map((entry) => (
          <li key={entry.id}>
            {entry.manual ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={entry.done}
                  disabled={busy}
                  onChange={(event) => void toggle(entry.id as ApplicationManualCheck, event.target.checked)}
                />
                {checklistLabels[entry.id]}
              </label>
            ) : (
              <span className={entry.blocked ? 'bad' : undefined}>
                {entry.done ? '✓' : '○'} {checklistLabels[entry.id]}
                <span className="status">
                  {entry.blocked ? 'Incompatível ou encerrada' : entry.done ? 'Concluído' : 'Por fazer'}
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {blocked && (
        <p className="warn" role="note">
          Esta vaga tem uma incompatibilidade confirmada ou está marcada como encerrada. Não te candidatures sem
          reveres o anúncio original.
        </p>
      )}

      <h4>Carta de apresentação</h4>
      <p className="hint">
        Rascunho determinístico baseado apenas no perfil aprovado e nas condições confirmadas da vaga. Competências
        sem evidência não são afirmadas e os dados de contacto não são incluídos automaticamente. Revê e adapta
        antes de enviar manualmente.
      </p>
      <div className="buttons">
        <button type="button" disabled={busy} onClick={() => void generate()}>
          {busy ? 'A preparar…' : draft ? 'Regerar rascunho' : 'Gerar rascunho de carta'}
        </button>
      </div>
      {draft && (
        <div className="cover-letter">
          {draft.evidencedSkills.length > 0 && (
            <p>
              <b>Competências com evidência no perfil:</b> {draft.evidencedSkills.join(', ')}
            </p>
          )}
          {draft.gaps.length > 0 && (
            <>
              <b>Lacunas face à vaga (não afirmadas na carta):</b>
              <ul>
                {draft.gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            </>
          )}
          <label>
            Assunto
            <input value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
          <label>
            Texto da carta
            <textarea rows={12} value={body} onChange={(event) => setBody(event.target.value)} />
          </label>
          <div className="buttons">
            <button type="button" className="plain" disabled={busy} onClick={() => void copy()}>
              Copiar carta
            </button>
            <button type="button" className="plain" disabled={busy} onClick={download}>
              Descarregar .txt
            </button>
          </div>
        </div>
      )}
      <p role="status">{message}</p>

      <h4>Histórico de estado</h4>
      {stateHistory.length > 0 ? (
        <ol className="stateHistory">
          {stateHistory.map((entry, index) => (
            <li key={`${entry.at}-${entry.state}-${index}`}>
              {stateLabels[entry.state]} · {new Date(entry.at).toLocaleString('pt-PT')}
            </li>
          ))}
        </ol>
      ) : (
        <p className="hint">Ainda sem alterações de estado registadas nesta vaga.</p>
      )}
    </details>
  );
}
