/* Constantes con las rutas a los diferentes tipos de imagenes que se utilizan en la web */
// La ruta base se toma de la etiqueta <base> que inyecta el servidor (funciona con o sin BASE_PATH)
const SITE_PATH = new URL(document.baseURI).pathname;
const IMG_PATH = SITE_PATH + "images/";
const TEAM_IMAGES = IMG_PATH + "f1teams/";
const TYRES_IMG = IMG_PATH + "tyres/";
const HEADER_IMG = IMG_PATH + "header/";
const ARROWS_IMG = IMG_PATH + "arrows/";
const OTHERS_IMG = IMG_PATH + "others/";