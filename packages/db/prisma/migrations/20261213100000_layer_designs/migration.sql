-- A pin layer's own map design: one per layer, deleted with the layer.
ALTER TABLE "custom_maps" ADD COLUMN "layerId" TEXT;

CREATE UNIQUE INDEX "custom_maps_layerId_key" ON "custom_maps"("layerId");

ALTER TABLE "custom_maps" ADD CONSTRAINT "custom_maps_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "pin_layers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A layer's design is never the base look.
ALTER TABLE "custom_maps" ADD CONSTRAINT "custom_maps_layer_not_live" CHECK ("layerId" IS NULL OR NOT "isLive");
