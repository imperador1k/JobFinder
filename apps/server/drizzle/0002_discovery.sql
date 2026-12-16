CREATE TABLE `discovery_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`preferences` text,
	`report` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "single_profile" CHECK("discovery_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `opportunities` (
	`key` text PRIMARY KEY NOT NULL,
	`details` text NOT NULL,
	`state` text DEFAULT 'new' NOT NULL,
	`added` integer NOT NULL,
	`published` integer,
	CONSTRAINT "opportunity_details" CHECK(json_valid("opportunities"."details") AND json_type("opportunities"."details") = 'object'),
	CONSTRAINT "opportunity_state" CHECK("opportunities"."state" IN ('new','saved','applied','ignored'))
);
