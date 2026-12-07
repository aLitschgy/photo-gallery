ALTER TABLE `photos` ADD `description` text;--> statement-breakpoint
ALTER TABLE `photos` ADD `license` text DEFAULT 'CC-BY-NC-SA-4.0' NOT NULL;