-- DEVELOPMENT SAMPLE SEED DATA ONLY
-- Clearly marked example catalog entries. Do NOT run blindly on production without reviewing.
-- Does NOT insert any administrator accounts, fake customers, fake orders, or fake revenue.

INSERT OR IGNORE INTO store_settings (setting_key, setting_value) VALUES
  ('store_name', 'WARRATHMC'),
  ('store_full_name', 'WARRATH MOTORCYCLE CLUB'),
  ('store_currency', 'MYR'),
  ('announcement_bar', 'Official Malaysia Storefront · Shipping rates calculated at checkout'),
  ('hero_headline', 'Built on Brotherhood. Defined by the Ride.'),
  ('hero_subheadline', 'Discover official WARRATHMC merchandise. Wear the identity. Represent the brotherhood.'),
  ('hero_primary_cta', 'Shop Collection'),
  ('hero_secondary_cta', 'Explore Merchandise'),
  ('hero_image_url', '/src/assets/images/hero_rider_campaign_1798555815135.jpg'),
  ('about_title', 'WARRATHMC Official Merchandise'),
  ('about_body', 'This page is editable from the Admin Dashboard. Configure verified club information, merchandise policies, and official brand statements here without hardcoding unconfirmed details.'),
  ('contact_email', ''),
  ('contact_phone', ''),
  ('contact_address', ''),
  ('instagram_url', ''),
  ('facebook_url', ''),
  ('footer_note', 'WARRATHMC Malaysia — Official Merchandise Store. All product listings and pricing in MYR.'),
  ('payment_instructions', 'Payments are processed via CHIP Collect hosted checkout (MYR). Configure sandbox or production credentials in environment variables.'),
  ('maintenance_mode', 'false'),
  ('seo_default_title', 'WARRATHMC — Official Merchandise Store Malaysia'),
  ('seo_default_description', 'Shop official WARRATHMC Malaysia merchandise including headwear, heavy cotton apparel, outerwear, patches, and limited edition collectibles.');

INSERT OR IGNORE INTO shipping_zones (name, countries, states, shipping_fee, free_shipping_threshold, delivery_note, is_active) VALUES
  ('Peninsular Malaysia (Example Rate)', 'Malaysia', 'Johor,Kedah,Kelantan,Melaka,Negeri Sembilan,Pahang,Perak,Perlis,Pulau Pinang,Selangor,Terengganu,Kuala Lumpur,Putrajaya', 0, NULL, 'Configure flat shipping fee in Admin > Settings > Shipping', 1),
  ('East Malaysia — Sabah & Sarawak (Example Rate)', 'Malaysia', 'Sabah,Sarawak,Labuan', 0, NULL, 'Configure East Malaysia shipping rate in Admin > Settings > Shipping', 1);

INSERT OR IGNORE INTO categories (name, slug, description, image_key, sort_order, is_active) VALUES
  ('Headwear', 'headwear', 'Structured snapbacks and riding caps (editable example category).', '/src/assets/images/product_classic_cap_1798555815249.jpg', 1, 1),
  ('Apparel', 'apparel', 'Heavyweight tees, polos, and hoodies (editable example category).', '/src/assets/images/product_heavyweight_tee_1798555815934.jpg', 2, 1),
  ('Outerwear', 'outerwear', 'Riding jackets and layered gear (editable example category).', '/src/assets/images/product_riding_jacket_1798555816043.jpg', 3, 1),
  ('Accessories', 'accessories', 'Key straps, pins, and utility essentials (editable example category).', '/src/assets/images/product_embroidered_patch_1798555818170.jpg', 4, 1),
  ('Patches & Collectibles', 'patches-collectibles', 'Embroidered patches and collector editions (editable example category).', '/src/assets/images/product_embroidered_patch_1798555818170.jpg', 5, 1),
  ('Limited Edition', 'limited-edition', 'Small-batch seasonal releases (editable example category).', '/src/assets/images/product_brotherhood_hoodie_1798555815265.jpg', 6, 1);

-- Example products (editable in Admin Dashboard — sample prices in integer sen)
INSERT OR IGNORE INTO products (category_id, name, slug, sku, short_description, description, base_price, sale_price, status, is_featured, is_best_seller, is_limited_edition) VALUES
  (
    (SELECT id FROM categories WHERE slug = 'headwear'),
    'WARRATHMC Classic Cap (Sample)',
    'warrathmc-classic-cap',
    'WMC-CAP-001',
    'Structured 6-panel twill cap with contrast crimson underbrim.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Constructed with heavyweight matte black cotton twill, tonal stitched eyelets, and an adjustable snapback closure.',
    8900,
    NULL,
    'active',
    1,
    1,
    0
  ),
  (
    (SELECT id FROM categories WHERE slug = 'apparel'),
    'WARRATHMC Premium T-Shirt (Sample)',
    'warrathmc-premium-t-shirt',
    'WMC-TEE-001',
    'Heavyweight 280gsm boxy cotton tee with crimson woven hem tab.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Cut in a relaxed boxy silhouette using combed 280gsm ring-spun cotton with a thick double-ribbed collar.',
    12900,
    10900,
    'active',
    1,
    1,
    0
  ),
  (
    (SELECT id FROM categories WHERE slug = 'apparel'),
    'WARRATHMC Club Polo (Sample)',
    'warrathmc-club-polo',
    'WMC-POLO-001',
    'Midweight pique cotton polo tailored for clean off-bike wear.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Breathable combed cotton pique with matte tonal buttons and reinforced side vents.',
    14900,
    NULL,
    'active',
    0,
    1,
    0
  ),
  (
    (SELECT id FROM categories WHERE slug = 'limited-edition'),
    'WARRATHMC Brotherhood Hoodie (Sample)',
    'warrathmc-brotherhood-hoodie',
    'WMC-HDY-001',
    'Oversized 460gsm fleece pullover hoodie with double-lined hood.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Heavyweight brushed-back fleece finished with matte gunmetal eyelets and structured rib cuffs.',
    26900,
    NULL,
    'active',
    1,
    0,
    1
  ),
  (
    (SELECT id FROM categories WHERE slug = 'outerwear'),
    'WARRATHMC Waxed Riding Jacket (Sample)',
    'warrathmc-waxed-riding-jacket',
    'WMC-JKT-001',
    'Weather-resistant waxed canvas and leather riding jacket.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Features mandarin snap collar, brushed gunmetal hardware, and a dark crimson satin inner lining.',
    64900,
    NULL,
    'active',
    1,
    0,
    1
  ),
  (
    (SELECT id FROM categories WHERE slug = 'patches-collectibles'),
    'WARRATHMC Embroidered Patch Set (Sample)',
    'warrathmc-embroidered-patch-set',
    'WMC-PTC-001',
    'Heavy merrowed-edge patch set with metal pins and canvas key strap.',
    'Sample catalog item. Replace description, official imagery, and pricing from Admin > Products. Includes high-density merrowed patches, matte lapel pins, and a woven utility key strap.',
    6900,
    NULL,
    'active',
    1,
    1,
    0
  );

