-- 021: vendor documents stored in the database, and lower demo prices.
--
-- 1. vendor_application_documents.content keeps each uploaded file's bytes in
--    Postgres. Files written only to local disk were lost on every Render deploy
--    or restart (the free plan has no persistent disk), so documents could not
--    be opened afterwards. Old rows without content still fall back to disk.
--
-- 2. Lower PKR demo prices. Each UPDATE only changes a price that still holds the
--    value an earlier migration seeded (014 for inventory_items, 020 for
--    vendor_items), so a price an admin has edited is never overwritten and
--    re-running is a no-op.

ALTER TABLE vendor_application_documents ADD COLUMN IF NOT EXISTS content BYTEA;

UPDATE vendor_items vi
   SET unit_price = p.new_price, updated_at = NOW()
  FROM (VALUES
    ('SIE-GEN-500', 9500000.00, 4500000.00),
    ('ABB-GEN-500', 9350000.00, 4400000.00),
    ('ABB-PV-250', 9000.00, 7500.00),
    ('SIE-PV-250', 9400.00, 7800.00),
    ('NEX-WTB-01', 2500000.00, 850000.00),
    ('SIE-WTB-01', 2450000.00, 830000.00),
    ('NGK-HSD-L', 275.00, 265.00),
    ('SCH-HSD-L', 282.00, 270.00),
    ('SCH-STT-01', 25000000.00, 6500000.00),
    ('SIE-STT-01', 24600000.00, 6350000.00),
    ('SIE-DT-11KV', 650000.00, 450000.00),
    ('ABB-DT-11KV', 635000.00, 440000.00),
    ('NEX-HTC-M', 2800.00, 1800.00),
    ('PRY-HTC-M', 2750.00, 1750.00),
    ('ABB-POLE-10', 32000.00, 18000.00),
    ('SCH-POLE-10', 33500.00, 18500.00),
    ('NGK-INS-P', 1200.00, 850.00),
    ('ABB-INS-P', 1260.00, 880.00),
    ('PRY-CU-KG', 3200.00, 2600.00),
    ('NEX-CU-KG', 3150.00, 2550.00),
    ('SIE-AMI-01', 18000.00, 12000.00),
    ('SCH-AMI-01', 17500.00, 11600.00),
    ('SCH-SAFE-KIT', 25000.00, 15000.00),
    ('ABB-SAFE-KIT', 26000.00, 15600.00),
    ('PRY-VEH-01', 9000000.00, 4500000.00),
    ('ABB-TBX-HD', 18000.00, 9000.00),
    ('SCH-TBX-HD', 17200.00, 8700.00),
    ('NGK-RAD-01', 55000.00, 35000.00),
    ('SIE-RAD-01', 57000.00, 36500.00)
  ) AS p(sku, old_price, new_price)
 WHERE vi.sku = p.sku AND vi.unit_price = p.old_price;

UPDATE inventory_items ii
   SET unit_price = p.new_price
  FROM (VALUES
    ('INV-001', 9500000.00, 4500000.00),
    ('INV-002', 9000.00, 7500.00),
    ('INV-003', 2500000.00, 850000.00),
    ('INV-004', 275.00, 265.00),
    ('INV-005', 25000000.00, 6500000.00),
    ('INV-006', 650000.00, 450000.00),
    ('INV-007', 2800.00, 1800.00),
    ('INV-008', 32000.00, 18000.00),
    ('INV-009', 1200.00, 850.00),
    ('INV-010', 3200.00, 2600.00),
    ('INV-011', 18000.00, 12000.00),
    ('INV-012', 25000.00, 15000.00),
    ('INV-013', 9000000.00, 4500000.00),
    ('INV-014', 18000.00, 9000.00),
    ('INV-015', 55000.00, 35000.00)
  ) AS p(item_id, old_price, new_price)
 WHERE ii.item_id = p.item_id AND ii.unit_price = p.old_price;
