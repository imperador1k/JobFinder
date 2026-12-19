// The only values that may describe a job in the database. Nothing written by a source is stored.

export const SOURCES = ['itjobs'] as const;

export const ROLES = [
  'APPLICATION_SUPPORT', 'BACKEND_DEVELOPMENT', 'CLOUD_ENGINEERING', 'CONSULTING', 'DATA_ANALYSIS', 'DATA_ENGINEERING',
  'DATABASE_ADMINISTRATION', 'DEVOPS', 'FRONTEND_DEVELOPMENT', 'FULLSTACK_DEVELOPMENT', 'INFRASTRUCTURE', 'IT_OPERATIONS',
  'LINUX_ADMINISTRATION', 'MOBILE_DEVELOPMENT', 'NETWORK_ENGINEERING', 'PROJECT_MANAGEMENT', 'QUALITY_ASSURANCE',
  'SECURITY', 'SOFTWARE_DEVELOPMENT', 'SYSTEMS_ADMINISTRATION', 'TECHNICAL_SUPPORT',
] as const;

export const SENIORITIES = [
  'INTERNSHIP',
  'TRAINEE',
  'ENTRY_LEVEL',
  'GRADUATE',
  'ASSOCIATE',
  'ENGINEER_I',
  'LEVEL_1',
  'JUNIOR',
  'MID',
  'ENGINEER_II',
  'LEVEL_2',
  'ENGINEER_III',
  'LEVEL_3',
  'SENIOR',
  'STAFF',
  'LEAD',
  'PRINCIPAL',
  'MANAGER',
  'DIRECTOR',
  'UNKNOWN',
] as const;

/** How the text asks for something. MENTIONED means that it does not say. */
export const REQUIREMENTS = ['REQUIRED', 'PREFERRED', 'MENTIONED'] as const;
export const EXPERIENCE_AREAS = [
  'GENERAL',
  'IT_SUPPORT',
  'SYSTEMS_ADMINISTRATION',
  'CLOUD',
  'NETWORKING',
  'SOFTWARE_DEVELOPMENT',
  'SECURITY',
  'OTHER',
] as const;
export const EXPERIENCE_REQUIREMENT_LEVELS = ['REQUIRED', 'PREFERRED', 'OPTIONAL', 'UNKNOWN'] as const;

export const EDUCATION_LEVELS = ['SECONDARY', 'VOCATIONAL', 'BACHELOR', 'MASTER', 'DOCTORATE'] as const;

export const TECHNOLOGIES = [
  'ACTIVE_DIRECTORY', 'ANGULAR', 'ANSIBLE', 'APACHE', 'AWS', 'AZURE', 'BACKUP_SOFTWARE', 'BASH', 'CI_CD', 'CISCO', 'CPP',
  'CSHARP', 'DATADOG', 'DHCP', 'DNS', 'DOCKER', 'DOTNET', 'ELASTIC_STACK', 'ENDPOINT_MANAGEMENT', 'FIREWALLS', 'FORTINET',
  'GCP', 'GIT', 'GLPI', 'GO', 'GRAFANA', 'IIS', 'ITIL', 'JAVA', 'JAVASCRIPT', 'JIRA', 'KUBERNETES', 'LINUX', 'MACOS',
  'MICROSOFT_365', 'MONGODB', 'MYSQL', 'NAGIOS', 'NGINX', 'NODEJS', 'ORACLE_DATABASE', 'PALO_ALTO', 'PHP', 'POSTGRESQL',
  'POWERSHELL', 'PROMETHEUS', 'PUPPET', 'PYTHON', 'REACT', 'REDIS', 'ROUTING_SWITCHING', 'RUBY', 'SAP', 'SERVICENOW',
  'SPLUNK', 'SQL', 'SQL_SERVER', 'TCP_IP', 'TERRAFORM', 'TYPESCRIPT', 'UNIX', 'VIRTUALIZATION', 'VLAN', 'VPN', 'VUE',
  'WINDOWS', 'WINDOWS_SERVER', 'ZABBIX',
] as const;

export const CERTIFICATIONS = [
  'AWS_CLOUD_PRACTITIONER', 'AWS_SOLUTIONS_ARCHITECT', 'AZ_104', 'AZ_900', 'CCNA', 'CCNP', 'CEH', 'CISSP', 'CKA',
  'COMPTIA_A_PLUS', 'COMPTIA_NETWORK_PLUS', 'COMPTIA_SECURITY_PLUS', 'ITIL_FOUNDATION', 'LFCS', 'LPIC_1', 'LPIC_2',
  'MD_102', 'MS_900', 'RHCE', 'RHCSA',
] as const;

