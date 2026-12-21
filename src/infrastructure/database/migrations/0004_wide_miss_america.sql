CREATE TYPE "public"."place_kind" AS ENUM('settlement', 'neighborhood', 'street');--> statement-breakpoint
CREATE TABLE "places" (
	"id" serial PRIMARY KEY NOT NULL,
	"osm_id" text NOT NULL,
	"kind" "place_kind" NOT NULL,
	"name" text NOT NULL,
	"name_mk" text,
	"name_en" text,
	"alt_names" text[] DEFAULT '{}' NOT NULL,
	"municipality_code" text,
	"geom" geometry(Point, 4326) NOT NULL,
	CONSTRAINT "places_osm_id_unique" UNIQUE("osm_id")
);
--> statement-breakpoint
CREATE INDEX "idx_places_municipality_code" ON "places" USING btree ("municipality_code");--> statement-breakpoint
CREATE INDEX "idx_places_kind" ON "places" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "idx_places_geom" ON "places" USING gist ("geom");