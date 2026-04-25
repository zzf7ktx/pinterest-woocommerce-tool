const axios = require('axios');
const { stripHtml } = require('./text');

function normalizeBaseUrl(baseUrl) {
  return baseUrl.replace(/\/+$/, '');
}

function createWooClient(store) {
  return axios.create({
    baseURL: `${normalizeBaseUrl(store.base_url)}/wp-json/wc/v3`,
    timeout: 30000,
    params: {
      consumer_key: store.consumer_key,
      consumer_secret: store.consumer_secret,
    },
  });
}

async function fetchAllPages(client, path, params = {}) {
  const pageSize = 100;
  let page = 1;
  let all = [];

  while (true) {
    const response = await client.get(path, {
      params: {
        per_page: pageSize,
        page,
        ...params,
      },
    });

    const items = response.data || [];
    all = all.concat(items);

    if (items.length < pageSize) {
      break;
    }

    page += 1;
  }

  return all;
}

async function fetchStoreCatalog(store) {
  const client = createWooClient(store);
  const [categories, products] = await Promise.all([
    fetchAllPages(client, '/products/categories', { hide_empty: false }),
    fetchAllPages(client, '/products', { status: 'publish' }),
  ]);

  const normalizedCategories = categories.map((cat) => ({
    wooCategoryId: cat.id,
    name: cat.name,
    slug: cat.slug,
  }));

  const normalizedProducts = products.map((p) => {
    const categoryName = p.categories && p.categories.length > 0 ? p.categories[0].name : 'Uncategorized';
    return {
      wooProductId: p.id,
      name: p.name,
      description: stripHtml(p.short_description || p.description || ''),
      permalink: p.permalink,
      imageUrl: p.images && p.images.length > 0 ? p.images[0].src : '',
      categoryName,
    };
  });

  return {
    categories: normalizedCategories,
    products: normalizedProducts,
  };
}

module.exports = {
  fetchStoreCatalog,
};
