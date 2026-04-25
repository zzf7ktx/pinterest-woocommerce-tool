const express = require('express');
const { getProfile } = require('../services/pinterestService');

function toInt(value, fallback = null) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

function createApiRouter({ db, scheduler, pinManager }) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/pinterest-accounts', (_req, res) => {
    const rows = db
      .prepare(`SELECT id, display_name, created_at FROM pinterest_accounts ORDER BY id DESC`)
      .all();
    res.json(rows);
  });

  router.post('/pinterest-accounts', async (req, res, next) => {
    try {
      const { displayName, accessToken } = req.body;
      if (!accessToken) {
        return res.status(400).json({ error: 'accessToken is required' });
      }

      const profile = await getProfile(accessToken);
      const effectiveName =
        displayName ||
        profile.username ||
        profile.account_type ||
        `Pinterest Account ${new Date().toISOString()}`;

      const result = db
        .prepare(
          `INSERT INTO pinterest_accounts (display_name, access_token) VALUES (?, ?)`
        )
        .run(effectiveName, accessToken);

      return res.status(201).json({
        id: result.lastInsertRowid,
        displayName: effectiveName,
        pinterestProfile: profile,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/stores', (req, res) => {
    const accountId = toInt(req.query.accountId);
    if (!accountId) {
      const rows = db
        .prepare(
          `SELECT s.*, a.display_name AS pinterest_display_name FROM stores s JOIN pinterest_accounts a ON a.id = s.pinterest_account_id ORDER BY s.id DESC`
        )
        .all();
      return res.json(rows);
    }

    const rows = db
      .prepare(
        `SELECT s.*, a.display_name AS pinterest_display_name FROM stores s JOIN pinterest_accounts a ON a.id = s.pinterest_account_id WHERE s.pinterest_account_id = ? ORDER BY s.id DESC`
      )
      .all(accountId);

    return res.json(rows);
  });

  router.post('/stores', (req, res) => {
    const { pinterestAccountId, name, baseUrl, consumerKey, consumerSecret } = req.body;
    if (!pinterestAccountId || !name || !baseUrl || !consumerKey || !consumerSecret) {
      return res.status(400).json({
        error: 'pinterestAccountId, name, baseUrl, consumerKey, consumerSecret are required',
      });
    }

    const account = db
      .prepare(`SELECT id FROM pinterest_accounts WHERE id = ?`)
      .get(pinterestAccountId);

    if (!account) {
      return res.status(404).json({ error: 'Pinterest account not found' });
    }

    const result = db
      .prepare(
        `
        INSERT INTO stores (pinterest_account_id, name, base_url, consumer_key, consumer_secret)
        VALUES (?, ?, ?, ?, ?)
        `
      )
      .run(pinterestAccountId, name, baseUrl, consumerKey, consumerSecret);

    return res.status(201).json({ id: result.lastInsertRowid });
  });

  router.post('/stores/:storeId/sync-products', async (req, res, next) => {
    try {
      const storeId = toInt(req.params.storeId);
      const result = await pinManager.syncStoreCatalog(db, storeId);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/stores/:storeId/sync-boards', async (req, res, next) => {
    try {
      const storeId = toInt(req.params.storeId);
      const result = await pinManager.syncBoardsForStore(db, storeId);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/stores/:storeId/products', (req, res) => {
    const storeId = toInt(req.params.storeId);
    const rows = db
      .prepare(
        `
        SELECT
          p.*,
          CASE WHEN pin.id IS NULL THEN 0 ELSE 1 END AS pinned,
          pin.pin_url,
          pin.created_at AS pinned_at
        FROM products p
        LEFT JOIN pins pin ON pin.product_id = p.id AND pin.store_id = p.store_id
        WHERE p.store_id = ?
        ORDER BY p.id DESC
        `
      )
      .all(storeId);

    res.json(rows);
  });

  router.post('/stores/:storeId/pin-now', async (req, res, next) => {
    try {
      const storeId = toInt(req.params.storeId);
      const productId = toInt(req.body.productId, null);
      const result = await pinManager.createPinForStore(db, storeId, { productId });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/stores/:storeId/job', (req, res) => {
    const storeId = toInt(req.params.storeId);
    const job = db.prepare(`SELECT * FROM pin_jobs WHERE store_id = ?`).get(storeId);
    res.json(job || null);
  });

  router.post('/stores/:storeId/job', (req, res) => {
    const storeId = toInt(req.params.storeId);
    const enabled = Boolean(req.body.enabled);
    const minMinutes = toInt(req.body.minMinutes, 40);
    const maxMinutes = toInt(req.body.maxMinutes, 120);

    const selectedProductIds = Array.isArray(req.body.selectedProductIds)
      ? req.body.selectedProductIds.map((id) => toInt(id)).filter((id) => Number.isFinite(id))
      : [];

    if (minMinutes <= 0 || maxMinutes <= 0) {
      return res.status(400).json({ error: 'minMinutes and maxMinutes must be > 0' });
    }

    scheduler.configureJob(storeId, {
      enabled,
      minMinutes,
      maxMinutes,
      selectedProductIds,
    });

    pinManager.addJobLog(db, storeId, 'info', 'Job settings updated', {
      enabled,
      minMinutes,
      maxMinutes,
      selectedProducts: selectedProductIds.length,
    });

    const job = db.prepare(`SELECT * FROM pin_jobs WHERE store_id = ?`).get(storeId);
    return res.json(job);
  });

  router.get('/stores/:storeId/report', (req, res) => {
    const storeId = toInt(req.params.storeId);
    const report = pinManager.buildStoreReport(db, storeId);
    res.json(report);
  });

  router.get('/stores/:storeId/logs', (req, res) => {
    const storeId = toInt(req.params.storeId);
    const limit = Math.min(Math.max(toInt(req.query.limit, 50), 1), 500);

    const rows = db
      .prepare(
        `
        SELECT id, store_id, level, message, meta, created_at
        FROM job_logs
        WHERE store_id = ?
        ORDER BY id DESC
        LIMIT ?
        `
      )
      .all(storeId, limit)
      .map((row) => ({
        ...row,
        meta: row.meta ? JSON.parse(row.meta) : null,
      }));

    res.json(rows);
  });

  return router;
}

module.exports = {
  createApiRouter,
};
