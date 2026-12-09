-- 020: starter vendor catalogue (vendor_items) for the six seeded vendors.
--
-- Every inventory item is offered by its default vendor (inventory_items.vendor_id)
-- at the inventory unit_price (as lowered by 021), and most by one alternative vendor at a slightly
-- different price, so the lowest-price vendor pick (procurement.select_lowest_price_vendor)
-- has a real choice. Units match inventory_items.unit exactly, because a catalogue
-- row only counts for a reorder in the same unit. Linked through inventory_item_id.
--
-- Idempotent: a row is inserted only if that vendor has no catalogue row for that
-- inventory item yet, so re-running on every startup never duplicates anything and
-- never overwrites prices an admin has edited. Demo pricing in PKR.

INSERT INTO vendor_items (vendor_id, name, sku, category, description, unit, unit_price, moq, lead_time_days, inventory_item_id)
SELECT s.vendor_id::uuid, i.name, s.sku, i.category, s.description, i.unit, s.unit_price, s.moq, s.lead_time_days, i.item_id
FROM (VALUES
    ('11111111-0000-0000-0000-000000000001', 'INV-001', 'SIE-GEN-500',  'Diesel generator set, 500 kW, prime rated',            4500000.00,    1,  45),
    ('11111111-0000-0000-0000-000000000002', 'INV-001', 'ABB-GEN-500',  'Generator set, 500 kW, with AVR panel',                4400000.00,    1,  60),
    ('11111111-0000-0000-0000-000000000002', 'INV-002', 'ABB-PV-250',   'Monocrystalline PV module, 250 W',                        7500.00,   50,  14),
    ('11111111-0000-0000-0000-000000000001', 'INV-002', 'SIE-PV-250',   'PV module, 250 W, 25-year output warranty',               7800.00,  100,  21),
    ('11111111-0000-0000-0000-000000000003', 'INV-003', 'NEX-WTB-01',   'Composite wind turbine blade',                          850000.00,    3,  60),
    ('11111111-0000-0000-0000-000000000001', 'INV-003', 'SIE-WTB-01',   'Wind turbine blade, glass-fibre composite',             830000.00,    3,  75),
    ('11111111-0000-0000-0000-000000000004', 'INV-004', 'NGK-HSD-L',    'High-speed diesel, per litre, bulk delivery',              265.00, 1000,   2),
    ('11111111-0000-0000-0000-000000000005', 'INV-004', 'SCH-HSD-L',    'High-speed diesel, per litre',                             270.00, 2000,   3),
    ('11111111-0000-0000-0000-000000000005', 'INV-005', 'SCH-STT-01',   'Industrial steam turbine',                             6500000.00,    1, 120),
    ('11111111-0000-0000-0000-000000000001', 'INV-005', 'SIE-STT-01',   'Steam turbine, condensing type',                       6350000.00,    1, 150),
    ('11111111-0000-0000-0000-000000000001', 'INV-006', 'SIE-DT-11KV',  '11 kV distribution transformer, oil immersed',          450000.00,    5,  21),
    ('11111111-0000-0000-0000-000000000002', 'INV-006', 'ABB-DT-11KV',  '11 kV distribution transformer, ONAN cooled',           440000.00,   10,  28),
    ('11111111-0000-0000-0000-000000000003', 'INV-007', 'NEX-HTC-M',    'HT XLPE power cable, per metre',                           1800.00,  500,  10),
    ('11111111-0000-0000-0000-000000000006', 'INV-007', 'PRY-HTC-M',    'HT power cable, XLPE insulated, per metre',                1750.00, 1000,  14),
    ('11111111-0000-0000-0000-000000000002', 'INV-008', 'ABB-POLE-10',  'Spun concrete pole, 10 m',                                18000.00,   20,  14),
    ('11111111-0000-0000-0000-000000000005', 'INV-008', 'SCH-POLE-10',  'Concrete distribution pole, 10 m',                        18500.00,   10,  10),
    ('11111111-0000-0000-0000-000000000004', 'INV-009', 'NGK-INS-P',    'Porcelain pin insulator, 11 kV',                            850.00,  100,   7),
    ('11111111-0000-0000-0000-000000000002', 'INV-009', 'ABB-INS-P',    'Porcelain insulator, 11 kV',                                880.00,  200,  10),
    ('11111111-0000-0000-0000-000000000006', 'INV-010', 'PRY-CU-KG',    'Bare copper conductor, per kg',                            2600.00,  500,  10),
    ('11111111-0000-0000-0000-000000000003', 'INV-010', 'NEX-CU-KG',    'Copper conductor, hard drawn, per kg',                     2550.00, 1000,  12),
    ('11111111-0000-0000-0000-000000000001', 'INV-011', 'SIE-AMI-01',   'AMI smart meter, single phase',                           12000.00,   50,  14),
    ('11111111-0000-0000-0000-000000000005', 'INV-011', 'SCH-AMI-01',   'Smart energy meter with remote reading',                  11600.00,  100,  21),
    ('11111111-0000-0000-0000-000000000005', 'INV-012', 'SCH-SAFE-KIT', 'Lineman safety kit: gloves, harness, helmet, tester',     15000.00,   10,   7),
    ('11111111-0000-0000-0000-000000000002', 'INV-012', 'ABB-SAFE-KIT', 'Lineman safety kit',                                      15600.00,    5,   5),
    ('11111111-0000-0000-0000-000000000006', 'INV-013', 'PRY-VEH-01',   'Line maintenance vehicle with bucket lift',             4500000.00,    1,  45),
    ('11111111-0000-0000-0000-000000000002', 'INV-014', 'ABB-TBX-HD',   'Heavy-duty insulated toolbox',                             9000.00,   10,   5),
    ('11111111-0000-0000-0000-000000000005', 'INV-014', 'SCH-TBX-HD',   'Heavy-duty toolbox, insulated tools',                      8700.00,   20,   7),
    ('11111111-0000-0000-0000-000000000004', 'INV-015', 'NGK-RAD-01',   'Two-way field radio communicator',                        35000.00,   10,  10),
    ('11111111-0000-0000-0000-000000000001', 'INV-015', 'SIE-RAD-01',   'Field radio communicator, rugged',                        36500.00,    5,  14)
) AS s(vendor_id, item_id, sku, description, unit_price, moq, lead_time_days)
JOIN inventory_items i ON i.item_id = s.item_id
JOIN vendors v ON v.id = s.vendor_id::uuid
WHERE NOT EXISTS (
    SELECT 1 FROM vendor_items vi
    WHERE vi.vendor_id = s.vendor_id::uuid AND vi.inventory_item_id = s.item_id
)
