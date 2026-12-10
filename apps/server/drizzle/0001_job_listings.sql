CREATE TABLE `job_listings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`url` text NOT NULL,
	`completeness` text NOT NULL,
	`locations` text NOT NULL,
	`country_code` text,
	`work_model` text NOT NULL,
	`employment_types` text NOT NULL,
	`contracts` text NOT NULL,
	`salary_min` integer,
	`salary_max` integer,
	`salary_currency` text,
	`salary_period` text,
	`salary_tax` text,
	`facts` text NOT NULL,
	`facts_version` integer NOT NULL,
	`published_at` integer,
	`source_updated_at` integer,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "job_listings_external_id_digits" CHECK(length("job_listings"."external_id") BETWEEN 1 AND 15 AND "job_listings"."external_id" NOT GLOB '*[^0-9]*'),
	CONSTRAINT "job_listings_url_from_id" CHECK("job_listings"."url" = 'https://www.itjobs.pt/oferta/' || "job_listings"."external_id"),
	CONSTRAINT "job_listings_source" CHECK("job_listings"."source" IN ('itjobs')),
	CONSTRAINT "job_listings_completeness" CHECK("job_listings"."completeness" IN ('complete', 'incomplete')),
	CONSTRAINT "job_listings_work_model" CHECK("job_listings"."work_model" IN ('on_site', 'remote', 'hybrid', 'unknown')),
	CONSTRAINT "job_listings_country_code" CHECK("job_listings"."country_code" IS NULL OR "job_listings"."country_code" GLOB '[A-Z][A-Z]'),
	CONSTRAINT "job_listings_lists" CHECK(json_valid("job_listings"."locations") AND json_type("job_listings"."locations") = 'array' AND json_valid("job_listings"."employment_types") AND json_type("job_listings"."employment_types") = 'array' AND json_valid("job_listings"."contracts") AND json_type("job_listings"."contracts") = 'array'),
	CONSTRAINT "job_listings_facts" CHECK(json_valid("job_listings"."facts") AND json_type("job_listings"."facts") = 'object'),
	CONSTRAINT "job_listings_salary_has_units" CHECK(("job_listings"."salary_min" IS NULL AND "job_listings"."salary_max" IS NULL)
        = ("job_listings"."salary_currency" IS NULL) AND ("job_listings"."salary_currency" IS NULL) = ("job_listings"."salary_period" IS NULL)),
	CONSTRAINT "job_listings_salary_values" CHECK(("job_listings"."salary_currency" IS NULL OR "job_listings"."salary_currency" IN ('EUR'))
        AND ("job_listings"."salary_period" IS NULL OR "job_listings"."salary_period" IN ('year', 'month'))
        AND ("job_listings"."salary_tax" IS NULL OR "job_listings"."salary_tax" IN ('gross', 'net')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_listings_source_external_id` ON `job_listings` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `job_listings_job_id` ON `job_listings` (`job_id`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `source_syncs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`active_at` integer NOT NULL,
	`finished_at` integer,
	`created` integer DEFAULT 0 NOT NULL,
	`updated` integer DEFAULT 0 NOT NULL,
	`unchanged` integer DEFAULT 0 NOT NULL,
	`rejected` integer DEFAULT 0 NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `source_syncs_source_started_at` ON `source_syncs` (`source`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `source_syncs_one_running` ON `source_syncs` (`source`) WHERE "source_syncs"."status" = 'running';