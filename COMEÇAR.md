# JobFinder no teu computador

Na pasta do repositório, com Node.js 24 e a branch main ativa, atualiza e inicia a aplicação.

```sh
git pull --ff-only origin main
npm start
```

O primeiro arranque instala as dependências, prepara o Chromium para os PDFs e atualiza a base de dados. Se já tiveres dados, guarda uma cópia privada antes de atualizar. Esta versão acrescenta a migração 0005 ao histórico de CVs; se usares `npm run dev` ou o CLI diretamente, para a aplicação e executa `npm run db:migrate` antes de arrancar. Abre http://127.0.0.1:5173 e mantém o terminal aberto. Usa Ctrl+C para parar.

1. Em **O meu CV**, preenche os dados pessoais, o perfil profissional, as competências, os projetos, a formação e os idiomas. Podes colar o URL completo do GitHub ou LinkedIn. Adiciona ou remove entradas e guarda apenas afirmações verdadeiras. A fotografia JPEG é opcional e podes carregá-la nessa secção.
2. Em **Preferências**, escolhe as funções, os distritos e os horários. Ativa a pesquisa diária se quiseres. O processo tem de estar ligado.
3. Clica em **Pesquisar vagas** ou em **+ Adicionar** para importar links e alertas de email. Revê os links reconhecidos. A aplicação guarda os endereços das vagas suportadas, sem os parâmetros de rastreio.
4. Abre **Editar condições**, confirma a função e as competências e guarda. Se só tiveres um link sem informação sobre a função, o CV será genérico.
5. Na vaga, abre **Preparar CV**, escolhe o modo e gera a pré-visualização. Revê o PDF, o método e as lacunas face à vaga. Podes editar o conteúdo apenas para essa vaga e atualizar a pré-visualização. Clica em **Aprovar e guardar PDF** para arquivar a versão aprovada. O histórico mantém cada versão e o perfil principal nunca é alterado por edições da vaga.
6. Usa **Abrir candidatura** para te candidatares manualmente. Seleciona **Candidatei-me** depois de submeteres. Um anúncio pode expirar mesmo com o link guardado.

## Groq opcional

Num terminal privado, executa `npm run groq:setup`. Aguarda pelo pedido da chave e cola-a aí. O terminal não mostra os caracteres. Confirma com Enter ou cancela com Ctrl+C. Nunca escrevas a chave no comando nem no chat. Executa `npm run groq:check` para fazer um teste com dados fictícios. Este pedido usa a tua quota. Sem chave, a seleção de projetos funciona localmente. Na vaga podes escolher seleção local, seleção Groq (apenas códigos) ou redação assistida (factos aprovados com consentimento; fica rascunho até aprovares).

O ITJobs continua em pausa. A pesquisa automática cobre seis empresas do SmartRecruiters, quatro da Greenhouse e vagas remotas de vários empregadores na Jobicy. Em **Função**, escolhe uma área para atualizar também os atalhos dos portais. Usa **Todas as funções** para incluir ofertas fora das tuas preferências. Confirma sempre se podes trabalhar a partir de Portugal. Consulta o README para conheceres os limites e a configuração.


## Confirmar requisitos

Numa vaga do SmartRecruiters ou Greenhouse, abre **Editar condições** e escolhe **Analisar descrição**. A análise é feita pelo próprio JobFinder. As competências aparecem como possíveis requisitos, preferências ou simples menções. Confirma as relevantes, verifica os anos e o horário no anúncio original e clica em **Guardar e avaliar**. Fechar sem guardar descarta as alterações.

## Dados privados

A chave fica num ficheiro de texto local em `data/cv/.env.groq`, excluído do Git. Não partilhes a pasta de dados nem a coloques numa pasta sincronizada. Se já definiste GROQ_API_KEY no ambiente, essa variável tem prioridade. Para substituir uma chave comprometida, revoga-a na Groq, remove o ficheiro antigo em privado e repete a configuração.

Executa `npm run db:backup` para criar uma cópia SQLite verificada em `data/backups`. Guarda outra cópia num local privado separado. A base inclui os PDFs e as fotos neles incorporadas. Mantém as cópias privadas. Guarda também o ficheiro do perfil e a fotografia original à parte. Para testar o restauro, copia apenas o ficheiro jobfinder.db do backup para uma pasta vazia, define DATA_DIR com o caminho absoluto dessa pasta e inicia `npm run dev`. Evita misturar a cópia com ficheiros WAL de outra instalação.
