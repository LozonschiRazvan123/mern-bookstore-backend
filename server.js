const express = require('express');
const cors = require('cors');
const fs = require('fs');
const stripe = require('stripe')("sk_test_51SNyVMRoOowPPWE8j6PI3vLuDPH2HOrQ4hmtjv7IC9R8Jw4uK9FGpAB4ZL1NzmXHadbVHWPL6Fb5TsvcAbzNNDcs00nIfHjrG7");

const app = express();
const PORT = 3000;

app.use(cors({
  origin: '*',
  credentials: true
}));
app.use(express.json());

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const PRODUCTS_FILE = path.join(__dirname, 'data', 'books.json');

const CART_FILE = path.join(__dirname, 'data', 'cart.json');

const USERS_FILE = path.join(__dirname, 'data', 'users.json');

/**
 * @returns {Object} 
 */
const readUsers = () => {
  try {
    const data = fs.readFileSync(USERS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Eroare la citirea utilizatorilor:', error);
    return { users: [] };
  }
};

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'Token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret', (err, user) => {
    if (err) {
      return res.status(403).json({ success: false, message: 'Token invalid' });
    }
    req.user = user;
    next();
  });
};

const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }
  next();
};

/**
 * @returns {Object}
 */
const readCart = () => {
  try {
    const data = fs.readFileSync(CART_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    return {
      items: [],
      total: 0,
      totalItems: 0,
      lastUpdated: new Date().toISOString()
    };
  }
};

/**
 * @param {Object} cart
 */
const saveCart = (cart) => {
  try {
    cart.lastUpdated = new Date().toISOString();
    fs.writeFileSync(CART_FILE, JSON.stringify(cart, null, 2));
  } catch (error) {
    console.error('Eroare la salvarea coșului:', error);
    throw error;
  }
};

const readProducts = () => {
  try {
    const data = fs.readFileSync(PRODUCTS_FILE, 'utf8');
    const parsedData = JSON.parse(data);
    if (Array.isArray(parsedData)) {
    return parsedData;
}
return parsedData.products || [];

  } catch (error) {
    console.error('Eroare la citirea produselor:', error);
    return [];
  }
};


app.get('/api/cart', (req, res) => {
  try {
    const cart = readCart();
    res.json({
      success: true,
      cart: cart
    });
  } catch (error) {
    console.error('Eroare server la obținerea coșului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la obținerea coșului'
    });
  }
});

app.post('/api/create-checkout-session', async (req, res) => {
  try {
    const { amount, cartItems } = req.body;

    console.log('creează sesiune checkout pentru suma de:', amount);

    if (!amount || amount < 1) {
      return res.status(400).json({
        success: false,
        error: 'Suma invalida'
      });
    }

    const lineItems = cartItems.map(item => ({
      price_data: {
        currency: 'ron',
        product_data: {
          name: item.title,
          description: `de ${item.author}`,
          images: [item.imageUrl],
        },
        unit_amount: Math.round(item.price * 100), // RON → bani
      },
      quantity: item.quantity,
    }));

    // 3) transportul — DOAR dacă există produse
    if (cartItems.length > 0) {
      lineItems.push({
        price_data: {
          currency: 'ron',
          product_data: { name: 'Transport', description: 'Cost livrare' },
          unit_amount: 1999,
        },
        quantity: 1,
      });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: lineItems,
      mode: 'payment',
      success_url: `${req.headers.origin}/payment-success?session_id={CHECKOUT_SESSION_ID}&clear_cart=true`,
      cancel_url: `${req.headers.origin}/`,
      metadata: {
        order_type: 'book_store'
      },
    });

    console.log('Sesiune checkout creata:', session.id);

    res.json({
      success: true,
      sessionId: session.id,
      sessionUrl: session.url
    });

  } catch (error) {
    console.error('Eroare Stripe:', error);
    res.status(500).json({
      success: false,
      error: 'Eroare la crearea sesiunii de plată'
    });
  }
});

app.get('/api/check-payment-status/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    res.json({
      success: true,
      paymentStatus: session.payment_status,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Eroare verificare plată' });
  }
});


app.post('/api/clear-cart', async (req, res) => {
  try {
    const cart = await readCart();

    cart.items = [];
    cart.total = 0;
    cart.totalItems = 0;

    saveCart(cart);

    res.json({
      success: true,
      message: 'Coș golit cu succes'
    });

  } catch (error) {
    console.error('Eroare la golirea coșului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la golirea coșului'
    });
  }
});

app.get('/', (req, res) => {
  res.json({
    message: 'MERN BookStore API v1',
    description: 'API simplu pentru catalogul de cărți',
    version: '1.0.0',
    endpoints: {
      'GET /api/products': 'Obține toate produsele active',
      'GET /api/products?category=React': 'Filtrare după categorie'
    },
    author: 'SDBIS'
  });
});