-- Product Images
INSERT OR IGNORE INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES
  ((SELECT id FROM products WHERE slug = 'warrathmc-classic-cap'), '/src/assets/images/product_classic_cap_1798555815249.jpg', 'WARRATHMC Classic Cap matte black studio view', 0),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), '/src/assets/images/product_heavyweight_tee_1798555815934.jpg', 'WARRATHMC Premium T-Shirt heavyweight black cotton', 0),
  ((SELECT id FROM products WHERE slug = 'warrathmc-club-polo'), '/src/assets/images/product_heavyweight_tee_1798555815934.jpg', 'WARRATHMC Club Polo dark slate view', 0),
  ((SELECT id FROM products WHERE slug = 'warrathmc-brotherhood-hoodie'), '/src/assets/images/product_brotherhood_hoodie_1798555815265.jpg', 'WARRATHMC Brotherhood Hoodie charcoal fleece', 0),
  ((SELECT id FROM products WHERE slug = 'warrathmc-waxed-riding-jacket'), '/src/assets/images/product_riding_jacket_1798555816043.jpg', 'WARRATHMC Waxed Riding Jacket front view', 0),
  ((SELECT id FROM products WHERE slug = 'warrathmc-embroidered-patch-set'), '/src/assets/images/product_embroidered_patch_1798555818170.jpg', 'WARRATHMC Embroidered Patch Set studio macro', 0);

-- Product Variants (independent SKU, price_override, stock_quantity)
INSERT OR IGNORE INTO product_variants (product_id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active) VALUES
  ((SELECT id FROM products WHERE slug = 'warrathmc-classic-cap'), 'WMC-CAP-001-BLK-OS', 'One Size', 'Black', NULL, 24, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-classic-cap'), 'WMC-CAP-001-CHR-OS', 'One Size', 'Charcoal', NULL, 12, 0, 1),

  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-BLK-S', 'S', 'Black', NULL, 14, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-BLK-M', 'M', 'Black', NULL, 28, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-BLK-L', 'L', 'Black', NULL, 32, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-BLK-XL', 'XL', 'Black', NULL, 18, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-WHT-M', 'M', 'White', NULL, 10, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-premium-t-shirt'), 'WMC-TEE-001-WHT-L', 'L', 'White', NULL, 4, 0, 1),

  ((SELECT id FROM products WHERE slug = 'warrathmc-club-polo'), 'WMC-POLO-001-BLK-M', 'M', 'Black', NULL, 16, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-club-polo'), 'WMC-POLO-001-BLK-L', 'L', 'Black', NULL, 16, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-club-polo'), 'WMC-POLO-001-BLK-XL', 'XL', 'Black', NULL, 8, 0, 1),

  ((SELECT id FROM products WHERE slug = 'warrathmc-brotherhood-hoodie'), 'WMC-HDY-001-CHR-M', 'M', 'Charcoal', NULL, 9, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-brotherhood-hoodie'), 'WMC-HDY-001-CHR-L', 'L', 'Charcoal', NULL, 11, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-brotherhood-hoodie'), 'WMC-HDY-001-CHR-XL', 'XL', 'Charcoal', 28900, 3, 0, 1),

  ((SELECT id FROM products WHERE slug = 'warrathmc-waxed-riding-jacket'), 'WMC-JKT-001-BLK-M', 'M', 'Black', NULL, 5, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-waxed-riding-jacket'), 'WMC-JKT-001-BLK-L', 'L', 'Black', NULL, 6, 0, 1),
  ((SELECT id FROM products WHERE slug = 'warrathmc-waxed-riding-jacket'), 'WMC-JKT-001-BLK-XL', 'XL', 'Black', NULL, 2, 0, 1),

  ((SELECT id FROM products WHERE slug = 'warrathmc-embroidered-patch-set'), 'WMC-PTC-001-MIX-OS', 'Standard Set', 'Black / Crimson', NULL, 40, 0, 1);

-- Initial stock note in inventory ledger (no fake sales)
INSERT OR IGNORE INTO discount_codes (code, discount_type, discount_value, minimum_order_amount, maximum_discount, usage_limit, is_active) VALUES
  ('SANDBOX10', 'percentage', 10, 10000, 5000, 100, 1);
