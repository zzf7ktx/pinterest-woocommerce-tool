const { fetchStoreCatalog } = require('./wooService');
const { listBoards, createBoard, createPin } = require('./pinterestService');
const { truncateText } = require('./text');

function addJobLog(db, storeId, level, message, meta = null) {
  db.prepare(
    `INSERT INTO job_logs (store_id, level, message, meta) VALUES (?, ?, ?, ?)`
  ).run(storeId, level, message, meta ? JSON.stringify(meta) : null);
}

function getStoreWithAccount(db, storeId) {
  return db
    .prepare(
      `
      SELECT
        s.*,
        a.display_name AS pinterest_display_name,
        a.access_token AS pinterest_access_token
      FROM stores s
      JOIN pinterest_accounts a ON a.id = s.pinterest_account_id
      WHERE s.id = ?
      `
    )
    .get(storeId);
}

async function syncStoreCatalog(db, storeId) {
  const store = getStoreWithAccount(db, storeId);
  if (!store) {
    throw new Error('Store not found');
  }

  const catalog = await fetchStoreCatalog(store);

  const upsertCategory = db.prepare(
    `
    INSERT INTO categories (store_id, woo_category_id, name, slug)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(store_id, woo_category_id) DO UPDATE SET
      name = excluded.name,
      slug = excluded.slug
    `
  );

  const upsertProduct = db.prepare(
    `
    INSERT INTO products (store_id, woo_product_id, name, description, permalink, image_url, category_name, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(store_id, woo_product_id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      permalink = excluded.permalink,
      image_url = excluded.image_url,
      category_name = excluded.category_name,
      updated_at = CURRENT_TIMESTAMP
    `
  );

  const apply = db.transaction(() => {
    for (const category of catalog.categories) {
      upsertCategory.run(storeId, category.wooCategoryId, category.name, category.slug || null);
    }

    for (const product of catalog.products) {
      upsertProduct.run(
        storeId,
        product.wooProductId,
        product.name,
        product.description,
        product.permalink,
        product.imageUrl,
        product.categoryName
      );
    }
  });

  apply();
  addJobLog(db, storeId, 'info', 'Synced products and categories', {
    categories: catalog.categories.length,
    products: catalog.products.length,
  });

  return {
    categories: catalog.categories.length,
    products: catalog.products.length,
  };
}

function getStoreCategoryNames(db, storeId) {
  const fromCategories = db
    .prepare(`SELECT DISTINCT name FROM categories WHERE store_id = ?`)
    .all(storeId)
    .map((row) => row.name);

  if (fromCategories.length > 0) {
    return fromCategories;
  }

  return db
    .prepare(
      `SELECT DISTINCT category_name AS name FROM products WHERE store_id = ? AND category_name IS NOT NULL AND category_name != ''`
    )
    .all(storeId)
    .map((row) => row.name);
}

async function ensureBoardForCategory(db, store, categoryName) {
  const existing = db
    .prepare(`SELECT * FROM boards WHERE store_id = ? AND category_name = ?`)
    .get(store.id, categoryName);

  if (existing) {
    return existing;
  }

  const remoteBoards = await listBoards(store.pinterest_access_token);
  const remoteBoardMap = new Map(remoteBoards.map((board) => [board.name.toLowerCase(), board]));

  let board = remoteBoardMap.get(categoryName.toLowerCase());
  if (!board) {
    board = await createBoard(store.pinterest_access_token, categoryName);
  }

  db.prepare(
    `
    INSERT INTO boards (store_id, category_name, pinterest_board_id, board_name)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(store_id, category_name) DO UPDATE SET
      pinterest_board_id = excluded.pinterest_board_id,
      board_name = excluded.board_name
    `
  ).run(store.id, categoryName, board.id, board.name);

  return db
    .prepare(`SELECT * FROM boards WHERE store_id = ? AND category_name = ?`)
    .get(store.id, categoryName);
}

async function syncBoardsForStore(db, storeId) {
  const store = getStoreWithAccount(db, storeId);
  if (!store) {
    throw new Error('Store not found');
  }

  const categoryNames = getStoreCategoryNames(db, storeId);
  const remoteBoards = await listBoards(store.pinterest_access_token);
  const remoteBoardMap = new Map(remoteBoards.map((board) => [board.name.toLowerCase(), board]));

  const upsert = db.prepare(
    `
    INSERT INTO boards (store_id, category_name, pinterest_board_id, board_name)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(store_id, category_name) DO UPDATE SET
      pinterest_board_id = excluded.pinterest_board_id,
      board_name = excluded.board_name
    `
  );

  let createdBoards = 0;
  let mappedBoards = 0;

  for (const categoryName of categoryNames) {
    const found = remoteBoardMap.get(categoryName.toLowerCase());
    if (found) {
      upsert.run(storeId, categoryName, found.id, found.name);
      mappedBoards += 1;
      continue;
    }

    const created = await createBoard(store.pinterest_access_token, categoryName);
    upsert.run(storeId, categoryName, created.id, created.name);
    createdBoards += 1;
  }

  addJobLog(db, storeId, 'info', 'Synchronized boards from categories', {
    categories: categoryNames.length,
    mappedBoards,
    createdBoards,
  });

  return {
    categories: categoryNames.length,
    mappedBoards,
    createdBoards,
  };
}

