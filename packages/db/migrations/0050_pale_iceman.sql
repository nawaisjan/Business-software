ALTER TABLE `branches` ADD `phone` text;--> statement-breakpoint
ALTER TABLE `branches` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `kind` text DEFAULT 'godown' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `branch_id` text REFERENCES branches(id);