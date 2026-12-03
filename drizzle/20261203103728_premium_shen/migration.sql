PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY,
	`friend_code` text NOT NULL UNIQUE,
	`username` text NOT NULL UNIQUE,
	`password_hash` text NOT NULL,
	`avatar_url` text,
	`last_seen_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_users`(`id`, `friend_code`, `username`, `password_hash`, `avatar_url`, `last_seen_at`, `created_at`) SELECT `id`, upper(substr(hex(randomblob(2)), 1, 4) || '-' || substr(hex(randomblob(2)), 1, 4)), `username`, `password_hash`, `avatar_url`, `last_seen_at`, `created_at` FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;