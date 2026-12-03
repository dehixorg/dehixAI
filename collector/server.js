'use strict';
const { createCollector } = require('./app');
if (!process.env.ADMIN_TOKEN) console.warn('ADMIN_TOKEN is not set: admin routes are disabled.');
const app = createCollector();
app.listen({ port: Number(process.env.PORT || 4000), host: '0.0.0.0' })
  .then(address => console.log(`PromptLens collector running at ${address}`))
  .catch(error => { console.error(error); process.exit(1); });
