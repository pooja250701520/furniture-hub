const appRoot = document.querySelector('#app');
const pageName = document.body.dataset.page;
const adminTokenKey = 'furniturehub.adminToken';
const adminEmailKey = 'furniturehub.adminEmail';
const guestCartKey = 'furniturehub.guestCart';
const customerSessionKey = 'furniturehub.customerSession';
const customerCartTokenKey = 'furniturehub.customerCartToken';
const cartNoticeKey = 'furniturehub.cartNotice';
let catalogueProducts = [];
let categories = [];
let cartState = { items: [], subtotal: 0, count: 0 };
let refreshProducts;
let productSearchTimer;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function money(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(parsed);
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const customerToken = sessionStorage.getItem(customerSessionKey);
  if (customerToken && !headers.has('authorization')) headers.set('authorization', `Bearer ${customerToken}`);
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set('content-type', 'application/json');
  }
  const response = await fetch(path, { ...options, headers });
  if (response.status === 204) return null;
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

function adminRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = sessionStorage.getItem(adminTokenKey);
  if (token) headers.set('authorization', `Bearer ${token}`);
  return request(path, { ...options, headers });
}

function imageMarkup(src, alt, className) {
  return `<img class="${className}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" onerror="this.onerror=null;this.src='/images/product-placeholder.svg'">`;
}

function productCard(product) {
  return `
    <article class="product-card">
      <div class="product-image-wrap">
        ${imageMarkup(product.imageUrl, product.name, 'product-image')}
      </div>
      <div class="product-info">
        <div class="product-category">${escapeHtml(product.category)}</div>
        <h3>${escapeHtml(product.name)}</h3>
        <p class="product-description">${escapeHtml(product.material)}</p>
        <div class="product-bottom">
          <span class="price">${money(product.price)}</span>
          <button class="button button-primary" type="button" data-add-product="${product.id}"
            data-product-name="${escapeHtml(product.name)}" data-product-slug="${escapeHtml(product.slug)}"
            data-product-description="${escapeHtml(product.description)}" data-product-material="${escapeHtml(product.material)}"
            data-product-price="${product.price}" data-product-image-url="${escapeHtml(product.imageUrl)}"
            data-product-category="${escapeHtml(product.category)}" data-product-category-slug="${escapeHtml(product.categorySlug || '')}"
            data-product-stock="${product.stock}" ${product.stock < 1 ? 'disabled' : ''}>Add to Cart</button>
        </div>
      </div>
    </article>`;
}

function showError(error) {
  appRoot.innerHTML = `
    <div class="container page-content">
      <div class="notice error" role="alert">${escapeHtml(error.message || 'Something went wrong.')}</div>
      <p><a class="button button-secondary" href="/">Return to FurnitureHub</a></p>
    </div>`;
}

function getCheckoutReturnPath() {
  const requestedPath = new URLSearchParams(window.location.search).get('returnTo');
  if (['/', '/checkout.html', '/cart.html', '/orders.html', '/my-orders.html'].includes(requestedPath)) return requestedPath;
  return /^\/(?:confirmation|order-confirmation)\.html\?order=\d+$/.test(requestedPath || '')
    ? requestedPath
    : pageName === 'login' || pageName === 'register' ? '/' : '/checkout.html';
}

function renderCustomerAuth(mode = 'login', errorMessage = '') {
  const isRegistering = mode === 'register';
  const returnTo = getCheckoutReturnPath();
  const switchPath = isRegistering ? '/login.html' : '/register.html';
  appRoot.innerHTML = `
    <div class="container page-content">
      <div class="customer-auth-heading">
        <p class="eyebrow">YOUR FURNITUREHUB ACCOUNT</p>
        <h1>${isRegistering ? 'Create your account' : 'Welcome back'}</h1>
        <p>${isRegistering ? 'Create an account to save your details and track your orders.' : 'Sign in to continue to your furniture journey.'}</p>
      </div>
      <form class="form-card surface-card customer-auth-card" id="customer-auth-form" data-mode="${mode}">
        ${isRegistering ? '<div class="field"><label for="customer-name">Full name</label><input id="customer-name" name="name" autocomplete="name" maxlength="120" required></div>' : ''}
        <div class="field"><label for="customer-email">Email address</label><input id="customer-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
        ${isRegistering ? '<div class="field"><label for="customer-phone">Phone number</label><input id="customer-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" pattern="[0-9]{10}" maxlength="10" minlength="10" placeholder="10-digit mobile number" required></div>' : ''}
        <div class="field"><label for="customer-password">Password</label><input id="customer-password" name="password" type="password" autocomplete="${isRegistering ? 'new-password' : 'current-password'}" minlength="8" maxlength="72" required></div>
        <p class="status-message${errorMessage ? ' error' : ''}" id="customer-auth-message" role="alert" aria-live="polite"${errorMessage ? '' : ' hidden'}>${escapeHtml(errorMessage)}</p>
        <button class="button button-primary" type="submit">${isRegistering ? 'Create Account' : 'Sign In'}</button>
        <p class="customer-auth-switch">${isRegistering ? 'Already have an account?' : 'New to FurnitureHub?'} <a href="${switchPath}?returnTo=${encodeURIComponent(returnTo)}">${isRegistering ? 'Sign in' : 'Create an account'}</a></p>
        <a class="customer-auth-back" href="/products.html">Continue shopping</a>
      </form>
    </div>`;
  document.querySelector('#customer-auth-form').addEventListener('submit', submitCustomerAuth);
}

async function submitCustomerAuth(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = form.querySelector('button[type="submit"]');
  const message = document.querySelector('#customer-auth-message');
  const mode = form.dataset.mode;
  const values = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  message.textContent = '';
  message.hidden = true;
  message.classList.remove('error');
  try {
    const guestCart = readGuestCart();
    const session = await request(`/api/auth/${mode}`, {
      method: 'POST',
      body: JSON.stringify(values),
    });
    sessionStorage.setItem(customerSessionKey, session.token);
    sessionStorage.setItem(customerCartTokenKey, session.cartToken);
    if (guestCart.items.length > 0) {
      const accountCart = await request('/api/cart');
      const currentProducts = await request('/api/products');
      const productsById = new Map(currentProducts.map((item) => [item.id, item]));
      const mergedItems = new Map();
      let adjustedForStock = false;
      for (const item of accountCart.items) {
        const product = productsById.get(item.productId);
        const maxQuantity = product ? Math.min(product.stock, 10) : 0;
        if (maxQuantity < 1) {
          adjustedForStock = true;
          continue;
        }
        const quantity = Math.min(item.quantity, maxQuantity);
        if (quantity !== item.quantity) adjustedForStock = true;
        mergedItems.set(item.productId, quantity);
      }
      for (const item of guestCart.items) {
        const product = productsById.get(item.productId);
        const maxQuantity = product ? Math.min(product.stock, 10) : 0;
        if (maxQuantity < 1) {
          adjustedForStock = true;
          continue;
        }
        const requestedQuantity = (mergedItems.get(item.productId) || 0) + item.quantity;
        const quantity = Math.min(requestedQuantity, maxQuantity);
        if (quantity !== requestedQuantity) adjustedForStock = true;
        mergedItems.set(item.productId, quantity);
      }
      const mergedCart = await request('/api/cart', {
        method: 'PUT',
        body: JSON.stringify({
          items: Array.from(mergedItems, ([productId, quantity]) => ({ productId, quantity })),
        }),
      });
      localStorage.removeItem(guestCartKey);
      cartState = mergedCart;
      updateCartBadge(cartState.count);
      if (adjustedForStock) sessionStorage.setItem(cartNoticeKey, 'Cart quantities were adjusted to match current stock.');
    }
    renderCustomerAccount(session.customer);
    window.location.replace(getCheckoutReturnPath());
  } catch (error) {
    sessionStorage.removeItem(customerSessionKey);
    sessionStorage.removeItem(customerCartTokenKey);
    message.textContent = error.message;
    message.classList.add('error');
    message.hidden = false;
    button.disabled = false;
  }
}

function updateCartBadge(count) {
  const badge = document.querySelector('#cart-count');
  if (badge) badge.textContent = String(count);
  const cartLink = document.querySelector('.cart-icon');
  if (cartLink) cartLink.setAttribute('aria-label', `Shopping cart with ${count} item${count === 1 ? '' : 's'}`);
}

function renderCustomerAccount(customer) {
  const account = document.querySelector('#header-account');
  if (!account) return;
  account.innerHTML = customer
    ? `<span class="header-account-name" title="${escapeHtml(customer.name)}">Hi, <strong>${escapeHtml(customer.name)}</strong></span><button class="header-account-logout" type="button" data-customer-logout>Logout</button>`
    : '<a href="/login.html">Login</a><a href="/register.html">Register</a>';
}

async function loadCart() {
  cartState = isCustomerLoggedIn() ? await request('/api/cart') : readGuestCart();
  updateCartBadge(cartState.count);
  return cartState;
}

function isCustomerLoggedIn() {
  return Boolean(sessionStorage.getItem(customerSessionKey) && sessionStorage.getItem(customerCartTokenKey));
}

function createCartState(items) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryCharge = 0;
  return {
    items,
    subtotal,
    deliveryCharge,
    total: subtotal + deliveryCharge,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

function readGuestCart() {
  const saved = localStorage.getItem(guestCartKey);
  if (!saved) return createCartState([]);
  const items = JSON.parse(saved);
  if (!Array.isArray(items) || items.some((item) =>
    !item || !Number.isSafeInteger(item.productId) || item.productId < 1
      || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10
      || typeof item.name !== 'string' || typeof item.material !== 'string'
      || !Number.isSafeInteger(item.price) || item.price < 0
      || typeof item.imageUrl !== 'string' || typeof item.category !== 'string',
  )) {
    throw new Error('Your saved cart could not be read. Clear the saved cart data and try again.');
  }
  return createCartState(items);
}

function saveGuestCart(items) {
  localStorage.setItem(guestCartKey, JSON.stringify(items));
  cartState = createCartState(items);
  updateCartBadge(cartState.count);
}

function hydrateGuestCart(cart, products) {
  const items = cart.items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    if (!product) return { ...item, stock: 0 };
    return {
      ...item,
      name: product.name,
      material: product.material,
      price: product.price,
      imageUrl: product.imageUrl,
      category: product.category,
      categorySlug: product.categorySlug,
      stock: product.stock,
    };
  });
  saveGuestCart(items);
  return cartState;
}

