// Words that point to each fixed value. Written in the form produced by `simplify`: lower case, no accents.
// A phrase ending in * also matches longer words. Where phrases overlap, the longest wins.
import type {
  Certification, EducationLevel, Language, LanguageLevel, Requirement, Responsibility, Role, Seniority, Technology,
  WorkModelInText, WorkRequirement,
} from './taxonomy.ts';

type Words<T extends string> = Record<T, readonly string[]>;

// Only in titles: in descriptions these words describe colleagues and clients as often as the job.
export const ROLE_WORDS: Words<Role> = {
  APPLICATION_SUPPORT: ['application support', 'applications support', 'suporte aplicacional', 'suporte a aplicacoes', 'suporte funcional', 'functional support', 'application analyst'],
  BACKEND_DEVELOPMENT: ['backend', 'back-end', 'back end'],
  CLOUD_ENGINEERING: ['cloud'],
  CONSULTING: ['consultor', 'consultora', 'consultant', 'consulting', 'consultoria'],
  DATA_ANALYSIS: ['data analyst', 'analista de dados', 'business intelligence', 'bi analyst', 'bi developer'],
  DATA_ENGINEERING: ['data engineer', 'data engineering', 'engenheiro de dados', 'engenheira de dados'],
  DATABASE_ADMINISTRATION: ['dba', 'database administrator', 'administrador de bases de dados', 'administrador de base de dados'],
  DEVOPS: ['devops', 'dev ops', 'sre', 'site reliability', 'platform engineer', 'engenheiro de plataforma'],
  FRONTEND_DEVELOPMENT: ['frontend', 'front-end', 'front end'],
  FULLSTACK_DEVELOPMENT: ['fullstack', 'full-stack', 'full stack'],
  INFRASTRUCTURE: ['infraestrutura', 'infraestruturas', 'infrastructure', 'infra'],
  IT_OPERATIONS: ['it operations', 'operacoes de ti', 'operacoes ti', 'operacoes it', 'noc', 'operador de sistemas', 'operador informatico', 'technical operations'],
  LINUX_ADMINISTRATION: ['linux', 'unix'],
  MOBILE_DEVELOPMENT: ['mobile', 'android', 'ios', 'flutter', 'react native'],
  NETWORK_ENGINEERING: ['network', 'networks', 'networking', 'redes', 'telecomunicacoes', 'telecommunications'],
  PROJECT_MANAGEMENT: ['project manager', 'gestor de projeto', 'gestor de projetos', 'gestora de projeto', 'gestora de projetos', 'pmo', 'scrum master', 'product owner'],
  QUALITY_ASSURANCE: ['qa', 'quality assurance', 'tester', 'testes', 'testing', 'test engineer', 'test automation'],
  SECURITY: ['security', 'seguranca', 'cybersecurity', 'cyber security', 'ciberseguranca', 'soc', 'pentester', 'penetration tester', 'infosec'],
  SOFTWARE_DEVELOPMENT: ['developer', 'programador', 'programadora', 'desenvolvedor', 'desenvolvedora', 'software engineer', 'engenheiro de software', 'engenheira de software', 'software developer', 'programmer', 'analista programador', 'analista-programador'],
  SYSTEMS_ADMINISTRATION: ['sysadmin', 'system administrator', 'systems administrator', 'administrador de sistemas', 'administradora de sistemas', 'system engineer', 'systems engineer', 'engenheiro de sistemas', 'engenheira de sistemas', 'tecnico de sistemas', 'tecnica de sistemas'],
  TECHNICAL_SUPPORT: ['helpdesk', 'help desk', 'service desk', 'servicedesk', 'suporte', 'support', 'apoio tecnico', 'apoio ao utilizador', 'tecnico de informatica', 'tecnica de informatica', 'tecnico informatico', 'tecnica informatica', 'it technician', 'field technician', 'tecnico de campo', 'tecnico de hardware'],
};

