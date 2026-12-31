-- CreateTable
CREATE TABLE "order_view_line" (
    "order_id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_view_line_pkey" PRIMARY KEY ("order_id","line")
);

-- AddForeignKey
ALTER TABLE "order_view_line" ADD CONSTRAINT "order_view_line_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order_view"("id") ON DELETE CASCADE ON UPDATE CASCADE;

