# JobFinder no teu computador

1. Extrai para uma pasta nova. Mantém a cópia anterior e os dados privados separados. Usa Node.js 24.
2. Na pasta onde está package.json, executa `npm ci` e `npx playwright-core install chromium`.
3. Cria a pasta `data/cv`. Copia `templates/profile.example.json` para `data/cv/profile.json`. Substitui todos os exemplos por informação tua e confirma cada frase. Para incluir uma fotografia, guarda-a em `data/cv/photo.jpg`.
4. Opcionalmente cria `data/cv/.env.groq` com uma linha `GROQ_API_KEY=a_tua_chave`. Mantém esta pasta privada.
5. Executa `npm run dev` e abre http://127.0.0.1:5173. Revê as preferências, ativa a pesquisa diária se quiseres e mantém o processo ligado.
6. Clica em **Pesquisar vagas**. Para o LinkedIn e o Net-Empregos, usa **+ Adicionar** com links ou um alerta .eml. Confirma os dados em **Editar condições** antes de gerar o CV. A Groq usa apenas códigos de função, competências e etiquetas para escolher projetos. Revê sempre o PDF e candidata-te manualmente.

O ITJobs continua em pausa. A pesquisa automática cobre seis empresas do SmartRecruiters. Consulta o README para conheceres os limites e a configuração.