export const SENIORITY_WORDS: Words<Exclude<Seniority, 'UNKNOWN'>> = {
  INTERNSHIP: ['estagio', 'estagios', 'estagiario', 'estagiaria', 'internship', 'intern'],
  TRAINEE: ['trainee', 'trainees'],
  ENTRY_LEVEL: ['entry level', 'entry-level', 'recem-licenciado', 'recem-licenciada', 'recem licenciado', 'recem licenciada', 'primeiro emprego'],
  GRADUATE: ['graduate', 'graduates', 'recent graduate', 'recent graduates'],
  ASSOCIATE: ['associate'],
  ENGINEER_I: ['engineer i', 'engineer 1'],
  LEVEL_1: ['level 1', 'level i', 'l1'],
  JUNIOR: ['junior', 'jr'],
  MID: ['mid', 'mid-level', 'mid level', 'pleno', 'intermediate', 'intermedio', 'medior'],
  SENIOR: ['senior', 'sr'],
  ENGINEER_II: ['engineer ii', 'engineer 2'],
  LEVEL_2: ['level 2', 'level ii', 'l2'],
  ENGINEER_III: ['engineer iii', 'engineer 3'],
  LEVEL_3: ['level 3', 'level iii', 'l3'],
  STAFF: ['staff engineer', 'staff developer'],
  LEAD: ['lead', 'leader', 'lider', 'team leader', 'tech lead', 'technical lead', 'head of', 'chefe de equipa', 'coordenador', 'coordenadora', 'coordinator'],
  PRINCIPAL: ['principal'],
  MANAGER: ['manager', 'managing director', 'gerente', 'gestor de equipa', 'gestora de equipa'],
  DIRECTOR: ['director', 'diretor', 'diretora'],
};