function productFromButton(button) {
  const product = catalogueProducts.find((item) => item.id === Number(button.dataset.addProduct));
  if (product) return product;
  return {
    id: Number(button.dataset.addProduct),
    name: button.dataset.productName,
    slug: button.dataset.productSlug,
    description: button.dataset.productDescription,
    material: button.dataset.productMaterial,
    price: Number(button.dataset.productPrice),
    imageUrl: button.dataset.productImageUrl,
    category: button.dataset.productCategory,
    categorySlug: button.dataset.productCategorySlug,
    stock: Number(button.dataset.productStock),
  };
}

async function addToCart(product, quantity, button) {
  button.disabled = true;
  try {
    if (isCustomerLoggedIn()) {
      cartState = await request('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ productId: product.id, quantity }),
      });
      updateCartBadge(cartState.count);
    } else {
      const items = readGuestCart().items;
      const maxQuantity = Math.min(Number.isSafeInteger(product.stock) ? product.stock : 10, 10);
      if (maxQuantity < 1 || quantity > maxQuantity) {
        throw new Error('The selected quantity exceeds this product’s available stock.');
      }
      const existing = items.find((item) => item.productId === product.id);
      if (existing) {
        if (existing.quantity + quantity > maxQuantity) {
          throw new Error(`Only ${maxQuantity} of this product are available.`);
        }
        existing.quantity += quantity;
      } else {
        items.push({
          productId: product.id,
          slug: product.slug,
          name: product.name,
          description: product.description,
          material: product.material,
          price: product.price,
          imageUrl: product.imageUrl,
          category: product.category,
          categorySlug: product.categorySlug,
          stock: maxQuantity,
          quantity,
        });
      }
      saveGuestCart(items);
    }
    button.textContent = 'Added';
    window.setTimeout(() => {
      button.textContent = 'Add to Cart';
      button.disabled = false;
    }, 900);
  } catch (error) {
    button.disabled = false;
    window.alert(error.message);
  }
}

function bindSharedHeader() {
  const path = window.location.pathname;
  const activeHref = path.includes('cart')
    ? '/cart.html'
    : path.includes('checkout')
      ? '/checkout.html'
      : path.includes('orders') || path.includes('confirmation')
        ? '/my-orders.html'
        : path.includes('products') || path.includes('catalogue')
          ? '/products.html'
          : null;
  if (activeHref) {
    document.querySelectorAll('.main-nav a, .mobile-nav a').forEach((link) => {
      if (link.getAttribute('href') === activeHref) link.setAttribute('aria-current', 'page');
    });
  }
  const form = document.querySelector('#header-search-form');
  const account = document.querySelector('#header-account');
  account?.addEventListener('click', async (event) => {
    const logoutButton = event.target.closest('[data-customer-logout]');
    if (!logoutButton) return;
    logoutButton.disabled = true;
    let logoutError;
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      logoutError = error;
    }
    sessionStorage.removeItem(customerSessionKey);
    sessionStorage.removeItem(customerCartTokenKey);
    renderCustomerAccount(null);
    updateCartBadge(readGuestCart().count);
    if (logoutError) window.alert(logoutError.message);
    if (['cart', 'checkout', 'orders', 'confirmation'].includes(pageName)) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      window.location.replace(`/login.html?returnTo=${encodeURIComponent(returnTo)}`);
    }
  });
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = document.querySelector('#header-search-input').value.trim();
    if (pageName === 'products' && refreshProducts) {
      window.clearTimeout(productSearchTimer);
      refreshProducts({ resetPage: true });
      return;
    }
    window.location.href = `/products.html${query ? `?search=${encodeURIComponent(query)}` : ''}`;
  });
}

async function loadSharedComponents() {
  if (pageName === 'admin') return true;
  const [headerResponse, footerResponse] = await Promise.all([
    fetch('/components/header.html'),
    fetch('/components/footer.html'),
  ]);
  if (!headerResponse.ok || !footerResponse.ok) {
    throw new Error('The shared page header or footer could not be loaded.');
  }
  document.querySelector('[data-site-header]').innerHTML = await headerResponse.text();
  document.querySelector('[data-site-footer]').innerHTML = await footerResponse.text();
  bindSharedHeader();
  try {
    await loadCart();
    if (isCustomerLoggedIn()) {
      renderCustomerAccount(await request('/api/auth/me'));
    }
  } catch (error) {
    if (error.status !== 401 || !sessionStorage.getItem(customerSessionKey)) throw error;
    sessionStorage.removeItem(customerSessionKey);
    sessionStorage.removeItem(customerCartTokenKey);
    const returnTo = pageName === 'checkout' ? '/checkout.html' : `${window.location.pathname}${window.location.search}`;
    window.location.replace(`/login.html?returnTo=${encodeURIComponent(returnTo)}`);
    return false;
  }
  return true;
}

function renderHome(products) {
  appRoot.innerHTML = `
    <div class="container page-content">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow">Living &amp; Dining Essentials</span>
          <h1>Warmth Crafted in Solid Wood</h1>
          <p>Heirloom Sheesham sofas, walnut dining tables, and woven cane seating designed for calm, sunlit Indian homes.</p>
          <div class="hero-actions">
            <a class="button button-primary" href="/products.html">Explore Collection</a>
            <a class="button button-secondary" href="/products.html?category=tables">Shop Dining</a>
          </div>
        </div>
        ${imageMarkup('/images/tara-linen-floor-lamp.png', 'A warm, sunlit furniture vignette', 'hero-image')}
      </section>
      <section aria-labelledby="curated-title">
        <div class="section-heading">
          <div><h2 id="curated-title">Curated Furniture</h2><p>Hand-finished pieces with complimentary white-glove delivery across major cities.</p></div>
          <a class="button button-secondary" href="/products.html">View all pieces</a>
        </div>
        <div class="category-chips" aria-label="Browse furniture categories">
          ${categories.map((category) => `<a class="chip" href="/products.html?category=${encodeURIComponent(category.slug)}">${escapeHtml(category.name)}</a>`).join('')}
        </div>
        <div class="product-grid">${products.slice(0, 8).map(productCard).join('')}</div>
      </section>
    </div>`;
}

function renderCatalogue(products, selectedCategory = '', searchQuery = '') {
  appRoot.innerHTML = `
    <div class="container page-content">
      <div class="page-heading">
        <h1>Our Furniture Collection</h1>
        <p>Timeless solid wood, woven cane, and natural linen pieces crafted for every room.</p>
      </div>
      <div class="catalog-layout">
        <aside class="filter-panel" aria-label="Product filters">
          <div class="filter-title"><h2>Filters</h2><button class="button button-quiet small" id="reset-filters" type="button">Reset all</button></div>
          <fieldset class="filter-group">
            <legend>Category</legend>
            <div class="filter-options">
              ${categories.map((category) => `<label class="filter-option"><span><input type="checkbox" name="category" value="${escapeHtml(category.slug)}" ${selectedCategory === category.slug ? 'checked' : ''}> ${escapeHtml(category.name)}</span><span>${category.productCount}</span></label>`).join('')}
            </div>
          </fieldset>
          <fieldset class="filter-group">
            <legend>Price Range</legend>
            <label class="filter-option" for="price-range">Up to <span id="price-range-value">${money(80000)}</span></label>
            <input id="price-range" type="range" min="10000" max="80000" step="1000" value="80000" aria-label="Maximum price">
          </fieldset>
        </aside>
        <section aria-label="Furniture products">
          <div class="catalog-toolbar">
            <p id="catalog-count" class="muted">Showing ${products.length} products</p>
            <label class="small">Sort by
              <select id="sort-products" aria-label="Sort products">
                <option value="featured">Featured</option>
                <option value="newest">Newest</option>
                <option value="price_asc">Price low to high</option>
                <option value="price_desc">Price high to low</option>
              </select>
            </label>
          </div>
          <div class="product-grid" id="catalog-grid"></div>
        </section>
      </div>
    </div>`;
  catalogueProducts = products;
  const search = document.querySelector('#header-search-input');
  if (search) search.value = searchQuery;
  const query = searchQuery.toLowerCase();
  document.querySelector('#catalog-grid').innerHTML = products
    .filter((product) => !query || `${product.name} ${product.material} ${product.description} ${product.category}`.toLowerCase().includes(query))
    .map(productCard).join('') || '<div class="empty-state"><h2>No pieces found</h2><p>Try a different search or reset your filters.</p></div>';
  document.querySelector('#catalog-count').textContent = `Showing ${document.querySelectorAll('#catalog-grid .product-card').length} products`;

  appRoot.addEventListener('change', updateCatalogueFilters);
  appRoot.addEventListener('input', (event) => {
    if (event.target.id === 'price-range') updateCatalogueFilters(event);
  });
  document.querySelector('#reset-filters').addEventListener('click', () => {
    appRoot.querySelectorAll('input[name="category"]').forEach((input) => { input.checked = false; });
    document.querySelector('#price-range').value = '80000';
    document.querySelector('#price-range-value').textContent = money(80000);
    if (search) search.value = '';
    window.history.replaceState(null, '', '/products.html');
    updateCatalogueFilters();
  });
  updateCatalogueFilters();
}

function updateCatalogueFilters(event) {
  if (event?.target?.id === 'price-range') {
    document.querySelector('#price-range-value').textContent = money(Number(event.target.value));
  }
  const selected = Array.from(appRoot.querySelectorAll('input[name="category"]:checked')).map((input) => input.value);
  const maxPrice = Number(document.querySelector('#price-range').value);
  const search = (document.querySelector('#header-search-input')?.value || new URLSearchParams(location.search).get('search') || '').toLowerCase();
  const sort = document.querySelector('#sort-products').value;
  const sorters = {
    newest: (a, b) => b.id - a.id,
    price_asc: (a, b) => a.price - b.price,
    price_desc: (a, b) => b.price - a.price,
    featured: (a, b) => b.isFeatured - a.isFeatured || a.id - b.id,
  };
  const filtered = catalogueProducts.filter((product) =>
    (!selected.length || selected.includes(product.categorySlug))
      && product.price <= maxPrice
      && (!search || `${product.name} ${product.material} ${product.description} ${product.category}`.toLowerCase().includes(search)),
  ).sort(sorters[sort]);
  document.querySelector('#catalog-grid').innerHTML = filtered.map(productCard).join('')
    || '<div class="empty-state"><h2>No pieces found</h2><p>Try a different search or reset your filters.</p></div>';
  document.querySelector('#catalog-count').textContent = `Showing ${filtered.length} products`;
}