export const LANGUAGES = ['DUTCH', 'ENGLISH', 'FRENCH', 'GERMAN', 'ITALIAN', 'PORTUGUESE', 'SPANISH'] as const;

/** CEFR A1 and A2 are BASIC, B1 and B2 INTERMEDIATE, C1 and C2 ADVANCED. */
export const LANGUAGE_LEVELS = ['BASIC', 'INTERMEDIATE', 'ADVANCED', 'NATIVE', 'UNKNOWN'] as const;

export const RESPONSIBILITIES = [
  'BACKUP_RECOVERY', 'CLOUD_OPERATIONS', 'DATABASE_ADMINISTRATION', 'DEPLOYMENT_AUTOMATION', 'DOCUMENTATION',
  'HARDWARE_MAINTENANCE', 'INCIDENT_MANAGEMENT', 'INVENTORY_MANAGEMENT', 'MONITORING', 'NETWORK_ADMINISTRATION',
  'SCRIPTING_AUTOMATION', 'SECURITY_OPERATIONS', 'SOFTWARE_DEVELOPMENT', 'SOFTWARE_INSTALLATION', 'SYSTEM_ADMINISTRATION',
  'TICKET_MANAGEMENT', 'USER_SUPPORT', 'USER_TRAINING',
] as const;

export const WORK_REQUIREMENTS = [
  'DRIVING_LICENCE', 'NIGHT_WORK', 'ON_CALL', 'OWN_VEHICLE', 'RELOCATION', 'SHIFT_WORK', 'TRAVEL', 'WEEKEND_WORK',
  'WORK_PERMIT',
] as const;

export const WORK_MODELS_IN_TEXT = ['HYBRID', 'ON_SITE', 'REMOTE'] as const;

export const AD_LANGUAGES = ['ENGLISH', 'PORTUGUESE', 'UNKNOWN'] as const;

/** The districts and regions of ITJobs, plus its "International". */
export const LOCATIONS = [
  'ACORES', 'AVEIRO', 'BEJA', 'BRAGA', 'BRAGANCA', 'CASTELO_BRANCO', 'COIMBRA', 'EVORA', 'FARO', 'GUARDA',
  'INTERNATIONAL', 'LEIRIA', 'LISBOA', 'MADEIRA', 'PORTALEGRE', 'PORTO', 'SANTAREM', 'SETUBAL', 'VIANA_DO_CASTELO',
  'VILA_REAL', 'VISEU',
] as const;

// Values from the structured fields of the API. They keep the names they had before the taxonomies.
export const WORK_MODELS = ['on_site', 'remote', 'hybrid', 'unknown'] as const;
export const EMPLOYMENT_TYPES = ['full_time', 'part_time'] as const;
export const CONTRACTS = ['fixed_term', 'permanent', 'professional_internship', 'services', 'academic_internship'] as const;
export const COMPLETENESS = ['complete', 'incomplete'] as const;
export const CURRENCIES = ['EUR'] as const;
export const SALARY_PERIODS = ['year', 'month'] as const;
export const SALARY_TAXES = ['gross', 'net'] as const;

export type Role = (typeof ROLES)[number];
export type Seniority = (typeof SENIORITIES)[number];
export type Requirement = (typeof REQUIREMENTS)[number];
export type ExperienceArea = (typeof EXPERIENCE_AREAS)[number];
export type ExperienceRequirementLevel = (typeof EXPERIENCE_REQUIREMENT_LEVELS)[number];
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export type Technology = (typeof TECHNOLOGIES)[number];
export type Certification = (typeof CERTIFICATIONS)[number];
export type Language = (typeof LANGUAGES)[number];
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];
export type Responsibility = (typeof RESPONSIBILITIES)[number];
export type WorkRequirement = (typeof WORK_REQUIREMENTS)[number];
export type WorkModelInText = (typeof WORK_MODELS_IN_TEXT)[number];
export type AdLanguage = (typeof AD_LANGUAGES)[number];
export type Location = (typeof LOCATIONS)[number];
export type WorkModel = (typeof WORK_MODELS)[number];
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export type Contract = (typeof CONTRACTS)[number];
