// console.log('f1data.js cargado');
// URL base de la API
// const API_URL = 'http://localhost:3000/api';

// URL de la API
// const API_URL = `http://${window.location.hostname}:3000/api`;
// La API la sirve el mismo servidor Node que la web, así que se usa la misma ruta base
const API_URL = SITE_PATH + 'api';
// URL de los archivos estáticos de la F1
const F1_STATIC_BASE_URL = 'https://livetiming.formula1.com/static/';
// Estado del reproductor interactivo de radios
let activeAudio = null;
let activeRadioPath = null;
let lastRadiosData = null;
let currentSessionPath = '';

// --- Broadcast Delay (sync telemetry with the TV stream) ---
/** Delay in milliseconds applied before rendering incoming leaderboard data. */
let broadcastDelayMs = 0;
// Cola de los datos que llegan de la tabla de posiciones
const leaderboardQueue = [];
// Cola de los datos que llegan del panel de control de la FIA (banderas, safety car...)
const raceControlQueue = [];

/** Maximum time in milliseconds an API request may take before it is aborted. */
const FETCH_TIMEOUT_MS = 4000;
/** TrackStatus code F1 reports while the whole track is clear (no flag or neutralisation active). */
const TRACK_STATUS_ALL_CLEAR = '1';
/** Time in milliseconds a new yellow is kept even if the F1 track status has not caught up with it. */
const TRACK_STATUS_GRACE_MS = 15000;
/**
 * Fallback while the F1 track status is unknown: age in milliseconds after which a yellow flag that
 * never got its CLEAR message is dropped. Real flags have stayed out for over 6 minutes on the grid.
 */
const YELLOW_FLAG_MAX_AGE_MS = 10 * 60 * 1000;
/** Race-control messages seen during the current session; the API only serves the latest ones. */
const raceControlHistory = new Map();
/** Session path the stored race-control history belongs to. */
let raceControlHistorySession = '';

/**
 * Fetches a URL and aborts the request if it has not finished within FETCH_TIMEOUT_MS.
 * @param {string} url - URL to request.
 * @returns {Promise<Response>} The fetch response.
 */
function fetchWithTimeout(url) {
    const controller = new AbortController();
    // The timer is left running on purpose: it also has to cover reading the response body
    setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    return fetch(url, { signal: controller.signal });
}

