CREATE TABLE `cv_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity` text NOT NULL,
	`created` integer NOT NULL,
	`photo` integer NOT NULL,
	`pdf` blob NOT NULL,
	FOREIGN KEY (`opportunity`) REFERENCES `opportunities`(`key`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cv_by_job` ON `cv_versions` (`opportunity`,`id`);--> statement-breakpoint
ALTER TABLE `opportunities` ADD `application_url` text;