CREATE TABLE `telegram_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_sent_at` integer,
	`last_attempt_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telegram_state_singleton" CHECK("telegram_state"."id" = 1),
	CONSTRAINT "telegram_state_attempts" CHECK("telegram_state"."attempts" >= 0)
);
