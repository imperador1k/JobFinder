PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cv_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity` text NOT NULL,
	`created` integer NOT NULL,
	`photo` integer NOT NULL,
	`pdf` blob NOT NULL,
	`status` text DEFAULT 'approved' NOT NULL,
	`method` text DEFAULT 'local' NOT NULL,
	`model` text,
	`template_version` integer DEFAULT 1 NOT NULL,
	`content` text,
	`explanation` text,
	`profile_hash` text,
	FOREIGN KEY (`opportunity`) REFERENCES `opportunities`(`key`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cv_status" CHECK("__new_cv_versions"."status" IN ('draft','approved')),
	CONSTRAINT "cv_method" CHECK("__new_cv_versions"."method" IN ('local','groq_selection','groq_assisted'))
);
--> statement-breakpoint
INSERT INTO `__new_cv_versions`("id", "opportunity", "created", "photo", "pdf") SELECT "id", "opportunity", "created", "photo", "pdf" FROM `cv_versions`;--> statement-breakpoint
DROP TABLE `cv_versions`;--> statement-breakpoint
ALTER TABLE `__new_cv_versions` RENAME TO `cv_versions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `cv_by_job` ON `cv_versions` (`opportunity`,`id`);