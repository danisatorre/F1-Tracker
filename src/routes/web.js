/**
 * @file web.js
 * @description Router that serves the frontend HTML views of the F1-Tracker website.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');

/** Folder that holds the HTML views. */
const VIEWS_DIR = path.join(__dirname, '..', '..', 'views');

/**
 * Creates the router that serves the website views.
 * @param {string} basePath - URL prefix the app is mounted on ('' when served from the root).
 * @returns {express.Router} Express router with the web routes.
 */
function createWebRouter(basePath) {
    const router = express.Router();
    // Cache views once the <base> tag has been rewritten for the current prefix
    const views = {};

    /**
     * Sends an HTML view with its <base> tag pointing to the app prefix.
     * @param {express.Response} res - Express response.
     * @param {string} file - View file name inside the views folder.
     */
    function sendView(res, file) {
        if (!views[file]) {
            const html = fs.readFileSync(path.join(VIEWS_DIR, file), 'utf8');
            views[file] = html.replace('<base href="/">', `<base href="${basePath}/">`);
        }
        res.type('html').send(views[file]);
    }

    /**
     * GET /
     * Live leaderboard home page.
     */
    router.get('/', (req, res) => {
        try {
            sendView(res, 'index.html');
        } catch (error) {
            console.error('[Web] Could not load index.html:', error.message);
            res.status(500).send('Error loading the page.');
        }
    });

    router.get('/drivers', (req, res) => {
        try {
            sendView(res, 'drivers.html');
        } catch (error) {
            console.error('[Web] Could not load drivers.html:', error.message);
            res.status(500).send('Error loading the page.');
        }
    });

    // Unknown web routes go back to the home page
    router.use((req, res) => {
        res.redirect(`${basePath}/`);
    });

    return router;
}

module.exports = { createWebRouter };
