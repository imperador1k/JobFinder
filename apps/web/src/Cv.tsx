import { useState } from 'react';
import type { Opportunity } from '@jobfinder/shared';

export function Cv({ item }: { item: Opportunity }) {
  const [groq, setGroq] = useState(false);
  const [photo, choose] = useState(false);
  const [busy, wait] = useState(false);
  const [message, tell] = useState('');
  async function download() {
    wait(true);
    tell('');
    try {
      const { source, id } = item;
      const res = await fetch('/api/v1/cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: { source, id }, photo, groq }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        const data = await res.json();
        tell(data.error?.message ?? 'Erro ao gerar o CV.');
        return;
      }
      if (!res.headers.get('Content-Type')?.startsWith('application/pdf')) throw Error();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'CV-' + source + '-' + id + (photo ? '-photo' : '') + '.pdf';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      const mode = !groq
        ? 'Seleção local.'
        : res.headers.get('X-CV-Selection') === 'groq'
          ? 'Projetos selecionados pela Groq.'
          : 'Seleção local. Verifica a chave, os dados da vaga e a disponibilidade da Groq.';
      tell(mode + ' Revê o PDF antes de te candidatares.');
    } catch {
      tell('Não foi possível descarregar o CV. Tenta novamente.');
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>Gerar CV em PDF</summary>
      <p>
        {item.match.score === null
          ? 'A vaga não tem pontuação. Confirma os dados em “Editar condições” antes de gerar o rascunho.'
          : 'O rascunho usa as competências e os projetos do perfil local.'}
      </p>
      <label className="check">
        <input type="checkbox" checked={photo} disabled={busy} onChange={(e) => choose(e.target.checked)} />
        Incluir fotografia
      </label>
      <label className="check">
        <input type="checkbox" checked={groq} disabled={busy} onChange={(e) => setGroq(e.target.checked)} />
        Usar a Groq para selecionar projetos
      </label>
      {groq && (
        <p>
          Envia apenas os códigos da função, das competências e das etiquetas dos projetos. Sem resposta válida, a
          seleção é local.
        </p>
      )}
      <button type="button" disabled={busy} onClick={download}>
        {busy ? 'A gerar…' : 'Descarregar CV'}
      </button>
      <p role="status">{message}</p>
    </details>
  );
}