function productDataAttributes(product) {
  return `data-add-product="${product.id}"
    data-product-name="${escapeHtml(product.name)}" data-product-slug="${escapeHtml(product.slug)}"
    data-product-description="${escapeHtml(product.description)}" data-product-material="${escapeHtml(product.material)}"
    data-product-price="${product.price}" data-product-image-url="${escapeHtml(product.imageUrl)}"
    data-product-category="${escapeHtml(product.category)}" data-product-category-slug="${escapeHtml(product.categorySlug || '')}"
    data-product-stock="${product.stock}"`;
}

function stitchProductCard(product) {
  const cartItem = cartState.items.find((item) => item.productId === product.id);
  const maxQuantity = Math.min(product.stock, 10);
  const quantity = cartItem
    ? Math.min(cartItem.quantity, maxQuantity)
    : 0;
  const inCart = Boolean(cartItem);
  return `
    <article class="stitch-product-card">
      <div class="stitch-product-image">${imageMarkup(product.imageUrl, `${product.name} — ${product.material}`, '')}</div>
      <div class="stitch-product-info">
        <header class="stitch-product-copy">
          <h2>${escapeHtml(product.name)}</h2>
          <p>${escapeHtml(product.material)}</p>
          <span class="stitch-product-price">${money(product.price)}</span>
        </header>
        <footer class="stitch-product-actions">
          <div class="catalog-quantity" aria-label="Quantity selector">
            <button type="button" data-catalog-quantity-step="-1" ${quantity <= 0 ? 'disabled' : ''} aria-label="Decrease quantity">−</button>
            <span data-quantity-value>${quantity}</span>
            <button type="button" data-catalog-quantity-step="1" ${quantity >= maxQuantity ? 'disabled' : ''} aria-label="Increase quantity">+</button>
          </div>
          <button class="button button-primary stitch-add-to-cart" type="button" ${productDataAttributes(product)} ${product.stock < 1 || (!inCart && quantity === 0) ? 'disabled' : ''}>${inCart ? 'Update Cart' : 'Add to Cart'}</button>
        </footer>
      </div>
    </article>`;
}

async function updateProductCart(product, quantity, button) {
  button.disabled = true;
  try {
    const existing = cartState.items.some((item) => item.productId === product.id);
    if (isCustomerLoggedIn()) {
      const method = quantity === 0 ? 'DELETE' : existing ? 'PATCH' : 'POST';
      cartState = await request(
        existing ? `/api/cart/items/${product.id}` : '/api/cart/items',
        {
          method,
          body: JSON.stringify({ productId: product.id, quantity }),
        },
      );
      updateCartBadge(cartState.count);
    } else {
      const items = readGuestCart().items;
      const guestItemIndex = items.findIndex((item) => item.productId === product.id);
      const guestItem = items[guestItemIndex];
      if (guestItem) {
        if (quantity === 0) items.splice(guestItemIndex, 1);
        else Object.assign(guestItem, product, { quantity });
      } else if (quantity > 0) {
        items.push({ ...product, productId: product.id, quantity });
      }
      saveGuestCart(items);
    }
    button.textContent = quantity > 0 ? 'Update Cart' : 'Add to Cart';
    button.disabled = quantity === 0 || product.stock < 1;
  } catch (error) {
    button.disabled = false;
    window.alert(error.message);
  }
}

function renderProductPagination(pagination) {
  const { page, totalPages, totalProducts, pageSize } = pagination;
  if (totalPages <= 1) return '';
  const firstProduct = (page - 1) * pageSize + 1;
  const lastProduct = Math.min(page * pageSize, totalProducts);
  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const pageNumber = index + 1;
    return `<button type="button" data-products-page="${pageNumber}" ${pageNumber === page ? 'aria-current="page"' : ''}>${pageNumber}</button>`;
  }).join('');
  return `
    <nav class="products-pagination" aria-label="Product pages">
      <p class="products-pagination-label">Showing ${firstProduct}–${lastProduct} of ${totalProducts} products</p>
      <div class="products-pagination-controls">
        <button type="button" data-products-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">Previous</button>
        ${pageButtons}
        <button type="button" data-products-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} aria-label="Next page">Next</button>
      </div>
    </nav>`;
}

async function renderProductsPage() {
  const params = new URLSearchParams(window.location.search);
  const requestedCategories = params.has('category')
    ? params.get('category').split(',').map((slug) => slug.trim()).filter(Boolean)
    : categories.map((category) => category.slug);
  const initialMax = params.has('maxPrice') ? Number(params.get('maxPrice')) : NaN;
  const initialPage = Number(params.get('page'));
  const initialSort = params.get('sort');
  const selectedSort = ['newest', 'price-asc', 'price-desc'].includes(initialSort) ? initialSort : 'newest';
  const maxPrice = Number.isSafeInteger(initialMax) ? Math.min(75000, Math.max(15000, initialMax)) : 75000;
  const page = Number.isSafeInteger(initialPage) && initialPage > 0 ? initialPage : 1;
  const initialSearch = params.get('search') || '';

  appRoot.innerHTML = `
    <div class="container page-content">
      <div class="page-heading">
        <h1>Our Furniture Collection</h1>
        <p>Timeless pieces, thoughtfully crafted for your home.</p>
      </div>
      <div class="catalog-layout products-layout">
        <aside class="filter-panel products-filter-panel" aria-label="Product filters">
          <div class="products-filter-heading">
            <h2>Filters</h2>
            <button class="button button-quiet small" id="reset-products-filters" type="button">Reset all</button>
          </div>
          <fieldset class="products-filter-group">
            <legend>Category</legend>
            ${categories.map((category) => `
              <label class="products-category-option">
                <span><input type="checkbox" name="product-category" value="${escapeHtml(category.slug)}"
                  ${requestedCategories.includes(category.slug) ? 'checked' : ''}>
                  ${escapeHtml(category.name)}</span>
                <span class="products-category-count">${category.productCount}</span>
              </label>`).join('')}
          </fieldset>
          <fieldset class="products-filter-group">
            <legend>Price Range</legend>
            <div class="products-price-value"><span id="products-price-label">Up to ${money(maxPrice)}</span></div>
            <input id="products-price-slider" class="products-price-slider" type="range" min="15000" max="75000"
              step="1000" value="${maxPrice}" aria-label="Maximum price in Indian Rupees">
            <div class="products-price-value"><span>${money(15000)}</span><span>${money(75000)}</span></div>
          </fieldset>
        </aside>
        <section class="products-results" aria-label="Product catalogue grid">
          <div class="products-toolbar">
            <p id="products-results-count" class="muted">Loading products…</p>
            <label class="products-sort" for="products-sort-select">Sort by
              <select id="products-sort-select" aria-label="Sort products">
                <option value="newest" ${selectedSort === 'newest' ? 'selected' : ''}>Newest</option>
                <option value="price-asc" ${selectedSort === 'price-asc' ? 'selected' : ''}>Price low to high</option>
                <option value="price-desc" ${selectedSort === 'price-desc' ? 'selected' : ''}>Price high to low</option>
              </select>
            </label>
          </div>
          <div class="products-grid" id="products-grid" aria-live="polite">
            <div class="products-loading" role="status">Loading products…</div>
          </div>
          <div id="products-pagination"></div>
        </section>
      </div>
    </div>`;

  const searchInput = document.querySelector('#header-search-input');
  if (searchInput) searchInput.value = initialSearch;
  document.querySelector('#products-price-slider').addEventListener('input', (event) => {
    document.querySelector('#products-price-label').textContent = `Up to ${money(Number(event.target.value))}`;
    scheduleProductSearch();
  });
  appRoot.addEventListener('change', (event) => {
    if (event.target.matches('input[name="product-category"], #products-sort-select')) {
      refreshProducts({ resetPage: true });
    }
  });
  document.querySelector('#reset-products-filters').addEventListener('click', () => {
    appRoot.querySelectorAll('input[name="product-category"]').forEach((input) => { input.checked = true; });
    document.querySelector('#products-price-slider').value = '75000';
    document.querySelector('#products-price-label').textContent = `Up to ${money(75000)}`;
    document.querySelector('#products-sort-select').value = 'newest';
    if (searchInput) searchInput.value = '';
    refreshProducts({ resetPage: true });
  });
  if (searchInput) {
    searchInput.addEventListener('input', scheduleProductSearch);
  }
  refreshProducts = async ({ resetPage = false, page: requestedPage } = {}) => {
    const checkedCategories = Array.from(appRoot.querySelectorAll('input[name="product-category"]:checked')).map((input) => input.value);
    const currentPage = resetPage ? 1 : requestedPage || Number(new URLSearchParams(window.location.search).get('page')) || page;
    const query = (searchInput?.value || '').trim();
    const filters = {
      category: checkedCategories,
      minPrice: 15000,
      maxPrice: Number(document.querySelector('#products-price-slider').value),
      sort: document.querySelector('#products-sort-select').value,
      page: currentPage,
      search: query,
    };
    const searchParams = new URLSearchParams();
    if (checkedCategories.length && checkedCategories.length < categories.length) searchParams.set('category', checkedCategories.join(','));
    if (query) searchParams.set('search', query);
    searchParams.set('minPrice', String(filters.minPrice));
    searchParams.set('maxPrice', String(filters.maxPrice));
    searchParams.set('sort', filters.sort);
    searchParams.set('page', String(filters.page));
    window.history.replaceState(null, '', `/products.html?${searchParams.toString()}`);

    const grid = document.querySelector('#products-grid');
    const count = document.querySelector('#products-results-count');
    const pagination = document.querySelector('#products-pagination');
    const requestId = (renderProductsPage.requestId || 0) + 1;
    renderProductsPage.requestId = requestId;
    grid.innerHTML = '<div class="products-loading" role="status">Loading products…</div>';
    pagination.innerHTML = '';
    count.textContent = 'Loading products…';
    const apiParams = new URLSearchParams({
      minPrice: String(filters.minPrice),
      maxPrice: String(filters.maxPrice),
      sort: filters.sort,
      page: String(filters.page),
    });
    if (checkedCategories.length && checkedCategories.length < categories.length) apiParams.set('category', checkedCategories.join(','));
    if (query) apiParams.set('search', query);
    try {
      const result = await request(`/api/products?${apiParams.toString()}`);
      if (requestId !== renderProductsPage.requestId) return;
      if (result.pagination.totalPages > 0 && filters.page > result.pagination.totalPages) {
        await refreshProducts({ page: result.pagination.totalPages });
        return;
      }
      catalogueProducts = result.products;
      count.textContent = `Showing ${result.products.length} products`;
      grid.innerHTML = result.products.length
        ? result.products.map(stitchProductCard).join('')
        : '<div class="products-empty"><h2>No products found</h2><p>Try adjusting your search or filters.</p></div>';
      pagination.innerHTML = renderProductPagination(result.pagination);
    } catch (error) {
      if (requestId !== renderProductsPage.requestId) return;
      count.textContent = 'Products could not be loaded.';
      grid.innerHTML = `<div class="products-empty" role="alert"><h2>Unable to load products</h2><p>${escapeHtml(error.message)}</p></div>`;
    }
  };
  appRoot.addEventListener('click', (event) => {
    const pageButton = event.target.closest('[data-products-page]');
    if (!pageButton || pageButton.disabled) return;
    refreshProducts({ page: Number(pageButton.dataset.productsPage) });
  });
  await refreshProducts({ page });
}

