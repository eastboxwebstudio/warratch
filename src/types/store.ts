export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  image_key: string;
  sort_order: number;
  is_active?: number;
  product_count?: number;
}

export interface ProductVariant {
  id: number;
  product_id?: number;
  sku: string;
  size: string;
  colour: string;
  price_override: number | null;
  stock_quantity: number;
  reserved_quantity: number;
  available_stock?: number;
  is_active: number;
}

export interface ProductImage {
  id: number;
  r2_object_key: string;
  alt_text: string;
  sort_order: number;
}

export interface Product {
  id: number;
  category_id: number | null;
  category_name?: string | null;
  category_slug?: string | null;
  name: string;
  slug: string;
  sku: string;
  short_description: string;
  description?: string;
  base_price: number;
  sale_price: number | null;
  status?: 'draft' | 'active' | 'archived';
  is_featured: number;
  is_best_seller: number;
  is_limited_edition: number;
  primary_image?: string | null;
  available_stock?: number;
  variant_count?: number;
  variants?: ProductVariant[];
}

export interface ShippingZone {
  id: number;
  name: string;
  countries?: string;
  states: string;
  shipping_fee: number;
  free_shipping_threshold: number | null;
  delivery_note: string;
  is_active?: number;
}

export interface PublicSettingsResponse {
  settings: Record<string, string>;
  shippingZones: ShippingZone[];
  payment: {
    provider: string;
    currency: string;
    testMode: boolean;
    configured: boolean;
  };
}

export interface CartItem {
  variantId: number;
  productId: number;
  productSlug: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  imageUrl: string;
  maxStock: number;
}

export interface ValidatedCartResponse {
  lines: Array<{
    productId: number;
    variantId: number;
    productName: string;
    productSlug: string;
    sku: string;
    variantLabel: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    availableStock: number;
    imageUrl: string;
    inStock: boolean;
  }>;
  subtotal: number;
  shippingFee: number;
  shippingZoneName: string;
  discount: {
    valid: boolean;
    code: string | null;
    discountAmount: number;
    freeShipping: boolean;
    message: string;
  };
  totalAmount: number;
  errors: string[];
}

export type AdminRole = 'super_admin' | 'order_manager' | 'product_manager';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: AdminRole;
  is_active?: number;
  last_login_at?: string | null;
  created_at?: string;
}

export interface OrderRecord {
  id: number;
  order_number: string;
  customer_id: number | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address_json: string;
  subtotal: number;
  shipping_fee: number;
  discount_amount: number;
  discount_code: string | null;
  total_amount: number;
  currency: string;
  order_status: string;
  payment_status: string;
  tracking_number: string;
  courier_name: string;
  customer_note: string;
  internal_note?: string;
  created_at: string;
  updated_at: string;
}

export const MALAYSIAN_STATES = [
  'Johor',
  'Kedah',
  'Kelantan',
  'Kuala Lumpur',
  'Labuan',
  'Melaka',
  'Negeri Sembilan',
  'Pahang',
  'Perak',
  'Perlis',
  'Pulau Pinang',
  'Putrajaya',
  'Sabah',
  'Sarawak',
  'Selangor',
  'Terengganu',
];
