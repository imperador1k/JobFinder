CREATE TABLE `application_checklist` (
	`opportunity_key` text NOT NULL,
	`item` text NOT NULL,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`opportunity_key`, `item`),
	FOREIGN KEY (`opportunity_key`) REFERENCES `opportunities`(`key`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "application_checklist_item" CHECK("application_checklist"."item" IN ('listing_reviewed','documents_ready'))
);
--> statement-breakpoint
CREATE TABLE `application_state_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity_key` text NOT NULL,
	`state` text NOT NULL,
	`changed_at` integer NOT NULL,
	FOREIGN KEY (`opportunity_key`) REFERENCES `opportunities`(`key`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "application_state_history_state" CHECK("application_state_history"."state" IN ('new','saved','applied','ignored'))
);
--> statement-breakpoint
CREATE INDEX `application_state_history_opportunity` ON `application_state_history` (`opportunity_key`,`changed_at`,`id`);