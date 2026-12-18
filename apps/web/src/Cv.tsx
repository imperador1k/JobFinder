import { useState } from 'react';
import type { Opportunity, CvVersion } from '@jobfinder/shared';

export function Cv({ item, onVersion }: { item: Opportunity; onVersion: (v: CvVersion) => void }) {
  const [groq, setGroq] = useState(false);
  const [photo, choose] = useState(false);
  const [busy, wait] = useState(false);
  const [message, tell] = useState('');
  const versions = item.versions ?? [];
  async function download(saved?: CvVersion) {
    wait(true);
    tell('');
    try {
      const { source, id } = item;
      const res = await fetch(saved ? '/api/v1/cv/download' : '/api/v1/cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(saved ? { ref: { source, id }, id: saved.id } : { ref: { source, id }, photo, groq }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        const data = await res.json();
        tell(data.error?.message ?? 'Erro ao gerar o CV.');
        return;
      }
      if (!res.headers.get('Content-Type')?.startsWith('application/pdf')) throw Error();
      const version: CvVersion = saved ?? JSON.parse(res.headers.get('X-CV-Version')!);
      if (!saved) onVersion(version);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'CV-' + source + '-' + id + '-v' + version.id + (version.photo ? '-photo' : '') + '.pdf';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      if (saved) {
        tell('Cópia guardada descarregada.');
        return;
      }
      const mode = !groq
        ? 'Seleção local.'
        : res.headers.get('X-CV-Selection') === 'groq'
          ? 'Projetos selecionados pela Groq.'
          : 'Seleção local. Verifica a chave, os dados da vaga e a disponibilidade da Groq.';
      tell(mode + ' PDF guardado nesta vaga. Revê-o antes de te candidatares.');
    } catch {
      tell('Não foi possível descarregar o CV. Tenta novamente.');
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>Gerar CV em PDF{versions.length ? ' · Histórico (' + versions.length + ')' : ''}</summary>
      {versions.length > 0 && (
        <div className="archive">
          <b>PDFs guardados nesta vaga</b>
          {versions.map((v) => (
            <button type="button" className="plain" key={v.id} disabled={busy} onClick={() => download(v)}>
              Descarregar v{v.id} · {new Date(v.created).toLocaleString('pt-PT')}
              {v.photo ? ' · Com foto' : ''}
            </button>
          ))}
        </div>
      )}
      <p>
        {!item.details.role && !item.details.skills.length
          ? 'Sem função ou competências, o CV será genérico. Preenche “Editar condições” para o adaptar.'
          : item.match.score === null
            ? 'A vaga não tem pontuação. Confirma os dados em “Editar condições” antes de gerar o rascunho.'
            : 'O rascunho usa as competências e os projetos do perfil local.'}
      </p>
      <p>O PDF fica guardado com a vaga, mesmo que o perfil mude.</p>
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
      <button type="button" disabled={busy} onClick={() => download()}>
        {busy ? 'A gerar…' : 'Descarregar CV'}
      </button>
      <p role="status">{message}</p>
    </details>
  );
}
