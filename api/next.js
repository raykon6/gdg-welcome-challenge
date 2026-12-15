// Vercel function: GET /download/next?t=<token> (rewritten to /api/next)
const { download } = require('../lib/game.js');
module.exports = (req, res) => download(req, res);
