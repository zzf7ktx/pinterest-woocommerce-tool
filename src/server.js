require('dotenv').config();

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');

const { db } = require('./db/schema');
const { PinScheduler } = require('./services/scheduler');
const pinManager = require('./services/pinManager');
const { createApiRouter } = require('./routes/api');

const app = express();
const port = Number.parseInt(process.env.PORT || '3000', 10);

const scheduler = new PinScheduler({
  db,
  processPin: (storeId) => pinManager.createPinForStore(db, storeId),
  addJobLog: pinManager.addJobLog,
  tickMs: Number.parseInt(process.env.SCHEDULER_TICK_MS || '30000', 10),
});

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));
app.use(express.static(path.join(__dirname, '../public')));
app.use('/api', createApiRouter({ db, scheduler, pinManager }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);

  if (err.response && err.response.data) {
    return res.status(err.response.status || 500).json({
      error: err.message,
      detail: err.response.data,
    });
  }

  return res.status(500).json({
    error: err.message || 'Unknown error',
  });
});

scheduler.start();

app.listen(port, () => {
  console.log(`Pinterest Woo tool running on http://localhost:${port}`);
});
