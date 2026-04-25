const state = {
  accounts: [],
  stores: [],
  products: [],
  currentAccountId: null,
  currentStoreId: null,
  currentJob: null,
};

const accountForm = document.getElementById('account-form');
const accountSelect = document.getElementById('account-select');
const storeForm = document.getElementById('store-form');
const storeSelect = document.getElementById('store-select');
const syncProductsBtn = document.getElementById('sync-products-btn');
const syncBoardsBtn = document.getElementById('sync-boards-btn');
const pinNowBtn = document.getElementById('pin-now-btn');
const jobForm = document.getElementById('job-form');
const productsTbody = document.getElementById('products-tbody');
const reportBox = document.getElementById('report-box');
const logsBox = document.getElementById('logs-box');
const refreshReportBtn = document.getElementById('refresh-report-btn');
const productsSummary = document.getElementById('products-summary');

function toast(message) {
  window.alert(message);
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    headers: {
      'Content-Type': 'application/json',
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
  }

  return data;
}

function renderAccountSelect() {
  accountSelect.innerHTML = '';

  if (state.accounts.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Chưa có tài khoản Pinterest';
    accountSelect.append(option);
    state.currentAccountId = null;
    return;
  }

  for (const account of state.accounts) {
    const option = document.createElement('option');
    option.value = String(account.id);
    option.textContent = `${account.display_name} (ID: ${account.id})`;
    accountSelect.append(option);
  }

  if (!state.currentAccountId || !state.accounts.some((a) => a.id === state.currentAccountId)) {
    state.currentAccountId = state.accounts[0].id;
  }

  accountSelect.value = String(state.currentAccountId);
}

function renderStoreSelect() {
  storeSelect.innerHTML = '';

  if (state.stores.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Chưa có store';
    storeSelect.append(option);
    state.currentStoreId = null;
    return;
  }

  for (const store of state.stores) {
    const option = document.createElement('option');
    option.value = String(store.id);
    option.textContent = `${store.name} (ID: ${store.id})`;
    storeSelect.append(option);
  }

  if (!state.currentStoreId || !state.stores.some((s) => s.id === state.currentStoreId)) {
    state.currentStoreId = state.stores[0].id;
  }

  storeSelect.value = String(state.currentStoreId);
}

function renderProducts() {
  productsTbody.innerHTML = '';
  const rowTemplate = document.getElementById('product-row-template');

  let pinnedCount = 0;

  for (const product of state.products) {
    if (product.pinned) {
      pinnedCount += 1;
    }

    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    const check = row.querySelector('.product-check');
    const nameCell = row.querySelector('.col-name');
    const categoryCell = row.querySelector('.col-category');
    const pinnedCell = row.querySelector('.col-pinned');
    const pinUrlCell = row.querySelector('.col-pin-url');

    check.dataset.productId = String(product.id);
    check.checked = !product.pinned;
    check.disabled = !!product.pinned;

    nameCell.textContent = product.name;
    categoryCell.textContent = product.category_name || 'Uncategorized';
    pinnedCell.textContent = product.pinned ? 'Yes' : 'No';
    pinnedCell.className = product.pinned ? 'col-pinned status-ok' : 'col-pinned status-warn';

    if (product.pin_url) {
      const a = document.createElement('a');
      a.href = product.pin_url;
      a.target = '_blank';
      a.rel = 'noreferrer noopener';
      a.textContent = 'Open pin';
      pinUrlCell.append(a);
    } else {
      pinUrlCell.textContent = '-';
    }

    productsTbody.append(row);
  }

  productsSummary.textContent = `Tổng: ${state.products.length}. Đã pin: ${pinnedCount}. Chưa pin: ${state.products.length - pinnedCount}.`;
}

function selectedProductIdsFromUI() {
  return [...document.querySelectorAll('.product-check:checked')]
    .map((checkbox) => Number.parseInt(checkbox.dataset.productId, 10))
    .filter((id) => Number.isFinite(id));
}

function renderReport(report) {
  const entries = [
    ['Latest Pin URL', report.latestPinUrl || '-'],
    ['Latest Product Link', report.latestProductLink || '-'],
    ['Total Products', String(report.totalProducts)],
    ['Pinned Products', String(report.pinnedProducts)],
    ['Unpinned Products', String(report.unpinnedProducts)],
  ];

  reportBox.innerHTML = '';

  for (const [title, value] of entries) {
    const item = document.createElement('div');
    item.className = 'report-item';
    const h = document.createElement('h3');
    h.textContent = title;
    const p = document.createElement('p');

    if (value.startsWith('http')) {
      const a = document.createElement('a');
      a.href = value;
      a.target = '_blank';
      a.rel = 'noreferrer noopener';
      a.textContent = 'Open';
      p.append(a);
    } else {
      p.textContent = value;
    }

    item.append(h, p);
    reportBox.append(item);
  }
}

function renderLogs(logs) {
  logsBox.innerHTML = '';

  for (const log of logs) {
    const line = document.createElement('div');
    line.className = 'log-line';
    const meta = log.meta ? JSON.stringify(log.meta) : '';
    line.innerHTML = `<strong>[${log.created_at}] [${log.level.toUpperCase()}]</strong> ${log.message}<div class="meta">${meta}</div>`;
    logsBox.append(line);
  }
}

function fillJobForm(job) {
  jobForm.elements.enabled.checked = Boolean(job && job.enabled);
  jobForm.elements.minMinutes.value = job ? job.min_minutes : 40;
  jobForm.elements.maxMinutes.value = job ? job.max_minutes : 120;
}