function scheduleProductSearch() {
  if (!refreshProducts) return;
  window.clearTimeout(productSearchTimer);
  productSearchTimer = window.setTimeout(() => refreshProducts({ resetPage: true }), 250);
}

function renderSummary(cart, buttonLabel, buttonHref) {
  const canProceed = cart.items.every((item) => item.stock > 0 && item.quantity <= item.stock);
  const checkoutButton = canProceed
    ? `<a class="button button-primary" href="${buttonHref}">${buttonLabel}</a>`
    : `<button class="button button-primary" type="button" disabled>Review unavailable items</button>`;
  return `
    <aside class="summary-card cart-summary surface-card" aria-label="Order summary">
      <h2>Order Summary</h2>
      <div class="summary-row"><span>Subtotal</span><strong>${money(cart.subtotal)}</strong></div>
      <div class="summary-row"><span>Delivery charges</span><strong>${cart.deliveryCharge ? money(cart.deliveryCharge) : 'Complimentary'}</strong></div>
      <div class="summary-row total"><span>Estimated total</span><strong>${money(cart.total)}</strong></div>
      <p class="small">Inclusive of all taxes and in-room assembly.</p>
      ${checkoutButton}
    </aside>`;
}

function getCartNoticeMarkup() {
  const notice = sessionStorage.getItem(cartNoticeKey);
  if (!notice) return '';
  sessionStorage.removeItem(cartNoticeKey);
  return `<div class="notice" role="status">${escapeHtml(notice)}</div>`;
}

function renderCart(cart) {
  const cartNotice = getCartNoticeMarkup();
  if (cart.items.length === 0) {
    appRoot.innerHTML = `
      <div class="container page-content">
        ${cartNotice}
        <div class="page-heading"><h1>Your Shopping Cart</h1><p>0 items currently in your shopping bag.</p></div>
        <section class="cart-empty-state surface-card" aria-label="Empty cart">
          ${imageMarkup('/images/empty-cart.svg', 'An empty shopping basket', 'empty-cart-image')}
          <h2>Your cart is empty</h2>
          <p>Explore our handcrafted solid wood sofas, dining tables, and accent chairs to furnish your home.</p>
          <a class="button button-primary" href="/products.html">Browse Products</a>
        </section>
      </div>`;
    return;
  }
  const checkoutHref = isCustomerLoggedIn()
    ? '/checkout.html'
    : '/login.html?returnTo=%2Fcheckout.html';
  appRoot.innerHTML = `
    <div class="container page-content">
      ${cartNotice}
      <div class="page-heading"><h1>Your Shopping Cart</h1><p>${cart.count} item${cart.count === 1 ? '' : 's'} ready for complimentary white-glove delivery.</p></div>
      <div class="two-column cart-page-layout">
        <section class="cart-list" aria-label="Items in your shopping cart">
          ${cart.items.map((item) => {
    const itemId = item.itemId || item.productId;
    const stock = Number.isSafeInteger(item.stock) ? item.stock : 10;
    const maxQuantity = Math.min(stock, 10);
    const unavailable = item.stock < 1;
    const overStock = item.quantity > maxQuantity;
    return `
            <article class="cart-item cart-page-item surface-card">
              ${imageMarkup(item.imageUrl, item.name, 'cart-item-image')}
              <div class="cart-item-description">
                <h2>${escapeHtml(item.name)}</h2>
                <p>${escapeHtml(item.material)}</p>
                <p class="small">Unit price: ${money(item.price)}</p>
                ${unavailable || overStock ? `<p class="cart-stock-warning" role="status">${unavailable ? 'This item is out of stock.' : `Only ${maxQuantity} available. Reduce the quantity to continue.`}</p>` : ''}
              </div>
              <div class="cart-item-actions">
                <div class="quantity-control cart-page-quantity" aria-label="Quantity selector">
                  <button type="button" data-quantity-step="-1" data-item-id="${itemId}" data-product-id="${item.productId}" ${unavailable || item.quantity <= 1 ? 'disabled' : ''} aria-label="Decrease quantity">−</button>
                  <span>${item.quantity}</span>
                  <button type="button" data-quantity-step="1" data-item-id="${itemId}" data-product-id="${item.productId}" ${unavailable || item.quantity >= maxQuantity ? 'disabled' : ''} aria-label="Increase quantity">+</button>
                </div>
                <strong class="cart-line-total">${money(item.price * item.quantity)}</strong>
                <button class="cart-remove-button" type="button" data-remove-item="${itemId}" data-product-id="${item.productId}" aria-label="Remove ${escapeHtml(item.name)}">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18m-2 0-1 14H6L5 6m4 0V4h6v2m-5 4v6m4-6v6"/></svg>
                </button>
              </div>
            </article>`;
          }).join('')}
          <a class="cart-continue-link" href="/products.html">← Continue Shopping</a>
        </section>
        ${renderSummary(cart, 'Proceed to Checkout', checkoutHref)}
      </div>
    </div>`;
}