export const TECHNOLOGY_WORDS: Words<Technology> = {
  ACTIVE_DIRECTORY: ['active directory', 'azure ad', 'azure active directory', 'entra id', 'microsoft entra', 'ldap', 'group policy', 'gpo', 'gpos'],
  ANGULAR: ['angular', 'angularjs'],
  ANSIBLE: ['ansible'],
  APACHE: ['apache', 'apache http server', 'httpd'],
  AWS: ['aws', 'amazon web services'],
  AZURE: ['azure', 'microsoft azure'],
  BACKUP_SOFTWARE: ['veeam', 'commvault', 'acronis', 'veritas'],
  BASH: ['bash', 'shell script', 'shell scripts', 'shell scripting'],
  CI_CD: ['ci/cd', 'ci-cd', 'cicd', 'jenkins', 'gitlab ci', 'github actions', 'azure devops', 'azure pipelines', 'teamcity', 'argocd', 'argo cd'],
  CISCO: ['cisco'],
  CPP: ['c++', 'cpp'],
  CSHARP: ['c#', 'csharp'],
  DATADOG: ['datadog'],
  DHCP: ['dhcp'],
  DNS: ['dns'],
  DOCKER: ['docker', 'podman', 'containers', 'contentores', 'containerization', 'containerizacao'],
  DOTNET: ['.net', 'dotnet', 'asp.net', '.net core'],
  ELASTIC_STACK: ['elk', 'elasticsearch', 'elastic stack', 'kibana', 'logstash', 'opensearch'],
  ENDPOINT_MANAGEMENT: ['intune', 'sccm', 'mecm', 'configuration manager', 'endpoint manager', 'jamf'],
  FIREWALLS: ['firewall', 'firewalls'],
  FORTINET: ['fortinet', 'fortigate', 'fortigates'],
  GCP: ['gcp', 'google cloud', 'google cloud platform'],
  GIT: ['git', 'github', 'gitlab', 'bitbucket'],
  GLPI: ['glpi'],
  GO: ['golang'],
  GRAFANA: ['grafana'],
  IIS: ['iis'],
  ITIL: ['itil'],
  JAVA: ['java', 'spring boot'],
  JAVASCRIPT: ['javascript', 'ecmascript'],
  JIRA: ['jira', 'jira service management', 'jira service desk', 'confluence'],
  KUBERNETES: ['kubernetes', 'k8s', 'openshift', 'aks', 'eks', 'gke', 'helm', 'rancher'],
  LINUX: ['linux', 'ubuntu', 'debian', 'red hat', 'redhat', 'rhel', 'centos', 'suse', 'sles', 'rocky linux', 'almalinux', 'fedora'],
  MACOS: ['macos', 'mac os', 'os x', 'osx'],
  MICROSOFT_365: ['office 365', 'microsoft 365', 'm365', 'o365', 'exchange online', 'exchange server', 'sharepoint', 'microsoft teams'],
  MONGODB: ['mongodb', 'mongo'],
  MYSQL: ['mysql', 'mariadb'],
  NAGIOS: ['nagios', 'icinga'],
  NGINX: ['nginx'],
  NODEJS: ['node.js', 'nodejs', 'node js'],
  ORACLE_DATABASE: ['oracle', 'oracle database', 'oracle db'],
  PALO_ALTO: ['palo alto'],
  PHP: ['php', 'laravel', 'symfony'],
  POSTGRESQL: ['postgresql', 'postgres'],
  POWERSHELL: ['powershell'],
  PROMETHEUS: ['prometheus'],
  PUPPET: ['puppet'],
  PYTHON: ['python'],
  REACT: ['react', 'reactjs', 'react.js', 'next.js', 'nextjs'],
  REDIS: ['redis'],
  ROUTING_SWITCHING: ['routing', 'switching', 'routing and switching', 'routing & switching', 'bgp', 'ospf'],
  RUBY: ['ruby', 'ruby on rails'],
  SAP: ['sap', 'sap hana', 's/4hana', 's4hana'],
  SERVICENOW: ['servicenow', 'service now'],
  SPLUNK: ['splunk'],
  SQL: ['sql', 't-sql', 'tsql', 'pl/sql', 'plsql'],
  SQL_SERVER: ['sql server', 'mssql', 'ms sql'],
  TCP_IP: ['tcp/ip', 'tcp-ip', 'tcp ip'],
  TERRAFORM: ['terraform', 'opentofu'],
  TYPESCRIPT: ['typescript'],
  UNIX: ['unix', 'aix', 'solaris', 'hp-ux'],
  VIRTUALIZATION: ['vmware', 'vsphere', 'esxi', 'vcenter', 'hyper-v', 'hyperv', 'proxmox', 'kvm', 'virtualizacao', 'virtualization', 'virtualisation', 'virtualbox', 'citrix'],
  VLAN: ['vlan', 'vlans'],
  VPN: ['vpn', 'vpns'],
  VUE: ['vue', 'vue.js', 'vuejs', 'nuxt'],
  WINDOWS: ['windows', 'windows 10', 'windows 11'],
  WINDOWS_SERVER: ['windows server'],
  ZABBIX: ['zabbix'],
};

export const CERTIFICATION_WORDS: Words<Certification> = {
  AWS_CLOUD_PRACTITIONER: ['aws cloud practitioner', 'cloud practitioner'],
  AWS_SOLUTIONS_ARCHITECT: ['aws solutions architect', 'solutions architect associate'],
  AZ_104: ['az-104', 'az104', 'az 104'],
  AZ_900: ['az-900', 'az900', 'az 900'],
  CCNA: ['ccna'],
  CCNP: ['ccnp'],
  CEH: ['ceh'],
  CISSP: ['cissp'],
  CKA: ['cka'],
  COMPTIA_A_PLUS: ['comptia a+', 'a+ certification'],
  COMPTIA_NETWORK_PLUS: ['network+', 'comptia network+'],
  COMPTIA_SECURITY_PLUS: ['security+', 'comptia security+'],
  ITIL_FOUNDATION: ['itil foundation', 'itil v4 foundation', 'itil 4 foundation', 'itil v3 foundation', 'certificacao itil', 'itil certification'],
  LFCS: ['lfcs'],
  LPIC_1: ['lpic-1', 'lpic 1', 'lpic1'],
  LPIC_2: ['lpic-2', 'lpic 2', 'lpic2'],
  MD_102: ['md-102'],
  MS_900: ['ms-900'],
  RHCE: ['rhce'],
  RHCSA: ['rhcsa'],
};

