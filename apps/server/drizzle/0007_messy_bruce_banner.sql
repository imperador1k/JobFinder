CREATE TABLE `analysis_queue_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`last_source` text,
	CONSTRAINT "analysis_queue_settings_singleton" CHECK("analysis_queue_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `opportunity_analyses` (
	`opportunity_key` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_analysis_at` integer,
	`last_success_at` integer,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`next_retry_at` integer,
	`extractor_version` integer DEFAULT 0 NOT NULL,
	`failure_reason` text,
	`coverage` integer,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`manual_information` integer DEFAULT false NOT NULL,
	`manual_fields` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`opportunity_key`) REFERENCES `opportunities`(`key`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "opportunity_analysis_status" CHECK("opportunity_analyses"."status" IN ('pending','processing','analysed','partial','failed','unavailable','retry_scheduled','manual_review')),
	CONSTRAINT "opportunity_analysis_failure" CHECK("opportunity_analyses"."failure_reason" IS NULL OR "opportunity_analyses"."failure_reason" IN ('unsupported_source','provider_not_found','provider_forbidden','provider_rate_limited','provider_unavailable','invalid_response','empty_description','description_too_short','retry_exhausted')),
	CONSTRAINT "opportunity_analysis_coverage" CHECK("opportunity_analyses"."coverage" IS NULL OR "opportunity_analyses"."coverage" BETWEEN 0 AND 100),
	CONSTRAINT "opportunity_analysis_manual_fields" CHECK(json_valid("opportunity_analyses"."manual_fields") AND json_type("opportunity_analyses"."manual_fields") = 'array')
);
--> statement-breakpoint
CREATE INDEX `opportunity_analyses_due` ON `opportunity_analyses` (`status`,`next_retry_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `opportunity_analyses_source_due` ON `opportunity_analyses` (`source`,`status`,`next_retry_at`,`created_at`);
--> statement-breakpoint
INSERT INTO `analysis_queue_settings` (`id`, `lease_until`, `last_source`) VALUES (1, 0, NULL);
--> statement-breakpoint
INSERT INTO `opportunity_analyses` (
  `opportunity_key`, `source`, `status`, `created_at`, `updated_at`,
  `last_analysis_at`, `last_success_at`, `attempt_count`, `next_retry_at`,
  `extractor_version`, `failure_reason`, `coverage`, `lease_until`,
  `manual_information`, `manual_fields`
)
SELECT
  `key`,
  substr(`key`, 1, instr(`key`, ':') - 1),
  CASE
    WHEN substr(`key`, 1, instr(`key`, ':') - 1) IN (
      'BoschGroup', 'Devoteam', 'NatixisInPortugal', 'AlterSolutions', 'Devexperts', 'Eurofins',
      'Cloudflare', 'Datadog', 'Feedzai', 'PagerDuty', 'Talkdesk',
      'EverAI', 'Zego', 'Ashby', 'Jobicy'
    ) THEN 'pending'
    ELSE 'unavailable'
  END,
  `added`,
  `added`,
  NULL,
  NULL,
  0,
  NULL,
  0,
  CASE
    WHEN substr(`key`, 1, instr(`key`, ':') - 1) IN (
      'BoschGroup', 'Devoteam', 'NatixisInPortugal', 'AlterSolutions', 'Devexperts', 'Eurofins',
      'Cloudflare', 'Datadog', 'Feedzai', 'PagerDuty', 'Talkdesk',
      'EverAI', 'Zego', 'Ashby', 'Jobicy'
    ) THEN NULL
    ELSE 'unsupported_source'
  END,
  NULL,
  0,
  0,
  '[]'
FROM `opportunities`;