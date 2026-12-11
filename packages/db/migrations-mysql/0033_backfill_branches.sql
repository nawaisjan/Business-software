-- Branches (plans/research/branches.md): everything that existed belongs to the main (oldest) branch.
-- Deterministic, so every till and the server compute the same values.
UPDATE warehouses SET branch_id = (SELECT b.id FROM branches b WHERE b.business_id = warehouses.business_id ORDER BY b.created_at, b.id LIMIT 1) WHERE branch_id IS NULL;--> statement-breakpoint
-- Each branch's oldest stock place is its shop (the tills sell from it); the rest are godowns.
UPDATE warehouses SET kind = 'shop' WHERE NOT EXISTS (SELECT 1 FROM warehouses o WHERE o.branch_id = warehouses.branch_id AND (o.created_at < warehouses.created_at OR (o.created_at = warehouses.created_at AND o.id < warehouses.id)));--> statement-breakpoint
UPDATE devices SET branch_id = (SELECT b.id FROM branches b WHERE b.business_id = devices.business_id ORDER BY b.created_at, b.id LIMIT 1) WHERE branch_id IS NULL;--> statement-breakpoint
-- Cash drawers belong to a branch; bank accounts and wallets are shared by every branch.
UPDATE accounts SET branch_id = NULL WHERE type <> 'cash';--> statement-breakpoint
UPDATE accounts SET branch_id = (SELECT b.id FROM branches b WHERE b.business_id = accounts.business_id ORDER BY b.created_at, b.id LIMIT 1) WHERE type = 'cash' AND branch_id IS NULL;--> statement-breakpoint
-- Owners work across all branches.
UPDATE users SET branch_id = NULL WHERE role = 'owner';