export const EDUCATION_WORDS: Words<EducationLevel> = {
  SECONDARY: ['12o ano', 'ensino secundario', 'secundario', 'high school'],
  VOCATIONAL: ['ctesp', 'tesp', 'curso profissional', 'curso tecnico-profissional', 'curso tecnico profissional', 'nivel 5', 'nivel iv'],
  BACHELOR: ['licenciatura', 'licenciado', 'licenciada', 'bachelor', "bachelor's", 'bachelors', 'degree', 'bsc'],
  MASTER: ['mestrado', 'master', "master's", 'masters', 'msc'],
  DOCTORATE: ['doutoramento', 'phd'],
};

export const LANGUAGE_WORDS: Words<Language> = {
  DUTCH: ['holandes', 'holandesa', 'neerlandes', 'dutch'],
  ENGLISH: ['ingles', 'inglesa', 'english'],
  FRENCH: ['frances', 'francesa', 'french'],
  GERMAN: ['alemao', 'alema', 'german'],
  ITALIAN: ['italiano', 'italiana', 'italian'],
  PORTUGUESE: ['portugues', 'portuguesa', 'portuguese'],
  SPANISH: ['espanhol', 'espanhola', 'castelhano', 'spanish'],
};

export const LANGUAGE_LEVEL_WORDS: Words<Exclude<LanguageLevel, 'UNKNOWN'>> = {
  BASIC: ['basico', 'basica', 'basic', 'a1', 'a2'],
  INTERMEDIATE: ['intermedio', 'intermedia', 'intermediate', 'bom', 'boa', 'good', 'b1', 'b2'],
  ADVANCED: ['avancado', 'avancada', 'advanced', 'fluente', 'fluentes', 'fluent', 'fluencia', 'fluency', 'excelente', 'excellent', 'proficiente', 'proficient', 'proficiency', 'c1', 'c2'],
  NATIVE: ['nativo', 'nativa', 'native', 'lingua materna', 'mother tongue'],
};

/** Words that show that a language name is about speaking it, not about a country or a company. */
export const LANGUAGE_CONTEXT_WORDS = [
  'lingua', 'linguas', 'idioma', 'idiomas', 'language', 'languages', 'falado', 'falada', 'escrito', 'escrita', 'spoken',
  'written', 'oral', 'conhecimentos de', 'knowledge of', 'dominio', 'comunicar', 'communicate', 'speak', 'speaking',
  'nivel', 'level',
] as const;

