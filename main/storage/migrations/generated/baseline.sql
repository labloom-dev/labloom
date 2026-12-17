CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`stored_name` text NOT NULL,
	`original_name` text NOT NULL,
	`media_type` text NOT NULL,
	`size` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_stored_name_unique` ON `attachments` (`stored_name`);
--> statement-breakpoint
CREATE TABLE `attrs_meta` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`name` text,
	`metadata` text DEFAULT '{}' NOT NULL,
	CONSTRAINT "attrs_meta_metadata_object" CHECK(json_valid("attrs_meta"."metadata") AND json_type("attrs_meta"."metadata") = 'object')
) STRICT;
--> statement-breakpoint
CREATE TABLE `blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`content` text,
	`children` text DEFAULT '[]' NOT NULL,
	CONSTRAINT "blocks_children_array" CHECK(json_valid("blocks"."children") AND json_type("blocks"."children") = 'array'),
	CONSTRAINT "blocks_title_children_empty" CHECK("blocks"."type" <> 'title' OR json_array_length("blocks"."children") = 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `feed_items` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`external_id` text,
	`title` text NOT NULL,
	`url` text,
	`normalized_url` text,
	`content_fingerprint` text,
	`authors` text NOT NULL,
	`summary` text NOT NULL,
	`raw_content` text DEFAULT '' NOT NULL,
	`has_full_content` integer DEFAULT false NOT NULL,
	`published_at` integer,
	`is_read` integer DEFAULT false NOT NULL,
	`reading_position` text,
	`paper_id` text,
	`pdf_url` text,
	FOREIGN KEY (`source_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `feed_items_date` ON `feed_items` ("published_at" desc);
--> statement-breakpoint
CREATE INDEX `feed_items_url` ON `feed_items` (`source_id`,`normalized_url`);
--> statement-breakpoint
CREATE INDEX `feed_items_fingerprint` ON `feed_items` (`source_id`,`content_fingerprint`);
--> statement-breakpoint
CREATE INDEX `feed_items_paper` ON `feed_items` (`paper_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `feed_items_source_id_external_id_unique` ON `feed_items` (`source_id`,`external_id`);
--> statement-breakpoint
CREATE TABLE `feed_schedule` (
	`source_id` text PRIMARY KEY NOT NULL,
	`automatic` integer DEFAULT true NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`retry_after` integer,
	FOREIGN KEY (`source_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "feed_schedule_automatic" CHECK("feed_schedule"."automatic" IN (0, 1))
) STRICT;
--> statement-breakpoint
CREATE TABLE `link_refs` (
	`source_kind` text NOT NULL,
	`source_id` text NOT NULL,
	`source_field` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	PRIMARY KEY(`source_kind`, `source_id`, `source_field`, `target_kind`, `target_id`)
);
--> statement-breakpoint
CREATE INDEX `link_refs_target` ON `link_refs` (`target_kind`,`target_id`);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`timer_id` text NOT NULL,
	`page_id` text NOT NULL,
	`attr_id` text NOT NULL,
	`attr_name` text NOT NULL,
	`attr_type` text NOT NULL,
	`attr_value` integer,
	`lead_seconds` integer,
	`due_at` integer,
	`fired_at` integer NOT NULL,
	`seen` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notifications_attr_type" CHECK("notifications"."attr_type" IN ('minute', 'hour', 'day', 'month', 'year')),
	CONSTRAINT "notifications_lead_seconds" CHECK("notifications"."lead_seconds" >= 0),
	CONSTRAINT "notifications_seen" CHECK("notifications"."seen" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_timer_id_unique` ON `notifications` (`timer_id`);
--> statement-breakpoint
CREATE INDEX `notifications_page` ON `notifications` (`page_id`);
--> statement-breakpoint
CREATE TABLE `page_attrs` (
	`page_id` text NOT NULL,
	`attr_id` text NOT NULL,
	`value` ANY DEFAULT NULL,
	PRIMARY KEY(`page_id`, `attr_id`),
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`attr_id`) REFERENCES `attrs_meta`(`id`) ON UPDATE no action ON DELETE no action
) STRICT;
--> statement-breakpoint
CREATE INDEX `page_attrs_by_value` ON `page_attrs` (`attr_id`,`value`);
--> statement-breakpoint
CREATE INDEX `page_attrs_order` ON `page_attrs` (`attr_id`,"value" desc,`page_id`);
--> statement-breakpoint
CREATE TABLE `pages` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title_block_id` text NOT NULL,
	`children` text DEFAULT '[]' NOT NULL,
	`manual_deleted` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`title_block_id`) REFERENCES `blocks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pages_kind" CHECK("pages"."kind" IN ('editable', 'paper', 'annotation', 'feed')),
	CONSTRAINT "pages_manual_deleted" CHECK("pages"."manual_deleted" IN (0, 1)),
	CONSTRAINT "pages_children_array" CHECK(json_valid("pages"."children") AND json_type("pages"."children") = 'array'),
	CONSTRAINT "pages_body_forbidden" CHECK("pages"."kind" NOT IN ('feed', 'paper') OR json_array_length("pages"."children") = 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `sync_refs` (
	`container_kind` text NOT NULL,
	`container_id` text NOT NULL,
	`slot` text NOT NULL,
	`position` integer NOT NULL,
	`block_id` text NOT NULL,
	PRIMARY KEY(`container_kind`, `container_id`, `slot`, `position`),
	FOREIGN KEY (`block_id`) REFERENCES `blocks`(`id`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "sync_refs_container_kind" CHECK("sync_refs"."container_kind" IN ('page', 'block')),
	CONSTRAINT "sync_refs_slot" CHECK("sync_refs"."slot" IN ('title', 'children')),
	CONSTRAINT "sync_refs_position" CHECK("sync_refs"."position" >= 0),
	CONSTRAINT "sync_refs_title" CHECK("sync_refs"."slot" != 'title' OR ("sync_refs"."container_kind" = 'page' AND "sync_refs"."position" = 0))
) STRICT;
--> statement-breakpoint
CREATE INDEX `sync_refs_by_block` ON `sync_refs` (`block_id`);
--> statement-breakpoint
CREATE TABLE `timers` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`page_id` text NOT NULL,
	`attr_id` text NOT NULL,
	`lead_seconds` integer DEFAULT 0 NOT NULL,
	`exact_at` integer,
	`planned_at` integer,
	`due_at` integer,
	`pending` integer DEFAULT true NOT NULL,
	`state` text DEFAULT 'enabled' NOT NULL,
	FOREIGN KEY (`page_id`,`attr_id`) REFERENCES `page_attrs`(`page_id`,`attr_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "timers_lead_seconds" CHECK("timers"."lead_seconds" >= 0 AND ("timers"."exact_at" IS NULL OR "timers"."lead_seconds" = 0)),
	CONSTRAINT "timers_pending" CHECK("timers"."pending" IN (0, 1)),
	CONSTRAINT "timers_state" CHECK("timers"."state" IN ('enabled', 'disabled', 'expired'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `timers_relative` ON `timers` (`page_id`,`attr_id`,`lead_seconds`) WHERE "timers"."exact_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `timers_absolute` ON `timers` (`page_id`,`attr_id`,`exact_at`) WHERE "timers"."exact_at" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `timers_due` ON `timers` (`due_at`);
--> statement-breakpoint
CREATE INDEX `timers_reminder_due` ON `timers` (`due_at`) WHERE "timers"."due_at" IS NOT NULL AND "timers"."attr_id" NOT IN ('feed_refresh','repeat_rule');
--> statement-breakpoint
CREATE TABLE `workspace_meta` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_modified_at` integer NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	CONSTRAINT "workspace_meta_settings_object" CHECK(json_valid("workspace_meta"."settings") AND json_type("workspace_meta"."settings") = 'object')
) STRICT;
--> statement-breakpoint
CREATE TRIGGER pages_uses_insert AFTER INSERT ON pages
            BEGIN

            SELECT RAISE(ABORT, 'children must contain block ID strings')
            WHERE EXISTS (SELECT 1 FROM json_each(NEW.children) WHERE type != 'text');


                INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
                VALUES ('page', NEW.id, 'title', 0, NEW.title_block_id);


            INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
            SELECT 'page', NEW.id, 'children', key, value FROM json_each(NEW.children);

            END;
--> statement-breakpoint
CREATE TRIGGER pages_uses_update AFTER UPDATE OF id, title_block_id, children ON pages
            WHEN NEW.id IS NOT OLD.id OR NEW.title_block_id IS NOT OLD.title_block_id OR NEW.children IS NOT OLD.children
            BEGIN
                DELETE FROM sync_refs WHERE container_kind = 'page' AND container_id = OLD.id;

            SELECT RAISE(ABORT, 'children must contain block ID strings')
            WHERE EXISTS (SELECT 1 FROM json_each(NEW.children) WHERE type != 'text');


                INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
                VALUES ('page', NEW.id, 'title', 0, NEW.title_block_id);


            INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
            SELECT 'page', NEW.id, 'children', key, value FROM json_each(NEW.children);

            END;
--> statement-breakpoint
CREATE TRIGGER pages_uses_delete AFTER DELETE ON pages
            BEGIN
                DELETE FROM sync_refs WHERE container_kind = 'page' AND container_id = OLD.id;
            END;
--> statement-breakpoint
CREATE TRIGGER blocks_uses_insert AFTER INSERT ON blocks
            BEGIN

            SELECT RAISE(ABORT, 'children must contain block ID strings')
            WHERE EXISTS (SELECT 1 FROM json_each(NEW.children) WHERE type != 'text');



            INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
            SELECT 'block', NEW.id, 'children', key, value FROM json_each(NEW.children);

            END;
--> statement-breakpoint
CREATE TRIGGER blocks_uses_update AFTER UPDATE OF id, children ON blocks
            WHEN NEW.id IS NOT OLD.id OR NEW.children IS NOT OLD.children
            BEGIN
                DELETE FROM sync_refs WHERE container_kind = 'block' AND container_id = OLD.id;

            SELECT RAISE(ABORT, 'children must contain block ID strings')
            WHERE EXISTS (SELECT 1 FROM json_each(NEW.children) WHERE type != 'text');



            INSERT INTO sync_refs (container_kind, container_id, slot, position, block_id)
            SELECT 'block', NEW.id, 'children', key, value FROM json_each(NEW.children);

            END;
--> statement-breakpoint
CREATE TRIGGER blocks_uses_delete AFTER DELETE ON blocks
            BEGIN
                DELETE FROM sync_refs WHERE container_kind = 'block' AND container_id = OLD.id;
            END;
--> statement-breakpoint
CREATE TRIGGER pages_modified_insert AFTER INSERT ON pages

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER pages_modified_update AFTER UPDATE ON pages
                WHEN NEW.id IS NOT OLD.id OR NEW.kind IS NOT OLD.kind OR NEW.title_block_id IS NOT OLD.title_block_id OR NEW.children IS NOT OLD.children
                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER pages_modified_delete AFTER DELETE ON pages

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER blocks_modified_insert AFTER INSERT ON blocks

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER blocks_modified_update AFTER UPDATE ON blocks
                WHEN NEW.id IS NOT OLD.id OR NEW.type IS NOT OLD.type OR NEW.content IS NOT OLD.content OR NEW.children IS NOT OLD.children
                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER blocks_modified_delete AFTER DELETE ON blocks

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER attrs_meta_modified_insert AFTER INSERT ON attrs_meta

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER attrs_meta_modified_update AFTER UPDATE ON attrs_meta
                WHEN NEW.id IS NOT OLD.id OR NEW.type IS NOT OLD.type OR NEW.name IS NOT OLD.name OR NEW.metadata IS NOT OLD.metadata
                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER attrs_meta_modified_delete AFTER DELETE ON attrs_meta

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER page_attrs_modified_insert AFTER INSERT ON page_attrs

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER page_attrs_modified_update AFTER UPDATE ON page_attrs
                WHEN NEW.page_id IS NOT OLD.page_id OR NEW.attr_id IS NOT OLD.attr_id OR NEW.value IS NOT OLD.value
                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER page_attrs_modified_delete AFTER DELETE ON page_attrs

                BEGIN
                    UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
                END;
--> statement-breakpoint
CREATE TRIGGER workspace_meta_modified AFTER UPDATE OF name, settings ON workspace_meta
        WHEN NEW.name IS NOT OLD.name OR NEW.settings IS NOT OLD.settings
        BEGIN
            UPDATE workspace_meta SET last_modified_at = CAST(round(unixepoch('subsec') * 1000) AS INTEGER);
        END;
--> statement-breakpoint
CREATE TRIGGER pages_attrs_delete AFTER DELETE ON pages
            BEGIN
                DELETE FROM page_attrs WHERE page_id = OLD.id;
            END;
--> statement-breakpoint
CREATE TRIGGER blocks_links_delete AFTER DELETE ON blocks
            BEGIN
                DELETE FROM link_refs WHERE source_kind = 'block' AND source_id = OLD.id;
            END;
--> statement-breakpoint
CREATE TRIGGER page_attrs_links_delete AFTER DELETE ON page_attrs
            BEGIN
                DELETE FROM link_refs WHERE source_kind = 'page' AND source_id = OLD.page_id AND source_field = OLD.attr_id;
            END;