function renderCheckout(cart, address = {}) {
  const states = ['Karnataka', 'Maharashtra', 'Delhi NCR', 'Tamil Nadu', 'Telangana', 'Kerala', 'West Bengal'];
  appRoot.innerHTML = `
    <div class="container page-content checkout-content">
      <nav class="checkout-progress" aria-label="Checkout progress">
        <ol>
          <li class="checkout-step complete">
            <span class="checkout-step-number" aria-hidden="true">✓</span><span>Cart</span>
          </li>
          <li class="checkout-step-connector" aria-hidden="true">→</li>
          <li class="checkout-step active" aria-current="step">
            <span class="checkout-step-number">2</span><span>Delivery &amp; Payment</span>
          </li>
          <li class="checkout-step-connector" aria-hidden="true">→</li>
          <li class="checkout-step">
            <span class="checkout-step-number">3</span><span>Confirmation</span>
          </li>
        </ol>
      </nav>
      <form id="checkout-form" class="checkout-form" novalidate>
        <div class="checkout-layout">
          <div class="checkout-form-column">
            <section class="checkout-card">
              <div class="checkout-card-heading">
                <h1>Delivery Details</h1>
                <p>Where should our white-glove team deliver and assemble your furniture?</p>
              </div>
              <div class="form-grid checkout-fields">
                <div class="field field-wide">
                  <label for="customer-name">Full Name</label>
                  <input id="customer-name" name="name" autocomplete="name" maxlength="120" value="${escapeHtml(address.name || '')}" placeholder="Enter your full name" aria-describedby="err-customer-name">
                  <p class="field-error" id="err-customer-name" data-field-error="customer-name" hidden>Please enter your full name.</p>
                </div>
                <div class="field">
                  <label for="customer-phone">Phone Number</label>
                  <input id="customer-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="10" value="${escapeHtml(address.phone || '')}" placeholder="10-digit mobile number" aria-describedby="err-customer-phone">
                  <p class="field-hint">Used only for delivery slot coordination.</p>
                  <p class="field-error" id="err-customer-phone" data-field-error="customer-phone" hidden>Enter a valid 10-digit mobile number.</p>
                </div>
                <div class="field">
                  <label for="customer-email">Email</label>
                  <input id="customer-email" name="email" type="email" autocomplete="email" maxlength="254" value="${escapeHtml(address.email || '')}" placeholder="you@domain.com" aria-describedby="err-customer-email">
                  <p class="field-error" id="err-customer-email" data-field-error="customer-email" hidden>Please enter a valid email address.</p>
                </div>
                <div class="field field-wide">
                  <label for="address-line1">Address Line 1</label>
                  <input id="address-line1" name="addressLine1" autocomplete="address-line1" maxlength="200" value="${escapeHtml(address.addressLine1 || '')}" placeholder="House / Flat No., Building Name, Street" aria-describedby="err-address-line1">
                  <p class="field-error" id="err-address-line1" data-field-error="address-line1" hidden>Street address is required for delivery.</p>
                </div>
                <div class="field field-wide">
                  <label for="address-line2">Address Line 2 (Optional)</label>
                  <input id="address-line2" name="addressLine2" autocomplete="address-line2" maxlength="200" value="${escapeHtml(address.addressLine2 || '')}" placeholder="Landmark, Locality">
                </div>
                <div class="field">
                  <label for="customer-city">City</label>
                  <input id="customer-city" name="city" autocomplete="address-level2" maxlength="100" value="${escapeHtml(address.city || '')}" placeholder="City" aria-describedby="err-customer-city">
                  <p class="field-error" id="err-customer-city" data-field-error="customer-city" hidden>Please enter your city.</p>
                </div>
                <div class="field">
                  <label for="customer-state">State</label>
                  <select id="customer-state" name="state" aria-describedby="err-customer-state">
                    <option value="">Select a state</option>
                    ${states.map((state) => `<option value="${state}" ${address.state === state ? 'selected' : ''}>${state}</option>`).join('')}
                  </select>
                  <p class="field-error" id="err-customer-state" data-field-error="customer-state" hidden>Please select your state.</p>
                </div>
                <div class="field field-wide">
                  <label for="postal-code">PIN Code</label>
                  <input id="postal-code" name="postalCode" inputmode="numeric" maxlength="6" autocomplete="postal-code" value="${escapeHtml(address.postalCode || '')}" placeholder="6-digit PIN code" aria-describedby="err-postal-code">
                  <p class="field-hint">Serviceable for complimentary assembly in 3–5 business days.</p>
                  <p class="field-error" id="err-postal-code" data-field-error="postal-code" hidden>Please enter a valid 6-digit PIN code.</p>
                </div>
              </div>
              <label class="save-address-option">
                <input type="checkbox" name="saveAddress" value="true" checked>
                <span>Save this address for future orders</span>
              </label>
            </section>

            <section class="checkout-card">
              <div class="checkout-card-heading">
                <h2>Payment Method</h2>
                <p>Choose how you would like to pay for your order.</p>
              </div>
              <div class="payment-options" role="radiogroup" aria-label="Payment method">
                <label class="payment-option checkout-payment-option">
                  <span class="payment-option-main">
                    <input type="radio" name="paymentMethod" value="cod" checked>
                    <span class="payment-option-title">Cash on Delivery</span>
                  </span>
                  <span class="payment-option-description">Pay via cash or UPI at doorstep</span>
                </label>
                <label class="payment-option checkout-payment-option">
                  <span class="payment-option-main">
                    <input type="radio" name="paymentMethod" value="upi">
                    <span class="payment-option-title">UPI</span>
                  </span>
                  <span class="payment-option-description">Google Pay, PhonePe, BHIM</span>
                </label>
                <div class="upi-payment-details" id="upi-payment-details" hidden aria-live="polite">
                  <img class="upi-payment-qr" src="/images/QrCode.jpeg" alt="FurnitureHub UPI payment QR code">
                  <div class="upi-payment-copy">
                    <p>Scan this QR code using Google Pay, PhonePe or Paytm.</p>
                    <p class="upi-payment-amount">Pay exactly <strong>${money(cart.total)}</strong></p>
                    <p class="upi-payment-pending" role="status">Payment remains pending until verified. Displaying this QR code does not confirm payment.</p>
                  </div>
                </div>
                <div class="checkout-card-option" id="card-option-wrapper">
                  <label class="payment-option-main checkout-card-label">
                    <input type="radio" name="paymentMethod" value="card">
                    <span class="payment-option-title">Credit / Debit Card</span>
                    <span class="payment-option-description">Visa, Mastercard, RuPay</span>
                  </label>
                  <div class="checkout-card-details" id="card-details-form">
                    <div class="field field-wide">
                      <label for="card-number">Card Number</label>
                      <input id="card-number" type="text" inputmode="numeric" autocomplete="cc-number" maxlength="19" placeholder="4532 •••• •••• 8841" aria-describedby="err-card-number">
                      <p class="field-error" id="err-card-number" data-field-error="card-number" hidden>Please enter a valid 16-digit card number.</p>
                    </div>
                    <div class="field field-wide">
                      <label for="card-name">Name on Card</label>
                      <input id="card-name" type="text" autocomplete="cc-name" maxlength="120" placeholder="NAME ON CARD" aria-describedby="err-card-name">
                      <p class="field-error" id="err-card-name" data-field-error="card-name" hidden>Enter the name shown on the card.</p>
                    </div>
                    <div class="field">
                      <label for="card-expiry">Expiry (MM/YY)</label>
                      <input id="card-expiry" type="text" inputmode="numeric" autocomplete="cc-exp" maxlength="5" placeholder="09/29" aria-describedby="err-card-expiry">
                      <p class="field-error" id="err-card-expiry" data-field-error="card-expiry" hidden>Enter a valid future expiry date.</p>
                    </div>
                    <div class="field">
                      <label for="card-cvv">CVV</label>
                      <input id="card-cvv" type="password" inputmode="numeric" autocomplete="cc-csc" maxlength="4" placeholder="•••" aria-describedby="err-card-cvv">
                      <p class="field-error" id="err-card-cvv" data-field-error="card-cvv" hidden>Enter a 3 or 4-digit CVV.</p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <aside class="checkout-summary" aria-label="Order summary">
            <div class="checkout-summary-card">
              <h2>Order Summary</h2>
              <ul class="checkout-summary-products">
                ${cart.items.map((item) => `
                  <li class="checkout-summary-item">
                    ${imageMarkup(item.imageUrl, item.name, 'checkout-product-image')}
                    <div class="checkout-product-copy">
                      <strong>${escapeHtml(item.name)}</strong>
                      <span>Qty: ${item.quantity}</span>
                    </div>
                    <strong class="checkout-product-total">${money(item.price * item.quantity)}</strong>
                  </li>`).join('')}
              </ul>
              <div class="checkout-totals">
                <div class="summary-row"><span>Subtotal</span><strong>${money(cart.subtotal)}</strong></div>
                <div class="summary-row"><span>Delivery</span><strong class="checkout-delivery">Complimentary</strong></div>
              </div>
              <div class="checkout-total">
                <span>Total</span><strong>${money(cart.total)}</strong>
              </div>
              <p class="status-message error checkout-message" id="checkout-message" role="alert" aria-live="assertive" hidden></p>
              <button class="button button-primary checkout-place-order" id="place-order" type="submit">Place Order</button>
              <p class="checkout-security-note">Your information is secure. Card details are not saved.</p>
            </div>
          </aside>
        </div>
      </form>
    </div>`;

  const form = document.querySelector('#checkout-form');
  form.addEventListener('submit', submitOrder);
  form.addEventListener('input', () => validateCheckoutForm(form, false));
  form.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
    radio.addEventListener('change', () => updatePaymentSelection(form));
  });
  updatePaymentSelection(form);
}

function updatePaymentSelection(form) {
  const cardSelected = form.querySelector('input[name="paymentMethod"]:checked')?.value === 'card';
  const upiSelected = form.querySelector('input[name="paymentMethod"]:checked')?.value === 'upi';
  const cardDetails = form.querySelector('#card-details-form');
  const cardWrapper = form.querySelector('#card-option-wrapper');
  form.querySelector('#upi-payment-details').hidden = !upiSelected;
  cardDetails.hidden = !cardSelected;
  cardWrapper.classList.toggle('is-selected', cardSelected);
  if (!cardSelected) {
    ['card-number', 'card-name', 'card-expiry', 'card-cvv'].forEach((id) => {
      const input = form.querySelector(`#${id}`);
      const error = form.querySelector(`[data-field-error="${id}"]`);
      input.removeAttribute('aria-invalid');
      error.hidden = true;
    });
  }
}

function validateCheckoutForm(form, revealErrors) {
  const checks = [
    { id: 'customer-name', valid: Boolean(form.querySelector('#customer-name').value.trim()) },
    { id: 'customer-phone', valid: /^\d{10}$/.test(form.querySelector('#customer-phone').value.trim()) },
    { id: 'customer-email', valid: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.querySelector('#customer-email').value.trim()) },
    { id: 'address-line1', valid: Boolean(form.querySelector('#address-line1').value.trim()) },
    { id: 'customer-city', valid: Boolean(form.querySelector('#customer-city').value.trim()) },
    { id: 'customer-state', valid: Boolean(form.querySelector('#customer-state').value) },
    { id: 'postal-code', valid: /^\d{6}$/.test(form.querySelector('#postal-code').value.trim()) },
  ];
  const cardSelected = form.querySelector('input[name="paymentMethod"]:checked')?.value === 'card';
  if (cardSelected) {
    const cardNumber = form.querySelector('#card-number').value.trim();
    const expiry = form.querySelector('#card-expiry').value.trim();
    const expiryMatch = expiry.match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
    const expiryValid = expiryMatch && (
      Number(`20${expiryMatch[2]}`) > new Date().getFullYear()
      || (Number(`20${expiryMatch[2]}`) === new Date().getFullYear()
        && Number(expiryMatch[1]) >= new Date().getMonth() + 1)
    );
    checks.push(
      { id: 'card-number', valid: /^\d{16}$/.test(cardNumber.replace(/[\s-]/g, '')) },
      { id: 'card-name', valid: Boolean(form.querySelector('#card-name').value.trim()) },
      { id: 'card-expiry', valid: Boolean(expiryValid) },
      { id: 'card-cvv', valid: /^\d{3,4}$/.test(form.querySelector('#card-cvv').value.trim()) },
    );
  }

  let valid = true;
  for (const check of checks) {
    const input = form.querySelector(`#${check.id}`);
    const error = form.querySelector(`[data-field-error="${check.id}"]`);
    const shouldShowError = !check.valid && (revealErrors || !error.hidden);
    error.hidden = !shouldShowError;
    if (shouldShowError) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (!check.valid) valid = false;
  }
  return valid;
}

async function submitOrder(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!validateCheckoutForm(form, true)) {
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  const submitButton = document.querySelector('#place-order');
  const message = document.querySelector('#checkout-message');
  submitButton.disabled = true;
  message.hidden = true;
  message.textContent = '';
  const formValues = Object.fromEntries(new FormData(form).entries());
  try {
    const order = await request('/api/orders', {
      method: 'POST',
      body: JSON.stringify(formValues),
    });
    cartState = createCartState([]);
    updateCartBadge(0);
    localStorage.removeItem(guestCartKey);
    localStorage.setItem('furniturehub.lastOrderId', String(order.id));
    window.location.href = `/order-confirmation.html?order=${encodeURIComponent(order.id)}`;
  } catch (error) {
    message.textContent = error.message;
    message.hidden = false;
    submitButton.disabled = false;
  }
}

function orderStatusClass(status) {
  const normalized = String(status || '').toLowerCase();
  return ['processing', 'shipped', 'delivered', 'cancelled'].includes(normalized)
    ? `status-${normalized}`
    : 'status-processing';
}

