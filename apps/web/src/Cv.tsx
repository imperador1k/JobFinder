import { useState } from 'react';
import {
  CV_MODES,
  CV_MODE_LABELS,
  cvContentSchema,
  type CvContent,
  type CvMode,
  type CvPreview,
  type CvVersion,
  type Opportunity,
} from '@jobfinder/shared';

function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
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

export function Cv({ item, onVersion }: { item: Opportunity; onVersion: (v: CvVersion) => void }) {
  const [mode, setMode] = useState<CvMode>('local');
  const [photo, setPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<CvPreview | null>(null);
  const [dirty, setDirty] = useState(false);
  const versions = item.versions ?? [];
  const ref = { source: item.source, id: item.id };

  async function post(path: string, body: unknown): Promise<Response> {
    return fetch('/api/v1/cv/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
  }
  async function prepare(regenerate = false) {
    setBusy(true);
    setMessage('');
    try {
      const res = await post('prepare', { ref, photo, mode, ...(regenerate ? { regenerate: true } : {}) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(errorMessage(data) ?? 'Não foi possível preparar o CV.');
        return;
      }
      setPreview(data as CvPreview);
      setDirty(false);
      const explanation = (data as CvPreview).explanation;
      setMessage(
        (regenerate ? 'Nova pré-visualização gerada. ' : 'Pré-visualização gerada. ') +
          (explanation.notes.at(-1) ?? 'Revê o conteúdo e aprova para guardar o PDF nesta vaga.'),
      );
    } catch {
      setMessage('Não foi possível preparar o CV. Tenta novamente.');
    } finally {
      setBusy(false);
    }
  }
  function edit(change: (content: CvContent) => void) {
    setPreview((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      change(next.content);
      return next;
    });
    setDirty(true);
    setMessage('Alterações apenas nesta vaga. Atualiza a pré-visualização antes de aprovar.');
  }
  async function updatePreview() {
    if (!preview) return;
    const checked = cvContentSchema.safeParse(preview.content);
    if (!checked.success) {
      setMessage(checked.error.issues[0]?.message ?? 'Conteúdo inválido.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const res = await post('preview', {
        ref,
        photo,
        content: checked.data,
        explanation: preview.explanation,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(errorMessage(data) ?? 'Não foi possível atualizar a pré-visualização.');
        return;
      }
      setPreview(data as CvPreview);
      setDirty(false);
      setMessage('Pré-visualização atualizada. O PDF final será igual para este conteúdo.');
    } catch {
      setMessage('Não foi possível atualizar a pré-visualização.');
    } finally {
      setBusy(false);
    }
  }
  async function approve() {
    if (!preview || dirty) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await post('approve', {
        ref,
        photo,
        content: preview.content,
        explanation: preview.explanation,
        profileHash: preview.profileHash,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessage(errorMessage(data) ?? 'Não foi possível aprovar o CV.');
        return;
      }
      const version = JSON.parse(res.headers.get('X-CV-Version')!) as CvVersion;
      onVersion(version);
      downloadBlob(
        await res.blob(),
        `CV-${ref.source}-${ref.id}-v${version.id}${version.photo ? '-photo' : ''}.pdf`,
      );
      setMessage('PDF aprovado e guardado no histórico desta vaga. O perfil não foi alterado.');
      setPreview(null);
      setDirty(false);
    } catch {
      setMessage('Não foi possível aprovar o CV. Tenta novamente.');
    } finally {
      setBusy(false);
    }
  }
  async function downloadSaved(saved: CvVersion) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/v1/cv/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref, id: saved.id }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        setMessage('Não foi possível descarregar essa versão do histórico.');
        return;
      }
      downloadBlob(
        await res.blob(),
        `CV-${ref.source}-${ref.id}-v${saved.id}${saved.photo ? '-photo' : ''}.pdf`,
      );
      setMessage(`Versão v${saved.id} descarregada.`);
    } catch {
      setMessage('Não foi possível descarregar essa versão do histórico.');
    } finally {
      setBusy(false);
    }
  }
  function downloadDraft() {
    if (!preview) return;
    const binary = atob(preview.pdfBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `CV-${ref.source}-${ref.id}-rascunho.pdf`);
  }

  return (
    <details className="cv-panel">
      <summary>Preparar CV{versions.length ? ` · Histórico (${versions.length})` : ''}</summary>
      {versions.length > 0 && (
        <div className="archive">
          <b>PDFs aprovados nesta vaga</b>
          {versions.map((v) => (
            <button type="button" className="plain" key={v.id} disabled={busy} onClick={() => void downloadSaved(v)}>
              Descarregar v{v.id} · {new Date(v.created).toLocaleString('pt-PT')}
              {v.photo ? ' · Com foto' : ''} · {CV_MODE_LABELS[v.method]}
              {v.status === 'draft' ? ' · Rascunho' : ''}
            </button>
          ))}
        </div>
      )}
      <p>
        O PDF é preparado a partir do perfil aprovado e fica associado apenas a esta vaga. Podes editar o conteúdo
        desta vaga sem alterar «O meu CV».
      </p>
      <label>
        Modo
        <select value={mode} disabled={busy} onChange={(e) => setMode(e.target.value as CvMode)}>
          {CV_MODES.map((value) => (
            <option key={value} value={value}>
              {CV_MODE_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      {mode === 'groq_assisted' && (
        <p className="hint">
          A redação assistida usa apenas factos aprovados do perfil e fica marcada como rascunho até seres tu a
          aprovar. Sem resposta válida, usa o texto do perfil.
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={photo} disabled={busy} onChange={(e) => setPhoto(e.target.checked)} />
        Incluir fotografia (se existir em «O meu CV»)
      </label>
      <div className="buttons">
        <button type="button" disabled={busy} onClick={() => void prepare(false)}>
          {busy ? 'A preparar…' : preview ? 'Regerar a partir do perfil' : 'Gerar pré-visualização'}
        </button>
        {preview && (
          <button type="button" className="plain" disabled={busy} onClick={() => void prepare(true)}>
            Regerar
          </button>
        )}
      </div>
      <p role="status">{message}</p>

      {preview && (
        <div className="cv-preview">
          <h4>Pré-visualização · rascunho</h4>
          <p>
            Método: <b>{CV_MODE_LABELS[preview.explanation.method]}</b>
            {preview.explanation.model ? ` · modelo ${preview.explanation.model}` : ''}
          </p>
          <iframe title="Pré-visualização do CV" src={`data:application/pdf;base64,${preview.pdfBase64}`} />
          <div className="buttons">
            <button type="button" className="plain" disabled={busy} onClick={downloadDraft}>
              Descarregar rascunho
            </button>
            <button type="button" disabled={busy || !dirty} onClick={() => void updatePreview()}>
              Atualizar pré-visualização
            </button>
            <button type="button" disabled={busy || dirty} onClick={() => void approve()}>
              {dirty ? 'Atualiza primeiro a pré-visualização' : 'Aprovar e guardar PDF'}
            </button>
          </div>

          <details open>
            <summary>Como foi preparado</summary>
            <p>{preview.explanation.summary}</p>
            {preview.explanation.selectedProjects.length > 0 && (
              <p>
                <b>Projetos selecionados:</b> {preview.explanation.selectedProjects.join('; ')}
              </p>
            )}
            {preview.explanation.selectedExperience.length > 0 && (
              <p>
                <b>Experiências selecionadas:</b> {preview.explanation.selectedExperience.join('; ')}
              </p>
            )}
            {preview.explanation.gaps.length > 0 && (
              <>
                <b>Lacunas face à vaga (não incluídas):</b>
                <ul>
                  {preview.explanation.gaps.map((gap) => (
                    <li key={gap}>{gap}</li>
                  ))}
                </ul>
              </>
            )}
            {preview.explanation.adjustments.length > 0 && (
              <>
                <b>Ajustes para caber numa página:</b>
                <ul>
                  {preview.explanation.adjustments.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </>
            )}
            {preview.explanation.notes.length > 0 && (
              <ul>
                {preview.explanation.notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            )}
          </details>

          <details>
            <summary>Editar conteúdo desta vaga</summary>
            <p className="hint">Estas alterações são guardadas apenas no PDF desta vaga e nunca modificam o perfil.</p>
            <label>
              Título
              <input value={preview.content.headline} onChange={(e) => edit((c) => void (c.headline = e.target.value))} />
            </label>
            <label>
              Resumo
              <textarea rows={4} value={preview.content.summary} onChange={(e) => edit((c) => void (c.summary = e.target.value))} />
            </label>
            <h5>Competências</h5>
            {preview.content.skills.map((group, index) => (
              <div key={group.id} className="row">
                <label>
                  Grupo
                  <input value={group.label} onChange={(e) => edit((c) => void (c.skills[index]!.label = e.target.value))} />
                </label>
                <label>
                  Texto
                  <textarea rows={2} value={group.text} onChange={(e) => edit((c) => void (c.skills[index]!.text = e.target.value))} />
                </label>
                <button type="button" className="plain" onClick={() => edit((c) => void c.skills.splice(index, 1))}>
                  Remover grupo
                </button>
              </div>
            ))}
            <h5>Projetos e experiências</h5>
            {preview.content.entries.map((entry, index) => (
              <details key={entry.id}>
                <summary>{entry.title}</summary>
                <label>
                  Título
                  <input value={entry.title} onChange={(e) => edit((c) => void (c.entries[index]!.title = e.target.value))} />
                </label>
                <label>
                  Categoria/periodo
                  <input value={entry.category} onChange={(e) => edit((c) => void (c.entries[index]!.category = e.target.value))} />
                </label>
                <label>
                  Organização
                  <input value={entry.organization ?? ''} onChange={(e) => edit((c) => void (e.target.value ? (c.entries[index]!.organization = e.target.value) : delete c.entries[index]!.organization))} />
                </label>
                <label>
                  Tecnologias
                  <input value={entry.stack} onChange={(e) => edit((c) => void (c.entries[index]!.stack = e.target.value))} />
                </label>
                {entry.bullets.map((bullet, b) => (
                  <div key={b} className="row">
                    <label>
                      Ponto {b + 1}
                      <textarea rows={2} value={bullet} onChange={(e) => edit((c) => void (c.entries[index]!.bullets[b] = e.target.value))} />
                    </label>
                    <button type="button" className="plain" onClick={() => edit((c) => void c.entries[index]!.bullets.splice(b, 1))}>
                      Remover ponto
                    </button>
                  </div>
                ))}
                {entry.bullets.length < 6 && (
                  <button type="button" className="plain" onClick={() => edit((c) => void c.entries[index]!.bullets.push('' as never))}>
                    + Adicionar ponto
                  </button>
                )}
                <button type="button" className="plain" onClick={() => edit((c) => void c.entries.splice(index, 1))}>
                  Remover entrada
                </button>
              </details>
            ))}
            <h5>Formação</h5>
            {preview.content.education.map((education, index) => (
              <div key={education.id} className="row">
                <label>
                  Curso
                  <input value={education.degree} onChange={(e) => edit((c) => void (c.education[index]!.degree = e.target.value))} />
                </label>
                <label>
                  Instituição
                  <input value={education.institution ?? ''} onChange={(e) => edit((c) => void (e.target.value ? (c.education[index]!.institution = e.target.value) : delete c.education[index]!.institution))} />
                </label>
                <label>
                  Datas
                  <input value={education.dates ?? ''} onChange={(e) => edit((c) => void (e.target.value ? (c.education[index]!.dates = e.target.value) : delete c.education[index]!.dates))} />
                </label>
                <button type="button" className="plain" onClick={() => edit((c) => void c.education.splice(index, 1))}>
                  Remover
                </button>
              </div>
            ))}
            <h5>Idiomas</h5>
            {preview.content.languages.map((language, index) => (
              <div key={language.id} className="row">
                <label>
                  Idioma
                  <input value={language.name} onChange={(e) => edit((c) => void (c.languages[index]!.name = e.target.value))} />
                </label>
                <label>
                  Nível
                  <input value={language.level ?? ''} onChange={(e) => edit((c) => void (e.target.value ? (c.languages[index]!.level = e.target.value) : delete c.languages[index]!.level))} />
                </label>
                <button type="button" className="plain" onClick={() => edit((c) => void c.languages.splice(index, 1))}>
                  Remover
                </button>
              </div>
            ))}
          </details>
        </div>
      )}
    </details>
  );
}
