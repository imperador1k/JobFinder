CREATE TABLE `preference_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`saved_at` integer NOT NULL,
	`preferences` text NOT NULL,
	CONSTRAINT "preference_history_preferences" CHECK(json_valid("preference_history"."preferences") AND json_type("preference_history"."preferences") = 'object')
);
--> statement-breakpoint
CREATE INDEX `preference_history_saved_at` ON `preference_history` (`saved_at`,`id`);