async function loadAccounts() {
  state.accounts = await api('/pinterest-accounts');
  renderAccountSelect();
}

async function loadStores() {
  if (!state.currentAccountId) {
    state.stores = [];
    renderStoreSelect();
    return;
  }

  state.stores = await api(`/stores?accountId=${state.currentAccountId}`);
  renderStoreSelect();
}

async function loadProducts() {
  if (!state.currentStoreId) {
    state.products = [];
    renderProducts();
    return;
  }

  state.products = await api(`/stores/${state.currentStoreId}/products`);
  renderProducts();
}

async function loadJob() {
  if (!state.currentStoreId) {
    state.currentJob = null;
    fillJobForm(null);
    return;
  }

  state.currentJob = await api(`/stores/${state.currentStoreId}/job`);
  fillJobForm(state.currentJob);
}

async function loadReportAndLogs() {
  if (!state.currentStoreId) {
    reportBox.innerHTML = '';
    logsBox.innerHTML = '';
    return;
  }

  const [report, logs] = await Promise.all([
    api(`/stores/${state.currentStoreId}/report`),
    api(`/stores/${state.currentStoreId}/logs?limit=80`),
  ]);

  renderReport(report);
  renderLogs(logs);
}

async function refreshStoreContext() {
  await Promise.all([loadProducts(), loadJob(), loadReportAndLogs()]);
}

accountForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(accountForm);

  try {
    await api('/pinterest-accounts', {
      method: 'POST',
      body: JSON.stringify({
        displayName: formData.get('displayName')?.toString().trim(),
        accessToken: formData.get('accessToken')?.toString().trim(),
      }),
    });

    accountForm.reset();
    await loadAccounts();
    await loadStores();
    toast('Đã lưu tài khoản Pinterest');
  } catch (error) {
    toast(error.message);
  }
});

storeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.currentAccountId) {
    toast('Hãy tạo/chọn tài khoản Pinterest trước');
    return;
  }

  const formData = new FormData(storeForm);

  try {
    await api('/stores', {
      method: 'POST',
      body: JSON.stringify({
        pinterestAccountId: state.currentAccountId,
        name: formData.get('name')?.toString().trim(),
        baseUrl: formData.get('baseUrl')?.toString().trim(),
        consumerKey: formData.get('consumerKey')?.toString().trim(),
        consumerSecret: formData.get('consumerSecret')?.toString().trim(),
      }),
    });

    storeForm.reset();
    await loadStores();
    await refreshStoreContext();
    toast('Đã lưu store');
  } catch (error) {
    toast(error.message);
  }
});

accountSelect.addEventListener('change', async () => {
  state.currentAccountId = Number.parseInt(accountSelect.value, 10) || null;
  state.currentStoreId = null;

  try {
    await loadStores();
    await refreshStoreContext();
  } catch (error) {
    toast(error.message);
  }
});

storeSelect.addEventListener('change', async () => {
  state.currentStoreId = Number.parseInt(storeSelect.value, 10) || null;

  try {
    await refreshStoreContext();
  } catch (error) {
    toast(error.message);
  }
});

syncProductsBtn.addEventListener('click', async () => {
  if (!state.currentStoreId) {
    return toast('Hãy chọn store');
  }

  try {
    const result = await api(`/stores/${state.currentStoreId}/sync-products`, {
      method: 'POST',
    });
    await refreshStoreContext();
    toast(`Sync xong: ${result.products} products, ${result.categories} categories`);
  } catch (error) {
    toast(error.message);
  }
});

syncBoardsBtn.addEventListener('click', async () => {
  if (!state.currentStoreId) {
    return toast('Hãy chọn store');
  }

  try {
    const result = await api(`/stores/${state.currentStoreId}/sync-boards`, {
      method: 'POST',
    });
    await refreshStoreContext();
    toast(`Board sync xong. Created: ${result.createdBoards}, mapped: ${result.mappedBoards}`);
  } catch (error) {
    toast(error.message);
  }
});

pinNowBtn.addEventListener('click', async () => {
  if (!state.currentStoreId) {
    return toast('Hãy chọn store');
  }

  try {
    const result = await api(`/stores/${state.currentStoreId}/pin-now`, {
      method: 'POST',
    });
    await refreshStoreContext();
    toast(`Kết quả pin: ${result.status}`);
  } catch (error) {
    toast(error.message);
  }
});

jobForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.currentStoreId) {
    return toast('Hãy chọn store');
  }

  const selectedProductIds = selectedProductIdsFromUI();

  try {
    await api(`/stores/${state.currentStoreId}/job`, {
      method: 'POST',
      body: JSON.stringify({
        enabled: jobForm.elements.enabled.checked,
        minMinutes: Number.parseInt(jobForm.elements.minMinutes.value, 10),
        maxMinutes: Number.parseInt(jobForm.elements.maxMinutes.value, 10),
        selectedProductIds,
      }),
    });

    await refreshStoreContext();
    toast('Đã lưu cấu hình job');
  } catch (error) {
    toast(error.message);
  }
});

refreshReportBtn.addEventListener('click', async () => {
  try {
    await loadReportAndLogs();
  } catch (error) {
    toast(error.message);
  }
});

async function init() {
  try {
    await loadAccounts();
    await loadStores();
    await refreshStoreContext();
  } catch (error) {
    toast(error.message);
  }
}

init();
