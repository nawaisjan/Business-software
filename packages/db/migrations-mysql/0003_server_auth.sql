CREATE TABLE `auth_sessions` (
	`token_hash` char(64) NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`created_at` bigint NOT NULL,
	`last_seen_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`revoked_at` bigint,
	CONSTRAINT `auth_sessions_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `device_tokens` (
	`token_hash` char(64) NOT NULL,
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`created_at` bigint NOT NULL,
	`last_used_at` bigint,
	`revoked_at` bigint,
	CONSTRAINT `device_tokens_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `owner_logins` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`email` varchar(254),
	`phone` varchar(20),
	`password_hash` varchar(255) NOT NULL,
	`failed_attempts` int NOT NULL DEFAULT 0,
	`locked_until` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `owner_logins_id` PRIMARY KEY(`id`),
	CONSTRAINT `owner_logins_email_idx` UNIQUE(`email`),
	CONSTRAINT `owner_logins_phone_idx` UNIQUE(`phone`),
	CONSTRAINT `owner_logins_user_idx` UNIQUE(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `pairing_codes` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`code_hash` char(64) NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`used_at` bigint,
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `pairing_codes_id` PRIMARY KEY(`id`),
	CONSTRAINT `pairing_codes_code_idx` UNIQUE(`code_hash`)
);
--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_device_id_devices_id_fk` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `device_tokens` ADD CONSTRAINT `device_tokens_device_id_devices_id_fk` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `device_tokens` ADD CONSTRAINT `device_tokens_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `owner_logins` ADD CONSTRAINT `owner_logins_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `owner_logins` ADD CONSTRAINT `owner_logins_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pairing_codes` ADD CONSTRAINT `pairing_codes_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pairing_codes` ADD CONSTRAINT `pairing_codes_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pairing_codes` ADD CONSTRAINT `pairing_codes_device_id_devices_id_fk` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `auth_sessions_device_idx` ON `auth_sessions` (`device_id`);--> statement-breakpoint
CREATE INDEX `device_tokens_device_idx` ON `device_tokens` (`device_id`);