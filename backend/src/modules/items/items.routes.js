const router = require('express').Router();
const controller = require('./items.controller');

router.get('/', controller.list);
module.exports = router;
