CREATE TABLE `room_keys` (
	`room_id` text NOT NULL,
	`user_id` text NOT NULL,
	`encrypted_key` text NOT NULL,
	`sender_public_key` text NOT NULL,
	`key_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `room_keys_pk` PRIMARY KEY(`room_id`, `user_id`),
	CONSTRAINT `fk_room_keys_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_room_keys_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `messages` ADD `is_encrypted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `public_key` text;--> statement-breakpoint
ALTER TABLE `users` ADD `encrypted_private_key` text;--> statement-breakpoint
CREATE INDEX `room_keys_user_id_idx` ON `room_keys` (`user_id`);