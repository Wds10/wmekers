import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { CartProvider } from './context/CartContext';
import Layout from './components/Layout';
import Marketplace from './pages/Marketplace';
import ProductDetail from './pages/ProductDetail';
import UploadPage from './pages/Upload';
import Login from './pages/Login';
import Register from './pages/Register';
import Profile from './pages/Profile';
import Admin from './pages/Admin';
import Production from './pages/Production';

import PaymentSuccess from './pages/PaymentSuccess';
import ImportModels from './pages/ImportModels';
import { ErrorBoundary } from './components/ErrorBoundary';
import WDS3D from './pages/WDS3D';
import OmniTools from './pages/OmniTools';

function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <CartProvider>
          <Router>
            <Layout>
              <ErrorBoundary>
                <Routes>
                  <Route path="/" element={<Marketplace />} />
                  <Route path="/tools" element={<OmniTools />} />
                  <Route path="/omnitools" element={<OmniTools />} />
                  <Route path="/wds3d" element={<WDS3D />} />
                  <Route path="/market" element={<Marketplace />} />
                  <Route path="/model/:id" element={<ProductDetail />} />
                  <Route path="/upload" element={<UploadPage />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Register />} />
                  <Route path="/profile" element={<Profile />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="/admin/import" element={<ImportModels />} />
                  <Route path="/production" element={<Production />} />
                  <Route path="/payment-success" element={<PaymentSuccess />} />
                </Routes>
              </ErrorBoundary>
            </Layout>
          </Router>
        </CartProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}

export default App;