if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log('\n MERN BookStore API v1');
    console.log(`Serverul ruleaza pe: http://localhost:${PORT}`);
    console.log(`Produse: http://localhost:${PORT}/api/products`);
    console.log('\n Server pregatit pentru utilizare!\n');
  });
}

app.delete('/api/cart/:productId', (req, res) => {
  try {
    const { productId } = req.params;
    const cart = readCart();

    const productIdNum = Number(productId);

    cart.items = cart.items.filter(item => item.productId !== productIdNum);

    cart.total = cart.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    cart.totalItems = cart.items.reduce((sum, item) => sum + item.quantity, 0);

    saveCart(cart);

    res.json({
      success: true,
      message: 'Produs șters din coș',
      cart: cart
    });
  } catch (error) {
    console.error('Eroare la ștergerea din coș:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la ștergerea din coș'
    });
  }
});


app.post('/api/cart', (req, res) => {
  try {
    const { productId, quantity = 1 } = req.body;

    if (!productId) {
      return res.status(400).json({
        success: false,
        message: 'ID produs este obligatoriu'
      });
    }

    // Citește produsele pentru a verifica existența
    const products = readProducts();
    const product = products.find(p => p.id === productId && p.isActive === true);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Produsul nu a fost găsit'
      });
    }

    if (product.stock < quantity) {
      return res.status(400).json({
        success: false,
        message: 'Stoc insuficient'
      });
    }

    const cart = readCart();

    const existingItemIndex = cart.items.findIndex(item => item.productId === productId);

    if (existingItemIndex > -1) {
      cart.items[existingItemIndex].quantity += quantity;
    } else {
      cart.items.push({
        productId,
        quantity,
        title: product.title,
        author: product.author,
        price: product.discountPrice || product.price,
        imageUrl: product.imageUrl,
        addedAt: new Date().toISOString()
      });
    }

    cart.total = cart.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    cart.totalItems = cart.items.reduce((sum, item) => sum + item.quantity, 0);

    saveCart(cart);

    res.json({
      success: true,
      message: 'Produs adăugat în coș',
      cart: cart
    });
  } catch (error) {
    console.error('Eroare la adăugarea în coș:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la adăugarea în coș'
    });
  }
});

app.get('/api/products', (req, res) => {
  try {
    let products = readProducts();

    products = products.filter(p => p.isActive === true);

    if (req.query.category) {
      products = products.filter(
        p => (p.category || '').toLowerCase() === req.query.category.toLowerCase()
      ); 
    }

    if (req.query.search) {
      const keyword = req.query.search.toLowerCase();
      products = products.filter(p =>
        (p.title || '').toLowerCase().includes(keyword) ||
        (p.author || '').toLowerCase().includes(keyword)
      ); 
    }

    if (req.query.sort) {
      switch (req.query.sort) {
        case 'price_asc':
          products.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
          break;
        case 'price_desc':
          products.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
          break;
        case 'title_asc':
          products.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
          break;
        case 'title_desc':
          products.sort((a, b) => (b.title || '').localeCompare(a.title || ''));
          break;
        default:
          break;
      }
    }

    res.json({
      success: true,
      products,
      total: products.length,
      filters: {
        category: req.query.category || null,
        search: req.query.search || null,
        sort: req.query.sort || null
      }
    }); 
  } catch (error) {
    console.error('Eroare la obținerea produselor:', error);
    res.status(500).json({ success: false, message: 'Eroare server' });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    console.log('Încercare login admin:', email);

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email și parolă sunt obligatorii'
      });
    }

    const usersData = readUsers();
    const user = usersData.users.find(
      u => u.email === email && u.role === 'admin'
    );

    if (!user) {
      console.log('Utilizator admin negăsit:', email);
      return res.status(401).json({
        success: false,
        message: 'Acces restricționat – doar administratori'
      });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      console.log('Parolă incorectă pentru:', email);
      return res.status(401).json({
        success: false,
        message: 'Parolă incorectă'
      });
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name
      },
      process.env.JWT_SECRET || 'fallback_secret',
      { expiresIn: '8h' }
    );

    console.log('Login admin reușit:', email);

    res.json({
      success: true,
      message: 'Autentificare admin reușită',
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });

  } catch (error) {
    console.error('Eroare la login admin:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la autentificare'
    });
  }
});

