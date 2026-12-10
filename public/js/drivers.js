/**
 * @file drivers.js
 * @description Loads the current Formula 1 driver directory and renders driver cards.
 */

const DRIVERS_API_URL = 'http://localhost:3001/api/drivers';
const TEAM_LOGOS = {
    Alpine: 'Alpine.png',
    Audi: 'Audi.png',
    'Aston Martin': 'AstonMartin.png',
    Cadillac: 'Cadillac.png',
    Ferrari: 'Ferrari.png',
    'Haas F1 Team': 'Haas.png',
    McLaren: 'McLaren.png',
    Mercedes: 'Mercedes.png',
    'Racing Bulls': 'RacingBulls.png',
    'Red Bull Racing': 'RedBull.png',
    Williams: 'Williams.png'
};
const driversGrid = document.getElementById('drivers-grid');
const driversStatus = document.getElementById('drivers-status');

/**
 * Hides a headshot that could not be loaded, leaving its initials visible.
 * @param {Event} event - Image error event.
 */
function hideUnavailableHeadshot(event) {
    event.currentTarget.hidden = true;
}

/**
 * Hides a team logo that could not be loaded.
 * @param {Event} event - Image error event.
 */
function hideUnavailableTeamLogo(event) {
    event.currentTarget.hidden = true;
}

/**
 * Hides the initials once a transparent driver portrait has loaded.
 * @param {Event} event - Image load event.
 */
function hideInitialsWhenHeadshotLoads(event) {
    event.currentTarget.previousElementSibling.hidden = true;
}

/**
 * Creates a card for one driver returned by the API.
 * @param {Object} driver - Driver metadata from the DriverList endpoint.
 * @returns {string} HTML markup for the completed driver card.
 */
function createDriverCard(driver) {
    const teamColour = /^[\da-f]{6}$/i.test(driver.TeamColour || '') ? `#${driver.TeamColour}` : '#e10600';
    const firstName = driver.FirstName || '';
    const lastName = driver.LastName || '';
    const fullName = `${firstName} ${lastName}`.trim() || driver.FullName || driver.BroadcastName || 'Piloto';
    const initials = `${firstName.charAt(0)}${lastName.charAt(0)}` || driver.Tla || '?';
    const teamLogoFile = Object.prototype.hasOwnProperty.call(TEAM_LOGOS, driver.TeamName)
        ? TEAM_LOGOS[driver.TeamName]
        : '';
    const teamLogo = teamLogoFile
        ? `<img class="driver-card__team-logo" src="${escapeHtml(`${TEAM_IMAGES}${teamLogoFile}`)}" alt="" aria-hidden="true">`
        : '';
    const headshotUrl = getSafeHeadshotUrl(driver.HeadshotUrl);
    const headshot = headshotUrl
        ? `<img class="driver-card__headshot" src="${escapeHtml(headshotUrl)}" alt="" loading="lazy">`
        : '';

    return `
        <article id="${driver.RacingNumber}" class="driver-card" style="--team-colour: ${teamColour}" aria-label="${escapeHtml(
            `${fullName}, ${driver.TeamName || 'equipo desconocido'}`
        )}">
            <div class="driver-card__identity">
                <div class="driver-card__portrait" aria-hidden="true">
                    <span class="driver-card__initials">${escapeHtml(initials)}</span>
                    ${headshot}
                </div>
                <div class="driver-card__info">
                    <p class="driver-card__team">
                        ${teamLogo}
                        <span class="driver-card__team-name">${escapeHtml(
                            driver.TeamName || 'Equipo no disponible'
                        )}</span>
                    </p>
                    <h2 class="driver-card__name">${escapeHtml(fullName)}</h2>
                </div>
                <span class="driver-card__acronym">${escapeHtml(driver.Tla || '---')}</span>
            </div>
            <div class="driver-card__details">
                <span class="driver-card__number-label">Número</span>
                <p class="driver-card__number">${escapeHtml(driver.RacingNumber || '—')}</p>
            </div>
        </article>`;
}

/**
 * Escapes untrusted values before inserting them into an HTML string.
 * @param {*} value - Value to encode for HTML.
 * @returns {string} HTML-safe text.
 */
function escapeHtml(value) {
    const escapedCharacters = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => escapedCharacters[character]);
}

/**
 * Allows only HTTPS image URLs from the driver API.
 * @param {string} value - Candidate headshot URL.
 * @returns {string} A safe URL, or an empty string when the value is invalid.
 */
function getSafeHeadshotUrl(value) {
    return typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(value) ? value : '';
}

/**
 * Sorts drivers by their API line value, with racing number as a fallback.
 * @param {Object} firstDriver - First driver to compare.
 * @param {Object} secondDriver - Second driver to compare.
 * @returns {number} Sort order for the two drivers.
 */
function compareDrivers(firstDriver, secondDriver) {
    const firstLine = Number(firstDriver.Line);
    const secondLine = Number(secondDriver.Line);

    if (Number.isFinite(firstLine) && Number.isFinite(secondLine) && firstLine !== secondLine) {
        return firstLine - secondLine;
    }

    return Number(firstDriver.RacingNumber) - Number(secondDriver.RacingNumber);
}

/**
 * Updates the accessible loading, empty, or error message above the cards.
 * @param {string} message - Status message to display.
 * @param {string} state - Status modifier class.
 */
function setDriversStatus(message, state) {
    driversStatus.textContent = message;
    driversStatus.className = `drivers-status drivers-status--${state}`;
}

/**
 * Registers the image fallback handlers after driver cards are inserted into the page.
 */
function attachImageHandlers() {
    const headshots = driversGrid.querySelectorAll('.driver-card__headshot');
    for (let index = 0; index < headshots.length; index += 1) {
        const headshot = headshots[index];
        headshot.addEventListener('error', hideUnavailableHeadshot);
        headshot.addEventListener('load', hideInitialsWhenHeadshotLoads);
        if (headshot.complete && headshot.naturalWidth > 0) {
            headshot.previousElementSibling.hidden = true;
        }
    }

    const teamLogos = driversGrid.querySelectorAll('.driver-card__team-logo');
    for (let index = 0; index < teamLogos.length; index += 1) {
        teamLogos[index].addEventListener('error', hideUnavailableTeamLogo);
    }
}

/**
 * Fetches the driver directory and renders the cards.
 * @returns {Promise<void>} Resolves after the directory has been rendered.
 */
async function loadDrivers() {
    try {
        const response = await fetch(DRIVERS_API_URL);
        if (!response.ok) {
            throw new Error(`La API respondió con el estado ${response.status}.`);
        }

        const directory = await response.json();
        const drivers = Object.values(directory.Drivers || {}).filter((driver) => driver && driver.RacingNumber);

        if (drivers.length === 0) {
            setDriversStatus('No hay pilotos disponibles en este momento.', 'empty');
            return;
        }

        drivers.sort(compareDrivers);
        driversGrid.innerHTML = drivers.map(createDriverCard).join('');
        attachImageHandlers();
        setDriversStatus(`${drivers.length} pilotos`, 'success');
    } catch (error) {
        console.error('No se pudo cargar la lista de pilotos:', error);
        setDriversStatus('No se pudo cargar la lista de pilotos. Comprueba que la API esté disponible.', 'error');
    }
}

loadDrivers();
