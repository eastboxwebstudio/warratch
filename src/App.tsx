import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import { StoreLayout } from './layouts/StoreLayout';
import { AdminLayout } from './layouts/AdminLayout';
import { HomePage } from './pages/HomePage';
import { ShopPage } from './pages/ShopPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderSuccessPage } from './pages/OrderSuccessPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { AboutPage } from './pages/AboutPage';
import { ContactPage } from './pages/ContactPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminOrdersPage } from './pages/admin/AdminOrdersPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminInventoryPage } from './pages/admin/AdminInventoryPage';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage';
import { AdminCustomersPage, AdminDiscountsPage } from './pages/admin/AdminCustomersDiscountsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <CartProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Storefront Routes */}
              <Route path="/" element={<StoreLayout><HomePage /></StoreLayout>} />
              <Route path="/shop" element={<StoreLayout><ShopPage /></StoreLayout>} />
              <Route path="/category/:slug" element={<StoreLayout><ShopPage /></StoreLayout>} />
              <Route path="/product/:slug" element={<StoreLayout><ProductDetailPage /></StoreLayout>} />
              <Route path="/cart" element={<StoreLayout><CartPage /></StoreLayout>} />
              <Route path="/checkout" element={<StoreLayout><CheckoutPage /></StoreLayout>} />
              <Route path="/order/success" element={<StoreLayout><OrderSuccessPage /></StoreLayout>} />
              <Route path="/track-order" element={<StoreLayout><TrackOrderPage /></StoreLayout>} />
              <Route path="/about" element={<StoreLayout><AboutPage /></StoreLayout>} />
              <Route path="/contact" element={<StoreLayout><ContactPage /></StoreLayout>} />

              {/* Secure Admin Dashboard Routes */}
              <Route path="/admin" element={<AdminLayout><AdminOverviewPage /></AdminLayout>} />
              <Route path="/admin/orders" element={<AdminLayout><AdminOrdersPage /></AdminLayout>} />
              <Route path="/admin/products" element={<AdminLayout><AdminProductsPage /></AdminLayout>} />
              <Route path="/admin/inventory" element={<AdminLayout><AdminInventoryPage /></AdminLayout>} />
              <Route path="/admin/categories" element={<AdminLayout><AdminCategoriesPage /></AdminLayout>} />
              <Route path="/admin/customers" element={<AdminLayout><AdminCustomersPage /></AdminLayout>} />
              <Route path="/admin/discounts" element={<AdminLayout><AdminDiscountsPage /></AdminLayout>} />
              <Route path="/admin/settings" element={<AdminLayout><AdminSettingsPage /></AdminLayout>} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </CartProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
