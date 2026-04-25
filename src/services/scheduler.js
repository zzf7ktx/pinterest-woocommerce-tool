class PinScheduler {
  constructor({ db, processPin, addJobLog, tickMs = 30000 }) {
    this.db = db;
    this.processPin = processPin;
    this.addJobLog = addJobLog;
    this.tickMs = tickMs;
    this.interval = null;
    this.runningStoreIds = new Set();
  }

  start() {
    if (this.interval) {
      return;
    }

    this.ensureNextRuns();
    this.interval = setInterval(() => {
      this.tick().catch((error) => {
        console.error('Scheduler tick failed', error);
      });
    }, this.tickMs);

    this.tick().catch((error) => {
      console.error('Initial scheduler tick failed', error);
    });
  }

  stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  randomMinutes(min, max) {
    const safeMin = Number.isFinite(min) ? min : 40;
    const safeMax = Number.isFinite(max) ? max : 120;
    const lower = Math.max(1, Math.min(safeMin, safeMax));
    const upper = Math.max(1, Math.max(safeMin, safeMax));

    return Math.floor(Math.random() * (upper - lower + 1)) + lower;
  }

  computeNextRunIso(min, max) {
    const minutes = this.randomMinutes(min, max);
    return new Date(Date.now() + minutes * 60 * 1000).toISOString();
  }

  ensureNextRuns() {
    const jobs = this.db
      .prepare(`SELECT * FROM pin_jobs WHERE enabled = 1`)
      .all();

    const update = this.db.prepare(
      `UPDATE pin_jobs SET next_run_at = ?, updated_at = CURRENT_TIMESTAMP WHERE store_id = ?`
    );

    for (const job of jobs) {
      if (!job.next_run_at) {
        update.run(this.computeNextRunIso(job.min_minutes, job.max_minutes), job.store_id);
      }
    }
  }

  async tick() {
    const nowIso = new Date().toISOString();
    const dueJobs = this.db
      .prepare(
        `
        SELECT *
        FROM pin_jobs
        WHERE enabled = 1
          AND next_run_at IS NOT NULL
          AND next_run_at <= ?
        ORDER BY next_run_at ASC
        `
      )
      .all(nowIso);

    for (const job of dueJobs) {
      await this.runJob(job);
    }
  }

  async runJob(job) {
    const storeId = job.store_id;
    if (this.runningStoreIds.has(storeId)) {
      return;
    }

    this.runningStoreIds.add(storeId);

    try {
      await this.processPin(storeId);
    } catch (error) {
      this.addJobLog(this.db, storeId, 'error', 'Automatic pin failed', {
        error: error.message,
      });
    } finally {
      const nextRun = this.computeNextRunIso(job.min_minutes, job.max_minutes);
      this.db.prepare(
        `
        UPDATE pin_jobs
        SET last_run_at = CURRENT_TIMESTAMP,
            next_run_at = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE store_id = ?
        `
      ).run(nextRun, storeId);

      this.runningStoreIds.delete(storeId);
    }
  }

  configureJob(storeId, config) {
    const existing = this.db
      .prepare(`SELECT * FROM pin_jobs WHERE store_id = ?`)
      .get(storeId);

    const enabled = config.enabled ? 1 : 0;
    const minMinutes = Number.isFinite(config.minMinutes) ? config.minMinutes : 40;
    const maxMinutes = Number.isFinite(config.maxMinutes) ? config.maxMinutes : 120;
    const selectedProductIds = JSON.stringify(config.selectedProductIds || []);

    if (!existing) {
      const nextRun = enabled ? this.computeNextRunIso(minMinutes, maxMinutes) : null;
      this.db.prepare(
        `
        INSERT INTO pin_jobs (store_id, enabled, min_minutes, max_minutes, selected_product_ids, next_run_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `
      ).run(storeId, enabled, minMinutes, maxMinutes, selectedProductIds, nextRun);
      return;
    }

    const nextRun = enabled
      ? existing.next_run_at || this.computeNextRunIso(minMinutes, maxMinutes)
      : null;

    this.db.prepare(
      `
      UPDATE pin_jobs
      SET enabled = ?,
          min_minutes = ?,
          max_minutes = ?,
          selected_product_ids = ?,
          next_run_at = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE store_id = ?
      `
    ).run(storeId, enabled, minMinutes, maxMinutes, selectedProductIds, nextRun, storeId);
  }
}

module.exports = {
  PinScheduler,
};
