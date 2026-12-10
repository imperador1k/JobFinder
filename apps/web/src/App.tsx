import { useEffect, useState } from 'react';
import { describeHealth, fetchHealth, type HealthView } from './health.ts';

const REFRESH_MS = 30_000;

export function App() {
  const [view, setView] = useState<HealthView | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const latest = await fetchHealth();
      if (active) setView(latest);
    };
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <main>
      <h1>JobFinder</h1>
      {view === null ? (
        <p>A verificar o estado…</p>
      ) : (
        <dl>
          {describeHealth(view).map(({ label, text, tone }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={tone}>{text}</dd>
            </div>
          ))}
        </dl>
      )}
    </main>
  );
}
