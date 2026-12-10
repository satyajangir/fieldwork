import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { CartProvider, useCart } from './context/CartContext.jsx';
import Catalog from './pages/Catalog.jsx';
import Detail from './pages/Detail.jsx';
import Admin from './pages/Admin.jsx';
import MyRentals from './pages/MyRentals.jsx';
import Cart from './pages/Cart.jsx';

import ServiceAreaGate from './components/ServiceAreaGate.jsx';
import './styles/service-area.css';

function Layout() {
  const { pathname } = useLocation();
  const { itemCount } = useCart();
  const isAdminRoute = pathname.startsWith('/admin');

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {!isAdminRoute && (
        <header>
          <Link className="brand" to="/">
            <span className="brand-mark">F</span>FIELDWORK
            <span className="brand-sub">EQUIPMENT RENTAL</span>
          </Link>
          <nav>
            <Link to="/">Equipment</Link>
            <Link to="/cart">Cart{itemCount ? ` (${itemCount})` : ''}</Link>
            <Link to="/my-rentals">My rentals</Link>
          </nav>
        </header>
      )}
      <main id="main" className={isAdminRoute ? 'admin-main' : undefined}>
        <Routes>
          <Route element={<ServiceAreaGate />}>
            <Route path="/" element={<Catalog />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/equipment/:id" element={<Detail />} />
          </Route>
          <Route path="/my-rentals" element={<MyRentals />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/*" element={<Admin />} />
          <Route
            path="*"
            element={
              <section>
                <h1>Page not found</h1>
                <Link to="/">Back to equipment</Link>
              </section>
            }
          />
        </Routes>
      </main>
      {!isAdminRoute && (
        <footer>
          <strong>FIELDWORK</strong>
          <span>Equipment for a job well done.</span>
          <small>Demonstration catalog · INR pricing</small>
        </footer>
      )}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <CartProvider>
        <Layout />
      </CartProvider>
    </BrowserRouter>
  );
}
