CREATE TABLE `number_series` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`doc_type` text NOT NULL,
	`device_code` text NOT NULL,
	`next_number` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `number_series_business_doc_device_idx` ON `number_series` (`business_id`,`doc_type`,`device_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_business_invoice_number_idx` ON `sales` (`business_id`,`invoice_number`);