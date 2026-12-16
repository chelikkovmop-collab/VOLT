import { initPage, $, mascotSVG } from '../ui.js';

initPage('404');
$('.empty').insertAdjacentHTML('afterbegin', `<div class="mascot-inline">${mascotSVG('think', .2)}</div>`);