function parseSelectedProducts(jobRow) {
  if (!jobRow || !jobRow.selected_product_ids) {
    return [];
  }

  try {
    const parsed = JSON.parse(jobRow.selected_product_ids);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.map((id) => Number(id)).filter((id) => Number.isFinite(id));
  } catch (_err) {
    return [];
  }
}

function pickCandidateProduct(db, storeId, selectedProductIds, onlyProductId = null) {
  const params = [storeId];
  const clauses = ['p.store_id = ?', 'pin.id IS NULL'];

  if (selectedProductIds.length > 0) {
    clauses.push(`p.id IN (${selectedProductIds.map(() => '?').join(', ')})`);
    params.push(...selectedProductIds);
  }

  if (onlyProductId) {
    clauses.push('p.id = ?');
    params.push(onlyProductId);
  }

  const query = `
    SELECT p.*
    FROM products p
    LEFT JOIN pins pin ON pin.product_id = p.id AND pin.store_id = p.store_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY p.id ASC
    LIMIT 1
  `;

  return db.prepare(query).get(...params);
}

async function createPinForStore(db, storeId, options = {}) {
  const store = getStoreWithAccount(db, storeId);
  if (!store) {
    throw new Error('Store not found');
  }

  const job = db.prepare(`SELECT * FROM pin_jobs WHERE store_id = ?`).get(storeId);
  const selectedProductIds = parseSelectedProducts(job);
  const product = pickCandidateProduct(db, storeId, selectedProductIds, options.productId || null);

  if (!product) {
    addJobLog(db, storeId, 'info', 'No product available to pin', {
      reason: 'all-selected-products-are-pinned-or-no-products',
    });

    return {
      status: 'skipped',
      reason: 'No unpinned product available for the current selection.',
    };
  }

  if (!product.image_url) {
    addJobLog(db, storeId, 'warn', 'Skipped product without image', {
      productId: product.id,
      productName: product.name,
    });

    return {
      status: 'skipped',
      reason: 'Product has no image.',
      productId: product.id,
    };
  }

  const board = await ensureBoardForCategory(db, store, product.category_name || 'Uncategorized');

  const pinPayload = {
    title: truncateText(product.name, 100),
    description: truncateText(product.description || '', 500),
    link: product.permalink,
    board_id: board.pinterest_board_id,
    media_source: {
      source_type: 'image_url',
      url: product.image_url,
    },
  };

  const result = await createPin(store.pinterest_access_token, pinPayload);
  const pinId = result.id || result.pin_id;
  const pinUrl = result.link || result.url || (pinId ? `https://www.pinterest.com/pin/${pinId}/` : null);

  if (!pinId) {
    throw new Error('Pinterest did not return pin id');
  }

  db.prepare(
    `
    INSERT INTO pins (store_id, product_id, pinterest_pin_id, pin_url, pinterest_board_id)
    VALUES (?, ?, ?, ?, ?)
    `
  ).run(storeId, product.id, pinId, pinUrl, board.pinterest_board_id);

  addJobLog(db, storeId, 'info', 'Pinned product successfully', {
    productId: product.id,
    productName: product.name,
    pinId,
    pinUrl,
    productLink: product.permalink,
  });

  return {
    status: 'success',
    productId: product.id,
    productName: product.name,
    productLink: product.permalink,
    pinId,
    pinUrl,
  };
}

function buildStoreReport(db, storeId) {
  const totals = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total_products,
        SUM(CASE WHEN pin.id IS NOT NULL THEN 1 ELSE 0 END) AS pinned_products
      FROM products p
      LEFT JOIN pins pin ON pin.product_id = p.id AND pin.store_id = p.store_id
      WHERE p.store_id = ?
      `
    )
    .get(storeId);

  const latest = db
    .prepare(
      `
      SELECT
        pin.pin_url,
        p.permalink AS product_link,
        p.name AS product_name,
        pin.created_at
      FROM pins pin
      JOIN products p ON p.id = pin.product_id
      WHERE pin.store_id = ?
      ORDER BY pin.id DESC
      LIMIT 1
      `
    )
    .get(storeId);

  const totalProducts = Number(totals.total_products || 0);
  const pinnedProducts = Number(totals.pinned_products || 0);

  return {
    latestPinUrl: latest ? latest.pin_url : null,
    latestProductLink: latest ? latest.product_link : null,
    latestProductName: latest ? latest.product_name : null,
    totalProducts,
    pinnedProducts,
    unpinnedProducts: Math.max(totalProducts - pinnedProducts, 0),
  };
}

module.exports = {
  addJobLog,
  syncStoreCatalog,
  syncBoardsForStore,
  createPinForStore,
  buildStoreReport,
  getStoreWithAccount,
};