function renderOrders(orders, selectedStatus = 'All') {
  const statuses = ['All', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
  const filteredOrders = selectedStatus === 'All'
    ? orders
    : orders.filter((order) => String(order.status).toLowerCase() === selectedStatus.toLowerCase());
  const noOrdersMarkup = orders.length
    ? `<div class="orders-filter-empty"><p>No ${escapeHtml(selectedStatus.toLowerCase())} orders yet.</p></div>`
    : `<section class="orders-empty">
        <div class="orders-empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18l-2 13H5L3 7Z"/><path d="M8 7a4 4 0 0 1 8 0M9 12v4m6-4v4"/></svg>
        </div>
        <h2>You have no orders yet</h2>
        <p>Your furniture finds will appear here after you place an order.</p>
        <a class="button button-primary" href="/products.html">Explore the Collection</a>
      </section>`;
  appRoot.innerHTML = `
    <div class="container page-content">
      <header class="orders-page-heading">
        <div><p class="eyebrow">YOUR FURNITUREHUB ACCOUNT</p><h1>My Orders</h1><p>Keep track of your furniture and delivery updates.</p></div>
        <span class="orders-count" aria-live="polite">Showing ${filteredOrders.length} order${filteredOrders.length === 1 ? '' : 's'}</span>
      </header>
      ${orders.length ? `
        <nav class="orders-filter-chips" aria-label="Filter orders by status">
          ${statuses.map((status) => `<button class="status-chip${status === selectedStatus ? ' is-active' : ''}" type="button" data-order-status="${status}" aria-pressed="${status === selectedStatus}">${status}</button>`).join('')}
        </nav>
        ${filteredOrders.length ? `<div class="orders-list">${filteredOrders.map((order) => {
          const items = Array.isArray(order.items) ? order.items : [];
          const itemCount = Number.isFinite(Number(order.itemCount))
            ? Number(order.itemCount)
            : items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
          const thumbnails = items.slice(0, 3).map((item) => imageMarkup(item.imageUrl, item.name, 'order-thumbnail')).join('');
          return `
            <article class="order-card">
              <div class="orders-card-header">
                <div class="orders-order-meta">
                  <div><span>Order Number</span><strong>${escapeHtml(order.orderNumber)}</strong></div>
                  <div><span>Date Placed</span><strong>${formatDate(order.createdAt)}</strong></div>
                  <div><span>Order Total</span><strong class="orders-total">${money(order.total)}</strong></div>
                </div>
                <span class="orders-status-badge ${orderStatusClass(order.status)}">${escapeHtml(order.status)}</span>
              </div>
              <div class="orders-card-footer">
                <div class="orders-preview">
                  <div class="orders-thumbnails">${thumbnails}</div>
                  <span>${itemCount} item${itemCount === 1 ? '' : 's'}</span>
                </div>
                <a class="button button-secondary orders-details-link" href="/order-confirmation.html?order=${encodeURIComponent(order.id)}">View Details</a>
              </div>
            </article>`;
        }).join('')}</div>` : noOrdersMarkup}
      ` : noOrdersMarkup}
    </div>`;
  appRoot.querySelectorAll('[data-order-status]').forEach((button) => {
    button.addEventListener('click', () => renderOrders(orders, button.dataset.orderStatus));
  });
}

function estimatedDeliveryDate(createdAt) {
  const source = String(createdAt || '');
  const date = new Date(source.includes('T') ? source : `${source.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return 'To be confirmed';
  date.setUTCDate(date.getUTCDate() + 6);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function renderConfirmation(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  const address = [order.addressLine1, order.addressLine2, `${order.city}, ${order.state} ${order.postalCode}`].filter(Boolean);
  const upiPaymentPending = order.paymentMethod === 'upi' && order.status === 'Processing';
  appRoot.innerHTML = `
    <div class="container page-content">
      <section class="confirmation-success-card${upiPaymentPending ? ' confirmation-pending-card' : ''}">
        <div class="confirmation-mark" aria-hidden="true">${upiPaymentPending
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>'}</div>
        <p class="eyebrow">${upiPaymentPending ? 'PAYMENT PENDING VERIFICATION' : 'ORDER PLACED'}</p>
        <h1>${upiPaymentPending ? 'Order received; UPI payment is pending verification.' : 'Thank you! Your order is confirmed.'}</h1>
        <p>${upiPaymentPending ? 'Your payment has not been verified. This order remains pending until payment is confirmed.' : 'Your order details and delivery address are below.'}</p>
        <div class="confirmation-meta">
          <div><span>Order Reference</span><strong>${escapeHtml(order.orderNumber || order.reference || '')}</strong></div>
          <div><span>Order Date</span><strong>${formatDate(order.createdAt)}</strong></div>
          <div><span>Estimated Delivery</span><strong>${estimatedDeliveryDate(order.createdAt)}</strong></div>
        </div>
      </section>
      <div class="confirmation-layout">
        <section class="confirmation-items-card">
          <div class="confirmation-section-heading"><div><p class="eyebrow">YOUR PURCHASE</p><h2>Ordered Items</h2></div><span>${items.length} product${items.length === 1 ? '' : 's'}</span></div>
          <div class="confirmation-items-table-wrap">
            <table class="confirmation-items-table">
              <thead><tr><th scope="col">Product</th><th scope="col">Qty</th><th scope="col">Price</th></tr></thead>
              <tbody>${items.map((item) => `<tr>
                <td><div class="confirmation-product">
                  ${imageMarkup(item.imageUrl, item.name, 'confirmation-product-image')}
                  <span>${escapeHtml(item.name)}</span>
                </div></td>
                <td>${Number(item.quantity)}</td>
                <td class="confirmation-line-total">${money(Number(item.price) * Number(item.quantity))}</td>
              </tr>`).join('')}</tbody>
            </table>
          </div>
          <div class="confirmation-total-row"><span>Order Total</span><strong>${money(order.total)}</strong></div>
        </section>
        <aside class="confirmation-address-card">
          <p class="eyebrow">DELIVERY DETAILS</p>
          <h2>Delivery Address</h2>
          <strong>${escapeHtml(order.customerName)}</strong>
          <p>${address.map(escapeHtml).join('<br>')}</p>
          <p>${escapeHtml(order.phone)}</p>
          ${order.email ? `<p>${escapeHtml(order.email)}</p>` : ''}
          <div class="confirmation-delivery-note"><span aria-hidden="true">✓</span> Complimentary white-glove assembly</div>
        </aside>
      </div>
      <div class="confirmation-actions">
        <a class="button button-primary" href="/my-orders.html">View My Orders</a>
        <a class="button button-secondary" href="/products.html">Continue Shopping</a>
      </div>
    </div>`;
}

function adminIcon(name) {
  const paths = {
    sofa: '<path d="M5 12V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5M4 12h16v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4ZM6 18v2m12-2v2"/>',
    dashboard: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="5" rx="1"/><rect x="13" y="10" width="8" height="11" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/>',
    products: '<path d="M4 7h16l-1 13H5L4 7Zm4 0a4 4 0 0 1 8 0M9 12v4m6-4v4"/>',
    categories: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    orders: '<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M8 12h8m-8 4h8"/>',
    logout: '<path d="M10 17l5-5-5-5m5 5H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
    inventory: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    pending: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    edit: '<path d="m4 16.5-.8 4.3 4.3-.8L19.6 7.9a2.1 2.1 0 0 0-3-3L4 16.5Z"/><path d="m14.8 6.7 2.5 2.5"/>',
    delete: '<path d="M4 7h16m-10 4v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    view: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

function showAdminToast(message, type = 'success') {
  const toast = appRoot.querySelector('#admin-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `admin-toast ${type === 'error' ? 'is-error' : 'is-success'}`;
  toast.hidden = false;
  window.clearTimeout(showAdminToast.timer);
  showAdminToast.timer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3600);
}

function renderAdminLogin(message = '') {
  appRoot.innerHTML = `
    <section class="admin-login-page">
      <form class="admin-login-card" id="admin-login-form">
        <a class="admin-login-brand" href="/" aria-label="FurnitureHub home">
          <span>${adminIcon('sofa')}</span>
          <span><strong>FurnitureHub</strong><small>Admin Console</small></span>
        </a>
        <p class="admin-kicker">SECURE STORE ACCESS</p>
        <h1>Administrator Sign In</h1>
        <p class="admin-login-copy">Sign in with the seeded administrator account to manage your store.</p>
        <label class="admin-field" for="admin-email">Email address
          <input id="admin-email" name="email" type="email" autocomplete="username" required value="admin@furniturehub.com">
        </label>
        <label class="admin-field" for="admin-password">Password
          <input id="admin-password" name="password" type="password" autocomplete="current-password" required>
        </label>
        <p class="admin-login-error" role="alert"${message ? '' : ' hidden'}>${escapeHtml(message)}</p>
        <button class="admin-primary-button" type="submit">Sign In</button>
        <a class="admin-back-link" href="/">Back to FurnitureHub</a>
      </form>
    </section>`;
  appRoot.querySelector('#admin-login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget).entries());
    const status = event.currentTarget.querySelector('.admin-login-error');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = '';
    status.hidden = true;
    try {
      const session = await request('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      sessionStorage.setItem(adminTokenKey, session.token);
      sessionStorage.setItem(adminEmailKey, session.email);
      await renderAdmin();
    } catch (error) {
      status.textContent = error.message;
      status.hidden = false;
      button.disabled = false;
    }
  });
}

async function renderAdmin() {
  const token = sessionStorage.getItem(adminTokenKey);
  if (!token) {
    if (isCustomerLoggedIn()) {
      window.location.replace('/');
      return;
    }
    renderAdminLogin();
    return;
  }
  let stats;
  let products;
  let adminCategories;
  let orders;
  try {
    [stats, products, adminCategories, orders] = await Promise.all([
      adminRequest('/api/admin/stats'),
      adminRequest('/api/admin/products'),
      adminRequest('/api/admin/categories'),
      adminRequest('/api/admin/orders'),
    ]);
  } catch (error) {
    if (error.status === 401) {
      sessionStorage.removeItem(adminTokenKey);
      sessionStorage.removeItem(adminEmailKey);
      if (isCustomerLoggedIn()) window.location.replace('/');
      else renderAdminLogin(error.message);
      return;
    }
    throw error;
  }

  const orderStatuses = ['Processing', 'Shipped', 'Delivered', 'Cancelled'];
  const managerEmail = sessionStorage.getItem(adminEmailKey) || 'Store Manager';
  appRoot.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar" aria-label="Admin navigation">
        <a class="admin-brand" href="/" aria-label="FurnitureHub home">
          <span class="admin-brand-mark">${adminIcon('sofa')}</span>
          <span><strong>FurnitureHub</strong><small>Admin Console</small></span>
        </a>
        <nav class="admin-sidebar-nav">
          <a class="is-current" href="#dashboard">${adminIcon('dashboard')}<span>Dashboard</span></a>
          <a href="#manage-products">${adminIcon('products')}<span>Products</span></a>
          <a href="#manage-categories">${adminIcon('categories')}<span>Categories</span></a>
          <a href="#recent-orders">${adminIcon('orders')}<span>Orders</span></a>
        </nav>
        <button class="admin-sidebar-logout" type="button" data-admin-logout>${adminIcon('logout')}<span>Logout</span></button>
      </aside>
      <div class="admin-workspace">
        <header class="admin-topbar">
          <div class="admin-topbar-title"><span>FurnitureHub</span><h1>Dashboard</h1></div>
          <div class="admin-profile"><span class="admin-avatar">${escapeHtml(managerEmail.slice(0, 1).toUpperCase())}</span><span><strong>${escapeHtml(managerEmail)}</strong><small>Store Manager</small></span></div>
        </header>
        <nav class="admin-mobile-nav" aria-label="Admin navigation">
          <a href="#dashboard">Dashboard</a><a href="#manage-products">Products</a><a href="#manage-categories">Categories</a><a href="#recent-orders">Orders</a><button type="button" data-admin-logout>Logout</button>
        </nav>
        <main class="admin-content" id="dashboard">
          <section class="admin-stat-grid" aria-label="Key store metrics">
            <article class="admin-stat-card"><div><span>Total Products</span><strong>${Number(stats.totalProducts)}</strong></div><i>${adminIcon('inventory')}</i></article>
            <article class="admin-stat-card"><div><span>Total Categories</span><strong>${Number(stats.totalCategories)}</strong></div><i>${adminIcon('categories')}</i></article>
            <article class="admin-stat-card"><div><span>Total Orders</span><strong>${Number(stats.totalOrders)}</strong></div><i>${adminIcon('orders')}</i></article>
            <article class="admin-stat-card"><div><span>Pending Orders</span><strong>${Number(stats.pendingOrders)}</strong></div><i>${adminIcon('pending')}</i></article>
          </section>
          <div class="admin-dashboard-grid">
            <section id="recent-orders" class="admin-panel admin-orders-panel" aria-labelledby="admin-orders-heading">
              <div class="admin-panel-heading"><h2 id="admin-orders-heading">Recent Orders</h2><span>${orders.length} latest order${orders.length === 1 ? '' : 's'}</span></div>
              ${orders.length ? `<div class="admin-table-wrap"><table class="admin-table">
                <thead><tr><th>Order ID</th><th>Customer</th><th>Date</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>${orders.map((order) => `<tr>
                  <td class="admin-order-reference">${escapeHtml(order.orderNumber)}</td>
                  <td>${escapeHtml(order.customerName)}</td>
                  <td>${formatDate(order.createdAt)}</td>
                  <td class="admin-order-amount">${money(order.total)}</td>
                  <td><select class="admin-order-status" aria-label="Order ${escapeHtml(order.orderNumber)} status" data-admin-order-status="${Number(order.id)}" data-saved-status="${escapeHtml(order.status)}">
                    ${orderStatuses.map((status) => `<option value="${status}"${status === order.status ? ' selected' : ''}>${status}</option>`).join('')}
                  </select></td>
                  <td class="admin-action-cell"><button type="button" class="admin-icon-button" data-admin-view-order="${Number(order.id)}" aria-label="View order ${escapeHtml(order.orderNumber)}">${adminIcon('view')}</button></td>
                </tr>`).join('')}</tbody>
              </table></div>` : '<p class="admin-empty-note">No orders have been placed yet.</p>'}
            </section>
            <div class="admin-side-panels">
              <section id="manage-products" class="admin-panel" aria-labelledby="admin-products-heading">
                <div class="admin-panel-heading admin-products-heading">
                  <h2 id="admin-products-heading">Manage Products</h2>
                  <button class="admin-primary-button admin-add-button" type="button" data-admin-add-product>+ Add Product</button>
                </div>
                ${products.length ? `<div class="admin-table-wrap"><table class="admin-table admin-products-table">
                  <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead>
                  <tbody>${products.map((product) => `<tr>
                    <td><div class="admin-product-cell">${imageMarkup(product.imageUrl, product.name, 'admin-product-image')}<span>${escapeHtml(product.name)}</span></div></td>
                    <td>${escapeHtml(product.category)}</td><td>${money(product.price)}</td><td>${Number(product.stock)}</td>
                    <td class="admin-action-cell">
                      <button type="button" class="admin-icon-button" data-admin-edit-product="${Number(product.id)}" aria-label="Edit ${escapeHtml(product.name)}">${adminIcon('edit')}</button>
                      <button type="button" class="admin-icon-button is-danger" data-admin-delete-product="${Number(product.id)}" aria-label="Delete ${escapeHtml(product.name)}">${adminIcon('delete')}</button>
                    </td>
                  </tr>`).join('')}</tbody>
                </table></div>` : '<p class="admin-empty-note">No products yet. Add your first product.</p>'}
              </section>
              <section id="manage-categories" class="admin-panel admin-category-panel" aria-labelledby="admin-categories-heading">
                <div class="admin-panel-heading"><h2 id="admin-categories-heading">Add / Edit Category</h2><span>${adminCategories.length} total</span></div>
                <div class="admin-category-list">${adminCategories.map((category) => `<div class="admin-category-row">
                  <span><strong>${escapeHtml(category.name)}</strong><small>${Number(category.productCount)} product${Number(category.productCount) === 1 ? '' : 's'}</small></span>
                  <span class="admin-category-actions">
                    <button type="button" class="admin-icon-button" data-admin-edit-category="${Number(category.id)}" aria-label="Edit ${escapeHtml(category.name)}">${adminIcon('edit')}</button>
                    <button type="button" class="admin-icon-button is-danger" data-admin-delete-category="${Number(category.id)}" aria-label="Delete ${escapeHtml(category.name)}">${adminIcon('delete')}</button>
                  </span>
                </div>`).join('')}</div>
                <form id="admin-category-form" class="admin-category-form">
                  <input type="hidden" name="id">
                  <label class="admin-field" for="admin-category-name">Category Name
                    <span class="admin-category-input-row"><input id="admin-category-name" name="name" type="text" maxlength="60" placeholder="e.g., Accent Lighting" required><button class="admin-primary-button" type="submit">Save</button></span>
                  </label>
                  <button class="admin-cancel-link" type="button" data-admin-cancel-category hidden>Cancel editing</button>
                </form>
              </section>
            </div>
          </div>
        </main>
      </div>
      <dialog class="admin-product-dialog admin-order-dialog" id="admin-order-dialog" aria-labelledby="admin-order-dialog-title">
        <div class="admin-dialog-heading"><div><p class="admin-kicker">ORDER DETAILS</p><h2 id="admin-order-dialog-title"></h2></div><button type="button" class="admin-icon-button" data-admin-close-order aria-label="Close dialog">${adminIcon('close')}</button></div>
        <dl class="admin-order-detail-list" id="admin-order-detail-list"></dl>
      </dialog>
      <dialog class="admin-product-dialog" id="admin-product-dialog" aria-labelledby="admin-product-dialog-title">
        <div class="admin-dialog-heading"><div><p class="admin-kicker">CATALOGUE</p><h2 id="admin-product-dialog-title">Add Product</h2></div><button type="button" class="admin-icon-button" data-admin-close-product aria-label="Close dialog">${adminIcon('close')}</button></div>
        <form id="admin-product-form">
          <input type="hidden" name="id">
          <label class="admin-field" for="admin-product-name">Product name<input id="admin-product-name" name="name" type="text" maxlength="120" required></label>
          <div class="admin-form-row">
            <label class="admin-field" for="admin-product-category">Category<select id="admin-product-category" name="categoryId" required>${adminCategories.map((category) => `<option value="${Number(category.id)}">${escapeHtml(category.name)}</option>`).join('')}</select></label>
            <label class="admin-field" for="admin-product-price">Price (₹)<input id="admin-product-price" name="price" type="number" min="1" max="1000000000" step="1" required></label>
          </div>
          <div class="admin-form-row">
            <label class="admin-field" for="admin-product-stock">Stock<input id="admin-product-stock" name="stock" type="number" min="0" max="1000000" step="1" required></label>
            <label class="admin-field" for="admin-product-image">Product image<input id="admin-product-image" name="image" type="file" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG or WebP; up to 5 MB</small></label>
          </div>
          <label class="admin-field" for="admin-product-description">Description<textarea id="admin-product-description" name="description" rows="4" maxlength="2000" required></textarea></label>
          <div class="admin-image-preview-wrap"><img id="admin-product-preview" src="/images/product-placeholder.svg" alt="Product image preview"></div>
          <div class="admin-dialog-actions"><button type="button" class="admin-secondary-button" data-admin-close-product>Cancel</button><button type="submit" class="admin-primary-button">Save Product</button></div>
        </form>
      </dialog>
      <div id="admin-toast" class="admin-toast" role="status" aria-live="polite" hidden></div>
    </div>`;

  const productDialog = appRoot.querySelector('#admin-product-dialog');
  const productForm = appRoot.querySelector('#admin-product-form');
  const productPreview = appRoot.querySelector('#admin-product-preview');
  const orderDialog = appRoot.querySelector('#admin-order-dialog');
  appRoot.querySelectorAll('[data-admin-view-order]').forEach((button) => {
    button.addEventListener('click', () => {
      const order = orders.find((entry) => entry.id === Number(button.dataset.adminViewOrder));
      if (!order) return;
      appRoot.querySelector('#admin-order-dialog-title').textContent = order.orderNumber;
      appRoot.querySelector('#admin-order-detail-list').innerHTML = `
        <div><dt>Customer</dt><dd>${escapeHtml(order.customerName)}</dd></div>
        <div><dt>Date placed</dt><dd>${formatDate(order.createdAt)}</dd></div>
        <div><dt>Order total</dt><dd>${money(order.total)}</dd></div>
        <div><dt>Status</dt><dd>${escapeHtml(order.status)}</dd></div>`;
      orderDialog.showModal();
    });
  });
  appRoot.querySelectorAll('[data-admin-close-order]').forEach((button) => {
    button.addEventListener('click', () => orderDialog.close());
  });
  appRoot.querySelector('[data-admin-add-product]').addEventListener('click', () => {
    productForm.reset();
    productForm.querySelector('[name="id"]').value = '';
    productPreview.src = '/images/product-placeholder.svg';
    appRoot.querySelector('#admin-product-dialog-title').textContent = 'Add Product';
    productDialog.showModal();
  });
  appRoot.querySelectorAll('[data-admin-close-product]').forEach((button) => {
    button.addEventListener('click', () => productDialog.close());
  });
  appRoot.querySelectorAll('[data-admin-edit-product]').forEach((button) => {
    button.addEventListener('click', () => {
      const product = products.find((entry) => entry.id === Number(button.dataset.adminEditProduct));
      if (!product) return;
      productForm.reset();
      productForm.querySelector('[name="id"]').value = product.id;
      productForm.querySelector('[name="name"]').value = product.name;
      productForm.querySelector('[name="categoryId"]').value = product.categoryId;
      productForm.querySelector('[name="price"]').value = product.price;
      productForm.querySelector('[name="stock"]').value = product.stock;
      productForm.querySelector('[name="description"]').value = product.description;
      productPreview.src = product.imageUrl;
      appRoot.querySelector('#admin-product-dialog-title').textContent = 'Edit Product';
      productDialog.showModal();
    });
  });
  productForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!productForm.reportValidity()) return;
    const button = productForm.querySelector('button[type="submit"]');
    const formData = new FormData(productForm);
    const id = formData.get('id');
    button.disabled = true;
    try {
      await adminRequest(id ? `/api/admin/products/${encodeURIComponent(id)}` : '/api/admin/products', {
        method: id ? 'PUT' : 'POST',
        body: formData,
      });
      productDialog.close();
      await renderAdmin();
      showAdminToast(id ? 'Product updated.' : 'Product added.');
    } catch (error) {
      showAdminToast(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });
  appRoot.querySelector('#admin-product-image').addEventListener('change', (event) => {
    const [file] = event.currentTarget.files;
    if (file) productPreview.src = URL.createObjectURL(file);
  });

  appRoot.querySelectorAll('[data-admin-delete-product]').forEach((button) => {
    button.addEventListener('click', async () => {
      const product = products.find((entry) => entry.id === Number(button.dataset.adminDeleteProduct));
      if (!product || !window.confirm(`Delete "${product.name}"? This also removes it from customers' carts.`)) return;
      button.disabled = true;
      try {
        await adminRequest(`/api/admin/products/${product.id}`, { method: 'DELETE' });
        await renderAdmin();
        showAdminToast('Product deleted.');
      } catch (error) {
        button.disabled = false;
        showAdminToast(error.message, 'error');
      }
    });
  });

  const categoryForm = appRoot.querySelector('#admin-category-form');
  const categoryCancel = appRoot.querySelector('[data-admin-cancel-category]');
  function resetCategoryForm() {
    categoryForm.reset();
    categoryForm.querySelector('[name="id"]').value = '';
    categoryCancel.hidden = true;
    categoryForm.querySelector('button[type="submit"]').textContent = 'Save';
  }
  categoryCancel.addEventListener('click', resetCategoryForm);
  appRoot.querySelectorAll('[data-admin-edit-category]').forEach((button) => {
    button.addEventListener('click', () => {
      const category = adminCategories.find((entry) => entry.id === Number(button.dataset.adminEditCategory));
      if (!category) return;
      categoryForm.querySelector('[name="id"]').value = category.id;
      categoryForm.querySelector('[name="name"]').value = category.name;
      categoryCancel.hidden = false;
      categoryForm.querySelector('button[type="submit"]').textContent = 'Save changes';
      appRoot.querySelector('#admin-category-name').focus();
    });
  });
  categoryForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!categoryForm.reportValidity()) return;
    const id = categoryForm.querySelector('[name="id"]').value;
    const name = categoryForm.querySelector('[name="name"]').value.trim();
    const button = categoryForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await adminRequest(id ? `/api/admin/categories/${encodeURIComponent(id)}` : '/api/admin/categories', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({ name }),
      });
      await renderAdmin();
      showAdminToast(id ? 'Category updated.' : 'Category added.');
    } catch (error) {
      button.disabled = false;
      showAdminToast(error.message, 'error');
    }
  });
  appRoot.querySelectorAll('[data-admin-delete-category]').forEach((button) => {
    button.addEventListener('click', async () => {
      const category = adminCategories.find((entry) => entry.id === Number(button.dataset.adminDeleteCategory));
      if (!category || !window.confirm(`Delete the "${category.name}" category?`)) return;
      button.disabled = true;
      try {
        await adminRequest(`/api/admin/categories/${category.id}`, { method: 'DELETE' });
        await renderAdmin();
        showAdminToast('Category deleted.');
      } catch (error) {
        button.disabled = false;
        showAdminToast(error.message, 'error');
      }
    });
  });

  appRoot.querySelectorAll('[data-admin-order-status]').forEach((select) => {
    select.addEventListener('change', async () => {
      const previousStatus = select.dataset.savedStatus;
      const nextStatus = select.value;
      select.disabled = true;
      try {
        await adminRequest(`/api/admin/orders/${select.dataset.adminOrderStatus}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status: nextStatus }),
        });
        select.dataset.savedStatus = nextStatus;
        const pendingCount = appRoot.querySelector('.admin-stat-card:nth-child(4) strong');
        if (pendingCount) {
          const change = (previousStatus === 'Processing' ? -1 : 0) + (nextStatus === 'Processing' ? 1 : 0);
          pendingCount.textContent = String(Math.max(0, Number(pendingCount.textContent) + change));
        }
        showAdminToast(`Order status updated to ${nextStatus}.`);
      } catch (error) {
        select.value = previousStatus;
        showAdminToast(error.message, 'error');
      } finally {
        select.disabled = false;
      }
    });
  });

  appRoot.querySelectorAll('[data-admin-logout]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await adminRequest('/api/admin/logout', { method: 'POST' });
        sessionStorage.removeItem(adminTokenKey);
        sessionStorage.removeItem(adminEmailKey);
        renderAdminLogin();
      } catch (error) {
        button.disabled = false;
        showAdminToast(error.message, 'error');
      }
    });
  });
}

async function renderPage() {
  if (pageName === 'admin' && !sessionStorage.getItem(adminTokenKey) && isCustomerLoggedIn()) {
    window.location.replace('/');
    return;
  }
  if (pageName === 'login' || pageName === 'register') {
    if (isCustomerLoggedIn()) window.location.replace(getCheckoutReturnPath());
    else renderCustomerAuth(pageName);
    return;
  }
  if (['checkout', 'orders', 'confirmation'].includes(pageName) && !isCustomerLoggedIn()) {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    window.location.replace(`/login.html?returnTo=${encodeURIComponent(returnTo)}`);
    return;
  }
  if (pageName === 'checkout') {
    if (cartState.items.length === 0) {
      window.location.replace('/cart.html');
      return;
    }
    renderCheckout(cartState, await request('/api/customer/address'));
    return;
  }
  if (pageName === 'orders') {
    renderOrders(await request('/api/orders'));
    return;
  }
  if (pageName === 'confirmation') {
    const orderId = new URLSearchParams(window.location.search).get('order')
      || localStorage.getItem('furniturehub.lastOrderId');
    if (!orderId) throw new Error('No order was selected. Your placed orders are available from My Orders.');
    renderConfirmation(await request(`/api/orders/${encodeURIComponent(orderId)}`));
    return;
  }
  if (pageName === 'admin') {
    await renderAdmin();
    return;
  }
  categories = await request('/api/categories');
  if (pageName === 'products') {
    await renderProductsPage();
    return;
  }
  const productData = await request('/api/products');
  catalogueProducts = productData;
  if (pageName === 'home') {
    renderHome(productData.filter((product) => product.isFeatured));
  } else if (pageName === 'catalogue') {
    const params = new URLSearchParams(window.location.search);
    renderCatalogue(productData, params.get('category') || '', params.get('search') || '');
  } else if (pageName === 'cart') {
    const cart = await loadCart();
    renderCart(isCustomerLoggedIn() ? cart : hydrateGuestCart(cart, productData));
  }
}

appRoot.addEventListener('click', async (event) => {
  const catalogueQuantityButton = event.target.closest('[data-catalog-quantity-step]');
  if (catalogueQuantityButton) {
    const controls = catalogueQuantityButton.parentElement;
    const quantity = controls.querySelector('[data-quantity-value]');
    const addButton = catalogueQuantityButton.closest('.stitch-product-card').querySelector('[data-add-product]');
    const stock = Number(addButton.dataset.productStock);
    const maxQuantity = Number.isSafeInteger(stock) ? Math.min(stock, 10) : 10;
    if (maxQuantity < 1) return;
    const updatedQuantity = Math.min(maxQuantity, Math.max(0, Number(quantity.textContent) + Number(catalogueQuantityButton.dataset.catalogQuantityStep)));
    quantity.textContent = String(updatedQuantity);
    controls.querySelector('[data-catalog-quantity-step="-1"]').disabled = updatedQuantity <= 0;
    controls.querySelector('[data-catalog-quantity-step="1"]').disabled = updatedQuantity >= maxQuantity;
    const inCart = cartState.items.some((item) => item.productId === Number(addButton.dataset.addProduct));
    addButton.disabled = maxQuantity < 1 || (updatedQuantity === 0 && !inCart);
    return;
  }
  const addButton = event.target.closest('[data-add-product]');
  if (addButton) {
    const quantity = Number(addButton.closest('.stitch-product-card')?.querySelector('[data-quantity-value]')?.textContent || 1);
    if (addButton.classList.contains('stitch-add-to-cart')) {
      await updateProductCart(productFromButton(addButton), quantity, addButton);
    } else {
      await addToCart(productFromButton(addButton), quantity, addButton);
    }
    return;
  }
  const removeButton = event.target.closest('[data-remove-item]');
  if (removeButton) {
    removeButton.disabled = true;
    try {
      if (isCustomerLoggedIn()) {
        cartState = await request(`/api/cart/${removeButton.dataset.removeItem}`, { method: 'DELETE' });
        updateCartBadge(cartState.count);
      } else {
        saveGuestCart(readGuestCart().items.filter((item) => item.productId !== Number(removeButton.dataset.productId)));
      }
      renderCart(cartState);
    } catch (error) {
      window.alert(error.message);
      removeButton.disabled = false;
    }
    return;
  }
  const quantityButton = event.target.closest('[data-quantity-step]');
  if (quantityButton) {
    const line = cartState.items.find((item) => (item.itemId || item.productId) === Number(quantityButton.dataset.itemId));
    if (!line) return;
    const stock = Number.isSafeInteger(line.stock) ? line.stock : 10;
    const stockLimit = Math.min(stock, 10);
    if (stockLimit < 1) return;
    const quantity = Math.min(stockLimit, Math.max(1, line.quantity + Number(quantityButton.dataset.quantityStep)));
    if (quantity === line.quantity) return;
    quantityButton.disabled = true;
    try {
      if (isCustomerLoggedIn()) {
        cartState = await request(`/api/cart/${line.itemId}`, {
          method: 'PUT',
          body: JSON.stringify({ quantity }),
        });
        updateCartBadge(cartState.count);
      } else {
        const items = readGuestCart().items;
        const guestItem = items.find((item) => item.productId === line.productId);
        if (!guestItem) throw new Error('That item is no longer in your saved cart.');
        guestItem.quantity = quantity;
        saveGuestCart(items);
      }
      renderCart(cartState);
    } catch (error) {
      window.alert(error.message);
      quantityButton.disabled = false;
    }
  }
});

async function initialize() {
  try {
    if (!(await loadSharedComponents())) return;
    await renderPage();
  } catch (error) {
    showError(error);
  }
}

initialize();