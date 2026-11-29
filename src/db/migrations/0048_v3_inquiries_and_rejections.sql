CREATE TYPE "public"."inquiry_kind" AS ENUM('institution', 'partner');--> statement-breakpoint
CREATE TYPE "public"."inquiry_status" AS ENUM('new', 'in_progress', 'contacted', 'completed', 'closed');--> statement-breakpoint
CREATE TABLE "inquiry_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"admin_id" uuid,
	"action" varchar(30) NOT NULL,
	"from_value" varchar(200),
	"to_value" varchar(200),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inquiry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "inquiry_kind" NOT NULL,
	"plan" varchar(50),
	"status" "inquiry_status" DEFAULT 'new' NOT NULL,
	"name" varchar(100),
	"designation" varchar(100),
	"department" varchar(100),
	"organisation_name" varchar(200),
	"organisation_type" varchar(100),
	"website" varchar(300),
	"email" varchar(200) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"country_code" varchar(6),
	"address" varchar(300),
	"city" varchar(100),
	"state" varchar(100),
	"collaboration_interest" varchar(100),
	"activities" text,
	"preferred_date" varchar(20),
	"preferred_time" varchar(20),
	"message" text,
	"source_page" varchar(500),
	"assigned_admin_id" uuid,
	"converted_partner_id" uuid,
	"follow_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "instructor" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "instructor" ADD COLUMN "rejected_by" uuid;--> statement-breakpoint
ALTER TABLE "instructor" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
ALTER TABLE "training" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "training" ADD COLUMN "rejected_by" uuid;--> statement-breakpoint
ALTER TABLE "training" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
ALTER TABLE "inquiry_activity" ADD CONSTRAINT "inquiry_activity_inquiry_id_inquiry_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_activity" ADD CONSTRAINT "inquiry_activity_admin_id_admin_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry" ADD CONSTRAINT "inquiry_assigned_admin_id_admin_id_fk" FOREIGN KEY ("assigned_admin_id") REFERENCES "public"."admin"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry" ADD CONSTRAINT "inquiry_converted_partner_id_instructor_id_fk" FOREIGN KEY ("converted_partner_id") REFERENCES "public"."instructor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inquiry_activity_inquiry_created_idx" ON "inquiry_activity" USING btree ("inquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiry_kind_status_idx" ON "inquiry" USING btree ("kind","status");--> statement-breakpoint
CREATE INDEX "inquiry_plan_idx" ON "inquiry" USING btree ("plan");--> statement-breakpoint
CREATE INDEX "inquiry_created_at_idx" ON "inquiry" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "inquiry_follow_up_at_idx" ON "inquiry" USING btree ("follow_up_at");--> statement-breakpoint
CREATE INDEX "inquiry_lower_email_idx" ON "inquiry" USING btree (lower("email"));--> statement-breakpoint
ALTER TABLE "instructor" ADD CONSTRAINT "instructor_rejected_by_admin_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."admin"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training" ADD CONSTRAINT "training_rejected_by_admin_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."admin"("id") ON DELETE no action ON UPDATE no action;