app.post('/api/admin/products', authenticateToken, requireAdmin, (req, res) => {
  try {
    const {
      title,
      author,
      price,
      description,
      imageUrl,
      category,
      stock,
      discountPrice,
      isbn,
      publisher,
      pages,
      year,
      rating,
      reviewCount,
      tags,
      featured
    } = req.body;

    console.log('Date primite pentru produs nou:', req.body);

    const requiredFields = ['title', 'author', 'price', 'stock'];
    const missingFields = requiredFields.filter(field => !req.body[field]);

    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Câmpuri obligatorii lipsă: ${missingFields.join(', ')}`,
        missingFields
      });
    }

    if (price < 0) {
      return res.status(400).json({
        success: false,
        message: 'Prețul nu poate fi negativ'
      });
    }

    if (stock < 0) {
      return res.status(400).json({
        success: false,
        message: 'Stocul nu poate fi negativ'
      });
    }

    if (discountPrice && discountPrice > price) {
      return res.status(400).json({
        success: false,
        message: 'Prețul redus nu poate fi mai mare decât prețul original'
      });
    }

    const products = readProducts();

    const lastProduct = products[products.length - 1];
    const newId = lastProduct ? lastProduct.id + 1 : 1;

    const newProduct = {
      id: newId,
      title: title.trim(),
      author: author.trim(),
      isbn: isbn?.trim() || '',
      category: category?.trim() || 'General',
      price: parseFloat(price),
      discountPrice: discountPrice ? parseFloat(discountPrice) : null,
      description: description?.trim() || '',
      imageUrl: imageUrl?.trim() || '/images/default-book.jpg',
      stock: parseInt(stock),
      isActive: true,
      featured: featured || false,
      rating: rating ? parseFloat(rating) : null,
      reviewCount: reviewCount ? parseInt(reviewCount) : 0,
      tags: tags || [],
      specifications: {
        pages: pages?.toString() || '',
        language: 'Romanian',
        publisher: publisher?.trim() || '',
        year: year?.toString() || '',
        format: 'Paperback'
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: req.user.id
    };

    products.push(newProduct);

    const productsData = { products };
    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(productsData, null, 2));

    console.log('Produs adăugat cu succes:', newProduct.id);

    res.status(201).json({
      success: true,
      message: 'Produs adăugat cu succes',
      product: newProduct
    });

  } catch (error) {
    console.error('Eroare la adăugarea produsului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la adăugarea produsului',
      error: error.message
    });
  }
});

app.get('/api/admin/products', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { search, status = 'all', sortBy = 'createdAt' } = req.query;

    let products = readProducts();

    if (status === 'active') {
      products = products.filter(p => p.isActive);
    } else if (status === 'inactive') {
      products = products.filter(p => !p.isActive);
    }

    if (search) {
      const searchTerm = search.toLowerCase();
      products = products.filter(p =>
        p.title.toLowerCase().includes(searchTerm) ||
        p.author.toLowerCase().includes(searchTerm)
      );
    }

    if (sortBy === 'title') {
      products.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'price') {
      products.sort((a, b) => a.price - b.price);
    } else {
      products.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    res.json({
      success: true,
      products: products,
      statistics: {
        total: products.length,
        active: products.filter(p => p.isActive).length,
        outOfStock: products.filter(p => p.stock === 0).length
      }
    });

  } catch (error) {
    console.error('Eroare la obținerea produselor admin:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la obținerea produselor'
    });
  }
});


app.delete('/api/admin/products/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const productId = parseInt(req.params.id);
    const { permanent = false } = req.query;

    let products = readProducts();

    console.log('READ FILE PATH:', PRODUCTS_FILE);
    console.log('PRODUCT IDS:', products.map(p => p.id));
    
    const productIndex = products.findIndex(p => p.id === productId);

    if (productIndex === -1) {
      return res.status(404).json({
        success: false,
        message: 'Produsul nu a fost găsit'
      });
    }

    let message;

    if (permanent) {
      products.splice(productIndex, 1);
      message = 'Produs șters definitiv';
    } else {
      products[productIndex].isActive = false;
      products[productIndex].updatedAt = new Date().toISOString();
      message = 'Produs dezactivat cu succes';
    }

    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));

    res.json({
      success: true,
      message,
    });

  } catch (error) {
    console.error('Eroare la ștergerea produsului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la ștergerea produsului'
    });
  }
});


app.put('/api/admin/products/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const productId = parseInt(req.params.id);
    const updates = req.body;

    let products = readProducts();
    const productIndex = products.findIndex(p => p.id === productId);

    if (productIndex === -1) {
      return res.status(404).json({
        success: false,
        message: 'Produsul nu a fost găsit'
      });
    }

    products[productIndex] = {
      ...products[productIndex],
      ...updates,
      updatedAt: new Date().toISOString()
    };

    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));

    res.json({
      success: true,
      message: 'Produs actualizat cu succes',
      product: products[productIndex]
    });

  } catch (error) {
    console.error('Eroare la actualizarea produsului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la actualizarea produsului'
    });
  }
});



app.get('/api/admin/products/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const productId = parseInt(req.params.id);
    const products = readProducts();
    const product = products.find(p => p.id === productId);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Produsul nu a fost găsit'
      });
    }

    res.json({
      success: true,
      product
    });

  } catch (error) {
    console.error('Eroare la obținerea produsului:', error);
    res.status(500).json({
      success: false,
      message: 'Eroare server la obținerea produsului'
    });
  }
});

app.listen(PORT, () => {
  console.log(`API pornit pe http://localhost:${PORT}`);
});





module.exports = app;
