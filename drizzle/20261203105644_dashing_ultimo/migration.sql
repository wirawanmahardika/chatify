ALTER TABLE `sessions` ADD `user_agent` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `ip_address` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `last_active_at` integer NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `created_at` integer NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY,
	`friend_code` text NOT NULL UNIQUE,
	`username` text NOT NULL UNIQUE,
	`display_name` text,
	`bio` text,
	`email` text UNIQUE,
	`email_verified_at` integer,
	`password_hash` text NOT NULL,
	`password_changed_at` integer,
	`avatar_url` text,
	`presence_status` text DEFAULT 'online' NOT NULL,
	`custom_status` text,
	`last_seen_at` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_users`(`id`, `friend_code`, `username`, `password_hash`, `avatar_url`, `last_seen_at`, `created_at`) SELECT `id`, `friend_code`, `username`, `password_hash`, `avatar_url`, `last_seen_at`, `created_at` FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;