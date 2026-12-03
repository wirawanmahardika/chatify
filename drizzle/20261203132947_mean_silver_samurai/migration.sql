ALTER TABLE `rooms` ADD `current_key_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_room_keys` (
	`room_id` text NOT NULL,
	`user_id` text NOT NULL,
	`encrypted_key` text NOT NULL,
	`sender_public_key` text NOT NULL,
	`key_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `room_keys_pk` PRIMARY KEY(`room_id`, `user_id`, `key_version`),
	CONSTRAINT `fk_room_keys_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_room_keys_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_room_keys`(`room_id`, `user_id`, `encrypted_key`, `sender_public_key`, `key_version`, `created_at`) SELECT `room_id`, `user_id`, `encrypted_key`, `sender_public_key`, `key_version`, `created_at` FROM `room_keys`;--> statement-breakpoint
DROP TABLE `room_keys`;--> statement-breakpoint
ALTER TABLE `__new_room_keys` RENAME TO `room_keys`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `room_keys_user_id_idx` ON `room_keys` (`user_id`);