export const RESPONSIBILITY_WORDS: Words<Responsibility> = {
  BACKUP_RECOVERY: ['backup', 'backups', 'copias de seguranca', 'disaster recovery', 'recuperacao de desastres', 'restore', 'restores'],
  CLOUD_OPERATIONS: ['cloud', 'nuvem'],
  DATABASE_ADMINISTRATION: ['administracao de bases de dados', 'database administration', 'bases de dados', 'base de dados', 'databases', 'database'],
  DEPLOYMENT_AUTOMATION: ['pipelines', 'pipeline', 'continuous integration', 'continuous delivery', 'continuous deployment', 'integracao continua', 'entrega continua', 'deployments', 'deploy', 'deploys', 'release management'],
  DOCUMENTATION: ['documentacao', 'documentation', 'documentar', 'procedimentos', 'knowledge base', 'base de conhecimento'],
  HARDWARE_MAINTENANCE: ['hardware', 'reparacao', 'reparacoes', 'repair', 'repairs', 'manutencao de equipamentos', 'montagem de computadores', 'perifericos', 'peripherals', 'impressoras', 'printers', 'equipamentos informaticos', 'postos de trabalho', 'workstations'],
  INCIDENT_MANAGEMENT: ['incidentes', 'incidents', 'incidencias', 'incident management', 'gestao de incidentes', 'troubleshooting', 'resolucao de problemas', 'diagnostico', 'root cause', 'problem management'],
  INVENTORY_MANAGEMENT: ['inventario', 'inventory', 'gestao de ativos', 'asset management'],
  MONITORING: ['monitorizacao', 'monitorizar', 'monitoring', 'monitor', 'alertas', 'alerting', 'observability', 'observabilidade'],
  NETWORK_ADMINISTRATION: ['administracao de redes', 'gestao de redes', 'network administration', 'redes informaticas', 'infraestrutura de rede', 'network infrastructure', 'configuracao de rede', 'network configuration', 'switches', 'routers', 'cablagem', 'cabling', 'wi-fi', 'wifi', 'lan', 'wan'],
  SCRIPTING_AUTOMATION: ['automacao', 'automatizacao', 'automation', 'automatizar', 'automate', 'scripting', 'scripts', 'script'],
  SECURITY_OPERATIONS: ['seguranca informatica', 'cybersecurity', 'ciberseguranca', 'security operations', 'vulnerabilidades', 'vulnerabilities', 'hardening', 'antivirus', 'gestao de acessos', 'access management'],
  SOFTWARE_DEVELOPMENT: ['desenvolvimento de software', 'software development', 'programacao', 'programming', 'coding'],
  SOFTWARE_INSTALLATION: ['instalacao de software', 'instalacao e configuracao', 'instalacao', 'installation', 'software installation', 'configuracao de equipamentos'],
  SYSTEM_ADMINISTRATION: ['administracao de sistemas', 'administrar sistemas', 'administracao de servidores', 'gestao de servidores', 'server administration', 'system administration', 'systems administration', 'servidores', 'servers', 'patching'],
  TICKET_MANAGEMENT: ['tickets', 'ticket', 'ticketing', 'pedidos de suporte', 'gestao de pedidos', 'service requests'],
  USER_SUPPORT: ['apoio ao utilizador', 'apoio aos utilizadores', 'apoio a utilizadores', 'suporte ao utilizador', 'suporte aos utilizadores', 'suporte a utilizadores', 'user support', 'end user support', 'end-user support', 'helpdesk', 'help desk', 'service desk', 'servicedesk', 'suporte tecnico', 'apoio tecnico', 'technical support', 'first line', '1st line', 'second line', '2nd line', 'primeira linha', 'segunda linha', 'utilizadores finais', 'end users', 'end-users'],
  USER_TRAINING: ['formacao de utilizadores', 'formacao aos utilizadores', 'user training'],
};

export const WORK_REQUIREMENT_WORDS: Words<WorkRequirement> = {
  DRIVING_LICENCE: ['carta de conducao', 'driving licence', 'driving license', "driver's license", 'drivers license'],
  NIGHT_WORK: ['noturno', 'nocturno', 'noturnos', 'night shift', 'night shifts', 'night work'],
  ON_CALL: ['piquete', 'piquetes', 'on-call', 'on call', 'oncall', 'standby', 'regime de prevencao'],
  OWN_VEHICLE: ['viatura propria', 'carro proprio', 'veiculo proprio', 'own car', 'own vehicle'],
  RELOCATION: ['relocation', 'relocalizacao', 'mudanca de residencia', 'relocate'],
  SHIFT_WORK: ['turnos', 'turno', 'shifts', 'shift work', 'rotating shifts', 'regime de turnos', '24/7', '24x7', 'h24'],
  TRAVEL: ['deslocacoes', 'deslocacao', 'viagens', 'travel', 'travelling', 'traveling', 'disponibilidade para viajar'],
  WEEKEND_WORK: ['fins de semana', 'fim de semana', 'fim-de-semana', 'fins-de-semana', 'weekends', 'weekend'],
  WORK_PERMIT: ['autorizacao de residencia', 'work permit', 'right to work', 'visto de trabalho', 'eligible to work'],
};

