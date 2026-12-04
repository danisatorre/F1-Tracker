/**
 * @file app.js
 * @description Entry point of F1-Tracker. Starts the REST API (src/server.js) and serves the
 * frontend website, forwarding /api requests to the API so the browser uses a single origin.
 */

const http = require('http');
const path = require('path');
const express = require('express');
const { createWebRouter } = require('./src/routes/web');

const ENV_FILE = path.join(__dirname, '.env');
const envResult = require('dotenv').config({ path: ENV_FILE });
if (envResult.error) {
    console.warn(`[App] Could not load ${ENV_FILE}, using default ports: ${envResult.error.message}`);
}

// Starting the API is a side effect of requiring it
require('./src/server');

/** Port the API listens on (same default as src/server.js). */
const API_PORT = process.env.API_PORT || 3000;
/** Host where the API is reachable from this process. */
const API_HOST = 'localhost';
/** Port the website listens on. */
const WEB_PORT = process.env.WEB_PORT || 8080;
/** Only needed when the site is published under a subdirectory, e.g. http://localhost:8080/F1-Tracker/ */
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
/** HTTP status returned when the API cannot be reached. */
const BAD_GATEWAY_STATUS = 502;

const app = express();

// Every route of the website hangs from the BASE_PATH prefix
const router = express.Router();

/**
 * Forwards a request to the API, keeping method, headers and body untouched.
 * @param {express.Request} req - Incoming request (its url is relative to /api).
 * @param {express.Response} res - Response sent back to the browser.
 */
function proxyToApi(req, res) {
    const proxyReq = http.request(
        {
            hostname: API_HOST,
            port: API_PORT,
            path: `/api${req.url}`,
            method: req.method,
            headers: req.headers
        },
        (proxyRes) => {
            res.writeHead(proxyRes.statusCode, proxyRes.headers);
            proxyRes.pipe(res);
        }
    );

    proxyReq.on('error', (error) => {
        console.error('[App] Could not reach the API:', error.message);
        if (!res.headersSent) {
            res.status(BAD_GATEWAY_STATUS).json({ error: 'F1 API not reachable.' });
        } else {
            res.end();
        }
    });

    req.pipe(proxyReq);
}

// API requests from the frontend
router.use('/api', proxyToApi);

// Frontend static files (css, js, images)
router.use(express.static(path.join(__dirname, 'public'), { index: false }));

// Frontend web views
router.use('/', createWebRouter(BASE_PATH));

app.use(BASE_PATH || '/', router);

// With a prefix, any route outside it redirects to the home page
if (BASE_PATH) {
    app.use((req, res) => res.redirect(`${BASE_PATH}/`));
}

app.listen(WEB_PORT, () => {
    console.log(`[App] F1-Tracker website running at http://localhost:${WEB_PORT}${BASE_PATH}/`);
});