// Obtener los datos y imprimirlos en pantalla
async function fetchF1Data() {
    // console.log('function fetchF1Data f1data.js');
    // return false;
    try {
        const response = await fetchWithTimeout(`${API_URL}/leaderboard`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const data = await response.json();

        // Mandar los datos despues del retraso
        if (broadcastDelayMs > 0) {
            leaderboardQueue.push({ data, readyAt: Date.now() + broadcastDelayMs });
        } else {
            renderLeaderboard(data);
        }
    } catch (error) {
        console.error('Error al obtener datos de la API:', error);
    }
}

// Vaciar las colas y cargar los datos que tienen que llegar
function drainDelayQueues() {
    const now = Date.now();

    // Mostrar el último elemento que llega del leaderboard
    let latestLeaderboard = null;
    while (leaderboardQueue.length > 0 && leaderboardQueue[0].readyAt <= now) {
        latestLeaderboard = leaderboardQueue.shift().data;
    }
    if (latestLeaderboard) renderLeaderboard(latestLeaderboard);

    // Mostrar el último elemento que llega del panel de control de la FIA
    let latestRaceControl = null;
    while (raceControlQueue.length > 0 && raceControlQueue[0].readyAt <= now) {
        latestRaceControl = raceControlQueue.shift();
    }
    if (latestRaceControl) updateTrackStatus(latestRaceControl.data, latestRaceControl.trackStatus);
}

// Gestionar el retraso que introduce el cliente
function applyBroadcastDelay() {
    const input = document.getElementById('broadcast-delay-input');
    const badge = document.getElementById('broadcast-delay-badge');
    const seconds = parseFloat(input.value) || 0;
    const clamped = Math.max(0, Math.min(120, seconds)); // Caparlo a 2 minutos

    broadcastDelayMs = Math.round(clamped * 1000);

    // Descartar los datos en cola que correspondan al retardo anterior
    leaderboardQueue.length = 0;
    raceControlQueue.length = 0;

    if (badge) {
        badge.textContent = broadcastDelayMs > 0 ? `⏱ ${clamped}s` : '⏱ En directo';
        badge.classList.toggle('delay-active', broadcastDelayMs > 0);
    }

    // console.log(`[BroadcastDelay] Delay set to ${broadcastDelayMs}ms`);
}

// Imprimir los datos del servidor en el frontend
function renderLeaderboard(data) {
    // console.log('function renderLeaderboard f1data.js');
    // return false;
    // console.log(data);
    // return false;
    const trTable = document.getElementById('leaderboard-tr');
    const tbody = document.getElementById('leaderboard-body');
    const sessionName = document.getElementById('sessionName');
    const lapsHtml = document.getElementById('lapsHtml');
    const selectorOptGap = document.getElementById('selOptGap');

    let gap = '';
    let compound = '';
    let tyreLaps = '';

    // Without session info nothing can be rendered, and reading it below would throw
    if (!data || !data.Session) return;

    if (data && data.Session && data.Session.Path) {
        currentSessionPath = data.Session.Path;
    }
    let typeSession = data.Session.Type;
    // typeSession = 'Qualifying';
    // typeSession = 'Race';
    // console.log(typeSession);

    // Añadir el número de vueltas para la carrera y sprint
    if (typeSession === 'Race' || typeSession === 'Sprint') {
        lapsHtml.innerHTML = `
            <h2 class="h2NumLaps">
                <span class="numLapsText">Vuelta</span>
                <a id="currentLap">${data.LapCount.CurrentLap}</a>
                <a class="lapSeparator">/</a>
                <a id="totalLaps">${data.LapCount.TotalLaps}</a>
            </h2>
        `;
    }

    // Añadir el nombre de la sesión
    sessionName.textContent = data.Session.Meeting?.OfficialName || '';

    if (typeSession === 'Race' || typeSession === 'Sprint') {

        trTable.innerHTML = `
            <tr>
                <th>Pos</th>
                <th>Piloto</th>
                <th>Equipo</th>
                <th>Diferencia</th>
                <th>Última Vuelta</th>
                <th>Mejor Vuelta</th>
                <th>Neumático</th>
                <th>Pit</th>
            </tr>
        `
    } else if (typeSession === 'Qualifying' || typeSession === 'Practice') {
        trTable.innerHTML = `
            <tr>
                <th>Pos</th>
                <th>Piloto</th>
                <th>Equipo</th>
                <th>Diferencia</th>
                <th>Sector 1</th>
                <th>Sector 2</th>
                <th>Sector 3</th>
                <th>Mejor Vuelta</th>
                <th>Neumático</th>
                <th>Pit</th>
            </tr>
        `
    }

    // Validar si existen pilotos en la sesión
    if (!data || !data.Leaderboard || data.Leaderboard.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#888;">No hay coches en pista o la sesión no ha iniciado.</td></tr>`;
        return;
    }

    let rowsHtml = '';

    // $(document).on('change', '#switchGapBtn', function () {
    //     valueGap = this.value || 'driver.GapToLeader?.Value || ' - '';
    // });
    // console.log(valueGap);
    let valueGap = document.getElementById('switchGapBtn').value;
    // console.log(valueGap);

    // Helper to extract sanitized string value from gap property
    const parseGap = (val) => {
        if (val === undefined || val === null) return '';
        const v = typeof val === 'object' && val.Value !== undefined ? val.Value : val;
        if (typeof v === 'string') return v.trim();
        if (typeof v === 'number') return String(v);
        return '';
    };

    // data.Leaderboard contiene los dorsales ordenados por posición
    data.Leaderboard.forEach((racingNumber) => {
        const driver = data.Lines[racingNumber];
        // console.log(data.Lines[racingNumber].RacingNumber);
        // console.log(driver);
        if (data.Lines[racingNumber].RacingNumber === '_kf') {
            return;
        }
        const driverNumber = data.Lines[racingNumber].RacingNumber;
        if (!driver) return;

        // Obtener último neumático usado si existe el array de Stints
        // En Race/Sprint llega como Array; en Qualifying/Practice como objeto {0:{...}, 1:{...}}
        // Object.values() normaliza ambos formatos a un array real
        const stintsRaw = driver.Stints;
        // const numStints = stintsRaw.length;
        // console.log(numStints);
        const stintsArray = stintsRaw
            ? (Array.isArray(stintsRaw) ? stintsRaw : Object.values(stintsRaw))
            : [];
        const currentStint = stintsArray.length > 0 ? stintsArray[stintsArray.length - 1] : null;
        compound = currentStint?.Compound || 'N/A';
        tyreLaps = currentStint ? `(${currentStint.TotalLaps || 0} v)` : '';
        if (typeSession === 'Race' || typeSession === 'Sprint') {
            // An empty Value must end as '-': falling back to the raw object printed "[object Object]"
            if (valueGap === 'leader') {
                gap = parseGap(driver.GapToLeader) || '-';
            } else if (valueGap === 'interval') {
                gap = parseGap(driver.IntervalToPositionAhead) || '-';
            }
        } else if (typeSession === 'Qualifying' || typeSession === 'Practice') {
            if (String(driver.Position) === '1') {
                gap = 'Líder';
            } else {
                let foundGap = '';
                const statsArray = driver.Stats ? (Array.isArray(driver.Stats) ? driver.Stats : Object.values(driver.Stats)) : [];

                // En Qualifying buscamos desde la última fase hacia atrás aquella que tenga tiempos reales (no vacíos)
                // Esto garantiza que pilotos eliminados en Q1 o Q2 conserven su gap final sin mostrar '-' ni 'Líder'
                for (let i = statsArray.length - 1; i >= 0; i--) {
                    const s = statsArray[i];
                    if (!s) continue;
                    const fVal = parseGap(s.TimeDiffToFastest);
                    const aVal = parseGap(s.TimeDiffToPositionAhead ?? s.TimeDifftoPositionAhead);

                    if ((fVal && fVal !== '-') || (aVal && aVal !== '-')) {
                        const chosen = valueGap === 'leader' ? fVal : aVal;
                        foundGap = chosen || ' - ';
                        break;
                    }
                }

                // Fallback para Practice (entrenamientos libres) o cuando no hay datos en driver.Stats
                if (!foundGap) {
                    const fDirect = parseGap(driver.TimeDiffToFastest);
                    const aDirect = parseGap(driver.TimeDiffToPositionAhead ?? driver.TimeDifftoPositionAhead);
                    const chosenDirect = valueGap === 'leader' ? fDirect : aDirect;
                    if (chosenDirect && chosenDirect !== '-') {
                        foundGap = chosenDirect;
                    }
                }

                gap = foundGap || ' - ';
            }
        }
        // if (valueGap === 'leader') {
        //     var gap = driver.GapToLeader?.Value || driver.GapToLeader || '-';
        // } else if (valueGap === 'interval') {
        //     var gap = driver.IntervalToPositionAhead?.Value || driver.IntervalToPositionAhead || '-';
        // }
        const retired = driver.Retired;
        // console.log(retired);
        const lastLap = driver.LastLapTime?.Value || '-';
        const bestLap = driver.BestLapTime?.Value || '-';
        // console.log(bestLap);
        const teamColor = driver.TeamColour ? `#${driver.TeamColour}` : '#888';
        const position = driver.Position || '-';
        const gridPosition = driver.GridPos || '-';
        const driverRetired = driver.Retired;
        // Sectores (normalizar si viene como Array u Objeto en F1 SignalR)
        const sectorsObj = driver.Sectors;
        const sector1 = sectorsObj ? (sectorsObj[0] ?? sectorsObj['0']) : null;
        const sector2 = sectorsObj ? (sectorsObj[1] ?? sectorsObj['1']) : null;
        const sector3 = sectorsObj ? (sectorsObj[2] ?? sectorsObj['2']) : null;
        // Sector 1
        var sector1Time = sector1?.Value;
        var sector1OF = sector1?.OverallFastest;
        var sector1PF = sector1?.PersonalFastest;
        // Sector 2
        var sector2Time = sector2?.Value;
        var sector2OF = sector2?.OverallFastest;
        var sector2PF = sector2?.PersonalFastest;
        // Sector 3
        var sector3Time = sector3?.Value;
        var sector3OF = sector3?.OverallFastest;
        var sector3PF = sector3?.PersonalFastest;
        // console.log(sectorsObj);
        // console.log(sector1);
        // console.log(sector1Time);
        // if (sector1OF) {
        //     console.log('Sector 1 Morado');
        // } else if (sector1PF) {
        //     console.log('Sector 1 Verde');
        // } else {
        //     console.log('Sector 1 Blanco');
        // }
        // console.log(sector2);
        // console.log(sector3);
        // console.log(position);

        // Debug para manejo de errores //
        // if (driver.RacingNumber === '44') {
        //     sector1Time = undefined;
        //     sector2Time = '';
        //     sector3Time = undefined;
        //     compound = 'N/A';
        // }
        //
        if (sector1Time === '' || sector1Time === undefined) {
            sector1Time = ' - ';
        }
        if (sector2Time === '' || sector2Time === undefined) {
            sector2Time = ' - ';
        }
        if (sector3Time === '' || sector3Time === undefined) {
            sector3Time = ' - ';
        }

        // if (retired) {
        //     console.log(`Driver ${driver.BroadcastName} retired`);
        // }

        // Prueba para los colores de los sectores
        // if (racingNumber === '3') {
        //     sector1OF = true;
        // }
        // if (racingNumber === '81') {
        //     sector2PF = true;
        // }
        // if (racingNumber === '44') {
        //     sector1PF = true;
        //     sector2OF = true;
        //     sector3PF = true;
        // }
        // if (racingNumber === '16') {
        //     sector3OF = true;
        // }

        let dif = claculateDifPos(position, gridPosition);
        // console.log(dif.diferencia);
        // console.log(dif.tipo);

        let imgDif = '';
        let difPos = dif.diferencia;

        if (dif.tipo === 'positive') {
            imgDif = ARROWS_IMG + 'arrowUp.png';
        } else if (dif.tipo === 'negative') {
            imgDif = ARROWS_IMG + 'arrowDown.png';
        } else if (dif.tipo === 'equal') {
            difPos = '-';
        }

        let difHtml = '';

        if (typeSession === 'Race') {
            if (dif.tipo === 'equal') {
                difHtml = ` = `;
            } else {
                difHtml = `<img class="imgArrow" src="${imgDif}"</img> <a>${difPos}</a>`;
            }
        }

        // Gestionar el gap
        if (position === "1") { gap = 'Líder' };
        // console.log(gap);
        // console.log(pruebaGap);
        // Gestionar el gap para clasificacion y practica
        var timeToFastest = driver.TimeDiffToFastest || '-';
        // console.log(timeToFastest);
        if (timeToFastest === '-') {
            // console.log('Sin dato de timeToFastest');
        }

        var teamLogo = '';
        var tyreImg = '';
        // Añadimos el logo de la scuderia
        if (driver.TeamName === 'Red Bull Racing') {
            teamLogo = TEAM_IMAGES + 'RedBull.png';
        } else if (driver.TeamName === 'Ferrari') {
            teamLogo = TEAM_IMAGES + 'Ferrari.png';
        } else if (driver.TeamName === 'Mercedes') {
            teamLogo = TEAM_IMAGES + 'Mercedes.png';
        } else if (driver.TeamName === 'McLaren') {
            teamLogo = TEAM_IMAGES + 'McLaren.png';
        } else if (driver.TeamName === 'Racing Bulls') {
            teamLogo = TEAM_IMAGES + 'RacingBulls.png';
        } else if (driver.TeamName === 'Alpine') {
            teamLogo = TEAM_IMAGES + 'Alpine.png';
        } else if (driver.TeamName === 'Williams') {
            teamLogo = TEAM_IMAGES + 'Williams.png';
        } else if (driver.TeamName === 'Haas F1 Team') {
            teamLogo = TEAM_IMAGES + 'Haas.png';
        } else if (driver.TeamName === 'Aston Martin') {
            teamLogo = TEAM_IMAGES + 'AstonMartin.png';
        } else if (driver.TeamName === 'Audi') {
            teamLogo = TEAM_IMAGES + 'Audi.png';
        } else if (driver.TeamName === 'Cadillac') {
            teamLogo = TEAM_IMAGES + 'Cadillac.png';
        }

        // console.log(compound);
        if (compound === 'SOFT') {
            tyreImg = TYRES_IMG + 'soft.png';
        } else if (compound === 'MEDIUM') {
            tyreImg = TYRES_IMG + 'medium.png';
        } else if (compound === 'HARD') {
            tyreImg = TYRES_IMG + 'hard.png';
        } else if (compound === 'INTERMEDIATE') {
            tyreImg = TYRES_IMG + 'inters.png';
        } else if (compound === 'WET') {
            tyreImg = TYRES_IMG + 'full_wet.png';
        } else if (compound === 'N/A') {
            tyreImg = '';
            compound = ' - ';
        }
        // const selectorOptGap = document.querySelector('.selOptGap');
        if (typeSession === 'Race' || typeSession === 'Sprint') {
            if (driver.Position) {
                rowsHtml += `
                <tr class="${retired ? 'dRetired' : ''}">
                    <td><strong>${driver.Position || '-'}${difHtml}</strong></td>
                    <td>
                    <span class="team-stripe" style="background-color: ${teamColor};"></span>
                    <strong class="driver-name" id="${driverNumber}">${driver.Tla || driver.BroadcastName || ('#' + racingNumber)}</strong>
                    </td>
                    <td><img class='f1teamlogo' src='${teamLogo}'> ${driver.TeamName || '-'}</td>
                    <td>${gap}</td>
                    <td>${lastLap}</td>
                    <td>${bestLap}</td>
                    <td>
                    <span><img class='tyreImg' src='${tyreImg}'></span>
                    <span class="tyre-badge tyre-${compound}">${compound}</span>
                    <small style="color:#aaa;">${tyreLaps}</small>
                    </td>
                    <td>${driver.InPit ? '🛑 EN BOX' : (driver.NumberOfPitStops || 0)}</td>
                </tr>
            `;
            }
        } else if (typeSession === 'Qualifying' || typeSession === 'Practice') {
            if (driver.Position) {
                rowsHtml += `
                <tr>
                    <td><strong>${driver.Position || '-'}</strong></td>
                    <td>
                    <span class="team-stripe" style="background-color: ${teamColor};"></span>
                    <strong id="${driverNumber}">${driver.Tla || driver.BroadcastName || ('#' + racingNumber)}</strong>
                    </td>
                    <td><img class='f1teamlogo' src='${teamLogo}'> ${driver.TeamName || '-'}</td>
                    <td>${gap}</td>
                    <td class="sector1TimeTable" style="${sector1OF ? 'color: #9b59b6;' : (sector1PF ? 'color: #2ecc71;' : '')}">${sector1Time}</td>
                    <td class="sector2TimeTable" style="${sector2OF ? 'color: #9b59b6;' : (sector2PF ? 'color: #2ecc71;' : '')}">${sector2Time}</td>
                    <td class="sector3TimeTable" style="${sector3OF ? 'color: #9b59b6;' : (sector3PF ? 'color: #2ecc71;' : '')}">${sector3Time}</td>
                    <td>${bestLap}</td>
                    <td>
                    ${compound === ' - ' ? `` : `<span><img class="tyreImg" src="${tyreImg}"></span>`}
                    <span class="tyre-badge tyre-${compound}">${compound}</span>
                    <small style="color:#aaa;">${tyreLaps}</small>
                    </td>
                    <td>${driver.InPit ? '🛑 EN BOX' : ' - '}</td>
                </tr>
            `;
            }
        }
    });

    tbody.innerHTML = rowsHtml;
}

// Consulta el estado de conexión con el SignalR de la F1
async function checkStatus() {
    // console.log('fucntion checkStatus f1data.js');
    // return false;
    const statusBadge = document.getElementById('connection-status');
    try {
        const res = await fetchWithTimeout(`${API_URL}/status`);
        const status = await res.json();
        if (status.isConnected) {
            statusBadge.textContent = 'EN VIVO';
            statusBadge.classList.add('online');
        } else {
            statusBadge.textContent = 'DESCONECTADO';
            statusBadge.classList.remove('online');
        }
    } catch {
        statusBadge.textContent = 'API CAÍDA';
        statusBadge.classList.remove('online');
    }
}

// Calcular diferencia de posiciones respecto a la salida
function claculateDifPos(position, gridPosition) {
    const pos = parseInt(position, 10);
    const grid = parseInt(gridPosition, 10);
    const diferencia = Math.abs(grid - pos);

    let tipoDiferencia = "";

    if (grid > pos) {
        tipoDiferencia = "positive";
    } else if (grid < pos) {
        tipoDiferencia = "negative";
    } else {
        tipoDiferencia = "equal";
    }

    // Retornamos un objeto con los resultados
    return {
        diferencia: diferencia,
        tipo: tipoDiferencia
    };
}

// Incluir la imagen del header
function includeImgHeader() {
    const imgHeaderHTML = document.getElementById('imgHeader');
    const imgHeader = HEADER_IMG + 'f1-tracker_header.png';
    imgHeaderHTML.innerHTML = `<img class='imageHeader' src='${imgHeader}'>`;
}

// Consultar los mensajes de dirección de carrera
async function fetchRaceControl() {
    try {
        const response = await fetchWithTimeout(`${API_URL}/race-control`);
        if (!response.ok) return;

        const data = await response.json();
        const messages = data.RaceControl || [];
        const trackStatus = data.TrackStatus || {};

        // Poner en cola los datos de control de carrera según el retraso
        if (broadcastDelayMs > 0) {
            raceControlQueue.push({ data: messages, trackStatus, readyAt: Date.now() + broadcastDelayMs });
        } else {
            updateTrackStatus(messages, trackStatus);
        }
    } catch (error) {
        console.error('Error al obtener mensajes de Race Control:', error);
    }
}

// Coger el logotipo de las scuderias
function getTeamLogo(teamName) {
    if (!teamName) return '';
    if (teamName === 'Red Bull Racing') return TEAM_IMAGES + 'RedBull.png';
    if (teamName === 'Ferrari') return TEAM_IMAGES + 'Ferrari.png';
    if (teamName === 'Mercedes') return TEAM_IMAGES + 'Mercedes.png';
    if (teamName === 'McLaren') return TEAM_IMAGES + 'McLaren.png';
    if (teamName === 'Racing Bulls') return TEAM_IMAGES + 'RacingBulls.png';
    if (teamName === 'Alpine') return TEAM_IMAGES + 'Alpine.png';
    if (teamName === 'Williams') return TEAM_IMAGES + 'Williams.png';
    if (teamName === 'Haas F1 Team') return TEAM_IMAGES + 'Haas.png';
    if (teamName === 'Aston Martin') return TEAM_IMAGES + 'AstonMartin.png';
    if (teamName === 'Audi') return TEAM_IMAGES + 'Audi.png';
    if (teamName === 'Cadillac') return TEAM_IMAGES + 'Cadillac.png';
    return '';
}

// Gestionar el formato de fecha de la radio
function formatRadioTime(utcString) {
    if (!utcString) return '--:--:--';
    const date = new Date(utcString);
    return isNaN(date.getTime()) ? utcString : date.toLocaleTimeString();
}

// Formatear segundos a formato M:SS (ejemplo: 0:04)
function formatAudioTime(seconds) {
    if (isNaN(seconds) || !isFinite(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// Coger las radios de la API
async function fetchTeamRadio() {
    try {
        const response = await fetchWithTimeout(`${API_URL}/radio`);
        if (!response.ok) return;

        const data = await response.json();
        if (data.SessionPath) {
            currentSessionPath = data.SessionPath;
        }
        const captures = data.Captures || [];

        renderTeamRadios(captures);
    } catch (error) {
        console.error('Error al obtener radios de la API:', error);
    }
}

// Introducir la lista de radios en el DOM
function renderTeamRadios(captures) {
    const container = document.getElementById('radios-container');
    if (!container) return;

    if (!captures || captures.length === 0) {
        container.innerHTML = '<div class="no-radios">No hay transmisiones de radio disponibles en este momento.</div>';
        lastRadiosData = '[]';
        return;
    }

    // Mostrar las radios más recientes primero
    const reversedCaptures = [...captures].reverse();

    // Comprobar si los datos han cambiado
    const serialized = JSON.stringify(reversedCaptures);
    if (serialized === lastRadiosData) {
        return;
    }
    lastRadiosData = serialized;

    let html = '';
    const today = new Date();
    reversedCaptures.forEach(capture => {
        // No introducir en el DOM las radios que son de otro dia
        // if (capture.Utc) {
        //     const radioDate = new Date(capture.Utc);
        //     const isSameDay =
        //         radioDate.getUTCFullYear() === today.getUTCFullYear() &&
        //         radioDate.getUTCMonth() === today.getUTCMonth() &&
        //         radioDate.getUTCDate() === today.getUTCDate();
        //     if (!isSameDay) return;
        // }

        const path = capture.Path || '';
        const isPlaying = (activeRadioPath === path && activeAudio && !activeAudio.paused);
        const hasAudioClass = (activeRadioPath === path && activeAudio) ? 'has-audio' : '';
        const cardPlayingClass = isPlaying ? 'is-playing' : '';
        const btnPlayingClass = isPlaying ? 'playing' : '';
        const btnLabel = isPlaying ? '⏸ Pausar' : '▶ Reproducir';

        const teamColor = capture.TeamColour ? `#${capture.TeamColour}` : '#e10600';
        const teamLogo = getTeamLogo(capture.TeamName);
        const timeFormatted = formatRadioTime(capture.Utc);
        const driverName = capture.BroadcastName || capture.Tla || `Piloto #${capture.RacingNumber || '?'}`;
        const racingNum = capture.RacingNumber ? `#${capture.RacingNumber}` : '';

        const initialPct = (isPlaying && activeAudio && activeAudio.duration)
            ? Math.min(100, (activeAudio.currentTime / activeAudio.duration) * 100)
            : 0;
        const initialCurrent = (isPlaying && activeAudio) ? formatAudioTime(activeAudio.currentTime) : '0:00';
        const initialDuration = (isPlaying && activeAudio && activeAudio.duration) ? formatAudioTime(activeAudio.duration) : '--:--';

        html += `
            <div class="radio-card ${cardPlayingClass} ${hasAudioClass}" data-path="${path}">
                <div class="radio-card-header">
                    <div class="radio-driver-block">
                        <span class="team-stripe radio-team-stripe" style="background-color: ${teamColor};"></span>
                        <div>
                            <span class="radio-driver-name">${driverName}</span>
                            <span class="radio-driver-number">${racingNum}</span>
                        </div>
                    </div>
                    <span class="radio-time-badge">${timeFormatted}</span>
                </div>
                <div class="radio-card-body">
                    <div class="radio-team-block">
                        ${teamLogo ? `<img class="radio-team-logo" src="${teamLogo}" alt="">` : ''}
                        <span>${capture.TeamName || 'Equipo F1'}</span>
                    </div>
                    <button class="radio-play-btn ${btnPlayingClass}" data-path="${path}" onclick="toggleRadioPlayback('${path}')">
                        ${btnLabel}
                    </button>
                </div>
                <div class="radio-progress-container">
                    <div class="radio-progress-bar">
                        <div class="radio-progress-fill" style="width: ${initialPct}%;"></div>
                    </div>
                    <div class="radio-time-display">
                        <span class="radio-current-time">${initialCurrent}</span>
                        <span class="radio-duration-time">${initialDuration}</span>
                    </div>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
}

// Gestionar la reproducción de radios
async function toggleRadioPlayback(path) {
    if (!path) return;

    // Si ya estamos reproduciendo esta misma radio, alternamos reproducir / pausar
    if (activeRadioPath === path && activeAudio) {
        if (activeAudio.paused) {
            activeAudio.play().then(() => {
                updateRadioUI(path, true);
            }).catch(err => {
                console.warn('[Radio] Error al reanudar audio:', err);
            });
        } else {
            activeAudio.pause();
            updateRadioUI(path, false);
        }
        return;
    }

    // Si todavía no disponemos de currentSessionPath, consultamos la sesión
    if (!currentSessionPath) {
        try {
            const sessionRes = await fetch(`${API_URL}/session`);
            if (sessionRes.ok) {
                const sessionData = await sessionRes.json();
                if (sessionData.Session && sessionData.Session.Path) {
                    currentSessionPath = sessionData.Session.Path;
                }
            }
        } catch (e) {
            console.warn('[Radio] Error al consultar session path:', e);
        }
    }

    // Si hay otro audio sonando, pausamos y restablecemos su botón y barra
    // Runs after the await above: a click made while it was pending may have started another audio
    if (activeAudio) {
        activeAudio.pause();
        if (activeRadioPath) {
            resetRadioProgress(activeRadioPath);
            updateRadioUI(activeRadioPath, false);
        }
    }

    activeRadioPath = path;
    const sessionDir = currentSessionPath ? (currentSessionPath.endsWith('/') ? currentSessionPath : `${currentSessionPath}/`) : '';
    const fullAudioUrl = path.startsWith('http') ? path : `${F1_STATIC_BASE_URL}${sessionDir}${path}`;
    // console.log('Radio URL:', fullAudioUrl);
    const audio = new Audio(fullAudioUrl);
    activeAudio = audio;

    // Events of a replaced audio arrive late (e.g. its aborted play()) and must not touch the new one
    const isCurrentAudio = () => activeAudio === audio;
    const releaseAudio = () => {
        resetRadioProgress(path);
        updateRadioUI(path, false);
        activeAudio = null;
        activeRadioPath = null;
    };

    audio.onloadedmetadata = () => {
        if (isCurrentAudio()) updateRadioProgress(path, audio.currentTime, audio.duration);
    };

    audio.ontimeupdate = () => {
        if (isCurrentAudio()) updateRadioProgress(path, audio.currentTime, audio.duration);
    };

    audio.onplay = () => {
        if (isCurrentAudio()) updateRadioUI(path, true);
    };
    audio.onpause = () => {
        if (isCurrentAudio()) updateRadioUI(path, false);
    };
    audio.onended = () => {
        if (isCurrentAudio()) releaseAudio();
    };
    audio.onerror = (e) => {
        if (!isCurrentAudio()) return;
        console.warn('[Radio] Error al cargar o reproducir audio:', e);
        releaseAudio();
    };

    audio.play().catch((err) => {
        // Pausing a replaced audio rejects its pending play(): expected, there is nothing to report
        if (!isCurrentAudio()) return;
        console.warn('[Radio] Autoplay bloqueado o fallo en reproducción:', err);
        releaseAudio();
    });
}

// Actualizar la barra progresiva y los contadores de tiempo
function updateRadioProgress(path, current, duration) {
    const card = document.querySelector(`.radio-card[data-path="${path}"]`);
    if (!card) return;

    const fill = card.querySelector('.radio-progress-fill');
    const currentEl = card.querySelector('.radio-current-time');
    const durationEl = card.querySelector('.radio-duration-time');

    const validCurrent = isNaN(current) ? 0 : current;
    const validDuration = (isNaN(duration) || !isFinite(duration)) ? 0 : duration;
    const pct = validDuration > 0 ? Math.min(100, (validCurrent / validDuration) * 100) : 0;

    if (fill) {
        fill.style.width = `${pct}%`;
    }
    if (currentEl) {
        currentEl.textContent = formatAudioTime(validCurrent);
    }
    if (durationEl && validDuration > 0) {
        durationEl.textContent = formatAudioTime(validDuration);
    }
}

// Restablecer la barra de progreso
function resetRadioProgress(path) {
    const card = document.querySelector(`.radio-card[data-path="${path}"]`);
    if (!card) return;

    const fill = card.querySelector('.radio-progress-fill');
    const currentEl = card.querySelector('.radio-current-time');
    const durationEl = card.querySelector('.radio-duration-time');
    // console.log('FILL', fill);
    // console.log('currentEl', currentEl);
    // console.log('durationEl', durationEl);

    if (fill) fill.style.width = '0%';
    if (currentEl) currentEl.textContent = '0:00';
    if (durationEl) durationEl.textContent = '--:--';
}

// Estado visual de la radio
function updateRadioUI(path, isPlaying) {
    const card = document.querySelector(`.radio-card[data-path="${path}"]`);
    const btn = document.querySelector(`.radio-play-btn[data-path="${path}"]`);

    if (card) {
        if (isPlaying) {
            card.classList.add('is-playing');
            card.classList.add('has-audio');
        } else {
            card.classList.remove('is-playing');
            card.classList.remove('has-audio');
        }
    }

    if (btn) {
        if (isPlaying) {
            btn.classList.add('playing');
            btn.innerHTML = '⏸ Pausar';
        } else {
            btn.classList.remove('playing');
            btn.innerHTML = '▶ Reproducir';
        }
    }
}

/**
 * Parses a race-control timestamp as UTC; the feed sends it without a timezone designator.
 * @param {string} utc - Timestamp such as "2026-11-08T18:23:38".
 * @returns {number} Epoch milliseconds, or NaN when it cannot be parsed.
 */
function parseRaceControlUtc(utc) {
    if (!utc) return NaN;
    const hasTimezone = /(Z|[+-]\d{2}:?\d{2})$/i.test(utc);
    return Date.parse(hasTimezone ? utc : `${utc}Z`);
}

/**
 * Adds the received race-control messages to the session history and returns the whole history.
 * The API only serves the latest messages, so a state raised earlier would otherwise be forgotten.
 * @param {Array<Object>} messages - Messages returned by the API.
 * @returns {Array<Object>} Every message seen during the current session.
 */
function rememberRaceControlMessages(messages) {
    // Messages of a previous session must not leak into the track status of the new one
    if (raceControlHistorySession !== currentSessionPath) {
        raceControlHistory.clear();
        raceControlHistorySession = currentSessionPath;
    }

    messages.forEach((msg) => {
        // The key also drops the duplicates the API can return after it reconnects to F1
        raceControlHistory.set(`${msg.Utc}|${msg.Category}|${msg.Message}`, msg);
    });

    return Array.from(raceControlHistory.values());
}

// Estado actual de la pista

/**
 * Renders the track status banner and the latest FIA message from the race-control data.
 * @param {Array<Object>} messages - Race-control messages returned by the API.
 * @param {Object} [trackStatus] - Global F1 track status ({ Status, Message }); empty while unknown.
 */
function updateTrackStatus(messages, trackStatus) {
    const banner = document.getElementById('track-status-banner');
    const FIA_logo = OTHERS_IMG + 'fia_logo.png';
    const carImg = OTHERS_IMG + 'car.png';
    if (!banner) return;

    if (!messages || messages.length === 0) {
        // The API returns an empty list when it resets its data for a new session
        raceControlHistory.clear();
        banner.style.display = 'none';
        return;
    }

    // Ordenar cronológicamente los mensajes independientemente del orden del JSON
    const sortedMessages = rememberRaceControlMessages(messages)
        .map((msg, index) => ({ msg, index }))
        .sort((a, b) => {
            const dateA = Date.parse(a.msg.Utc || '');
            const dateB = Date.parse(b.msg.Utc || '');

            if (Number.isNaN(dateA) && Number.isNaN(dateB)) return a.index - b.index;
            if (Number.isNaN(dateA)) return -1;
            if (Number.isNaN(dateB)) return 1;

            return dateA - dateB || a.index - b.index;
        })
        .map(item => item.msg);

    // Buscar el último mensaje relevante
    let currentStatus = null;

    // Estados de neutralización
    let activeSC = null;
    let activeVSC = null;
    let activeRed = false;

    // Estados de banderas secundarias
    let activeYellow = new Map();
    let activeChequered = false;
    let activeGreen = false;

    for (let i = 0; i < sortedMessages.length; i++) {
        const msg = sortedMessages[i];
        // console.table(
        //     sortedMessages
        //         .filter(msg =>
        //             msg.Category === 'Flag' ||
        //             msg.Category === 'SafetyCar'
        //         )
        //         .slice(-30)
        //         .map(msg => ({
        //             Utc: msg.Utc,
        //             Flag: msg.Flag,
        //             Scope: msg.Scope,
        //             Sector: msg.Sector,
        //             Mode: msg.Mode,
        //             Status: msg.Status,
        //             Message: msg.Message
        //         }))
        // );
        let text = (msg.Message || '').toUpperCase();
        let flag = (msg.Flag || '').toUpperCase();
        let mode = (msg.Mode || '').toUpperCase();
        let category = (msg.Category || '').toUpperCase();
        let status = (msg.Status || '').toUpperCase();
        let scope = (msg.Scope || '').toUpperCase();

        // console.log('msg\n', msg);
        // console.log('text\n', text);
        // console.log('flag\n', flag);
        // console.log('mode\n', mode);
        // console.log('status\n', status);

        // Modificación de datos de la API para hacer pruebas
        // mode = 'SAFETY CAR';
        // mode = 'VIRTUAL';
        // mode = 'RED';
        // flag = 'RED';
        // flag = 'YELLOW';
        // msg.Sector = '2';
        // flag = 'DOUBLE YELLOW';
        // flag = 'GREEN';
        // flag = 'CLEAR';
        // flag = 'CHEQUERED';
        // text = 'IN THIS LAP';
        // text = 'ENDING';
        // category = 'Other';
        // text = 'CAR 12 (ANT) TIME 2:03.833 DELETED - TRACK LIMITS AT TURN 7 LAP 40 21:09:33';

        // Free text only counts on safety-car messages: steward notes (Category "Other") quote the same words
        const isSafetyCarMsg = category === 'SAFETYCAR';
        // Resolved before SC because "VIRTUAL SAFETY CAR DEPLOYED" also contains "SAFETY CAR DEPLOYED"
        const isVSC = mode.includes('VIRTUAL') || (isSafetyCarMsg && text.includes('VIRTUAL SAFETY CAR'));
        const isSC =
            !isVSC && (mode.includes('SAFETY CAR') || (isSafetyCarMsg && text.includes('SAFETY CAR DEPLOYED')));

        // Safety Car (highest priority — stops the scan immediately)
        if (isSC) {
            if (status === 'IN THIS LAP' || text.includes('IN THIS LAP')) {
                activeSC = 'ending';
            } else {
                activeSC = 'active';
            }

            activeVSC = null;
            activeRed = false;
            activeGreen = false;
            continue;
        }

        // Virtual Safety Car
        if (isVSC) {
            if (status === 'ENDING' || text.includes('ENDING')) {
                activeVSC = 'ending';
            } else {
                activeVSC = 'active';
            }

            activeSC = null;
            activeRed = false;
            activeGreen = false;
            continue;
        }

        // Red Flag
        if (flag === 'RED' && text.includes('RED FLAG')) {
            activeRed = true;
            activeSC = null;
            activeVSC = null;
            activeGreen = false;
            // A red flag means a new session segment is active (e.g. Q2/Q3 after Q1 chequered)
            activeChequered = false;
            continue;
        }

        // Cancellation signal: GREEN/CLEAR newer than any high-priority state
        // means the red flag period has ended — only TRACK CLEAR or global GREEN
        // can cancel a high-priority state. Sector CLEAR messages are ignored.

        const trackClear =
            (flag === 'CLEAR' && scope === 'TRACK') ||
            text.includes('TRACK CLEAR');

        const globalGreen =
            flag === 'GREEN' &&
            scope !== 'SECTOR' &&
            (scope === 'TRACK' || text.includes('GREEN FLAG'));

        if (trackClear || globalGreen) {
            activeSC = null;
            activeVSC = null;
            activeRed = false;

            activeYellow.clear();

            // Reset chequered: a green/track-clear after chequered means a new session
            // segment has started (e.g. Q2 or Q3 restarting after Q1 ended)
            activeChequered = false;
            activeGreen = true;

            continue;
        }

        // SC ENDING
        // Se mantiene el estado de SC entrando en boxes hasta recibir una señal global de finalización

        // VSC ENDING
        // Se mantiene el estado de VSC terminando hasta recibir una señal global de finalización

        // CLEAR IN SECTOR
        // Eliminar cualquier bandera amarilla activa del sector correspondiente
        if (flag === 'CLEAR' && scope === 'SECTOR') {
            const sector = String(msg.Sector || '');

            if (sector) {
                for (const [key, value] of activeYellow.entries()) {
                    if (String(value.sector) === sector || key === sector) {
                        activeYellow.delete(key);
                    }
                }
            }

            // Si no quedan amarillas activas, la pista está libre
            if (activeYellow.size === 0) {
                activeGreen = true;
            }

            continue;
        }

        // BANDERA AMARILLA / DOBLE AMARILLA
        // Only the Flag field counts: steward notes (Category "Other") mention YELLOW in their text too
        if (flag === 'YELLOW' || flag === 'DOUBLE YELLOW') {
            const sectorMatch = text.match(/SECTOR\s+(\d+)/);

            const sector = scope === 'SECTOR'
                ? String(msg.Sector || sectorMatch?.[1] || '')
                : 'TRACK';

            activeYellow.delete(sector);

            activeYellow.set(sector, {
                flag: flag === 'DOUBLE YELLOW' || text.includes('DOUBLE YELLOW')
                    ? 'DOUBLE YELLOW'
                    : 'YELLOW',
                sector: sector === 'TRACK' ? null : sector,
                raisedAt: parseRaceControlUtc(msg.Utc)
            });

            activeGreen = false;
            // A yellow flag after chequered means a new session segment is active (e.g. Q2/Q3)
            activeChequered = false;

            continue;
        }

        // CHEQUERED FLAG
        // Only the Flag field counts, for the same reason as the yellow flag above
        if (flag === 'CHEQUERED') {
            activeChequered = true;
            activeYellow.clear();
            activeGreen = false;

            continue;
        }

    } // END FOR

    // F1 does not always send the sector CLEAR. Its own track status is the reference: once it reports
    // the track clear, a yellow still open here is stale. Without that status, yellows expire by age.
    const displayedNow = Date.now() - broadcastDelayMs;
    const trackStatusCode = String(trackStatus?.Status ?? '');
    const isTrackClear = trackStatusCode === TRACK_STATUS_ALL_CLEAR;
    const isTrackStatusUnknown = trackStatusCode === '';
    let yellowExpired = false;
    for (const [key, value] of activeYellow.entries()) {
        const age = displayedNow - value.raisedAt;
        // A yellow just raised is kept: its track status update can arrive slightly after the message
        const isRecent = age <= TRACK_STATUS_GRACE_MS;
        const isStale = isTrackClear ? !isRecent : isTrackStatusUnknown && age > YELLOW_FLAG_MAX_AGE_MS;
        if (isStale) {
            activeYellow.delete(key);
            yellowExpired = true;
        }
    }
    // Same outcome as when a sector CLEAR removes the last yellow
    if (yellowExpired && activeYellow.size === 0) {
        activeGreen = true;
    }

    // console.log('ESTADO FINAL:', {
    //     activeSC,
    //     activeVSC,
    //     activeRed,
    //     activeYellow: Array.from(activeYellow.entries()),
    //     activeChequered,
    //     activeGreen
    // });

    // Priority 1: high-priority states always override secondary states
    if (activeSC) {
        if (activeSC === 'ending') {
            currentStatus = {
                type: 'sc-ending',
                label: `<img class="car_img" src="${carImg}">SAFETY CAR ENTRANDO EN BOX`,
                class: 'status-sc'
            };
        } else {
            currentStatus = {
                type: 'sc',
                label: `<img class="car_img" src="${carImg}">SAFETY CAR (SC)`,
                class: 'status-sc'
            };
        }
    } else if (activeVSC) {
        if (activeVSC === 'ending') {
            currentStatus = {
                type: 'vsc-ending',
                label: `<img class="car_img" src="${carImg}">VSC TERMINANDO`,
                class: 'status-vsc'
            };
        } else {
            currentStatus = {
                type: 'vsc',
                label: `<img class="car_img" src="${carImg}">VIRTUAL SAFETY CAR (VSC)`,
                class: 'status-vsc'
            };
        }
    } else if (activeRed) {
        currentStatus = {
            type: 'red',
            label: 'BANDERA ROJA - SESIÓN DETENIDA',
            class: 'status-red'
        };
    }

    // Priority 2: only check secondary states if no high-priority state was found
    if (!currentStatus) {

        if (activeChequered) {
            currentStatus = {
                type: 'chequered',
                label: 'BANDERA A CUADROS',
                class: 'status-chequered'
            };

        } else if (activeYellow.size > 0) {
            const lastYellow = Array.from(activeYellow.values()).pop();

            const sectorText = lastYellow.sector
                ? ` EN SECTOR ${lastYellow.sector}`
                : '';

            currentStatus = {
                type: 'yellow',
                label: lastYellow.flag === 'DOUBLE YELLOW'
                    ? `DOBLE BANDERA AMARILLA${sectorText}`
                    : `BANDERA AMARILLA${sectorText}`,
                class: 'status-yellow'
            };

        } else if (activeGreen) {
            currentStatus = {
                type: 'green',
                label: 'PISTA LIBRE / BANDERA VERDE',
                class: 'status-green'
            };
        }
    }

    // console.log(
    //     'EVENTOS DE FINAL DE SESIÓN:',
    //     sortedMessages.filter(msg => {
    //         const text = (msg.Message || '').toUpperCase();
    //         const flag = (msg.Flag || '').toUpperCase();

    //         return flag === 'CHEQUERED' ||
    //             text.includes('CHEQUERED') ||
    //             text.includes('SESSION ENDED') ||
    //             text.includes('SESSION FINISHED') ||
    //             text.includes('SESSION COMPLETE');
    //     })
    // );

    // Render to DOM
    if (currentStatus) {
        banner.innerHTML = currentStatus.label;
        banner.className = `track-status-banner ${currentStatus.class}`;
        banner.style.display = 'inline-block';
    } else {
        banner.style.display = 'none';
    }

    // --- FIA messages (sanciones, track limits, etc.) — se muestran en paralelo ---
    const fiaMsgEl = document.getElementById('fia-msg');
    if (fiaMsgEl) {
        let fiaStatus = null;
        for (let i = sortedMessages.length - 1; i >= 0; i--) {
            const msg = sortedMessages[i];
            const text = (msg.Message || '').toUpperCase();
            const category = (msg.Category || '').toUpperCase();
            if (category === 'OTHER') {
                fiaStatus = { label: `<img class="fia_msg_img" src="${FIA_logo}">${text}`, class: 'status-other' };
                break;
            }
        }
        if (fiaStatus) {
            fiaMsgEl.innerHTML = fiaStatus.label;
            fiaMsgEl.className = `track-status-banner ${fiaStatus.class}`;
            fiaMsgEl.style.display = 'inline-block';
        } else {
            fiaMsgEl.style.display = 'none';
        }
    }
}

// Slide para ver/ocultar las radios
function showRadios() {
    const textViewRadios = document.getElementById('text-view-radios');
    let countClicksViewRadios = 0;

    $(document).on('click', '.text-view-radios', function () {
        $('.slide-radios').slideToggle();
        countClicksViewRadios++;
        // console.log(countClicksViewRadios);
        if (countClicksViewRadios % 2 === 0) {
            textViewRadios.innerHTML = `<a>MOSTRAR RADIOS</a>`;
        } else {
            textViewRadios.innerHTML = `<a>OCULTAR RADIOS</a>`;
        }
    });
}

// Coger los datos del tiempo
async function fetchWeather() {
    try {
        const response = await fetch(`${API_URL}/weather`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const data = await response.json();
        renderWeather(data);
    } catch (error) {
        console.error('Error al obtener datos de la API:', error);
    }
}

function renderWeather(data) {
    // console.log(data);
    const weather = data.Weather;
    let whtml = document.getElementById('weatherHtml');
    let divsWeather = '';
    let airTempHtml = '';
    let humidityHtml = '';
    let trackTempHtml = '';
    let windDirectionHtml = '';
    let windSpeedHtml = '';
    // console.log(weather);
    // return false;

    const airTemp = weather.AirTemp || '-';
    const humidity = weather.Humidity || '-';
    const pressure = weather.Pressure || '-';
    const rainfall = weather.Rainfall || '-';
    const trackTemp = weather.TrackTemp || '-';
    const windDirection = weather.WindDirection || '-';
    const windSpeed = weather.WindSpeed || '-';

    // console.log('AirTemp:', airTemp);
    // console.log('Humidity:', humidity);
    // console.log('Pressure:', pressure);
    // console.log('Rainfall:', rainfall);
    // console.log('TrackTemp', trackTemp);
    // console.log('WindDirection', windDirection);
    // console.log('WindSpeed', windSpeed);
    // return false;

    airTempHtml = `
        <div class="wbox airTemp">
            <a>Temperatura: ${airTemp}º</a>
        </div>
    `;
    humidityHtml = `
        <div class="wbox humidity">
            <a>Humedad: ${humidity}</a>
        </div>
    `;
    trackTempHtml = `
        <div class="wbox trackTemp">
            <a>Temperatura en pista: ${trackTemp}º</a>
        </div>
    `;
    windDirectionHtml = `
        <div class="wbox winDirection">
            <a>Dirección del viento: ${windDirection}</a>
        </div>
    `;
    windSpeedHtml = `
        <div class="wbox windSpeed">
            <a>Velocidad del viento: ${windSpeed}km/h</a>
        </div>
    `;

    divsWeather = airTempHtml + humidityHtml + trackTempHtml + windDirectionHtml + windSpeedHtml;
    whtml.innerHTML = divsWeather;
}


/**
 * Runs an async task in a loop, waiting for each run to finish before scheduling the next one.
 * Unlike setInterval, slow responses can neither pile up nor be rendered out of order.
 * @param {Function} task - Async function to run; the first run starts immediately.
 * @param {number} intervalMs - Pause in milliseconds between the end of a run and the next one.
 */
function startPolling(task, intervalMs) {
    const run = async () => {
        try {
            await task();
        } catch (error) {
            console.error('[Polling] Error inesperado en una tarea periódica:', error);
        }
        setTimeout(run, intervalMs);
    };
    run();
}

function redirectDriver() {
    document.addEventListener('click', function (event) {
        const target = event.target;
        if (target.classList.contains('driver-name')) {
            const driverNumber = target.id;
            // console.log(`Driver number clicked: ${driverNumber}`);
            window.location.href = `${SITE_PATH}drivers#${driverNumber}`;
        }
    });
}

// 1. Ejecutar al cargar la página
includeImgHeader();
redirectDriver();

// 2. Mantener actualizado periódicamente (Polling)
startPolling(fetchF1Data, 1000);
startPolling(checkStatus, 5000);
startPolling(fetchRaceControl, 2000);
startPolling(fetchTeamRadio, 3000);
// startPolling(fetchWeather, 5000);

// 3. Vaciar la cola cada 250ms
setInterval(drainDelayQueues, 250);

// showRadios needs jQuery (loaded from a CDN): it runs last so a failed load cannot stop the polling
showRadios();