export const WORK_MODEL_WORDS: Words<WorkModelInText> = {
  HYBRID: ['hibrido', 'hibrida', 'hybrid'],
  ON_SITE: ['presencial', 'presencialmente', 'on-site', 'onsite', 'on site', 'in-office', 'in office', 'no escritorio'],
  REMOTE: ['remoto', 'remota', 'remote', 'teletrabalho', 'work from home', 'full remote', 'fully remote', 'remote-first', 'home office'],
};

export const REQUIREMENT_WORDS: Words<Exclude<Requirement, 'MENTIONED'>> = {
  REQUIRED: ['obrigatorio', 'obrigatoria', 'obrigatorios', 'obrigatorias', 'imprescindivel', 'imprescindiveis', 'essencial', 'essenciais', 'indispensavel', 'indispensaveis', 'required', 'must', 'mandatory', 'exigido', 'exigida', 'necessario', 'necessaria'],
  PREFERRED: ['preferencialmente', 'preferencial', 'preferivel', 'valorizado', 'valorizada', 'valorizados', 'valorizadas', 'valorizamos', 'nice to have', 'nice-to-have', 'a plus', 'um plus', 'mais-valia', 'mais valia', 'desejavel', 'desejaveis', 'bonus', 'preferably', 'preferred', 'ideally', 'idealmente', 'advantage', 'vantagem', 'diferenciador'],
};

/** A fixed value after one of these, in the same sentence, is not counted. */
export const NEGATION_WORDS = ['nao', 'sem', 'nem', 'without', 'not', 'no need'] as const;

/** Phrases that contain fixed words with another meaning. They hide those words. */
export const IGNORED_PHRASES = [
  'sem termo', 'contrato sem termo', 'nao so', 'not only', 'sem duvida', 'without doubt',
  'suporte remoto', 'remote support', 'acesso remoto', 'remote access', 'remote desktop', 'assistencia remota', 'remote assistance', 'remote monitoring',
  'apache kafka', 'apache spark', 'apache airflow', 'apache tomcat', 'apache camel',
  'redes sociais', 'gestao de redes sociais', 'social networks', 'social media',
  'scrum master', 'master data', 'master class', 'masterclass',
  'seguro de viagem', 'travel insurance',
] as const;

/** Headings that change how the lines below them are read. Matched at the start of a line. */
export const SECTION_WORDS = {
  REQUIRED: ['requisitos', 'requirements', 'perfil', 'o que procuramos', 'what we are looking for', 'what we look for', 'what you need', 'what you bring', 'must have', 'must-have', 'qualifications', 'qualificacoes', 'competencias', 'skills', 'who you are', 'about you', 'o que precisas'],
  PREFERRED: ['valorizamos', 'sera valorizado', 'serao valorizados', 'valorizado', 'nice to have', 'nice-to-have', 'bonus', 'plus', 'preferencial', 'desejavel', 'fatores diferenciadores', 'extra points'],
  RESPONSIBILITIES: ['responsabilidades', 'responsibilities', 'funcoes', 'principais funcoes', 'o que vais fazer', 'what you will do', "what you'll do", 'atividades', 'tarefas', 'your role', 'o teu dia a dia', 'day to day', 'missao'],
  OFFER: ['oferecemos', 'we offer', 'what we offer', 'beneficios', 'benefits', 'o que oferecemos', 'perks', 'regalias'],
  LANGUAGES: ['idiomas', 'linguas', 'languages'],
} as const;
export type Section = keyof typeof SECTION_WORDS | 'OTHER';
