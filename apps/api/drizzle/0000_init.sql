CREATE TABLE "actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"chain_id" uuid,
	"position" integer,
	"title" text NOT NULL,
	"how_note" text,
	"owner_person_id" uuid NOT NULL,
	"due_on" date,
	"is_deadline" boolean DEFAULT false NOT NULL,
	"due_source" text DEFAULT 'manual' NOT NULL,
	"anchor_label" text,
	"offset_value" integer,
	"offset_unit" text,
	"status" text DEFAULT 'open' NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actions_status_check" CHECK ("actions"."status" in ('open', 'done')),
	CONSTRAINT "actions_due_source_check" CHECK ("actions"."due_source" in ('template', 'manual')),
	CONSTRAINT "actions_offset_unit_check" CHECK ("actions"."offset_unit" is null or "actions"."offset_unit" in ('days', 'months')),
	CONSTRAINT "actions_offset_value_check" CHECK ("actions"."offset_value" is null or "actions"."offset_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "attachments_file_name_check" CHECK (char_length("attachments"."file_name") between 1 and 255),
	CONSTRAINT "attachments_size_bytes_check" CHECK ("attachments"."size_bytes" >= 0),
	CONSTRAINT "attachments_sha256_check" CHECK ("attachments"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_person_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"client_id" uuid,
	"matter_id" uuid,
	"ip" text,
	"request_id" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "auth_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "auth_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_feeds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "calendar_feeds_person_id_key" UNIQUE("person_id"),
	CONSTRAINT "calendar_feeds_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "calendar_feeds_token_hash_check" CHECK ("calendar_feeds"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"name" text NOT NULL,
	"group_name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "categories_practice_name_key" UNIQUE("practice_id","name")
);
--> statement-breakpoint
CREATE TABLE "chains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"name" text NOT NULL,
	"template_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"name" text NOT NULL,
	"short_name" text,
	"type" text NOT NULL,
	"tax_id" text,
	"city" text,
	"contact_name" text,
	"phone" text,
	"email" text,
	"dropbox_ref" text,
	"client_since" integer,
	"name_search" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clients_type_check" CHECK ("clients"."type" in ('natural', 'natural_joint', 'legal', 'foreign_legal')),
	CONSTRAINT "clients_tax_id_check" CHECK ("clients"."tax_id" is null or "clients"."tax_id" ~ '^[0-9]{9}$'),
	CONSTRAINT "clients_client_since_check" CHECK ("clients"."client_since" is null or "clients"."client_since" between 1900 and 2999)
);
--> statement-breakpoint
CREATE TABLE "event_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"url" text NOT NULL,
	"label" text,
	"kind" text DEFAULT 'other' NOT NULL,
	CONSTRAINT "event_links_url_check" CHECK (char_length("event_links"."url") between 1 and 2048),
	CONSTRAINT "event_links_kind_check" CHECK ("event_links"."kind" in ('dropbox', 'email', 'other'))
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"occurred_on" date NOT NULL,
	"start_time" time,
	"end_time" time,
	"minutes" integer DEFAULT 0 NOT NULL,
	"kind" text NOT NULL,
	"note" text,
	"author_person_id" uuid NOT NULL,
	"billable" boolean DEFAULT true NOT NULL,
	"rate_cents" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'composer' NOT NULL,
	"source_action_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_minutes_check" CHECK ("events"."minutes" between 0 and 1440),
	CONSTRAINT "events_times_check" CHECK (("events"."start_time" is null) = ("events"."end_time" is null)),
	CONSTRAINT "events_kind_check" CHECK ("events"."kind" in ('note', 'call', 'meeting', 'office_visit', 'drafting', 'opinion', 'service', 'document_received', 'filing')),
	CONSTRAINT "events_source_check" CHECK ("events"."source" in ('composer', 'quick')),
	CONSTRAINT "events_note_check" CHECK ("events"."note" is null or char_length("events"."note") <= 10000),
	CONSTRAINT "events_rate_cents_check" CHECK ("events"."rate_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"external_number" text NOT NULL,
	"issued_on" date NOT NULL,
	"net_cents" integer NOT NULL,
	"vat_rate_bp" integer DEFAULT 2400 NOT NULL,
	"gross_cents" integer NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_practice_external_number_key" UNIQUE("practice_id","external_number"),
	CONSTRAINT "invoices_external_number_check" CHECK (char_length("invoices"."external_number") between 1 and 40),
	CONSTRAINT "invoices_net_cents_check" CHECK ("invoices"."net_cents" > 0),
	CONSTRAINT "invoices_vat_rate_bp_check" CHECK ("invoices"."vat_rate_bp" between 0 and 10000),
	CONSTRAINT "invoices_gross_cents_check" CHECK ("invoices"."gross_cents" >= "invoices"."net_cents")
);
--> statement-breakpoint
CREATE TABLE "matter_anchor_dates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"label" text NOT NULL,
	"value_on" date,
	CONSTRAINT "matter_anchor_dates_matter_label_key" UNIQUE("matter_id","label")
);
--> statement-breakpoint
CREATE TABLE "matter_counters" (
	"practice_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "matter_counters_pkey" PRIMARY KEY("practice_id","year"),
	CONSTRAINT "matter_counters_last_seq_check" CHECK ("matter_counters"."last_seq" >= 0)
);
--> statement-breakpoint
CREATE TABLE "matter_people" (
	"practice_id" uuid NOT NULL,
	"matter_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	CONSTRAINT "matter_people_pkey" PRIMARY KEY("matter_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "matters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"code" text NOT NULL,
	"year" integer NOT NULL,
	"seq" integer NOT NULL,
	"category_id" uuid NOT NULL,
	"template_id" uuid,
	"title" text NOT NULL,
	"title_search" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"lead_person_id" uuid NOT NULL,
	"counterparty" text,
	"dropbox_ref" text,
	"rate_cents" integer,
	"opened_on" date NOT NULL,
	"closed_on" date,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matters_practice_code_key" UNIQUE("practice_id","code"),
	CONSTRAINT "matters_status_check" CHECK ("matters"."status" in ('active', 'archived')),
	CONSTRAINT "matters_seq_check" CHECK ("matters"."seq" > 0),
	CONSTRAINT "matters_rate_cents_check" CHECK ("matters"."rate_cents" is null or "matters"."rate_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"received_on" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_cents_check" CHECK ("payments"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"full_name" text NOT NULL,
	"initials" text NOT NULL,
	"role_title" text,
	"office" text,
	"email" text,
	"default_rate_cents" integer DEFAULT 0 NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"auth_user_id" text,
	"ready_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_auth_user_id_unique" UNIQUE("auth_user_id"),
	CONSTRAINT "people_kind_check" CHECK ("people"."kind" in ('user', 'external')),
	CONSTRAINT "people_initials_check" CHECK (char_length("people"."initials") between 1 and 4),
	CONSTRAINT "people_default_rate_cents_check" CHECK ("people"."default_rate_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "practices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'Europe/Athens' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "template_anchors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "template_anchors_template_label_key" UNIQUE("template_id","label")
);
--> statement-breakpoint
CREATE TABLE "template_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"how_note" text,
	"anchor_id" uuid,
	"offset_value" integer DEFAULT 0 NOT NULL,
	"offset_unit" text DEFAULT 'days' NOT NULL,
	"owner_mode" text DEFAULT 'lead' NOT NULL,
	"owner_person_id" uuid,
	"is_deadline" boolean DEFAULT false NOT NULL,
	CONSTRAINT "template_steps_template_position_key" UNIQUE("template_id","position") DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "template_steps_offset_value_check" CHECK ("template_steps"."offset_value" >= 0),
	CONSTRAINT "template_steps_offset_unit_check" CHECK ("template_steps"."offset_unit" in ('days', 'months')),
	CONSTRAINT "template_steps_owner_mode_check" CHECK ("template_steps"."owner_mode" in ('lead', 'person'))
);
--> statement-breakpoint
CREATE TABLE "templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practice_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "templates_practice_category_name_key" UNIQUE("practice_id","category_id","name")
);
--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "chains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_done_by_people_id_fk" FOREIGN KEY ("done_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_people_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_account" ADD CONSTRAINT "auth_account_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_links" ADD CONSTRAINT "event_links_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_links" ADD CONSTRAINT "event_links_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_author_person_id_people_id_fk" FOREIGN KEY ("author_person_id") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_source_action_id_actions_id_fk" FOREIGN KEY ("source_action_id") REFERENCES "actions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_anchor_dates" ADD CONSTRAINT "matter_anchor_dates_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_anchor_dates" ADD CONSTRAINT "matter_anchor_dates_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_counters" ADD CONSTRAINT "matter_counters_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_people" ADD CONSTRAINT "matter_people_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_people" ADD CONSTRAINT "matter_people_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matter_people" ADD CONSTRAINT "matter_people_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_lead_person_id_people_id_fk" FOREIGN KEY ("lead_person_id") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matters" ADD CONSTRAINT "matters_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_auth_user_id_auth_user_id_fk" FOREIGN KEY ("auth_user_id") REFERENCES "auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_anchors" ADD CONSTRAINT "template_anchors_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_anchors" ADD CONSTRAINT "template_anchors_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_steps" ADD CONSTRAINT "template_steps_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_steps" ADD CONSTRAINT "template_steps_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_steps" ADD CONSTRAINT "template_steps_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_steps" ADD CONSTRAINT "template_steps_anchor_id_fk" FOREIGN KEY ("anchor_id") REFERENCES "template_anchors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_practice_id_practices_id_fk" FOREIGN KEY ("practice_id") REFERENCES "practices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_reviewed_by_people_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "actions_practice_status_due_idx" ON "actions" USING btree ("practice_id","status","due_on");--> statement-breakpoint
CREATE INDEX "actions_practice_owner_status_due_idx" ON "actions" USING btree ("practice_id","owner_person_id","status","due_on");--> statement-breakpoint
CREATE INDEX "actions_matter_chain_position_idx" ON "actions" USING btree ("matter_id","chain_id","position");--> statement-breakpoint
CREATE INDEX "attachments_event_idx" ON "attachments" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "attachments_practice_idx" ON "attachments" USING btree ("practice_id");--> statement-breakpoint
CREATE INDEX "audit_log_practice_at_idx" ON "audit_log" USING btree ("practice_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_log_practice_client_at_idx" ON "audit_log" USING btree ("practice_id","client_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_log_practice_actor_at_idx" ON "audit_log" USING btree ("practice_id","actor_person_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "auth_account_user_id_idx" ON "auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_session_user_id_idx" ON "auth_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_verification_identifier_idx" ON "auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "chains_matter_idx" ON "chains" USING btree ("matter_id");--> statement-breakpoint
CREATE INDEX "clients_practice_name_search_idx" ON "clients" USING btree ("practice_id","name_search");--> statement-breakpoint
CREATE INDEX "event_links_event_idx" ON "event_links" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "events_matter_occurred_idx" ON "events" USING btree ("matter_id","occurred_on" DESC NULLS LAST,"start_time" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "events_practice_occurred_idx" ON "events" USING btree ("practice_id","occurred_on");--> statement-breakpoint
CREATE UNIQUE INDEX "events_quick_unique_idx" ON "events" USING btree ("source_action_id","author_person_id","occurred_on") WHERE source = 'quick';--> statement-breakpoint
CREATE INDEX "invoices_practice_client_idx" ON "invoices" USING btree ("practice_id","client_id");--> statement-breakpoint
CREATE INDEX "matters_practice_status_category_idx" ON "matters" USING btree ("practice_id","status","category_id");--> statement-breakpoint
CREATE INDEX "matters_practice_client_idx" ON "matters" USING btree ("practice_id","client_id");--> statement-breakpoint
CREATE INDEX "payments_practice_received_idx" ON "payments" USING btree ("practice_id","received_on");--> statement-breakpoint
CREATE INDEX "people_practice_kind_active_idx" ON "people" USING btree ("practice_id","kind","active");--> statement-breakpoint
-- Hand-written below this line (drizzle-kit has no syntax for triggers): the audit_log guards of SPEC §7.
-- Unqualified names only: the functions and triggers land in the schema the migration runs in (search_path), which
-- is a per-worker schema in the integration tests and public in production.
-- 1. Every UPDATE of an audit row is rejected.
CREATE FUNCTION audit_log_reject_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log rows are immutable (update of row % refused)', OLD.id
    USING ERRCODE = 'P0001', HINT = 'the audit log has no update path';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_reject_update();
--> statement-breakpoint
-- 2. A DELETE is allowed only for rows older than 24 months, measured against the database clock now() (the same
-- clock the audit.retention job uses; never FIXED_NOW or an application clock).
CREATE FUNCTION audit_log_guard_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.at > now() - interval '24 months' THEN
    RAISE EXCEPTION 'audit_log row % is younger than the 24-month retention and cannot be deleted', OLD.id
      USING ERRCODE = 'P0001', HINT = 'audit rows are deleted only by the retention job after 24 months';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_retention_delete BEFORE DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_guard_delete();
