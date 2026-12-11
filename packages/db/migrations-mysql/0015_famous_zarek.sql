CREATE INDEX `account_ledger_ref_idx` ON `account_ledger` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE INDEX `ledger_events_ref_idx` ON `ledger_events` (`ref_type`,`ref_id`);